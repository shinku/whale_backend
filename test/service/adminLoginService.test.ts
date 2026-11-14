import { AdminLoginModel } from '../../src/model/AdminLoginModel';
import { AdminLoginService } from '../../src/service/AdminLoginService';

function createService() {
  const service = new AdminLoginService();
  service.config = {
    pendingTtlSeconds: 300,
    sessionTtlSeconds: 24 * 60 * 60,
  };
  return service;
}

describe('AdminLoginService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('creates a 32-character scene accepted by getwxacodeunlimit', () => {
    const service = createService();
    const scene = service.createScene();

    expect(scene).toMatch(/^[a-f0-9]{32}$/);
    expect(service.normalizeScene(scene)).toBe(scene);
  });

  it('rejects invalid or overlong scenes', () => {
    const service = createService();

    expect(() => service.normalizeScene('bad scene')).toThrow(
      'scene 仅支持字母、数字、下划线和短横线'
    );
    expect(() => service.normalizeScene('a'.repeat(33))).toThrow(
      'scene 必须为 1-32 字节'
    );
  });

  it('returns ready only after scene, openid, token and expiry are complete', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-14T00:00:00.000Z'));
    jest.spyOn(AdminLoginModel, 'findOne').mockResolvedValue({
      scene: 'scene-ready',
      token: 'token-1',
      openid: 'openid-1',
      expires_time: new Date('2026-11-15T00:00:00.000Z'),
    } as any);

    const result = await createService().getStatus('scene-ready');

    expect(result).toEqual({
      state: 'ready',
      scene: 'scene-ready',
      token: 'token-1',
      openid: 'openid-1',
      expires_time: new Date('2026-11-15T00:00:00.000Z'),
    });
  });

  it('issues a uuid token with a 24-hour expiry when the mini program logs in', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-14T00:00:00.000Z'));
    const service = createService();
    const transaction = {
      LOCK: { UPDATE: 'UPDATE' },
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
    };
    const originalSequelize = Object.getOwnPropertyDescriptor(
      AdminLoginModel,
      'sequelize'
    );
    Object.defineProperty(AdminLoginModel, 'sequelize', {
      configurable: true,
      value: {
        transaction: jest.fn().mockResolvedValue(transaction),
      },
    });
    const record = {
      scene: 'scene-pending',
      token: null,
      openid: null,
      expires_time: new Date('2026-11-14T00:05:00.000Z'),
      update: jest.fn().mockImplementation(async values => {
        Object.assign(record, values);
      }),
    };
    jest.spyOn(AdminLoginModel, 'findOne').mockResolvedValue(record as any);

    try {
      const result = await service.completeLogin('scene-pending', 'openid-1');

      expect(record.token).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      );
      expect(record.openid).toBe('openid-1');
      expect(result.expires_time).toEqual(
        new Date('2026-11-15T00:00:00.000Z')
      );
      expect(transaction.commit).toHaveBeenCalled();
    } finally {
      if (originalSequelize) {
        Object.defineProperty(
          AdminLoginModel,
          'sequelize',
          originalSequelize
        );
      } else {
        delete (AdminLoginModel as any).sequelize;
      }
    }
  });

  it('rejects an expired login token when exchanging openid', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-15T00:00:00.000Z'));
    jest.spyOn(AdminLoginModel, 'findOne').mockResolvedValue({
      openid: 'openid-1',
      expires_time: new Date('2026-11-14T23:59:59.000Z'),
    } as any);

    await expect(
      createService().resolveToken('expired-token')
    ).rejects.toMatchObject({
      status: 401,
      code: 'LOGIN_TOKEN_EXPIRED',
    });
  });
});
