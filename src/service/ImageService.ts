import { Config, Inject, Provide } from '@midwayjs/core';
import axios from 'axios';
import { BusinessError } from '../core/errors';
import { base64ToBuffer } from '../controller/file';
import { OssService } from './OssService';

const TI_CODE_MAP = {
  '40101': 'x-ti-app-id 或 x-ti-secret-code 为空',
  '40102': 'x-ti-app-id 或 x-ti-secret-code 无效，验证失败',
  '40103': '客户端IP不在白名单',
  '40003': '余额不足，请充值后再使用',
  '40004': '参数错误，请查看技术文档，检查传参',
  '40007': '机器人不存在或未发布',
  '40008': '机器人未开通，请至市场开通后重试',
  '40301':
    "文件类型不支持，接口会返回实际检测到的文件类型，如'当前文件类型为.gif'",
  '40302': '上传文件大小不符，文件大小不超过 50M',
  '40303': '文件类型不支持',
  '40304': '图片尺寸不符，图像宽高须介于 20 和 10000（像素）之间',
  '40305': '识别文件未上传',
  '40400': '无效的请求链接，请检查链接是否正确',
  '30203': '基础服务故障，请稍后重试',
  '500': '服务器内部错误',
};
/**
 *
 * @param code
 * @returns
 */
export const getCodeMessage = (code: string) => {
  return TI_CODE_MAP[code as keyof typeof TI_CODE_MAP] || '';
};

export function getUpstreamErrorMessage(error: any) {
  const responseData = error?.response?.data;
  return (
    responseData?.message ||
    responseData?.msg ||
    (responseData?.code !== undefined ? `code=${responseData.code}` : '') ||
    error?.message ||
    String(error || '未知错误')
  );
}

export const IMAGE_HANDLE_APIS = {
  /**
   * 擦除
   */
  handwritten_erase: 'https://api.textin.com/ai/service/v1/handwritten_erase',
  /**
   * 文档图像切边增强矫正
   */
  crop_enhance_image: 'https://api.textin.com/ai/service/v1/crop_enhance_image',
  img_to_pdf: 'https://api.textin.com/ai/service/v1/file-convert/image-to-pdf',
  pdf_to_docx: 'https://api.textin.com/ai/service/v1/file-convert/pdf-to-word',
  img_to_word: 'https://api.textin.com/robot/v1.0/api/doc_restore',
};

export const TEXTIN_USER_APIS = {
  /**
   * 账户余额
   */
  balance: 'https://api.textin.com/user/finance/balance',
  /**
   * 套餐余量，需通过 api_path 指定要查询的产品
   */
  package: 'https://api.textin.com/user/finance/package',
};

/**
 * 各功能对应的套餐查询 api_path
 * GET https://api.textin.com/user/finance/package?api_path=xxx
 */
export const TEXTIN_PACKAGE_API_PATHS = {
  /**
   * 自动擦除手写文字
   */
  handwritten_erase: 'https://api.textin.com/ai/service/v1/handwritten_erase',
  /**
   * 图片转Word
   */
  doc_restore: 'https://api.textin.com/robot/v1.0/api/doc_restore',
};

export interface EraserHandWriteOptions {
  crop?: unknown;
  crop_position?: unknown;
  doc_direction?: unknown;
  mask_position?: unknown;
  dewarp?: unknown;
  binarization?: unknown;
  image_type?: unknown;
}

export interface CropEnhanceImageOptions {
  enhance_mode?: unknown;
  crop_image?: unknown;
  only_position?: unknown;
  dewarp_image?: unknown;
  deblur_image?: unknown;
  correct_direction?: unknown;
  round_image?: unknown;
  jpeg_quality?: unknown;
  size_and_positon?: unknown;
  size_and_position?: unknown;
}

function hasOptionValue(value: unknown) {
  return value !== undefined && value !== null && value !== '';
}

function normalizeEnumOption(
  value: unknown,
  field: string,
  allowed: number[],
  errorCode: string
) {
  if (!hasOptionValue(value)) {
    return undefined;
  }
  const text = String(value).trim();
  const number = Number(text);
  if (!/^-?\d+$/.test(text) || !allowed.includes(number)) {
    throw new BusinessError(
      `${field} 仅支持 ${allowed.join('、')}`,
      400,
      errorCode
    );
  }
  return number;
}

