import { Get, Inject, Post, Provide, Put } from '@midwayjs/core';
import { Context } from 'egg';
import { Op } from 'sequelize';
import { BusinessError } from '../../core/errors';
import { BannerModel } from '../../model/BannerModel';
import { AdminApi } from '../api/Api';

type BannerSortField = 'iconIndex' | 'innerPageIndex' | 'bannerIndex';

const BANNER_SORT_INDEX_BY_TYPE: Array<{
  typeKeyword: string;
  field: BannerSortField;
}> = [
  { typeKeyword: 'innerpage', field: 'innerPageIndex' },
  { typeKeyword: 'banner', field: 'bannerIndex' },
  { typeKeyword: 'icon', field: 'iconIndex' },
];

export interface BannerSortItem {
  id: number;
  index: number;
}

export function getBannerSortField(type?: string) {
  const normalizedType = String(type || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return BANNER_SORT_INDEX_BY_TYPE.find(({ typeKeyword }) =>
    normalizedType.includes(typeKeyword)
  )?.field;
}

export function normalizeBannerSortItems(value: unknown): BannerSortItem[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new BusinessError(
      'sort 必须是非空数组',
      400,
      'BANNER_SORT_LIST_INVALID'
    );
  }

  const ids = new Set<number>();
  const indexes = new Set<number>();
  return value.map((item, position) => {
    if (
      !item ||
      typeof item !== 'object' ||
      !Number.isSafeInteger(item.id) ||
      item.id <= 0 ||
      !Number.isSafeInteger(item.index) ||
      item.index < 0
    ) {
      throw new BusinessError(
        `sort[${position}] 必须包含正整数 id 和非负整数 index`,
        400,
        'BANNER_SORT_ITEM_INVALID'
      );
    }
    if (ids.has(item.id)) {
      throw new BusinessError(
        `sort 中存在重复 id: ${item.id}`,
        400,
        'BANNER_SORT_DUPLICATE_ID'
      );
    }
    if (indexes.has(item.index)) {
      throw new BusinessError(
        `sort 中存在重复 index: ${item.index}`,
        400,
        'BANNER_SORT_DUPLICATE_INDEX'
      );
    }
    ids.add(item.id);
    indexes.add(item.index);
    return {
      id: item.id,
      index: item.index,
    };
  });
}

@AdminApi('/banner')
@Provide()
export class BannerController {
  @Inject()
  ctx!: Context;

  /**
   * 获取banner数据
   * @returns
   */
  @Get('/')
  async getBanner() {
    const lane = this.ctx.query.lane || 'whale';
    const status = this.ctx.query.status;
    const type = this.ctx.query.type;
    const { offset = '0', limit = '20' } = this.ctx.query;
    const whereOption = {
      lane,
    };
    if (status) {
      whereOption['status'] = status;
    }
    const option: any = {
      where: whereOption,
      limit: Number(limit),
      offset: Number(offset),
    };
    if (type) {
      option.where.type = {
        [Op.like]: `%${type}%`,
      };
      const sortField = getBannerSortField(type);
      if (sortField) {
        option.order = [[sortField, 'ASC'], ['id', 'ASC']];
      }
    }
    const count = await BannerModel.count({
      where: whereOption,
    });
    const result = await BannerModel.findAll({
      ...option,
      attributes: [
        'id',
        'lane',
        'status',
        'action',
        'name',
        'desc',
        'iconIndex',
        'innerPageIndex',
        'bannerIndex',
        'type',
        'banner_image',
        'createdAt',
        'updatedAt',
      ],
    });
    return {
      data: {
        count,
        list: result,
      },
    };
  }

  /**
   * 按栏目类型更新 banner 排序。
   * {
   *   "type": "icon | innerPage | banner",
   *   "sort": [{ "id": 1, "index": 0 }]
   * }
   */
  @Post('/sort')
  async sortBanner() {
    const body = this.ctx.request.body || {};
    const type = String(body.type || '').trim();
    const sortField = getBannerSortField(type);
    if (!sortField) {
      throw new BusinessError(
        'type 仅支持 icon、innerPage 或 banner',
        400,
        'BANNER_SORT_TYPE_INVALID'
      );
    }
    const sort = normalizeBannerSortItems(body.sort);
    const ids = sort.map(item => item.id);
    const transaction = await BannerModel.sequelize.transaction();

    try {
      const records = await BannerModel.findAll({
        attributes: ['id'],
        where: {
          id: {
            [Op.in]: ids,
          },
        },
        transaction,
        raw: true,
      });
      if (records.length !== ids.length) {
        const foundIds = new Set(records.map(record => Number(record.id)));
        const missingIds = ids.filter(id => !foundIds.has(id));
        throw new BusinessError(
          `banner 不存在: ${missingIds.join(', ')}`,
          404,
          'BANNER_SORT_NOT_FOUND'
        );
      }

      for (const item of sort) {
        await BannerModel.update(
          {
            [sortField]: item.index,
          },
          {
            where: {
              id: item.id,
            },
            transaction,
          }
        );
      }
      await transaction.commit();

      return {
        data: {
          type,
          field: sortField,
          count: sort.length,
          sort,
        },
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  /**
   * 更新banner
   * 状态变更 active/deactive
   * @returns
   */
  @Put('/')
  async updateBanner() {
    const {
      id,
      status,
      banner_image,
      action,
      name,
      desc,
      iconIndex,
      innerPageIndex,
      bannerIndex,
      type,
    } = this.ctx.request.body;
    const updateOption = {
      status,
      banner_image,
      action,
      name,
      desc,
      iconIndex,
      innerPageIndex,
      bannerIndex,
      type,
    };
    if (!id) {
      throw new Error('id_is_required');
    }
    Object.keys(updateOption).forEach(key => {
      if (updateOption[key] === undefined) {
        delete updateOption[key];
      }
    });
    await BannerModel.update(updateOption, {
      where: {
        id,
      },
    });
    return {
      data: 'done',
    };
  }

  /**
   * 增加banner位置
   */
  @Post('/')
  async addBanner() {
    const {
      banner_image,
      action,
      lane,
      name,
      desc,
      iconIndex,
      innerPageIndex,
      bannerIndex,
      type,
      status = 'active',
    } = this.ctx.request.body;
    if (!banner_image && !action) {
      throw new Error('banner_image_or_action_is_required');
    }
    await BannerModel.create({
      banner_image,
      action,
      lane: lane || 'whale',
      status,
      name,
      desc,
      iconIndex,
      innerPageIndex,
      bannerIndex,
      type,
    });
    return {
      data: 'done',
    };
  }
}
