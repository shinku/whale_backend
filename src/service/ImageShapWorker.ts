import { parentPort } from 'worker_threads';
import {
  correctPerspectiveImage,
  findDocumentCornersImage,
  ImageShapOptions,
  ImageShapQuad,
} from './ImageShapProcessor';

export type ImageShapWorkerOperation = 'correct' | 'findDocumentCorners';

export interface ImageShapWorkerRequest {
  id: number;
  operation: ImageShapWorkerOperation;
  input: ArrayBuffer;
  options?: ImageShapOptions;
}

export interface ImageShapWorkerSuccess {
  id: number;
  ok: true;
  output?: ArrayBuffer;
  points?: ImageShapQuad;
}

export interface ImageShapWorkerFailure {
  id: number;
  ok: false;
  error: {
    name: string;
    message: string;
    status?: number;
    code?: string;
  };
}

if (parentPort) {
  parentPort.on('message', async (message: ImageShapWorkerRequest) => {
    try {
      const input = Buffer.from(message.input);
      if (message.operation === 'findDocumentCorners') {
        const points = await findDocumentCornersImage(
          input,
          message.options?.detection
        );
        const response: ImageShapWorkerSuccess = {
          id: message.id,
          ok: true,
          points,
        };
        parentPort.postMessage(response);
        return;
      }

      const output = await correctPerspectiveImage(input, message.options);
      const response: ImageShapWorkerSuccess = {
        id: message.id,
        ok: true,
        output: Uint8Array.from(output).buffer as ArrayBuffer,
      };
      parentPort.postMessage(response, [response.output as ArrayBuffer]);
    } catch (error) {
      const failure = error as Error & { status?: number; code?: string };
      const response: ImageShapWorkerFailure = {
        id: message.id,
        ok: false,
        error: {
          name: failure.name || 'Error',
          message: failure.message || String(error),
          status: failure.status,
          code: failure.code,
        },
      };
      parentPort.postMessage(response);
    }
  });
}
