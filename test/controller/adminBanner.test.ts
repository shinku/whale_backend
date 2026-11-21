import { BannerModel } from '../../src/model/BannerModel';
import {
  BannerController,
  getBannerSortField,
  normalizeBannerSortItems,
} from '../../src/controller/admin/banner';
import { Op } from 'sequelize';

describe('BannerController banner fields', () => {
  afterEach(() => {
    delete (BannerModel as any).sequelize;
    jest.restoreAllMocks();
  });

  it('maps banner types to their sort columns', () => {
    expect(getBannerSortField('icon')).toBe('iconIndex');
    expect(getBannerSortField('inner_page')).toBe('innerPageIndex');
    expect(getBannerSortField('BANNER')).toBe('bannerIndex');
    expect(getBannerSortField('normal')).toBeUndefined();
  });

  it('rejects duplicate sort indexes', () => {
    expect(() =>
      normalizeBannerSortItems([
        { id: 1, index: 0 },
        { id: 2, index: 0 },
      ])
    ).toThrow('sort 中存在重复 index: 0');
  });

  it('returns desc and all sort indexes in the banner list', async () => {
    jest.spyOn(BannerModel, 'count').mockResolvedValue(1);
    const findAll = jest.spyOn(BannerModel, 'findAll').mockResolvedValue([
      {
        id: 1,
        name: '暑期活动',
        desc: '完成每日学习任务可获得奖励',
        iconIndex: 3,
        innerPageIndex: 2,
        bannerIndex: 1,
      } as any,
    ]);
    const controller = new BannerController();
    controller.ctx = {
      query: {
        lane: 'whale',
        type: 'icon',
      },
    } as any;

    await expect(controller.getBanner()).resolves.toMatchObject({
      data: {
        count: 1,
        list: [
          {
            id: 1,
            name: '暑期活动',
            desc: '完成每日学习任务可获得奖励',
            iconIndex: 3,
            innerPageIndex: 2,
            bannerIndex: 1,
          },
        ],
      },
    });
    expect(findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          lane: 'whale',
          type: {
            [Op.like]: '%icon%',
          },
        },
        order: [['iconIndex', 'ASC'], ['id', 'ASC']],
        attributes: expect.arrayContaining([
          'desc',
          'iconIndex',
          'innerPageIndex',
          'bannerIndex',
        ]),
      })
    );
  });

  it('persists desc when adding a banner', async () => {
    const create = jest.spyOn(BannerModel, 'create').mockResolvedValue({
      id: 1,
    } as any);
    const controller = new BannerController();
    controller.ctx = {
      request: {
        body: {
          banner_image: 'https://example.com/banner.png',
          action: '/activity',
          name: '暑期活动',
          desc: '完成每日学习任务可获得奖励',
          iconIndex: 3,
          innerPageIndex: 2,
          bannerIndex: 1,
          type: 'normal',
        },
      },
    } as any;

    await expect(controller.addBanner()).resolves.toEqual({
      data: 'done',
    });
    expect(create).toHaveBeenCalledWith({
      banner_image: 'https://example.com/banner.png',
      action: '/activity',
      lane: 'whale',
      status: 'active',
      name: '暑期活动',
      desc: '完成每日学习任务可获得奖励',
      iconIndex: 3,
      innerPageIndex: 2,
      bannerIndex: 1,
      type: 'normal',
    });
  });

  it('allows desc and sort indexes to be updated independently', async () => {
    const update = jest.spyOn(BannerModel, 'update').mockResolvedValue([1]);
    const controller = new BannerController();
    controller.ctx = {
      request: {
        body: {
          id: 8,
          desc: '活动延期至月底',
          iconIndex: 5,
          innerPageIndex: 4,
          bannerIndex: 3,
        },
      },
    } as any;

    await expect(controller.updateBanner()).resolves.toEqual({
      data: 'done',
    });
    expect(update).toHaveBeenCalledWith(
      {
        desc: '活动延期至月底',
        iconIndex: 5,
        innerPageIndex: 4,
        bannerIndex: 3,
      },
      {
        where: {
          id: 8,
        },
      }
    );
  });

  it('updates the selected banner sort column in one transaction', async () => {
    const transaction = {
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
    };
    Object.defineProperty(BannerModel, 'sequelize', {
      value: {
        transaction: jest.fn().mockResolvedValue(transaction),
      },
      configurable: true,
    });
    jest
      .spyOn(BannerModel, 'findAll')
      .mockResolvedValue([{ id: 2 }, { id: 5 }] as any);
    const update = jest.spyOn(BannerModel, 'update').mockResolvedValue([1]);
    const controller = new BannerController();
    controller.ctx = {
      request: {
        body: {
          type: 'innerPage',
          sort: [
            { id: 5, index: 0 },
            { id: 2, index: 1 },
          ],
        },
      },
    } as any;

    await expect(controller.sortBanner()).resolves.toEqual({
      data: {
        type: 'innerPage',
        field: 'innerPageIndex',
        count: 2,
        sort: [
          { id: 5, index: 0 },
          { id: 2, index: 1 },
        ],
      },
    });
    expect(update).toHaveBeenNthCalledWith(
      1,
      {
        innerPageIndex: 0,
      },
      {
        where: {
          id: 5,
        },
        transaction,
      }
    );
    expect(update).toHaveBeenNthCalledWith(
      2,
      {
        innerPageIndex: 1,
      },
      {
        where: {
          id: 2,
        },
        transaction,
      }
    );
    expect(transaction.commit).toHaveBeenCalledTimes(1);
    expect(transaction.rollback).not.toHaveBeenCalled();
  });
});
