import { Config, Provide } from '@midwayjs/core';
import { randomUUID } from 'crypto';
import { BusinessError } from '../core/errors';
import { AdminLoginModel } from '../model/AdminLoginModel';

export type AdminLoginState =
  | 'pending'
  | 'ready'
  | 'expired'
  | 'not_found';

export interface AdminLoginStatus {
  state: AdminLoginState;
  scene: string;
  token?: string;
  openid?: string;
  expires_time?: Date;
}

@Provide()
export class AdminLoginService {
  @Config('adminLogin')
  config!: {
    pendingTtlSeconds?: number;
    sessionTtlSeconds?: number;
  };

  createScene() {
    return randomUUID().replace(/-/g, '');
  }

  normalizeScene(scene: unknown) {
    const normalized = String(scene || '').trim();
    if (!normalized || Buffer.byteLength(normalized, 'utf8') > 32) {
      throw new BusinessError(
        'scene 必须为 1-32 字节',
        400,
        'INVALID_LOGIN_SCENE'
      );
    }
    if (!/^[A-Za-z0-9_-]+$/.test(normalized)) {
      throw new BusinessError(
        'scene 仅支持字母、数字、下划线和短横线',
        400,
        'INVALID_LOGIN_SCENE'
      );
    }
    return normalized;
  }

  async prepareScene(scene: string) {
    const normalized = this.normalizeScene(scene);
    const now = new Date();
    const expiresTime = new Date(
      now.getTime() + this.getPendingTtlSeconds() * 1000
    );
    const [record, created] = await AdminLoginModel.findOrCreate({
      where: { scene: normalized },
      defaults: {
        scene: normalized,
        openid: null,
        token: null,
        expires_time: expiresTime,
      },
    });
    if (!created) {
      if (this.isReady(record, now)) {
        throw new BusinessError(
          '该登录 scene 已完成登录，请重新生成二维码',
          409,
          'LOGIN_SCENE_ALREADY_USED'
        );
      }
      await record.update({
        token: null,
        openid: null,
        expires_time: expiresTime,
      });
    }
    return {
      scene: normalized,
      expires_time: expiresTime,
    };
  }

  async completeLogin(sceneValue: unknown, openidValue: unknown) {
    const scene = this.normalizeScene(sceneValue);
    const openid = String(openidValue || '').trim();
    if (!openid || openid.length > 128) {
      throw new BusinessError('openid 无效', 400, 'INVALID_OPENID');
    }

    const transaction = await AdminLoginModel.sequelize.transaction();
    let committed = false;
    try {
      const record = await AdminLoginModel.findOne({
        where: { scene },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!record) {
        throw new BusinessError(
          '登录二维码无效或已过期',
          404,
          'LOGIN_SCENE_NOT_FOUND'
        );
      }

      const now = new Date();
      if (this.isReady(record, now)) {
        if (record.openid === openid) {
          await transaction.commit();
          committed = true;
          return {
            scene,
            openid,
            expires_time: record.expires_time as Date,
          };
        }
        throw new BusinessError(
          '该登录二维码已被其他用户使用',
          409,
          'LOGIN_SCENE_ALREADY_USED'
        );
      }
      const previousExpires = this.toDate(record.expires_time);
      if (previousExpires && previousExpires.getTime() <= now.getTime()) {
        throw new BusinessError(
          '登录二维码已过期，请重新生成',
          410,
          'LOGIN_SCENE_EXPIRED'
        );
      }

      const expiresTime = new Date(
        now.getTime() + this.getSessionTtlSeconds() * 1000
      );
      await record.update(
        {
          token: randomUUID(),
          openid,
          expires_time: expiresTime,
        },
        { transaction }
      );
      await transaction.commit();
      committed = true;
      return {
        scene,
        openid,
        expires_time: expiresTime,
      };
    } catch (error) {
      if (!committed) {
        await transaction.rollback();
      }
      throw error;
    }
  }

  async getStatus(sceneValue: unknown): Promise<AdminLoginStatus> {
    const scene = this.normalizeScene(sceneValue);
    const record = await AdminLoginModel.findOne({
      attributes: ['scene', 'token', 'openid', 'expires_time'],
      where: { scene },
      raw: true,
    });
    if (!record) {
      return { state: 'not_found', scene };
    }
    const expiresTime = this.toDate(record.expires_time);
    if (this.isReady(record, new Date())) {
      return {
        state: 'ready',
        scene,
        token: record.token as string,
        openid: record.openid as string,
        expires_time: expiresTime as Date,
      };
    }
    if (expiresTime && expiresTime.getTime() <= Date.now()) {
      return { state: 'expired', scene, expires_time: expiresTime };
    }
    return { state: 'pending', scene, expires_time: expiresTime || undefined };
  }

  async resolveToken(tokenValue: unknown) {
    const token = String(tokenValue || '').trim();
    if (!token || token.length > 64) {
      throw new BusinessError('登录凭证无效', 401, 'INVALID_LOGIN_TOKEN');
    }
    const record = await AdminLoginModel.findOne({
      attributes: ['openid', 'expires_time'],
      where: {
        token,
      },
      raw: true,
    });
    const expiresTime = this.toDate(record?.expires_time);
    if (
      !record?.openid ||
      !expiresTime ||
      expiresTime.getTime() <= Date.now()
    ) {
      throw new BusinessError(
        '登录已过期，请重新扫码',
        401,
        'LOGIN_TOKEN_EXPIRED'
      );
    }
    return {
      openid: record.openid,
      expires_time: expiresTime,
    };
  }

  private isReady(
    record: {
      token?: string | null;
      openid?: string | null;
      expires_time?: Date | string | null;
    },
    now: Date
  ) {
    const expiresTime = this.toDate(record.expires_time);
    return Boolean(
      record.token &&
        record.openid &&
        expiresTime &&
        expiresTime.getTime() > now.getTime()
    );
  }

  private toDate(value: Date | string | null | undefined) {
    if (!value) {
      return null;
    }
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private getPendingTtlSeconds() {
    return Math.max(
      30,
      Number(this.config?.pendingTtlSeconds || 5 * 60)
    );
  }

  private getSessionTtlSeconds() {
    return Math.max(
      60,
      Number(this.config?.sessionTtlSeconds || 24 * 60 * 60)
    );
  }
}
