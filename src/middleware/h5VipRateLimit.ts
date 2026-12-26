import { Middleware } from '@midwayjs/core';
import { Context, IMiddleware } from 'egg';
import { BusinessError } from '../core/errors';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

@Middleware()
export class H5VipRateLimitMiddleware implements IMiddleware {
  private readonly buckets = new Map<string, RateLimitBucket>();

  resolve() {
    return async (ctx: Context, next: () => Promise<any>) => {
      if (ctx.method !== 'POST') {
        return next();
      }

      const clientIp = ctx.get('x-client-ip') || ctx.ip;
      const clientSessionId = ctx.get('x-h5-session-id') || '';
      const now = Date.now();
      const key = `${clientIp}:${clientSessionId}`;
      const bucket = this.buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        this.buckets.set(key, {
          count: 1,
          resetAt: now + 60 * 1000,
        });
      } else if (bucket.count >= 10) {
        ctx.set(
          'Retry-After',
          String(Math.ceil((bucket.resetAt - now) / 1000))
        );
        throw new BusinessError(
          '操作过于频繁，请稍后再试',
          429,
          'RATE_LIMITED'
        );
      } else {
        bucket.count += 1;
      }

      if (this.buckets.size > 10000) {
        for (const [bucketKey, item] of this.buckets) {
          if (item.resetAt <= now) {
            this.buckets.delete(bucketKey);
          }
        }
      }
      return next();
    };
  }
}
