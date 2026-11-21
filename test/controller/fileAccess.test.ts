import { FileController } from '../../src/controller/file';

describe('FileController file redirect', () => {
  it('streams a nested pub/openid/file from OSS', async () => {
    const controller = new FileController();
    controller.ctx = {
      set: jest.fn(),
    } as any;
    controller.ossService = {
      getFile: jest.fn().mockResolvedValue({
        content: Buffer.from('image-content'),
        res: {
          headers: {
            'content-type': 'image/jpeg',
          },
        },
      }),
    } as any;

    const stream = await controller.accessUserFile(
      'pub',
      'ogWqv7bk5oeWO7c0thPq5UofgB8E',
      '1794670219658_lsfwqc_after.jpg'
    );

    const chunks: Buffer[] = [];
    for await (const chunk of stream as any) {
      chunks.push(Buffer.from(chunk));
    }
    expect(Buffer.concat(chunks).toString()).toBe('image-content');
    expect(controller.ossService.getFile).toHaveBeenCalledWith(
      'pub/ogWqv7bk5oeWO7c0thPq5UofgB8E/1794670219658_lsfwqc_after.jpg',
      'buffer'
    );
    expect(controller.ctx.type).toBe('image/jpeg');
    expect(controller.ctx.set).toHaveBeenCalledWith(
      'Cache-Control',
      'public, max-age=3600'
    );
  });
});
