import { Get, Inject, Param, Post, Provide } from '@midwayjs/core';
import { Context } from 'egg';
import { VipService } from '../service/VipService';
import Api from './api/Api';

@Provide()
@Api('/h5-vip-pay', ['h5VipRateLimitMiddleware'])
export class H5VipPayController {
  @Inject()
  ctx!: Context;

  @Inject()
  vipService!: VipService;

  @Get('/plans')
  async getPlans() {
    return {
      data: await this.vipService.listPlans(),
    };
  }

  @Post('/orders')
  async createOrder() {
    const body = this.ctx.request.body || {};
    this.ctx.set('Cache-Control', 'no-store');
    return this.vipService.createH5Order({
      planId: body.planId,
      quantity: body.quantity,
      clientIp: this.ctx.get('x-client-ip') || this.ctx.ip,
      clientSessionId: this.ctx.get('x-h5-session-id'),
    });
  }

  @Get('/orders/:orderNo')
  async getOrder(@Param('orderNo') orderNo: string) {
    this.ctx.set('Cache-Control', 'no-store');
    return this.vipService.getH5Order(orderNo, this.ctx.get('x-order-token'));
  }
}
