import { Config, Singleton } from '@midwayjs/core';
import axios from 'axios';
import { BusinessError } from '../core/errors';
import {
  AppAccessTokenSource,
  TokenStoreModel,
} from '../model/TokenStoreModel';

const WECHAT_ACCESS_TOKEN_URL = 'https://api.weixin.qq.com/cgi-bin/token';

interface AppCredentialConfig {
  appid?: string;
  appsecret?: string;
}

interface AppAccessTokenConfig {
  refreshAheadSeconds?: number;
}

@Singleton()
export class AppAccessTokenService {
  @Config('weixinMiniProgram')
  miniProgramConfig!: AppCredentialConfig;

  @Config('weixinOfficeServer')
  officeServerConfig!: AppCredentialConfig;

  @Config('appAccessToken')
  config!: AppAccessTokenConfig;

  private readonly refreshing = new Map<
    AppAccessTokenSource,
    Promise<string>
  >();

  async getAccessToken(
    from: AppAccessTokenSource = 'miniprogram',
    forceRefresh = false
  ): Promise<string> {
    this.assertSource(from);
    if (!forceRefresh) {
      const stored = await TokenStoreModel.findOne({
        attributes: ['access_token', 'expires_time'],
        where: { from },
        raw: true,
      });
      if (stored && this.isUsable(stored.access_token, stored.expires_time)) {
        return stored.access_token;
      }
    }

    const refreshing = this.refreshing.get(from);
    if (refreshing) {
      return refreshing;
    }
    const request = this.refreshAccessToken(from).finally(() => {
      this.refreshing.delete(from);
    });
    this.refreshing.set(from, request);
    return request;
  }

  async invalidateAccessToken(from: AppAccessTokenSource) {
    this.assertSource(from);
    await TokenStoreModel.update(
      {
        expires_time: new Date(0),
      },
      {
        where: { from },
      }
    );
  }

  private async refreshAccessToken(from: AppAccessTokenSource) {
    const credential = this.getCredential(from);
    if (!credential?.appid || !credential?.appsecret) {
      throw new BusinessError(
        from === 'miniprogram'
          ? '微信小程序接口凭证未配置'
          : '微信公众号接口凭证未配置',
        503,
        'WECHAT_CREDENTIAL_NOT_CONFIGURED'
      );
    }

    let data: {
      access_token?: string;
      expires_in?: number;
      errcode?: number;
      errmsg?: string;
    };
    try {
      const response = await axios.get(WECHAT_ACCESS_TOKEN_URL, {
        params: {
          grant_type: 'client_credential',
          appid: credential.appid,
          secret: credential.appsecret,
        },
        timeout: 10000,
      });
      data = response.data || {};
    } catch {
      throw new BusinessError(
        '微信接口凭证服务暂时不可用',
        503,
        'WECHAT_TOKEN_SERVICE_UNAVAILABLE'
      );
    }

    if (data.errcode || !data.access_token) {
      console.warn('[appAccessToken] refresh failed', {
        from,
        errcode: data.errcode || 'INVALID_RESPONSE',
        errmsg: data.errmsg || '',
      });
      throw new BusinessError(
        '获取微信接口凭证失败',
        503,
        'WECHAT_TOKEN_REFRESH_FAILED'
      );
    }
    const expiresIn = Number(data.expires_in);
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new BusinessError(
        '微信接口凭证响应无效',
        503,
        'WECHAT_TOKEN_INVALID_RESPONSE'
      );
    }

    const expiresTime = new Date(Date.now() + expiresIn * 1000);
    const [record] = await TokenStoreModel.findOrCreate({
      where: { from },
      defaults: {
        from,
        access_token: data.access_token,
        expires_time: expiresTime,
      },
    });
    await record.update({
      access_token: data.access_token,
      expires_time: expiresTime,
    });
    return data.access_token;
  }

  private isUsable(accessToken: string, expiresTime: Date | string) {
    if (!accessToken || !expiresTime) {
      return false;
    }
    const refreshAheadSeconds = Math.max(
      0,
      Number(this.config?.refreshAheadSeconds ?? 300)
    );
    return (
      new Date(expiresTime).getTime() - Date.now() >
      refreshAheadSeconds * 1000
    );
  }

  private getCredential(from: AppAccessTokenSource) {
    return from === 'miniprogram'
      ? this.miniProgramConfig
      : this.officeServerConfig;
  }

  private assertSource(from: string): asserts from is AppAccessTokenSource {
    if (from !== 'miniprogram' && from !== 'officeserver') {
      throw new BusinessError(
        'token 来源必须是 miniprogram 或 officeserver',
        400,
        'INVALID_TOKEN_SOURCE'
      );
    }
  }
}
