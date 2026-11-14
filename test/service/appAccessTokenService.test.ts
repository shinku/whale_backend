import axios from 'axios';
import { TokenStoreModel } from '../../src/model/TokenStoreModel';
import { AppAccessTokenService } from '../../src/service/AppAccessTokenService';

function createService() {
  const service = new AppAccessTokenService();
  service.miniProgramConfig = {
    appid: 'wx-app',
    appsecret: 'wx-secret',
  };
  service.officeServerConfig = {
    appid: 'wx-office',
    appsecret: 'office-secret',
  };
  service.config = {
    refreshAheadSeconds: 300,
  };
  return service;
}

describe('AppAccessTokenService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reuses an unexpired token from token_store', async () => {
    const getToken = jest.spyOn(axios, 'get');
    jest.spyOn(TokenStoreModel, 'findOne').mockResolvedValue({
      access_token: 'stored-token',
      expires_time: new Date(Date.now() + 60 * 60 * 1000),
    } as any);

    await expect(createService().getAccessToken()).resolves.toBe(
      'stored-token'
    );
    expect(getToken).not.toHaveBeenCalled();
  });

  it('refreshes and persists the mini program token when cache is expired', async () => {
    jest.spyOn(TokenStoreModel, 'findOne').mockResolvedValue(null);
    jest.spyOn(axios, 'get').mockResolvedValue({
      data: {
        access_token: 'fresh-token',
        expires_in: 7200,
      },
    } as any);
    const update = jest.fn().mockResolvedValue(undefined);
    const findOrCreate = jest
      .spyOn(TokenStoreModel, 'findOrCreate')
      .mockResolvedValue([{ update } as any, true]);

    await expect(createService().getAccessToken('miniprogram')).resolves.toBe(
      'fresh-token'
    );
    expect(axios.get).toHaveBeenCalledWith(
      'https://api.weixin.qq.com/cgi-bin/token',
      expect.objectContaining({
        params: {
          grant_type: 'client_credential',
          appid: 'wx-app',
          secret: 'wx-secret',
        },
      })
    );
    expect(findOrCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { from: 'miniprogram' },
      })
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        access_token: 'fresh-token',
        expires_time: expect.any(Date),
      })
    );
  });

  it('uses the office server credential for officeserver', async () => {
    jest.spyOn(TokenStoreModel, 'findOne').mockResolvedValue(null);
    jest.spyOn(axios, 'get').mockResolvedValue({
      data: {
        access_token: 'office-token',
        expires_in: 7200,
      },
    } as any);
    jest.spyOn(TokenStoreModel, 'findOrCreate').mockResolvedValue([
      {
        update: jest.fn().mockResolvedValue(undefined),
      } as any,
      true,
    ]);

    await expect(
      createService().getAccessToken('officeserver')
    ).resolves.toBe('office-token');
    expect(axios.get).toHaveBeenCalledWith(
      'https://api.weixin.qq.com/cgi-bin/token',
      expect.objectContaining({
        params: expect.objectContaining({
          appid: 'wx-office',
          secret: 'office-secret',
        }),
      })
    );
  });
});
