import { FileController } from '../../src/controller/file';

describe('FileController file redirect', () => {
  it('redirects nested pub/openid/file paths to OSS', () => {
    const controller = new FileController();
    controller.ctx = {
      redirect: jest.fn(),
    } as any;

    controller.accessUserFile(
      'pub',
      'ogWqv7bk5oeWO7c0thPq5UofgB8E',
      '1794670219658_lsfwqc_after.jpg'
    );

    expect(controller.ctx.redirect).toHaveBeenCalledWith(
      'https://fms.whalepea.com/pub/ogWqv7bk5oeWO7c0thPq5UofgB8E/1794670219658_lsfwqc_after.jpg'
    );
  });
});
