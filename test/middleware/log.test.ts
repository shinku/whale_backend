import { LogMiddleware } from '../../src/middleware/log';

describe('LogMiddleware base64 sanitization', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('omits base64 content from request and response logs', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const middleware = new LogMiddleware();
    const handler = middleware.resolve();
    const rawBase64 = Buffer.from('x'.repeat(200)).toString('base64');
    const ctx = {
      request: {
        method: 'POST',
        url: '/api/file/base64_to_image',
        body: {
          base64: `data:image/png;base64,${rawBase64}`,
          name: 'test-image',
        },
      },
      response: { status: 200 },
      body: {
        screenshot: rawBase64,
        html: `<img src="data:image/jpeg;base64,${rawBase64}">`,
        file: 'pub/openid/test.pdf',
      },
      userId: 'openid-1',
    } as any;

    await handler(ctx, async () => undefined);

    expect(log).toHaveBeenCalledTimes(1);
    const output = String(log.mock.calls[0][0]);
    expect(output).not.toContain(rawBase64);
    expect(output).toContain('[base64 omitted]');
    expect(output).toContain('"name":"test-image"');
    expect(output).toContain('"file":"pub/openid/test.pdf"');
  });
});
