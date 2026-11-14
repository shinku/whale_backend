import axios from 'axios';
import { ImageService } from '../../src/service/ImageService';

describe('ImageService image-to-pdf errors', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reports which image could not be read from OSS', async () => {
    const service = new ImageService();
    service.ossService = {
      getFile: jest.fn().mockRejectedValue(
        Object.assign(new Error('NoSuchKey'), {
          code: 'NoSuchKey',
        })
      ),
    } as any;

    await expect(
      service.tiImageToPdf([
        'http://localhost:7001/api/file/get/pub/openid/missing.jpg',
      ])
    ).rejects.toMatchObject({
      status: 502,
      code: 'EXPEND_IMAGE_READ_FAILED',
      message: '读取第 1 张图片失败：NoSuchKey',
    });
  });

  it('returns the upstream reason when image-to-pdf request fails', async () => {
    const service = new ImageService();
    service.config = {
      'x-ti-app-id': 'app-id',
      'x-ti-secret-code': 'secret',
    };
    service.ossService = {
      getFile: jest.fn().mockResolvedValue({
        content: Buffer.from('image'),
      }),
    } as any;
    jest.spyOn(axios, 'post').mockRejectedValue({
      response: {
        data: {
          code: 40004,
          message: '图片内容无法识别',
        },
      },
      message: 'Request failed',
    });

    await expect(
      service.tiImageToPdf([
        'http://localhost:7001/api/file/get/pub/openid/broken.jpg',
      ])
    ).rejects.toMatchObject({
      status: 502,
      code: 'IMAGE_TO_PDF_REQUEST_FAILED',
      message: '图片转PDF服务请求失败：图片内容无法识别',
    });
  });
});
