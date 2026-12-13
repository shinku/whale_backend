import { existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { cpus } from 'os';
import { join } from 'path';
import { Worker } from 'worker_threads';
import { Config, Destroy, Provide } from '@midwayjs/core';
import { BusinessError } from '../core/errors';
import {
  ImageShapDetectionOptions,
  ImageShapOptions,
  ImageShapQuad,
  NormalizedImageShapOptions,
  normalizeImageShapOptions,
} from './ImageShapProcessor';
import type {
  ImageShapWorkerFailure,
  ImageShapWorkerOperation,
  ImageShapWorkerRequest,
  ImageShapWorkerSuccess,
} from './ImageShapWorker';

export type {
  ImageShapDetectionOptions,
  ImageShapOptions,
  ImageShapPoint,
  ImageShapQuad,
} from './ImageShapProcessor';
export { orderImageShapQuad } from './ImageShapProcessor';
export { normalizeImageShapDetectionOptions } from './ImageShapProcessor';

const MAX_WORKER_COUNT = 8;

interface ImageShapJob {
  id: number;
  operation: ImageShapWorkerOperation;
  input: Uint8Array;
  options?: NormalizedImageShapOptions;
  resolve: (result: ImageShapJobResult) => void;
  reject: (error: Error) => void;
}

interface ImageShapJobResult {
  output?: Buffer;
  points?: ImageShapQuad;
}

interface ImageShapWorkerSlot {
  worker: Worker;
  current?: ImageShapJob;
}

function parseWorkerCount(value: string | undefined) {
  if (!value) {
    return undefined;
  }
  const count = Number(value);
  return Number.isInteger(count) && count > 0 ? count : undefined;
}

/**
 * 默认最多使用 4 个 worker；可通过 IMAGE_SHAP_WORKERS 调整，上限为 8。
 */
export function getImageShapWorkerCount() {
  const configured = parseWorkerCount(process.env.IMAGE_SHAP_WORKERS);
  if (configured) {
    return Math.min(MAX_WORKER_COUNT, configured);
  }
  const cpuCount = cpus().length;
  return Math.max(1, Math.min(4, cpuCount - 1));
}

function resolveWorkerEntry() {
  const builtWorker = join(__dirname, 'ImageShapWorker.js');
  if (existsSync(builtWorker)) {
    return { filename: builtWorker, execArgv: [] as string[] };
  }
  const sourceWorker = join(__dirname, 'ImageShapWorker.ts');
  if (existsSync(sourceWorker)) {
    return {
      filename: sourceWorker,
      execArgv: ['-r', 'ts-node/register/transpile-only'],
    };
  }
  throw new BusinessError(
    '图片矫正 worker 入口不存在',
    500,
    'IMAGE_SHAP_WORKER_NOT_FOUND'
  );
}

function deserializeWorkerError(response: ImageShapWorkerFailure) {
  const error = response.error;
  if (error.name === 'BusinessError') {
    return new BusinessError(error.message, error.status ?? 500, error.code);
  }
  return new Error(error.message);
}

class ImageShapWorkerPool {
  private readonly workerCount = getImageShapWorkerCount();
  private readonly slots: ImageShapWorkerSlot[] = [];
  private readonly queue: ImageShapJob[] = [];
  private nextJobId = 1;
  private closed = false;

  run(
    operation: ImageShapWorkerOperation,
    input: Uint8Array,
    options?: NormalizedImageShapOptions
  ) {
    if (this.closed) {
      return Promise.reject(
        new BusinessError(
          '图片矫正服务已关闭',
          503,
          'IMAGE_SHAP_SERVICE_CLOSED'
        )
      );
    }
    return new Promise<ImageShapJobResult>((resolve, reject) => {
      this.queue.push({
        id: this.nextJobId,
        operation,
        input,
        options,
        resolve,
        reject,
      });
      this.nextJobId += 1;
      this.dispatch();
    });
  }

  async close() {
    this.closed = true;
    const error = new BusinessError(
      '图片矫正服务已关闭',
      503,
      'IMAGE_SHAP_SERVICE_CLOSED'
    );
    for (const job of this.queue.splice(0)) {
      job.reject(error);
    }
    const workers = this.slots.splice(0).map(slot => {
      slot.current?.reject(error);
      return slot.worker.terminate().catch(() => null);
    });
    await Promise.all(workers);
  }

  private ensureWorkers() {
    const entry = resolveWorkerEntry();
    while (!this.closed && this.slots.length < this.workerCount) {
      const worker = new Worker(entry.filename, {
        execArgv: entry.execArgv,
      });
      const slot: ImageShapWorkerSlot = { worker };
      worker.on('message', message =>
        this.handleMessage(
          slot,
          message as ImageShapWorkerSuccess | ImageShapWorkerFailure
        )
      );
      worker.on('error', error => this.handleExit(slot, error));
      worker.on('exit', code =>
        this.handleExit(slot, new Error(`ImageShapWorker 已退出，code=${code}`))
      );
      this.slots.push(slot);
    }
  }

  private dispatch() {
    this.ensureWorkers();
    while (this.queue.length > 0) {
      const slot = this.slots.find(item => !item.current);
      if (!slot) {
        return;
      }
      const job = this.queue.shift();
      slot.current = job;
      const request: ImageShapWorkerRequest = {
        id: job.id,
        operation: job.operation,
        input: job.input.buffer as ArrayBuffer,
        options: job.options,
      };
      slot.worker.postMessage(request, [request.input]);
    }
  }

  private handleMessage(
    slot: ImageShapWorkerSlot,
    message: ImageShapWorkerSuccess | ImageShapWorkerFailure
  ) {
    const job = slot.current;
    if (!job || job.id !== message.id) {
      return;
    }
    slot.current = undefined;
    if (message.ok) {
      job.resolve({
        output: message.output ? Buffer.from(message.output) : undefined,
        points: message.points,
      });
    } else {
      job.reject(deserializeWorkerError(message as ImageShapWorkerFailure));
    }
    this.dispatch();
  }

  private handleExit(slot: ImageShapWorkerSlot, error: Error) {
    if (!this.slots.includes(slot)) {
      return;
    }
    const index = this.slots.indexOf(slot);
    this.slots.splice(index, 1);
    slot.current?.reject(error);
    slot.current = undefined;
    if (!this.closed) {
      this.dispatch();
    }
  }
}

const imageShapWorkerPool = new ImageShapWorkerPool();

@Provide()
export class ImageShapService {
  @Config('outputDir')
  outputDir?: string;

  @Config('imageShap')
  imageShapConfig?: {
    detection?: ImageShapDetectionOptions;
  };

  /**
   * 自动定位文档边缘并透视矫正为正面矩形图片。
   */
  async correctPerspective(
    input: Buffer,
    options: ImageShapOptions = {}
  ): Promise<Buffer> {
    this.validateInput(input);
    const result = await imageShapWorkerPool.run(
      'correct',
      Uint8Array.from(input),
      normalizeImageShapOptions(this.withConfig(options))
    );
    if (!result.output) {
      throw new BusinessError(
        '图片矫正 worker 未返回结果',
        500,
        'IMAGE_SHAP_OUTPUT_EMPTY'
      );
    }
    await this.saveCorrectedImage(result.output, options.format);
    return null;
    //return result.output;
  }

  /**
   * 自动定位文档的四个角点。
   */
  async findDocumentCorners(input: Buffer): Promise<ImageShapQuad> {
    this.validateInput(input);
    const options = normalizeImageShapOptions(this.withConfig());
    const result = await imageShapWorkerPool.run(
      'findDocumentCorners',
      Uint8Array.from(input),
      options
    );
    if (!result.points) {
      throw new BusinessError(
        '图片检测 worker 未返回角点',
        500,
        'IMAGE_SHAP_POINTS_EMPTY'
      );
    }
    return result.points;
  }

  get workerCount() {
    return getImageShapWorkerCount();
  }

  @Destroy()
  async close() {
    await imageShapWorkerPool.close();
  }

  private validateInput(input: Buffer) {
    if (!Buffer.isBuffer(input) || input.length === 0) {
      throw new BusinessError(
        '图片内容不能为空',
        400,
        'IMAGE_SHAP_INPUT_REQUIRED'
      );
    }
  }

  private withConfig(options: ImageShapOptions = {}): ImageShapOptions {
    return {
      ...options,
      detection: {
        ...this.imageShapConfig?.detection,
        ...options.detection,
      },
    };
  }

  private async saveCorrectedImage(
    image: Buffer,
    format: ImageShapOptions['format'] = 'jpeg'
  ) {
    const tempDir = join(
      this.outputDir || join(process.cwd(), 'output'),
      'tmp'
    );
    await mkdir(tempDir, { recursive: true });
    const extension = format === 'png' ? 'png' : 'jpg';
    const filename = `${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 10)}.${extension}`;
    await writeFile(join(tempDir, filename), image);
  }
}
