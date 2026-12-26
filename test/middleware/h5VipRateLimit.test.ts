import { H5VipRateLimitMiddleware } from '../../src/middleware/h5VipRateLimit';

function createContext(method: string) {
  return {
    method,
    ip: '127.0.0.1',
    get: (name: string) => {
      if (name === 'x-client-ip') return '203.0.113.8';
      if (name === 'x-h5-session-id') return 'session-1';
      return '';
    },
    set: jest.fn(),
  } as any;
}

describe('H5VipRateLimitMiddleware', () => {
  it('limits anonymous order creation to ten requests per minute', async () => {
    const middleware = new H5VipRateLimitMiddleware();
    const handler = middleware.resolve();
    const next = jest.fn().mockResolvedValue(undefined);

    for (let i = 0; i < 10; i += 1) {
      await handler(createContext('POST'), next);
    }
    await expect(
      handler(createContext('POST'), next)
    ).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
    expect(next).toHaveBeenCalledTimes(10);
  });

  it('does not block order status polling', async () => {
    const middleware = new H5VipRateLimitMiddleware();
    const handler = middleware.resolve();
    const next = jest.fn().mockResolvedValue(undefined);
    const ctx = createContext('GET');

    for (let i = 0; i < 20; i += 1) {
      await handler(ctx, next);
    }

    expect(next).toHaveBeenCalledTimes(20);
  });
});
