import { IJob, Job } from '@midwayjs/cron';
import { Op } from 'sequelize';
import { AdminLoginModel } from '../model/AdminLoginModel';
import { TokenStoreModel } from '../model/TokenStoreModel';

/**
 * 每天凌晨 3 点清理已经过期的微信 access_token 和管理员登录会话。
 */
@Job({
  cronTime: '0 0 3 * * *',
  start: true,
  timeZone: 'Asia/Shanghai',
})
export class TokenStoreCleanupTask implements IJob {
  async onTick() {
    // pm2 cluster 下每个 worker 都会触发 cron，只让 0 号实例真正执行
    const instance = process.env.NODE_APP_INSTANCE;
    if (instance !== undefined && instance !== '0') {
      return;
    }

    const now = new Date();
    const [removedTokens, removedAdminLogins] = await Promise.all([
      TokenStoreModel.destroy({
        where: {
          expires_time: {
            [Op.lt]: now,
          },
        },
      }),
      AdminLoginModel.destroy({
        where: {
          expires_time: {
            [Op.lt]: now,
          },
        },
      }),
    ]);
    console.log('[tokenStore] 清理完成', {
      removedTokens,
      removedAdminLogins,
    });
  }
}