function normalizeCoordinateList(
  value: unknown,
  field: string,
  expectedLength: number,
  errorCode: string,
  description: string
) {
  if (!hasOptionValue(value)) {
    return undefined;
  }
  const values = (Array.isArray(value) ? value : String(value).split(',')).map(
    item => Number(item)
  );
  if (
    values.length !== expectedLength ||
    values.some(number => !Number.isFinite(number) || number < 0)
  ) {
    throw new BusinessError(`${field} ${description}`, 400, errorCode);
  }
  return values.join(',');
}

export function buildEraserHandWriteQuery(
  options: EraserHandWriteOptions = {}
) {
  const query = new URLSearchParams();
  const crop = normalizeEnumOption(
    options.crop,
    'crop',
    [0, 1],
    'INVALID_ERASER_PARAMETER'
  );
  const cropPosition = normalizeCoordinateList(
    options.crop_position,
    'crop_position',
    8,
    'INVALID_ERASER_PARAMETER',
    '必须是 8 个非负数字，格式为 x1,y1,x2,y2,x3,y3,x4,y4'
  );
  const docDirection =
    normalizeEnumOption(
      options.doc_direction,
      'doc_direction',
      [0, 1, 2, 3, 4],
      'INVALID_ERASER_PARAMETER'
    ) ?? 4;
  const maskPosition = normalizeCoordinateList(
    options.mask_position,
    'mask_position',
    8,
    'INVALID_ERASER_PARAMETER',
    '必须是 8 个非负数字，格式为 x1,y1,x2,y2,x3,y3,x4,y4'
  );
  const dewarp = normalizeEnumOption(
    options.dewarp,
    'dewarp',
    [0, 1],
    'INVALID_ERASER_PARAMETER'
  );
  const binarization = normalizeEnumOption(
    options.binarization,
    'binarization',
    [0, 1],
    'INVALID_ERASER_PARAMETER'
  );
  const imageType = normalizeEnumOption(
    options.image_type,
    'image_type',
    [0, 1],
    'INVALID_ERASER_PARAMETER'
  );

  if (cropPosition !== undefined && crop !== 1) {
    throw new BusinessError(
      'crop_position 仅在 crop=1 时可用',
      400,
      'INVALID_ERASER_PARAMETER'
    );
  }
  if (crop !== undefined) query.set('crop', String(crop));
  if (cropPosition !== undefined) {
    query.set('crop_position', cropPosition);
  }
  query.set('doc_direction', String(docDirection));
  if (maskPosition !== undefined) {
    query.set('mask_position', maskPosition);
  }
  if (dewarp !== undefined) query.set('dewarp', String(dewarp));
  if (binarization !== undefined) {
    query.set('binarization', String(binarization));
  }
  if (imageType !== undefined) query.set('image_type', String(imageType));
  return query.toString();
}

function normalizeJpegQuality(value: unknown) {
  if (!hasOptionValue(value)) {
    return undefined;
  }
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 100) {
    throw new BusinessError(
      'jpeg_quality 必须是 1 到 100 之间的整数',
      400,
      'INVALID_CROP_ENHANCE_PARAMETER'
    );
  }
  return number;
}

export function buildCropEnhanceImageQuery(
  options: CropEnhanceImageOptions = {}
) {
  const query = new URLSearchParams();
  const values: Array<[string, unknown, number[]]> = [
    ['enhance_mode', options.enhance_mode, [-1, 1, 2, 3, 4, 5, 6]],
    ['crop_image', options.crop_image, [0, 1]],
    ['only_position', options.only_position, [0, 1]],
    ['dewarp_image', options.dewarp_image, [0, 1]],
    ['deblur_image', options.deblur_image, [0, 1]],
    ['correct_direction', options.correct_direction, [0, 1]],
    ['round_image', options.round_image, [0, 1]],
  ];
  for (const [field, value, allowed] of values) {
    const normalized = normalizeEnumOption(
      value,
      field,
      allowed,
      'INVALID_CROP_ENHANCE_PARAMETER'
    );
    if (normalized !== undefined) {
      query.set(field, String(normalized));
    }
  }

  const jpegQuality = normalizeJpegQuality(options.jpeg_quality);
  if (jpegQuality !== undefined) {
    query.set('jpeg_quality', String(jpegQuality));
  }
  const sizeAndPosition = normalizeCoordinateList(
    options.size_and_positon ?? options.size_and_position,
    'size_and_positon',
    10,
    'INVALID_CROP_ENHANCE_PARAMETER',
    '必须是 10 个非负数字，格式为 width,height,x1,y1,x2,y2,x3,y3,x4,y4'
  );
  if (sizeAndPosition !== undefined) {
    query.set('size_and_positon', sizeAndPosition);
  }
  return query.toString();
}

