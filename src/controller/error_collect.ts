import { Config, Get, Inject, Param, Post, Provide, Put } from '@midwayjs/core';
import { Context } from 'egg';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { BusinessError } from '../core/errors';
import { VipCheckMiddleware } from '../middleware/vipCheck';
import {
  ErrorCollectService,
  normalizeErrorCollectMediaId,
} from '../service/ErrorCollectService';
import { ErrorExamCollectionService } from '../service/ErrorExamCollectionService';
import { getCodeMessage, ImageService } from '../service/ImageService';
import Api from './api/Api';

function base64ToBuffer(base64String: string) {
  return Buffer.from(base64String.replace(/^data:[^,]*,/, ''), 'base64');
}

@Provide()
@Api('/error_collect')
export class ErrorCollectController {
  @Inject()
  ctx!: Context;

  @Inject()
  imageService!: ImageService;

  @Inject()
  errorCollectService!: ErrorCollectService;

  @Inject()
  errorExamCollectionService!: ErrorExamCollectionService;

  @Config('outputDir')
  outputDir!: string;

  /**
   * 图片矫正、擦除手写后调用天壤智能试卷题目检测。
   * {
   *  "media_id": "data:image/png;base64,..."
   * }
   */
  @Post('/', {
    middleware: [VipCheckMiddleware],
  })
  async errorCollect() {
    this.requireUserId();
    const body = this.ctx.request.body || {};
    const normalizedMediaId = normalizeErrorCollectMediaId(body.media_id);

    const source = Buffer.from(normalizedMediaId, 'base64');
    const enhanceResult = await this.imageService.cropEnhanceImage(source, {
      correct_direction: 1,
      jpeg_quality: 90,
    });
    const enhanceCode = Number(enhanceResult.data?.code);
    if (enhanceCode !== 200) {
      throw new BusinessError(
        getCodeMessage(String(enhanceCode)) ||
          enhanceResult.data?.message ||
          '文档切边矫正失败',
        502,
        'CROP_ENHANCE_IMAGE_FAILED'
      );
    }
    const enhanceData = enhanceResult.data?.result;
    const enhancedImage = enhanceData?.image_list?.[0];
    const correctedBase64 = enhancedImage?.image;
    if (typeof correctedBase64 !== 'string' || !correctedBase64) {
      throw new BusinessError(
        '文档切边矫正失败：未返回处理后的图片',
        502,
        'CROP_ENHANCE_IMAGE_EMPTY'
      );
    }

    const corrected = base64ToBuffer(correctedBase64);
    const correctedFile = await this.saveCorrectedErrorCollectImage(corrected);
    const correctedMediaId = corrected.toString('base64');
    const [eraserResult, collectResult] = await Promise.all([
      this.imageService.eraserHandWriteImage(corrected),
      this.errorCollectService.collect(correctedMediaId),
    ]);
    return {
      code: collectResult.code,
      message: collectResult.message,
      requestId: collectResult.requestId,
      data: {
        correction: {
          origin_width: enhanceData.origin_width,
          origin_height: enhanceData.origin_height,
          cropped_width: enhancedImage.cropped_width,
          cropped_height: enhancedImage.cropped_height,
          position: enhancedImage.position,
          angle: enhancedImage.angle,
          file: correctedFile,
        },
        eraser: eraserResult.data,
        detection: collectResult.data,
      },
    };
  }

  /**
   * 保存前端裁剪好的错题图片。
   * {
   *  "base64_list": ["data:image/jpeg;base64,..."]
   * }
   */
  @Post('/collect', {
    middleware: [VipCheckMiddleware],
  })
  async collectErrorExams() {
    const body = this.ctx.request.body || {};
    return {
      data: await this.errorExamCollectionService.createFromBase64List(
        this.requireUserId(),
        body.base64_list
      ),
    };
  }

  /**
   * 根据图片 requestid 获取当前用户已上传的图片地址。
   * {
   *  "requestids": ["requestid-1", "requestid-2"]
   * }
   */
  @Post('/images', {
    middleware: [VipCheckMiddleware],
  })
  async getErrorCollectImages() {
    const body = this.ctx.request.body || {};
    return {
      data: await this.errorExamCollectionService.getImagesByRequestIds(
        this.requireUserId(),
        body.requestids
      ),
    };
  }

  /**
   * 将图片 requestid 按页面分组，新建或更新错题集 schema_content。
   * {
   *  "requestid": "已存在的错题集 requestid，可选",
   *  "schema_content": [
   *    [{ "requestid": "requestid-1", "height": 100 }]
   *  ]
   * }
   */
  @Post('/merge', {
    middleware: [VipCheckMiddleware],
  })
  async mergeErrorExams() {
    const body = this.ctx.request.body || {};
    const requestid = Array.isArray(body) ? undefined : body.requestid;
    const schemaValue = Array.isArray(body)
      ? body
      : body.schema_content ?? body.schema ?? body.pages ?? body.requestids;
    return {
      data: await this.errorExamCollectionService.merge(
        this.requireUserId(),
        schemaValue,
        requestid
      ),
    };
  }

  @Get('/')
  async listErrorExamCollections() {
    const query = this.ctx.query || {};
    return {
      data: await this.errorExamCollectionService.listByOpenid(
        query.openid,
        query.page,
        query.limit
      ),
    };
  }

  @Get('/:requestid')
  async getErrorExamCollection(@Param('requestid') requestid: string) {
    return {
      data: await this.errorExamCollectionService.getByRequestId(
        this.requireUserId(),
        requestid
      ),
    };
  }

  @Put('/:requestid/pages')
  async updateErrorExamPages(@Param('requestid') requestid: string) {
    const body = this.ctx.request.body || {};
    return {
      data: await this.errorExamCollectionService.updatePages(
        this.requireUserId(),
        requestid,
        body.schema ?? body
      ),
    };
  }

  private requireUserId() {
    const userId =
      this.ctx.vipCheck?.openid || this.ctx.userId || this.ctx.get('x-user-id');
    if (!userId) {
      throw new Error('userId is required');
    }
    return userId;
  }

  private async saveCorrectedErrorCollectImage(image: Buffer) {
    const tempDir = join(
      this.outputDir || join(process.cwd(), 'output'),
      'temp'
    );
    await mkdir(tempDir, { recursive: true });
    const filename = `error_collect_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 10)}.jpg`;
    await writeFile(join(tempDir, filename), image);
    return `temp/${filename}`;
  }
}
