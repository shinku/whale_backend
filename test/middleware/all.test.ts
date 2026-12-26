import { BusinessError } from '../../src/core/errors';
import { AllMiddleware } from '../../src/middleware/all';
import { Readable } from 'stream';

describe('AllMiddleware error output', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('logs the error, request body and query as a JSON string', async () => {
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
    const middleware = new AllMiddleware();
    const handler = middleware.resolve();
    const ctx = {
      path: '/api/example',
      method: 'POST',
      request: {
        body: {
          productId: 'vip_1',
        },
      },
      query: {
        lane: 'whale',
      },
      set: jest.fn(),
      body: undefined,
      status: 200,
    } as any;

    await handler(ctx, async () => {
      throw new BusinessError('请求参数错误', 400, 'INVALID_REQUEST');
    });

    expect(errorLog).toHaveBeenCalledTimes(1);
    const output = errorLog.mock.calls[0][0];
    expect(typeof output).toBe('string');
    expect(JSON.parse(output)).toEqual({
      error: {
        name: 'BusinessError',
        message: '请求参数错误',
        status: 400,
        code: 'INVALID_REQUEST',
        stack: expect.any(String),
      },
      request: {
        productId: 'vip_1',
      },
      query: {
        lane: 'whale',
      },
    });
    expect(ctx.status).toBe(400);
    expect(ctx.body).toEqual({
      status: 400,
      message: '请求参数错误',
      code: 'INVALID_REQUEST',
    });
  });

  it('exposes safe BusinessError messages on 5xx responses', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const middleware = new AllMiddleware();
    const handler = middleware.resolve();
    const ctx = {
      path: '/api/file/expend_2_file',
      method: 'POST',
      request: { body: {} },
      query: {},
      set: jest.fn(),
      body: undefined,
      status: 200,
    } as any;

    await handler(ctx, async () => {
      throw new BusinessError(
        '读取第 1 张图片失败：NoSuchKey',
        502,
        'EXPEND_IMAGE_READ_FAILED'
      );
    });

    expect(ctx.status).toBe(502);
    expect(ctx.body).toEqual({
      status: 502,
      message: '读取第 1 张图片失败：NoSuchKey',
      code: 'EXPEND_IMAGE_READ_FAILED',
    });
  });

  it('omits base64 request content when logging errors', async () => {
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
    const middleware = new AllMiddleware();
    const handler = middleware.resolve();
    const ctx = {
      path: '/api/error_collect',
      method: 'POST',
      request: {
        body: {
          media_id: `data:image/png;base64,${'A'.repeat(256)}`,
          productId: 'vip_1',
        },
      },
      query: {},
      set: jest.fn(),
      body: undefined,
      status: 200,
    } as any;

    await handler(ctx, async () => {
      throw new BusinessError('请求参数错误', 400, 'INVALID_REQUEST');
    });

    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(JSON.parse(errorLog.mock.calls[0][0]).request).toEqual({
      media_id: '[base64 omitted]',
      productId: 'vip_1',
    });
  });

  it('passes through streaming responses without JSON wrapping', async () => {
    const middleware = new AllMiddleware();
    const handler = middleware.resolve();
    const stream = Readable.from(['event: delta\ndata: {}\n\n']);
    const ctx = {
      path: '/api/exam/help_check',
      method: 'POST',
      request: { body: {} },
      query: {},
      set: jest.fn(),
      body: undefined,
      status: 200,
    } as any;

    await handler(ctx, async () => stream);

    expect(ctx.body).toBe(stream);
  });
});
