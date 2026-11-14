import { Config, Inject, Provide } from '@midwayjs/core';
import axios from 'axios';
import * as crypto from 'crypto';
import { BusinessError } from '../core/errors';
import { AppAccessTokenService } from './AppAccessTokenService';
export const APIS = {
  Jscode2session: 'https://api.weixin.qq.com/sns/jscode2session',
  GetWxaCodeUnlimit:
    'https://api.weixin.qq.com/wxa/getwxacodeunlimit',
};

@Provide()
export class WehchatApiService {
  @Config('weixinMiniProgram')
  config!: {
    appid: string;
    appsecret: string;
  };

  @Inject()
  appAccessTokenService!: AppAccessTokenService;

  async getBaseUserInfo(token: string) {
    return this.exchangeLoginCode(token);
  }

  async exchangeLoginCode(code: string) {
    if (!code || typeof code !== 'string') {
      throw new BusinessError('微信登录 code 不能为空');
    }
    if (!this.config?.appid || !this.config?.appsecret) {
      throw new BusinessError('微信小程序登录未配置', 503);
    }
    let result;
    try {
      result = await axios.get(APIS.Jscode2session, {
        params: {
          js_code: code,
          appid: this.config.appid,
          secret: this.config.appsecret,
          grant_type: 'authorization_code',
        },
        timeout: 10000,
      });
    } catch {
      throw new BusinessError('微信登录服务暂时不可用', 503);
    }
    const data = result.data || {};
    if (data.errcode || !data.openid || !data.session_key) {
      console.warn('[wechatLogin] login failed', {
        errcode: data.errcode || 'INVALID_RESPONSE',
      });
      throw new BusinessError('微信登录失败，请重试', 401);
    }
    return data;
  }

  async getUnlimitedMiniProgramCode(scene: string, page: string) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const accessToken =
        await this.appAccessTokenService.getAccessToken(
          'miniprogram',
          attempt > 0
        );
      try {
        const response = await axios.post(
          APIS.GetWxaCodeUnlimit,
          {
            scene,
            page,
          },
          {
            params: {
              access_token: accessToken,
            },
            responseType: 'arraybuffer',
            timeout: 15000,
          }
        );
        const image = Buffer.from(response.data);
        const wechatError = this.parseWechatError(image);
        if (wechatError) {
          throw this.buildWxaCodeError(wechatError.errcode, page);
        }
        if (image.length === 0) {
          throw new BusinessError(
            '微信未返回小程序码图片',
            502,
            'WECHAT_WXACODE_EMPTY_RESPONSE'
          );
        }
        return image;
      } catch (error) {
        const wechatError = this.getAxiosWechatError(error);
        if (
          wechatError &&
          this.isInvalidAccessTokenError(wechatError.errcode) &&
          attempt === 0
        ) {
          await this.appAccessTokenService.invalidateAccessToken('miniprogram');
          continue;
        }
        if (error instanceof BusinessError) {
          if (
            error.code === 'WECHAT_ACCESS_TOKEN_INVALID' &&
            attempt === 0
          ) {
            await this.appAccessTokenService.invalidateAccessToken(
              'miniprogram'
            );
            continue;
          }
          throw error;
        }
        console.warn('[wxacode] request failed', {
          errcode: wechatError?.errcode || 'REQUEST_FAILED',
        });
        throw new BusinessError(
          '微信小程序码服务暂时不可用',
          503,
          'WECHAT_WXACODE_UNAVAILABLE'
        );
      }
    }
    throw new BusinessError(
      '微信小程序码服务暂时不可用',
      503,
      'WECHAT_WXACODE_UNAVAILABLE'
    );
  }

  async decryptPhoneNumber(sessionKey, encryptedData, iv) {
    sessionKey = Buffer.from(sessionKey, 'base64');
    encryptedData = Buffer.from(encryptedData, 'base64');
    iv = Buffer.from(iv, 'base64');

    try {
      const decipher = crypto.createDecipheriv('aes-128-cbc', sessionKey, iv);
      decipher.setAutoPadding(true);
      let decoded = decipher.update(encryptedData, 'binary', 'utf8');
      decoded += decipher.final('utf8');

      const result = JSON.parse(decoded);
      return result.purePhoneNumber || result.phoneNumber;
    } catch (err) {
      throw new Error('解密失败');
    }
  }

  private parseWechatError(data: Buffer) {
    if (!data.length) {
      return null;
    }
    const text = data.toString('utf8').trim();
    if (!text.startsWith('{')) {
      return null;
    }
    try {
      const parsed = JSON.parse(text);
      if (Number(parsed?.errcode)) {
        return {
          errcode: Number(parsed.errcode),
          errmsg: String(parsed.errmsg || ''),
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  private getAxiosWechatError(error: unknown) {
    if (!axios.isAxiosError(error) || !error.response?.data) {
      return null;
    }
    const data = error.response.data;
    if (Buffer.isBuffer(data) || data instanceof ArrayBuffer) {
      return this.parseWechatError(Buffer.from(data as ArrayBuffer));
    }
    if (typeof data === 'object' && Number((data as any).errcode)) {
      return {
        errcode: Number((data as any).errcode),
        errmsg: String((data as any).errmsg || ''),
      };
    }
    return null;
  }

  private isInvalidAccessTokenError(errcode: number | undefined) {
    return errcode === 40001 || errcode === 42001;
  }

  private buildWxaCodeError(errcode: number | undefined, page: string) {
    if (this.isInvalidAccessTokenError(errcode)) {
      return new BusinessError(
        '微信接口凭证已失效',
        502,
        'WECHAT_ACCESS_TOKEN_INVALID'
      );
    }
    if (errcode === 41030) {
      return new BusinessError(
        `小程序页面 ${page} 不存在或未发布`,
        422,
        'WECHAT_WXACODE_INVALID_PAGE'
      );
    }
    return new BusinessError(
      `生成小程序码失败，微信错误码 ${errcode || 'UNKNOWN'}`,
      422,
      `WECHAT_WXACODE_${errcode || 'ERROR'}`
    );
  }
}
