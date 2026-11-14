import { Get, Inject, Provide } from '@midwayjs/core';
import { Context } from 'egg';
import { BusinessError } from '../../core/errors';
import { AdminModel } from '../../model/AdminModel';
import { AdminApi } from '../api/Api';

@AdminApi('/user_lisence')
@Provide()
export class UserLisenceController {
  @Inject()
  ctx!: Context;

  @Get('/')
  async check() {
    const query = this.ctx.query || {};
    const userId = String(
      query.user_id || query.userId || this.ctx.get('x-user-id') || ''
    ).trim();
  

    if (!userId) {
      throw new BusinessError(
        'user_id is required',
        400,
        'ADMIN_USER_ID_REQUIRED'
      );
    }
  

    const admin = await AdminModel.findOne({
      attributes: ['user_id', 'admin_type'],
      where: {
        user_id: userId,
      },
      raw: true,
    });

    return {
      data: {
        user_id: userId,
        admin_type: admin?.admin_type || null,
        authorized: Boolean(admin),
      },
    };
  }
}
