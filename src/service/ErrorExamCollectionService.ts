import { Inject, Provide } from '@midwayjs/core';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import { BusinessError } from '../core/errors';
import {
  ErrorCollectMergeSchema,
  ErrorExamCollectionModel,
  ErrorExamSchema,
} from '../model/ErrorExamCollectionModel';
import { ErrorCollectsModel } from '../model/ErrorCollectsModel';
import {
  ErrorCollectStructureItem,
  normalizeErrorCollectMediaId,
} from './ErrorCollectService';
import { OssService } from './OssService';
import { buildUserOssPath } from './utils/file';

const OSS_PUBLIC_DOMAIN = 'https://fms.whalepea.com';
const MAX_PAGES = 100;
const MAX_ERROR_EXAMS = 200;
const MAX_EXAM_METADATA_LENGTH = 128;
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

function normalizeErrorExamMetadata(
  value: unknown,
  field: 'exam_name' | 'exam_category'
): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new BusinessError(
      `${field} 必须是字符串`,
      400,
      'INVALID_ERROR_EXAM_COLLECTION_METADATA'
    );
  }
  const normalized = value.trim();
  if (normalized.length > MAX_EXAM_METADATA_LENGTH) {
    throw new BusinessError(
      `${field} 长度不能超过 ${MAX_EXAM_METADATA_LENGTH}`,
      400,
      'INVALID_ERROR_EXAM_COLLECTION_METADATA'
    );
  }
  return normalized || null;
}

export function normalizeErrorCollectMergeSchema(
  value: unknown
): ErrorCollectMergeSchema {
  const schema = parseSchemaValue(value);
  if (
    !Array.isArray(schema) ||
    schema.length === 0 ||
    schema.length > MAX_PAGES
  ) {
    throw new BusinessError(
      `schema_content 页数必须为 1-${MAX_PAGES}`,
      400,
      'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
    );
  }

  const seen = new Set<string>();
  let requestIdCount = 0;
  const normalized = schema.map(pageValue => {
    if (!Array.isArray(pageValue)) {
      throw new BusinessError(
        'schema_content 必须是 { requestid, height }[][]',
        400,
        'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
      );
    }
    return pageValue.map(itemValue => {
      if (
        !itemValue ||
        typeof itemValue !== 'object' ||
        Array.isArray(itemValue)
      ) {
        throw new BusinessError(
          'schema_content 中每个题目必须是 { requestid, height }',
          400,
          'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
        );
      }
      const item = itemValue as Record<string, unknown>;
      const requestid =
        typeof item.requestid === 'string' ? item.requestid.trim() : '';
      if (!requestid || requestid.length > 64) {
        throw new BusinessError(
          'schema_content 中包含无效的 requestid',
          400,
          'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
        );
      }
      if (seen.has(requestid)) {
        throw new BusinessError(
          '同一个 requestid 不能重复出现在 merge 数据中',
          400,
          'DUPLICATE_ERROR_COLLECT_REQUEST_ID'
        );
      }
      seen.add(requestid);
      requestIdCount += 1;
      const height = Number(item.height);
      if (
        typeof item.height !== 'number' ||
        !Number.isFinite(height) ||
        height <= 0 ||
        height > 100000
      ) {
        throw new BusinessError(
          'schema_content 中 height 必须是大于 0 的数字',
          400,
          'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
        );
      }
      return { requestid, height };
    });
  });

  if (requestIdCount === 0) {
    throw new BusinessError(
      'schema_content 至少需要包含一个 requestid',
      400,
      'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
    );
  }
  if (requestIdCount > MAX_ERROR_EXAMS) {
    throw new BusinessError(
      `requestid 数量不能超过 ${MAX_ERROR_EXAMS}`,
      400,
      'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
    );
  }
  return normalized;
}

