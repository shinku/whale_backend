import { Inject, Provide } from '@midwayjs/core';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import { BusinessError } from '../core/errors';
import {
  ErrorExamCollectionModel,
  ErrorExamSchema,
} from '../model/ErrorExamCollectionModel';
import {
  ErrorCollectStructureItem,
  normalizeErrorCollectMediaId,
} from './ErrorCollectService';
import { OssService } from './OssService';
import { buildUserOssPath } from './utils/file';

const OSS_PUBLIC_DOMAIN = 'https://fms.whalepea.com';
const MAX_PAGES = 100;
const MAX_ERROR_EXAMS = 200;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

function invalidSchema(message = '错题集 pages 格式无效') {
  return new BusinessError(message, 400, 'INVALID_ERROR_EXAM_SCHEMA');
}

function parseSchemaValue(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    throw invalidSchema();
  }
}

export function normalizeErrorExamSchema(value: unknown): ErrorExamSchema {
  const schema = parseSchemaValue(value);
  if (!schema || typeof schema !== 'object') {
    throw invalidSchema();
  }
  const input = schema as Record<string, any>;
  if (Number(input.version) !== 1) {
    throw invalidSchema('错题集 version 必须为 1');
  }
  if (
    !Array.isArray(input.pages) ||
    input.pages.length === 0 ||
    input.pages.length > MAX_PAGES
  ) {
    throw invalidSchema(`错题集 pages 数量必须为 1-${MAX_PAGES}`);
  }

  const seen = new Set<string>();
  let errorExamCount = 0;
  const pages = input.pages.map(pageValue => {
    if (!pageValue || typeof pageValue !== 'object') {
      throw invalidSchema();
    }
    const rawExams = (pageValue as Record<string, any>).error_exams;
    if (rawExams !== undefined && !Array.isArray(rawExams)) {
      throw invalidSchema('error_exams 必须为数组');
    }
    const errorExams = (rawExams || []).map((value: unknown) => {
      const errorExam = typeof value === 'string' ? value.trim() : '';
      if (!errorExam || errorExam.length > 2048) {
        throw invalidSchema('error_exams 中的图片地址无效');
      }
      if (seen.has(errorExam)) {
        throw invalidSchema('同一张错题图片不能重复出现在多个页面');
      }
      seen.add(errorExam);
      errorExamCount += 1;
      return errorExam;
    });
    return { error_exams: errorExams };
  });

  if (errorExamCount > MAX_ERROR_EXAMS) {
    throw invalidSchema(`错题图片数量不能超过 ${MAX_ERROR_EXAMS}`);
  }
  return {
    version: 1,
    pages,
  };
}

export function cropErrorExamBuffer(
  image: Awaited<ReturnType<typeof loadImage>>,
  locationValue: unknown
) {
  if (!Array.isArray(locationValue) || locationValue.length < 6) {
    return null;
  }
  const points: Array<{ x: number; y: number }> = [];
  for (let index = 0; index < locationValue.length; index += 2) {
    const x = Number(locationValue[index]);
    const y = Number(locationValue[index + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return null;
    }
    points.push({
      x: Math.min(Math.max(x, 0), image.width),
      y: Math.min(Math.max(y, 0), image.height),
    });
  }
  if (points.length < 3) {
    return null;
  }

  const minX = Math.floor(Math.min(...points.map(point => point.x)));
  const minY = Math.floor(Math.min(...points.map(point => point.y)));
  const maxX = Math.ceil(Math.max(...points.map(point => point.x)));
  const maxY = Math.ceil(Math.max(...points.map(point => point.y)));
  const width = maxX - minX;
  const height = maxY - minY;
  if (width < 2 || height < 2) {
    return null;
  }

  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.save();
  context.beginPath();
  points.forEach((point, index) => {
    const x = point.x - minX;
    const y = point.y - minY;
    if (index === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  });
  context.closePath();
  context.clip();
  context.drawImage(image, -minX, -minY);
  context.restore();
  return canvas.toBuffer('image/jpeg', 90);
}

function normalizeRequestId(value: unknown) {
  const requestid = String(value || '').trim();
  if (!requestid || requestid.length > 64) {
    throw new BusinessError(
      '错题集 requestid 无效',
      400,
      'INVALID_ERROR_EXAM_REQUEST_ID'
    );
  }
  return requestid;
}

function normalizeOpenid(value: unknown) {
  const openid = String(value || '').trim();
  if (!openid || openid.length > 128) {
    throw new BusinessError('请先登录', 401, 'AUTH_REQUIRED');
  }
  return openid;
}

function normalizePositiveInteger(
  value: unknown,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER
) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    return fallback;
  }
  return Math.min(number, max);
}

function imageSet(schema: ErrorExamSchema) {
  const result = new Map<string, number>();
  for (const page of schema.pages) {
    for (const errorExam of page.error_exams) {
      result.set(errorExam, (result.get(errorExam) || 0) + 1);
    }
  }
  return result;
}

function sameImageSet(left: ErrorExamSchema, right: ErrorExamSchema) {
  const leftImages = imageSet(left);
  const rightImages = imageSet(right);
  if (leftImages.size !== rightImages.size) {
    return false;
  }
  for (const [image, count] of leftImages) {
    if (rightImages.get(image) !== count) {
      return false;
    }
  }
  return true;
}

@Provide()
export class ErrorExamCollectionService {
  @Inject()
  ossService!: OssService;

