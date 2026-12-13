import axios from 'axios';
import {
  buildCropEnhanceImageQuery,
  IMAGE_HANDLE_APIS,
  ImageService,
} from '../../src/service/ImageService';

describe('ImageService crop enhance parameters', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('builds every supported crop enhance option', () => {
    const query = buildCropEnhanceImageQuery({
      enhance_mode: 5,
      crop_image: 1,
      only_position: 0,
      dewarp_image: 1,
      deblur_image: 1,
      correct_direction: 1,
      round_image: 0,
      jpeg_quality: 90,
      size_and_position: [920, 1216, 10, 20, 800, 20, 800, 1100, 10, 1100],
    });

    expect(query).toBe(
      'enhance_mode=5&crop_image=1&only_position=0&dewarp_image=1&deblur_image=1&correct_direction=1&round_image=0&jpeg_quality=90&size_and_positon=920%2C1216%2C10%2C20%2C800%2C20%2C800%2C1100%2C10%2C1100'
    );
  });

  it('uploads binary image data with octet-stream', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({
      data: {
        code: 200,
        result: {
          image_list: [{ image: 'base64-image' }],
        },
      },
    });
    const service = new ImageService();
    service.config = {
      'x-ti-app-id': 'app-id',
      'x-ti-secret-code': 'secret-code',
    };
    const image = Buffer.from('image');

    await service.cropEnhanceImage(image, {
      correct_direction: 1,
      jpeg_quality: 90,
    });

    expect(post).toHaveBeenCalledWith(
      `${IMAGE_HANDLE_APIS.crop_enhance_image}?correct_direction=1&jpeg_quality=90`,
      image,
      {
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-ti-app-id': 'app-id',
          'x-ti-secret-code': 'secret-code',
        },
        responseType: 'json',
      }
    );
  });

  it('accepts an online image URL with text/plain', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({
      data: {
        code: 200,
        result: {
          image_list: [],
        },
      },
    });
    const service = new ImageService();
    service.config = {
      'x-ti-app-id': 'app-id',
      'x-ti-secret-code': 'secret-code',
    };

    await service.cropEnhanceImage('https://example.com/document.jpg');

    expect(post.mock.calls[0][2]?.headers).toMatchObject({
      'Content-Type': 'text/plain',
    });
  });

  it('rejects invalid enhance modes', () => {
    expect(() =>
      buildCropEnhanceImageQuery({
        enhance_mode: 7,
      })
    ).toThrow('enhance_mode 仅支持');
  });
});
