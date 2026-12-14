import { FileController } from '../../src/controller/file';

describe('FileController htmlToPdf', () => {
  it('passes custom paper dimensions to FileService', async () => {
    const controller = new FileController();
    const html = '<h1>标题</h1>';
    controller.ctx = {
      request: {
        body: {
          html,
          landscape: false,
          print_background: true,
          width: '120mm',
          height: '180mm',
        },
      },
      get: jest.fn((name: string) =>
        name === 'x-user-id' ? 'openid-1' : undefined
      ),
    } as any;
    controller.fileService = {
      htmlToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4')),
    } as any;
    controller.ossService = {
      uploadStream: jest.fn().mockResolvedValue({}),
    } as any;

    await expect(controller.htmlToPdf()).resolves.toMatch(
      /^pub\/openid-1\/.+\.pdf$/
    );
    expect(controller.fileService.htmlToPdf).toHaveBeenCalledWith(html, {
      landscape: false,
      printBackground: true,
      format: undefined,
      width: '120mm',
      height: '180mm',
    });
  });
});