export interface TIAccountBalance {
  /**
   * 账户总余额
   */
  balance?: number;
  /**
   * 可用 T 币余额
   */
  available_balance?: number;
}

export interface TIPackageItem {
  /**
   * 套餐 id
   */
  id?: number;
  /**
   * 该套餐覆盖的服务
   */
  service_list?: string[];
  /**
   * 套餐总次数
   */
  total_count?: number;
  /**
   * 剩余次数
   */
  remain_count?: number;
  /**
   * 已用次数
   */
  use_count?: number;
  /**
   * 套餐生效/失效时间
   */
  start_time?: string;
  end_time?: string;
}

export interface TIPackageSummary {
  /**
   * 套餐总次数，多个套餐时累加
   */
  total_count: number;
  /**
   * 剩余次数，多个套餐时累加
   */
  remain_count: number;
  /**
   * 已用次数，多个套餐时累加
   */
  use_count: number;
  /**
   * 最晚的失效时间
   */
  end_time?: string;
  /**
   * 原始套餐列表
   */
  list: TIPackageItem[];
}

@Provide()
export class ImageService {
  @Config('textin')
  config!: {
    'x-ti-app-id': string;
    'x-ti-secret-code': string;
  };

  decorHeader(header = {}) {
    return {
      ...header,
      'x-ti-app-id': this.config['x-ti-app-id'],
      'x-ti-secret-code': this.config['x-ti-secret-code'],
    };
  }
  /**
   * 擦除手写图像
   */
  async eraserHandWriteImage(
    data: Buffer,
    options: EraserHandWriteOptions = {}
  ) {
    const query = buildEraserHandWriteQuery(options);
    const result = await axios.post(
      `${IMAGE_HANDLE_APIS.handwritten_erase}?${query}`,
      data,
      {
        headers: this.decorHeader({
          'Content-Type': 'application/octet-stream',
        }),
        responseType: 'json',
      }
    );
    return result;
  }

  /**
   * 文档图像切边增强矫正
   */
  async cropEnhanceImage(
    data: Buffer | string,
    options: CropEnhanceImageOptions = {}
  ) {
    const query = buildCropEnhanceImageQuery(options);
    const url = query
      ? `${IMAGE_HANDLE_APIS.crop_enhance_image}?${query}`
      : IMAGE_HANDLE_APIS.crop_enhance_image;
    const isUrl = typeof data === 'string';
    return axios.post(url, data, {
      headers: this.decorHeader({
        'Content-Type': isUrl ? 'text/plain' : 'application/octet-stream',
      }),
      responseType: 'json',
    });
  }

  @Inject()
  ossService!: OssService;

  @Config('outputDir')
  outputDir!: string;

  async tiImageToPdf(files: string[]) {
    // 读取文件，并转换为base64
    const base64List = await Promise.all(
      files.map(async (file, index) => {
        let buffer: any;
        try {
          buffer = await this.ossService.getFile(file, 'buffer');
        } catch (error) {
          throw new BusinessError(
            `读取第 ${index + 1} 张图片失败：${getUpstreamErrorMessage(error)}`,
            502,
            'EXPEND_IMAGE_READ_FAILED'
          );
        }
        if (!buffer?.content) {
          throw new BusinessError(
            `读取第 ${index + 1} 张图片失败：OSS 返回内容为空`,
            502,
            'EXPEND_IMAGE_EMPTY'
          );
        }
        return buffer.content.toString('base64');
      })
    );
    return this.tiBase64ImageToPdf(base64List);
  }