export function normalizeLegacyErrorCollectMergeSchema(
  value: unknown
): string[][] {
  const schema = parseSchemaValue(value);
  if (
    !Array.isArray(schema) ||
    schema.length === 0 ||
    schema.length > MAX_PAGES
  ) {
    throw new BusinessError(
      `schema_content 页数必须为 1-${MAX_PAGES}`,
      400,
      'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
    );
  }

  const seen = new Set<string>();
  let requestIdCount = 0;
  const normalized = schema.map(pageValue => {
    if (!Array.isArray(pageValue)) {
      throw new BusinessError(
        'schema_content 页面格式无效',
        400,
        'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
      );
    }
    return pageValue.map(value => {
      const requestid = typeof value === 'string' ? value.trim() : '';
      if (!requestid || requestid.length > 64) {
        throw new BusinessError(
          'schema_content 中包含无效的 requestid',
          400,
          'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
        );
      }
      if (seen.has(requestid)) {
        throw new BusinessError(
          '同一个 requestid 不能重复出现在 merge 数据中',
          400,
          'DUPLICATE_ERROR_COLLECT_REQUEST_ID'
        );
      }
      seen.add(requestid);
      requestIdCount += 1;
      return requestid;
    });
  });

  if (requestIdCount === 0 || requestIdCount > MAX_ERROR_EXAMS) {
    throw new BusinessError(
      `requestid 数量必须为 1-${MAX_ERROR_EXAMS}`,
      400,
      'INVALID_ERROR_COLLECT_MERGE_SCHEMA'
    );
  }
  return normalized;
}

export function normalizeErrorCollectRequestIds(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_ERROR_EXAMS
  ) {
    throw new BusinessError(
      `requestids 必须是非空数组，且数量不能超过 ${MAX_ERROR_EXAMS}`,
      400,
      'INVALID_ERROR_COLLECT_REQUEST_IDS'
    );
  }

  const seen = new Set<string>();
  return value.map(requestIdValue => {
    const requestid =
      typeof requestIdValue === 'string' ? requestIdValue.trim() : '';
    if (!requestid || requestid.length > 64) {
      throw new BusinessError(
        'requestids 中包含无效的 requestid',
        400,
        'INVALID_ERROR_COLLECT_REQUEST_IDS'
      );
    }
    if (seen.has(requestid)) {
      throw new BusinessError(
        'requestids 不能包含重复值',
        400,
        'DUPLICATE_ERROR_COLLECT_REQUEST_ID'
      );
    }
    seen.add(requestid);
    return requestid;
  });
}

