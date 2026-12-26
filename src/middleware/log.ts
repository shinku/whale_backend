import { Middleware } from '@midwayjs/core';
import { IMiddleware } from 'egg';
import { Stream } from 'stream';
import { serializeLogValue } from './logSanitizer';

@Middleware()
export class LogMiddleware implements IMiddleware {
  resolve() {
    return async (ctx: any, next: () => Promise<any>) => {
      const start = Date.now();
      await next();
      const ms = Date.now() - start;
      const { method, url, body } = ctx.request;
      const { status } = ctx.response;
      const sensitiveRoute =
        url.startsWith('/api/pay/wechat') ||
        url.startsWith('/api/wx_message') ||
        url.startsWith('/api/h5-vip-pay') ||
        url.startsWith('/api/virtual-pay') ||
        url.startsWith('/api/vip/orders') ||
        url.startsWith('/api/auth/wechat-login');
      console.log(
        `${method} ${url} - ${status} - ${ms}ms - [request_body]:${
          sensitiveRoute ? '[redacted]' : serializeLogValue(body)
        } ${ctx.userId || ''} [body]: ${
          sensitiveRoute
            ? '[redacted]'
            : ctx.body instanceof Stream
            ? '[stream]'
            : serializeLogValue(ctx.body)
        }`
      );
    };
  }
}