  async createFromDetection(
    openidValue: unknown,
    mediaId: string,
    structureResult: ErrorCollectStructureItem[]
  ) {
    const openid = normalizeOpenid(openidValue);
    const requestid = randomUUID();
    const normalizedMediaId = normalizeErrorCollectMediaId(mediaId);
    let image: Awaited<ReturnType<typeof loadImage>>;
    try {
      image = await loadImage(Buffer.from(normalizedMediaId, 'base64'));
    } catch {
      throw new BusinessError(
        '无法读取题目检测图片',
        400,
        'INVALID_ERROR_EXAM_IMAGE'
      );
    }

    const errorExams: string[] = [];
    const wrongQuestions = structureResult.filter(
      item => item.block_type === 'wrong_question'
    );
    for (let index = 0; index < wrongQuestions.length; index += 1) {
      const cropped = cropErrorExamBuffer(
        image,
        wrongQuestions[index].location
      );
      if (!cropped) {
        continue;
      }
      const fileName = `error_exam_${requestid}_${index + 1}.jpg`;
      const file = buildUserOssPath(openid, fileName);
      const uploaded = await this.ossService.uploadStream({
        stream: Readable.from(cropped),
        fileName: file,
        forbidOverride: 'true',
      });
      if (!uploaded) {
        throw new BusinessError(
          '错题图片上传失败',
          502,
          'ERROR_EXAM_IMAGE_UPLOAD_FAILED'
        );
      }
      errorExams.push(
        `${OSS_PUBLIC_DOMAIN}/${file.replace(/^\/+/, '')}`
      );
    }

    const schema: ErrorExamSchema = {
      version: 1,
      pages: [{ error_exams: errorExams }],
    };
    const record = await ErrorExamCollectionModel.create({
      requestid,
      openid,
      schema_content: schema,
    } as any);
    return {
      requestid: record.requestid,
      schema,
    };
  }

  async getByRequestId(openidValue: unknown, requestidValue: unknown) {
    const openid = normalizeOpenid(openidValue);
    const requestid = normalizeRequestId(requestidValue);
    const record = await ErrorExamCollectionModel.findOne({
      attributes: [
        'requestid',
        'schema_content',
        'created_at',
        'updated_at',
      ],
      where: { requestid, openid },
    });
    if (!record) {
      throw new BusinessError(
        '错题集不存在或无权访问',
        404,
        'ERROR_EXAM_COLLECTION_NOT_FOUND'
      );
    }
    return {
      requestid: record.requestid,
      schema: normalizeErrorExamSchema(record.schema_content),
      created_at: record.created_at,
      updated_at: record.updated_at,
    };
  }

  async listByOpenid(
    openidValue: unknown,
    pageValue?: unknown,
    limitValue?: unknown
  ) {
    const openid = normalizeOpenid(openidValue);
    const attributes = [
      'requestid',
      'schema_content',
      'created_at',
      'updated_at',
    ];
    const order: [['created_at', 'DESC'], ['id', 'DESC']] = [
      ['created_at', 'DESC'],
      ['id', 'DESC'],
    ];
    const mapRecord = (record: Record<string, any>) => ({
      requestid: record.requestid,
      schema: normalizeErrorExamSchema(record.schema_content),
      created_at: record.created_at,
      updated_at: record.updated_at,
    });
    const paginated = pageValue !== undefined || limitValue !== undefined;

    if (!paginated) {
      const rows = (await ErrorExamCollectionModel.findAll({
        attributes,
        where: { openid },
        order,
        raw: true,
      })) as unknown as Array<Record<string, any>>;
      return {
        openid,
        count: rows.length,
        list: rows.map(mapRecord),
        page: null,
        limit: null,
        offset: 0,
        hasMore: false,
      };
    }

    const page = normalizePositiveInteger(pageValue, 1);
    const limit = normalizePositiveInteger(
      limitValue,
      DEFAULT_PAGE_SIZE,
      MAX_PAGE_SIZE
    );
    const offset = (page - 1) * limit;
    const { count, rows } =
      await ErrorExamCollectionModel.findAndCountAll({
        attributes,
        where: { openid },
        order,
        offset,
        limit,
        raw: true,
      });
    const list = (rows as unknown as Array<Record<string, any>>).map(
      mapRecord
    );
    return {
      openid,
      count,
      list,
      page,
      limit,
      offset,
      hasMore: offset + list.length < count,
    };
  }

  async updatePages(
    openidValue: unknown,
    requestidValue: unknown,
    schemaValue: unknown
  ) {
    const openid = normalizeOpenid(openidValue);
    const requestid = normalizeRequestId(requestidValue);
    const record = await ErrorExamCollectionModel.findOne({
      where: { requestid, openid },
    });
    if (!record) {
      throw new BusinessError(
        '错题集不存在或无权更新',
        404,
        'ERROR_EXAM_COLLECTION_NOT_FOUND'
      );
    }
    const nextSchema = normalizeErrorExamSchema(schemaValue);
    const currentSchema = normalizeErrorExamSchema(record.schema_content);
    if (!sameImageSet(currentSchema, nextSchema)) {
      throw new BusinessError(
        '只能在已有页面之间移动错题图片',
        400,
        'ERROR_EXAM_IMAGES_CHANGED'
      );
    }
    record.schema_content = nextSchema;
    await record.save();
    return {
      requestid: record.requestid,
      schema: nextSchema,
    };
  }
}
