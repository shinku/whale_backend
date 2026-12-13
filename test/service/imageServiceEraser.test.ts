import axios from 'axios';
import {
  buildEraserHandWriteQuery,
  IMAGE_HANDLE_APIS,
  ImageService,
} from '../../src/service/ImageService';

describe('ImageService handwriting eraser parameters', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps doc_direction=4 as the default', () => {
    expect(buildEraserHandWriteQuery()).toBe('doc_direction=4');
  });

  it('passes every optional parameter to the upstream URL', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({
      data: {
        code: 0,
        result: {
          image: 'base64-image',
        },
      },
    });
    const service = new ImageService();
    service.config = {
      'x-ti-app-id': 'app-id',
      'x-ti-secret-code': 'secret-code',
    };
    const image = Buffer.from('image');

    await service.eraserHandWriteImage(image, {
      crop: 1,
      crop_position: '10,10,90,10,90,80,10,80',
      doc_direction: 0,
      mask_position: '20,20,80,20,80,70,20,70',
      dewarp: 0,
      binarization: 0,
      image_type: 0,
    });

    expect(post).toHaveBeenCalledWith(
      `${IMAGE_HANDLE_APIS.handwritten_erase}?crop=1&crop_position=10%2C10%2C90%2C10%2C90%2C80%2C10%2C80&doc_direction=0&mask_position=20%2C20%2C80%2C20%2C80%2C70%2C20%2C70&dewarp=0&binarization=0&image_type=0`,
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

  it('requires crop=1 when crop_position is present', () => {
    expect(() =>
      buildEraserHandWriteQuery({
        crop_position: '10,10,90,10,90,80,10,80',
      })
    ).toThrow('crop_position 仅在 crop=1 时可用');
  });
});
