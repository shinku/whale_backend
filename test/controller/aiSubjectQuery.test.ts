import { Ai } from '../../src/controller/ai';
import { AiSubjectStoreModel } from '../../src/model/AiSubjectStoreModel';

function createController(query: Record<string, any> = {}) {
  const controller = new Ai();
  controller.ctx = { query } as any;
  return controller;
}

describe('Ai subject query by openid', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('loads all records when pagination is omitted', async () => {
    const records = [
      {
        id: 2,
        requestid: 'request-2',
        type: 'arithmetic',
        openid: 'openid-1',
        store_content: 'content-2',
      },
      {
        id: 1,
        requestid: 'request-1',
        type: null,
        openid: 'openid-1',
        store_content: 'content-1',
      },
    ];
    const findAll = jest
      .spyOn(AiSubjectStoreModel, 'findAll')
      .mockResolvedValue(records as any);
    const findAndCountAll = jest.spyOn(
      AiSubjectStoreModel,
      'findAndCountAll'
    );

    await expect(
      createController({ openid: 'openid-1' }).getSubjectsByOpenid()
    ).resolves.toEqual({
      data: {
        count: 2,
        list: records,
        page: null,
        limit: null,
        offset: 0,
        hasMore: false,
      },
    });
    expect(findAll).toHaveBeenCalledWith({
      attributes: [
        'id',
        'requestid',
        'type',
        'openid',
        'store_content',
        'createdAt',
        'updatedAt',
      ],
      where: { openid: 'openid-1' },
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
      raw: true,
    });
    expect(findAndCountAll).not.toHaveBeenCalled();
  });

  it('loads one page when page or limit is provided', async () => {
    const records = [
      {
        id: 12,
        requestid: 'request-12',
        type: 'idiom',
        openid: 'openid-1',
        store_content: 'content-12',
      },
    ];
    const findAndCountAll = jest
      .spyOn(AiSubjectStoreModel, 'findAndCountAll')
      .mockResolvedValue({ count: 21, rows: records } as any);

    await expect(
      createController({
        openid: 'openid-1',
        page: '2',
        limit: '10',
      }).getSubjectsByOpenid()
    ).resolves.toEqual({
      data: {
        count: 21,
        list: records,
        page: 2,
        limit: 10,
        offset: 10,
        hasMore: true,
      },
    });
    expect(findAndCountAll).toHaveBeenCalledWith({
      attributes: [
        'id',
        'requestid',
        'type',
        'openid',
        'store_content',
        'createdAt',
        'updatedAt',
      ],
      where: { openid: 'openid-1' },
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
      offset: 10,
      limit: 10,
      raw: true,
    });
  });

  it('uses the default page size when only page is provided', async () => {
    const findAndCountAll = jest
      .spyOn(AiSubjectStoreModel, 'findAndCountAll')
      .mockResolvedValue({ count: 0, rows: [] } as any);

    await expect(
      createController({
        openid: 'openid-1',
        page: '1',
      }).getSubjectsByOpenid()
    ).resolves.toMatchObject({
      data: {
        page: 1,
        limit: 20,
        offset: 0,
        hasMore: false,
      },
    });
    expect(findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        limit: 20,
        offset: 0,
      })
    );
  });

  it('requires a valid openid', async () => {
    await expect(
      createController({ openid: '   ' }).getSubjectsByOpenid()
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_OPENID',
    });
  });
});
