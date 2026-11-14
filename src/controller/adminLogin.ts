import { Config, Get, Inject, Post, Provide } from '@midwayjs/core';
import { Context } from 'egg';
import { BusinessError } from '../core/errors';
import { AdminLoginService } from '../service/AdminLoginService';
import { WehchatApiService } from '../service/WechatApiService';
import Api from './api/Api';

@Provide()
@Api('/admin')
export class AdminLoginController {
  @Inject()
  ctx!: Context;

  @Inject()
  wxService!: WehchatApiService;

  @Inject()
  adminLoginService!: AdminLoginService;

  @Config('adminLogin')
  loginConfig!: {
    miniProgramPage?: string;
  };

  @Post('/getwxacodeunlimit')
  async generateMiniProgramCode() {
    const body = this.ctx.request.body || {};
    const scene = body.scene || body.sence
      ? this.adminLoginService.normalizeScene(body.scene || body.sence)
      : this.adminLoginService.createScene();
    const page = this.normalizePage(body.page)
    const pending = await this.adminLoginService.prepareScene(scene);
    const image = await this.wxService.getUnlimitedMiniProgramCode(
      scene,
      page
    );
    return {
      data: {
        scene,
        page,
        check_path: false,
        image: `data:image/png;base64,${image.toString('base64')}`,
        expires_time: pending.expires_time,
      },
    };
  }

  @Get('/login/status')
  async getAdminLoginStatus() {
    this.ctx.set('Cache-Control', 'no-store');
    const scene = this.ctx.query.scene || this.ctx.query.sence;
    return {
      data: await this.adminLoginService.getStatus(scene),
    };
  }

  @Post('/login')
  async completeAdminLogin() {
    const { scene, openid } = this.ctx.request.body || {};
    return {
      data: await this.adminLoginService.completeLogin(scene, openid),
    };
  }

  @Post('/openid')
  async exchangeOpenid() {
    this.ctx.set('Cache-Control', 'no-store');
    const { token } = this.ctx.request.body || {};
    return {
      data: await this.adminLoginService.resolveToken(token),
    };
  }

  private normalizePage(pageValue: unknown) {
    const page = String(
      pageValue ||
        this.loginConfig?.miniProgramPage ||
        'pages/welcome/welcome'
    )
      .trim()
      .replace(/^\/+/, '');
    if (
      !page ||
      Buffer.byteLength(page, 'utf8') > 128 ||
      !/^[A-Za-z0-9_\-/.]+$/.test(page) ||
      page.includes('..')
    ) {
      throw new BusinessError(
        '小程序页面路径无效',
        400,
        'INVALID_MINIPROGRAM_PAGE'
      );
    }
    return page;
  }
}
