import axios from 'axios';
import { WehchatApiService } from '../../src/service/WechatApiService';

function createService() {
  const service = new WehchatApiService();
  service.appAccessTokenService = {
    getAccessToken: jest.fn().mockResolvedValue('access-token'),
    invalidateAccessToken: jest.fn(),
  } as any;
  return service;
}

describe('WehchatApiService getwxacodeunlimit', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('posts scene and page and returns the image buffer', async () => {
    const image = Buffer.from('png-image');
    const post = jest.spyOn(axios, 'post').mockResolvedValue({
      data: image,
    } as any);

    await expect(
      createService().getUnlimitedMiniProgramCode(
        'scene-1',
        'page/validlogin'
      )
    ).resolves.toEqual(image);
    expect(post).toHaveBeenCalledWith(
      'https://api.weixin.qq.com/wxa/getwxacodeunlimit',
      {
        scene: 'scene-1',
        page: 'page/validlogin',
      },
      expect.objectContaining({
        params: { access_token: 'access-token' },
        responseType: 'arraybuffer',
      })
    );
  });

  it('surfaces a WeChat JSON error returned with HTTP 200', async () => {
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: Buffer.from(
        JSON.stringify({ errcode: 41030, errmsg: 'invalid page' })
      ),
    } as any);

    await expect(
      createService().getUnlimitedMiniProgramCode(
        'scene-1',
        'page/validlogin'
      )
    ).rejects.toMatchObject({
      status: 422,
      code: 'WECHAT_WXACODE_INVALID_PAGE',
      message: '小程序页面 page/validlogin 不存在或未发布',
    });
  });
});
