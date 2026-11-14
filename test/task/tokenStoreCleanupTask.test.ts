import { Op } from 'sequelize';
import { AdminLoginModel } from '../../src/model/AdminLoginModel';
import { TokenStoreModel } from '../../src/model/TokenStoreModel';
import { TokenStoreCleanupTask } from '../../src/task/TokenStoreCleanupTask';

describe('TokenStoreCleanupTask', () => {
  const originalInstance = process.env.NODE_APP_INSTANCE;

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    if (originalInstance === undefined) {
      delete process.env.NODE_APP_INSTANCE;
    } else {
      process.env.NODE_APP_INSTANCE = originalInstance;
    }
  });

  it('deletes expired access tokens and admin login sessions', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-14T03:00:00.000+08:00'));
    process.env.NODE_APP_INSTANCE = '0';
    const tokenDestroy = jest
      .spyOn(TokenStoreModel, 'destroy')
      .mockResolvedValue(2);
    const adminLoginDestroy = jest
      .spyOn(AdminLoginModel, 'destroy')
      .mockResolvedValue(3);

    await new TokenStoreCleanupTask().onTick();

    const expireBefore = new Date('2026-11-14T03:00:00.000+08:00');
    expect(tokenDestroy).toHaveBeenCalledWith({
      where: {
        expires_time: {
          [Op.lt]: expireBefore,
        },
      },
    });
    expect(adminLoginDestroy).toHaveBeenCalledWith({
      where: {
        expires_time: {
          [Op.lt]: expireBefore,
        },
      },
    });
  });

  it('skips non-zero pm2 cluster instances', async () => {
    process.env.NODE_APP_INSTANCE = '1';
    const tokenDestroy = jest.spyOn(TokenStoreModel, 'destroy');
    const adminLoginDestroy = jest.spyOn(AdminLoginModel, 'destroy');

    await new TokenStoreCleanupTask().onTick();

    expect(tokenDestroy).not.toHaveBeenCalled();
    expect(adminLoginDestroy).not.toHaveBeenCalled();
  });
});
