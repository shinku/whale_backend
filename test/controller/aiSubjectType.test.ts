import { Ai } from '../../src/controller/ai';
import { AiSubjectStoreModel } from '../../src/model/AiSubjectStoreModel';
import { Op } from 'sequelize';

function createController(
  options: {
    body?: Record<string, any>;
    openid?: string;
    vipOpenid?: string;
  } = {}
) {
  const controller = new Ai();
  controller.ctx = {
    request: {
      body: options.body || {},
    },
    vipCheck: options.vipOpenid
      ? {
          openid: options.vipOpenid,
        }
      : undefined,
    get: jest.fn((name: string) =>
      name === 'x-user-id' ? options.openid : undefined
    ),
  } as any;
  return controller;
}

describe('Ai subject type', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stores the current openid and an empty type when generating subjects', async () => {
    const create = jest
      .spyOn(AiSubjectStoreModel, 'create')
      .mockResolvedValue({} as any);
    const controller = createController({
      body: {
        config: { count: 1 },
        prompt: 'generate a subject',
      },
      openid: 'openid-1',
    });
    controller.aiService = {
      chatWithDeepSeek: jest.fn().mockResolvedValue('subject content'),
    } as any;

    await expect(controller.getSubjects()).resolves.toMatchObject({
      data: 'subject content',
      requestid: expect.any(String),
    });
    expect(create).toHaveBeenCalledWith({
      requestid: expect.any(String),
      type: null,
      openid: 'openid-1',
      store_content: 'subject content',
    });
  });

  it('updates type by requestid and current openid', async () => {
    const update = jest
      .spyOn(AiSubjectStoreModel, 'update')
      .mockResolvedValue([1] as any);
    const controller = createController({
      body: { type: 'arithmetic' },
      vipOpenid: 'openid-1',
    });

    await expect(
      controller.updateSubjectType('requestid-1')
    ).resolves.toEqual({
      data: {
        requestid: 'requestid-1',
        type: 'arithmetic',
      },
    });
    expect(update).toHaveBeenCalledWith(
      { type: 'arithmetic' },
      {
        where: {
          requestid: 'requestid-1',
          openid: 'openid-1',
          createdAt: {
            [Op.gte]: expect.any(Date),
          },
        },
      }
    );
  });

  it('rejects an empty type', async () => {
    await expect(
      createController({
        body: { type: '   ' },
        openid: 'openid-1',
      }).updateSubjectType('requestid-1')
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_SUBJECT_TYPE',
    });
  });

  it('gets openid from a Bearer token when vip check has not populated it', async () => {
    const update = jest
      .spyOn(AiSubjectStoreModel, 'update')
      .mockResolvedValue([1] as any);
    const controller = createController({
      body: { type: 'arithmetic' },
    });
    controller.ctx.get = jest.fn((name: string) =>
      name === 'authorization' ? 'Bearer access-token' : undefined
    );
    controller.authService = {
      verifyAccessToken: jest.fn().mockReturnValue({ sub: 'openid-token' }),
    } as any;

    await expect(
      controller.updateSubjectType('requestid-1')
    ).resolves.toMatchObject({
      data: {
        requestid: 'requestid-1',
        type: 'arithmetic',
      },
    });
    expect(controller.authService.verifyAccessToken).toHaveBeenCalledWith(
      'access-token'
    );
    expect(update).toHaveBeenCalledWith(
      { type: 'arithmetic' },
      expect.objectContaining({
        where: expect.objectContaining({
          requestid: 'requestid-1',
          openid: 'openid-token',
        }),
      })
    );
  });

  it('requires the current user openid', async () => {
    await expect(
      createController({
        body: { type: 'arithmetic' },
      }).updateSubjectType('requestid-1')
    ).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
  });

  it('returns 404 when the record is absent, expired or owned by someone else', async () => {
    jest.spyOn(AiSubjectStoreModel, 'update').mockResolvedValue([0] as any);
    jest.spyOn(AiSubjectStoreModel, 'findOne').mockResolvedValue(null);

    await expect(
      createController({
        body: { type: 'arithmetic' },
        openid: 'openid-1',
      }).updateSubjectType('requestid-1')
    ).rejects.toMatchObject({
      status: 404,
      code: 'AI_SUBJECT_TYPE_NOT_FOUND',
    });
  });

  it('is idempotent when the same type is submitted again', async () => {
    jest.spyOn(AiSubjectStoreModel, 'update').mockResolvedValue([0] as any);
    jest.spyOn(AiSubjectStoreModel, 'findOne').mockResolvedValue({
      id: 1,
    } as any);

    await expect(
      createController({
        body: { type: 'arithmetic' },
        openid: 'openid-1',
      }).updateSubjectType('requestid-1')
    ).resolves.toEqual({
      data: {
        requestid: 'requestid-1',
        type: 'arithmetic',
      },
    });
  });
});