  /**
   * 多张 base64 图片拼接成一个 pdf
   * @param base64List base64 图片列表，兼容带 data URL 前缀（如 data:image/png;base64,）的写法
   * @returns pdf 的 Buffer
   */
  async tiBase64ImageToPdf(base64List: string[]) {
    // 兼容前端直接传 canvas.toDataURL() 的结果，去掉 data:image/xxx;base64, 前缀
    const files = base64List.map(item =>
      item.replace(/^data:[\w.+-]+\/[\w.+-]+;base64,/, '')
    );
    let result;
    try {
      result = await axios.post(
        IMAGE_HANDLE_APIS.img_to_pdf,
        {
          files,
        },
        {
          headers: this.decorHeader({
            'Content-Type': 'application/json',
          }),
          responseType: 'json',
        }
      );
    } catch (error) {
      throw new BusinessError(
        `图片转PDF服务请求失败：${getUpstreamErrorMessage(error)}`,
        502,
        'IMAGE_TO_PDF_REQUEST_FAILED'
      );
    }
    if (result.data.code !== 200) {
      throw new BusinessError(
        `图片转PDF失败：${
          getCodeMessage(result.data.code) ||
          result.data.message ||
          `code=${result.data.code}`
        }`,
        502,
        'IMAGE_TO_PDF_FAILED'
      );
    }
    if (!result.data.result) {
      throw new BusinessError(
        '图片转PDF失败：上游未返回 PDF 内容',
        502,
        'IMAGE_TO_PDF_EMPTY'
      );
    }

    const stream = base64ToBuffer(result.data.result);
    return stream;
  }
  /**
   * 合合信息的pdf转doc接口
   * @param stream
   * @returns
   */
  async tiPdfToDocx(stream: Buffer | string) {
    if (!stream) {
      throw new Error('stream_is_required');
    }
    const result = await axios.post(IMAGE_HANDLE_APIS.pdf_to_docx, stream, {
      headers: this.decorHeader({
        'Content-Type':
          stream instanceof Buffer ? 'application/octet-stream' : 'text/plain',
      }),
      responseType: 'json',
    });
    if (result.data.code !== 200) {
      throw new Error(getCodeMessage(result.data.code) || 'PDF转Word失败');
    }
    return base64ToBuffer(result.data.result);
  }

  /**
   * base64 图片识别并转换成 word（docx）
   * 参考：https://www.textin.com/document/doc_restore
   * @param base64 图片 base64，支持带 data URL 前缀（如 data:image/png;base64,）
   * @returns docx 的 Buffer
   */
  async tiBase64ImageToWord(base64: string) {
    // base64 转二进制后按 application/octet-stream 传给合合信息
    const buffer = base64ToBuffer(base64);
    const result = await axios.post(IMAGE_HANDLE_APIS.img_to_word, buffer, {
      headers: this.decorHeader({
        'Content-Type': 'application/octet-stream',
      }),
      responseType: 'json',
    });
    if (result.data.code !== 200) {
      throw new Error(getCodeMessage(result.data.code) || '图片转Word失败');
    }
    const resultData = result.data.result;
    const docxBase64 =
      typeof resultData === 'string' ? resultData : resultData?.docx;
    if (!docxBase64) {
      throw new Error('图片转Word失败');
    }
    return base64ToBuffer(docxBase64);
  }

  /**
   * 查询当前 token 所属账户的余额
   * GET https://api.textin.com/user/finance/balance
   */
  async getAccountBalance(): Promise<TIAccountBalance> {
    const result = await axios.get(TEXTIN_USER_APIS.balance, {
      headers: this.decorHeader(),
      responseType: 'json',
    });
    const body = result.data || {};
    if (body.code !== undefined && body.code !== 200) {
      throw new Error(
        getCodeMessage(String(body.code)) || body.message || '查询余额失败'
      );
    }
    return body.data || {};
  }

  /**
   * 查询某个产品（api_path）的套餐余量
   * GET https://api.textin.com/user/finance/package?api_path=xxx
   */
  async getPackageQuota(apiPath: string): Promise<TIPackageItem[]> {
    const result = await axios.get(TEXTIN_USER_APIS.package, {
      params: { api_path: apiPath },
      headers: this.decorHeader(),
      responseType: 'json',
    });
    const body = result.data || {};
    if (body.code !== undefined && body.code !== 200) {
      throw new Error(
        getCodeMessage(String(body.code)) || body.message || '查询套餐余量失败'
      );
    }
    const list = (body.data || {}).list;
    return Array.isArray(list) ? list : [];
  }

  /**
   * 汇总某个产品的套餐余量，多个套餐时按次数累加
   */
  async getPackageSummary(apiPath: string): Promise<TIPackageSummary> {
    const list = await this.getPackageQuota(apiPath);
    const sum = (field: keyof TIPackageItem) =>
      list.reduce((total, item) => total + (Number(item[field]) || 0), 0);
    return {
      total_count: sum('total_count'),
      remain_count: sum('remain_count'),
      use_count: sum('use_count'),
      end_time: list
        .map(item => item.end_time)
        .filter(Boolean)
        .sort()
        .pop(),
      list,
    };
  }
}