function normalizeErrorExamCollectionContent(value: unknown) {
  const schema = parseSchemaValue(value);
  if (!Array.isArray(schema)) {
    return normalizeErrorExamSchema(schema);
  }
  const hasObjectItems = schema.some(
    page =>
      Array.isArray(page) && page.some(item => item && typeof item === 'object')
  );
  return hasObjectItems
    ? normalizeErrorCollectMergeSchema(schema)
    : normalizeLegacyErrorCollectMergeSchema(schema);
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

interface ErrorExamImageBuffer {
  buffer: Buffer;
  extension: 'jpg' | 'png';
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

    const wrongQuestions = structureResult.filter(
      item => item.block_type === 'wrong_question'
    );
    const images: ErrorExamImageBuffer[] = [];
    for (let index = 0; index < wrongQuestions.length; index += 1) {
      const cropped = cropErrorExamBuffer(
        image,
        wrongQuestions[index].location
      );
      if (!cropped) {
        continue;
      }
      images.push({ buffer: cropped, extension: 'jpg' });
    }
    return this.storeCollection(openid, images);
  }

  async createFromBase64List(openidValue: unknown, values: unknown) {
    const openid = normalizeOpenid(openidValue);
    if (!Array.isArray(values) || values.length === 0) {
      throw new BusinessError(
        'base64_list 必须是非空数组',
        400,
        'INVALID_ERROR_EXAM_IMAGES'
      );
    }
    if (values.length > MAX_ERROR_EXAMS) {
      throw new BusinessError(
        `错题图片数量不能超过 ${MAX_ERROR_EXAMS}`,
        400,
        'INVALID_ERROR_EXAM_IMAGES'
      );
    }

    const images = values.map((value, index): ErrorExamImageBuffer => {
      try {
        const normalized = normalizeErrorCollectMediaId(value as string);
        const buffer = Buffer.from(normalized, 'base64');
        return {
          buffer,
          extension: buffer[0] === 0x89 ? 'png' : 'jpg',
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : '图片无效';
        throw new BusinessError(
          `第 ${index + 1} 张错题图片无效：${message}`,
          400,
          'INVALID_ERROR_EXAM_IMAGE'
        );
      }
    });
    const uploads = await Promise.all(
      images.map(async ({ buffer, extension }, index) => {
        const requestid = randomUUID();
        const fileName = `error_collect_${requestid}_${index + 1}.${extension}`;
        const file = buildUserOssPath(openid, fileName);
        const uploaded = await this.ossService.uploadStream({
          stream: Readable.from(buffer),
          fileName: file,
          forbidOverride: 'true',
        });
        if (!uploaded) {
          throw new BusinessError(
            `第 ${index + 1} 张错题图片上传失败`,
            502,
            'ERROR_COLLECT_IMAGE_UPLOAD_FAILED'
          );
        }
        return {
          requestid,
          openid,
          exams_pic: `${OSS_PUBLIC_DOMAIN}/${file.replace(/^\/+/, '')}`,
        };
      })
    );

    await ErrorCollectsModel.bulkCreate(uploads as any);
    return {
      openid,
      count: uploads.length,
      requestids: uploads.map(item => item.requestid),
      list: uploads.map(({ requestid, exams_pic }) => ({
        requestid,
        exams_pic,
      })),
    };
  }

  async merge(
    openidValue: unknown,
    schemaValue: unknown,
    requestidValue?: unknown,
    examNameValue?: unknown,
    examCategoryValue?: unknown
  ) {
    const openid = normalizeOpenid(openidValue);
    const schema_content = normalizeErrorCollectMergeSchema(schemaValue);
    const exam_name = normalizeErrorExamMetadata(examNameValue, 'exam_name');
    const exam_category = normalizeErrorExamMetadata(
      examCategoryValue,
      'exam_category'
    );
    const requestids = schema_content.reduce<string[]>(
      (all, page) => all.concat(page.map(item => item.requestid)),
      []
    );
    const images = (await ErrorCollectsModel.findAll({
      attributes: ['requestid', 'exams_pic'],
      where: {
        requestid: requestids,
        openid,
      },
      raw: true,
    })) as unknown as Array<{
      requestid: string;
      exams_pic: string;
    }>;
    if (images.length !== requestids.length) {
      throw new BusinessError(
        '存在不属于当前用户或不存在的图片 requestid',
        400,
        'INVALID_ERROR_COLLECT_REQUEST_ID'
      );
    }

    let record: ErrorExamCollectionModel;
    if (requestidValue !== undefined && requestidValue !== null) {
      const requestid = normalizeRequestId(requestidValue);
      const existing = await ErrorExamCollectionModel.findOne({
        where: { requestid, openid },
      });
      if (!existing) {
        throw new BusinessError(
          '错题集不存在或无权更新',
          404,
          'ERROR_EXAM_COLLECTION_NOT_FOUND'
        );
      }
      existing.schema_content = schema_content;
      if (exam_name !== undefined) {
        existing.exam_name = exam_name;
      }
      if (exam_category !== undefined) {
        existing.exam_category = exam_category;
      }
      await existing.save();
      record = existing;
    } else {
      record = await ErrorExamCollectionModel.create({
        requestid: randomUUID(),
        openid,
        exam_name: exam_name ?? null,
        exam_category: exam_category ?? null,
        schema_content,
      } as any);
    }
    const imageMap = new Map(
      images.map(image => [image.requestid, image.exams_pic])
    );
    return {
      requestid: record.requestid,
      exam_name: record.exam_name ?? exam_name ?? null,
      exam_category: record.exam_category ?? exam_category ?? null,
      schema_content,
      pages: schema_content.map(page =>
        page.map(item => ({
          requestid: item.requestid,
          height: item.height,
          exams_pic: imageMap.get(item.requestid),
        }))
      ),
    };
  }

  async getImagesByRequestIds(openidValue: unknown, requestIdsValue: unknown) {
    const openid = normalizeOpenid(openidValue);
    const requestids = normalizeErrorCollectRequestIds(requestIdsValue);
    const images = (await ErrorCollectsModel.findAll({
      attributes: ['requestid', 'exams_pic'],
      where: {
        requestid: requestids,
        openid,
      },
      raw: true,
    })) as unknown as Array<{
      requestid: string;
      exams_pic: string;
    }>;
    if (images.length !== requestids.length) {
      throw new BusinessError(
        '存在不属于当前用户或不存在的图片 requestid',
        400,
        'INVALID_ERROR_COLLECT_REQUEST_ID'
      );
    }

    const imageMap = new Map(
      images.map(image => [image.requestid, image.exams_pic])
    );
    return {
      openid,
      count: requestids.length,
      list: requestids.map(requestid => ({
        requestid,
        exams_pic: imageMap.get(requestid),
      })),
    };
  }

  async mergeRequestIds(openidValue: unknown, schemaValue: unknown) {
    return this.merge(openidValue, schemaValue);
  }

  private async storeCollection(
    openid: string,
    images: ErrorExamImageBuffer[]
  ) {
    const requestid = randomUUID();
    const errorExams: string[] = [];
    for (let index = 0; index < images.length; index += 1) {
      const { buffer, extension } = images[index];
      const fileName = `error_exam_${requestid}_${index + 1}.${extension}`;
      const file = buildUserOssPath(openid, fileName);
      const uploaded = await this.ossService.uploadStream({
        stream: Readable.from(buffer),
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
      errorExams.push(`${OSS_PUBLIC_DOMAIN}/${file.replace(/^\/+/, '')}`);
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
        'exam_name',
        'exam_category',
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
    const schema = normalizeErrorExamCollectionContent(record.schema_content);
    return {
      requestid: record.requestid,
      exam_name: record.exam_name ?? null,
      exam_category: record.exam_category ?? null,
      schema,
      schema_content: schema,
      created_at: record.created_at,
      updated_at: record.updated_at,
    };
  }

  async deleteByRequestId(openidValue: unknown, requestidValue: unknown) {
    const openid = normalizeOpenid(openidValue);
    const requestid = normalizeRequestId(requestidValue);
    const deleted = await ErrorExamCollectionModel.destroy({
      where: { requestid, openid },
    });
    if (deleted === 0) {
      throw new BusinessError(
        '错题集不存在或无权删除',
        404,
        'ERROR_EXAM_COLLECTION_NOT_FOUND'
      );
    }
    return {
      requestid,
      deleted: true,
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
      'exam_name',
      'exam_category',
      'schema_content',
      'created_at',
      'updated_at',
    ];
    const order: [['created_at', 'DESC'], ['id', 'DESC']] = [
      ['created_at', 'DESC'],
      ['id', 'DESC'],
    ];
    const mapRecord = (record: Record<string, any>) => {
      const schema = normalizeErrorExamCollectionContent(record.schema_content);
      return {
        requestid: record.requestid,
        exam_name: record.exam_name ?? null,
        exam_category: record.exam_category ?? null,
        schema,
        schema_content: schema,
        created_at: record.created_at,
        updated_at: record.updated_at,
      };
    };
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
    const { count, rows } = await ErrorExamCollectionModel.findAndCountAll({
      attributes,
      where: { openid },
      order,
      offset,
      limit,
      raw: true,
    });
    const list = (rows as unknown as Array<Record<string, any>>).map(mapRecord);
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
