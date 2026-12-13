import { BusinessError } from '../core/errors';

type SharpFactory = (
  input?: Buffer | string,
  options?: Record<string, unknown>
) => any;
const sharp: SharpFactory = require('sharp');

export interface ImageShapPoint {
  x: number;
  y: number;
}

export type ImageShapQuad = [
  ImageShapPoint,
  ImageShapPoint,
  ImageShapPoint,
  ImageShapPoint
];

export interface ImageShapOptions {
  format?: 'jpeg' | 'png';
  quality?: number;
  detection?: ImageShapDetectionOptions;
}

export interface ImageShapDetectionOptions {
  maxDetectionEdge?: number;
  minDocumentAreaRatio?: number;
  gaussianBlurKernelSize?: number;
  cannyThreshold1?: number;
  cannyThreshold2?: number;
  approxEpsilonRatios?: number[];
  allowMinAreaRectFallback?: boolean;
  enableThresholdFallback?: boolean;
}

export interface NormalizedImageShapDetectionOptions {
  maxDetectionEdge: number;
  minDocumentAreaRatio: number;
  gaussianBlurKernelSize: number;
  cannyThreshold1: number;
  cannyThreshold2: number;
  approxEpsilonRatios: number[];
  allowMinAreaRectFallback: boolean;
  enableThresholdFallback: boolean;
}

export interface NormalizedImageShapOptions {
  format: 'jpeg' | 'png';
  quality: number;
  detection: NormalizedImageShapDetectionOptions;
}

const DEFAULT_DETECTION_OPTIONS: NormalizedImageShapDetectionOptions = {
  maxDetectionEdge: 1600,
  minDocumentAreaRatio: 0.05,
  gaussianBlurKernelSize: 5,
  cannyThreshold1: 50,
  cannyThreshold2: 150,
  approxEpsilonRatios: [0.02, 0.01, 0.03, 0.04],
  allowMinAreaRectFallback: false,
  enableThresholdFallback: true,
};

function invalidOptions(message: string): never {
  throw new BusinessError(message, 400, 'INVALID_IMAGE_SHAP_OPTIONS');
}

export function normalizeImageShapDetectionOptions(
  options: ImageShapDetectionOptions = {}
): NormalizedImageShapDetectionOptions {
  const maxDetectionEdge =
    options.maxDetectionEdge ?? DEFAULT_DETECTION_OPTIONS.maxDetectionEdge;
  if (!Number.isInteger(maxDetectionEdge) || maxDetectionEdge < 256) {
    invalidOptions('detection.maxDetectionEdge 必须是大于等于 256 的整数');
  }

  const minDocumentAreaRatio =
    options.minDocumentAreaRatio ??
    DEFAULT_DETECTION_OPTIONS.minDocumentAreaRatio;
  if (
    !Number.isFinite(minDocumentAreaRatio) ||
    minDocumentAreaRatio <= 0 ||
    minDocumentAreaRatio >= 1
  ) {
    invalidOptions('detection.minDocumentAreaRatio 必须在 0 到 1 之间');
  }

  const gaussianBlurKernelSize =
    options.gaussianBlurKernelSize ??
    DEFAULT_DETECTION_OPTIONS.gaussianBlurKernelSize;
  if (
    !Number.isInteger(gaussianBlurKernelSize) ||
    gaussianBlurKernelSize < 3 ||
    gaussianBlurKernelSize % 2 === 0
  ) {
    invalidOptions('detection.gaussianBlurKernelSize 必须是大于等于 3 的奇数');
  }

  const cannyThreshold1 =
    options.cannyThreshold1 ?? DEFAULT_DETECTION_OPTIONS.cannyThreshold1;
  const cannyThreshold2 =
    options.cannyThreshold2 ?? DEFAULT_DETECTION_OPTIONS.cannyThreshold2;
  if (
    !Number.isFinite(cannyThreshold1) ||
    !Number.isFinite(cannyThreshold2) ||
    cannyThreshold1 < 0 ||
    cannyThreshold2 > 255 ||
    cannyThreshold1 >= cannyThreshold2
  ) {
    invalidOptions(
      'detection.cannyThreshold1/2 必须满足 0 <= 低阈值 < 高阈值 <= 255'
    );
  }

  const approxEpsilonRatios =
    options.approxEpsilonRatios ??
    DEFAULT_DETECTION_OPTIONS.approxEpsilonRatios;
  if (
    !Array.isArray(approxEpsilonRatios) ||
    approxEpsilonRatios.length === 0 ||
    approxEpsilonRatios.some(
      ratio => !Number.isFinite(ratio) || ratio <= 0 || ratio >= 1
    )
  ) {
    invalidOptions(
      'detection.approxEpsilonRatios 必须是包含 0 到 1 之间数字的非空数组'
    );
  }

  return {
    maxDetectionEdge,
    minDocumentAreaRatio,
    gaussianBlurKernelSize,
    cannyThreshold1,
    cannyThreshold2,
    approxEpsilonRatios: [...approxEpsilonRatios],
    allowMinAreaRectFallback:
      options.allowMinAreaRectFallback ??
      DEFAULT_DETECTION_OPTIONS.allowMinAreaRectFallback,
    enableThresholdFallback:
      options.enableThresholdFallback ??
      DEFAULT_DETECTION_OPTIONS.enableThresholdFallback,
  };
}

export function normalizeImageShapOptions(
  options: ImageShapOptions = {}
): NormalizedImageShapOptions {
  const format = options.format ?? 'jpeg';
  if (format !== 'jpeg' && format !== 'png') {
    throw new BusinessError(
      'format 仅支持 jpeg、png',
      400,
      'INVALID_IMAGE_SHAP_OPTIONS'
    );
  }

  if (
    options.quality !== undefined &&
    (!Number.isFinite(options.quality) ||
      options.quality < 1 ||
      options.quality > 100)
  ) {
    throw new BusinessError(
      'quality 必须是 1 到 100 之间的数字',
      400,
      'INVALID_IMAGE_SHAP_OPTIONS'
    );
  }

  return {
    format,
    quality: Math.round(options.quality ?? 90),
    detection: normalizeImageShapDetectionOptions(options.detection),
  };
}

function distance(left: ImageShapPoint, right: ImageShapPoint) {
  return Math.hypot(right.x - left.x, right.y - left.y);
}

function polygonArea(points: ImageShapPoint[]) {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    area += current.x * next.y - next.x * current.y;
  }
  return Math.abs(area) / 2;
}

function crossProduct(
  previous: ImageShapPoint,
  current: ImageShapPoint,
  next: ImageShapPoint
) {
  return (
    (current.x - previous.x) * (next.y - current.y) -
    (current.y - previous.y) * (next.x - current.x)
  );
}

function normalizePointInput(value: number[] | ImageShapPoint[]) {
  if (!Array.isArray(value)) {
    throw new BusinessError(
      'points 必须是四边形坐标',
      400,
      'INVALID_IMAGE_SHAP_POINTS'
    );
  }
  if (value.length === 8 && value.every(item => typeof item === 'number')) {
    const numbers = value as number[];
    return Array.from({ length: 4 }, (_, index) => ({
      x: numbers[index * 2],
      y: numbers[index * 2 + 1],
    }));
  }
  if (
    value.length === 4 &&
    value.every(
      item =>
        item &&
        typeof item === 'object' &&
        typeof (item as ImageShapPoint).x === 'number' &&
        typeof (item as ImageShapPoint).y === 'number'
    )
  ) {
    return (value as ImageShapPoint[]).map(item => ({
      x: item.x,
      y: item.y,
    }));
  }
  throw new BusinessError(
    'points 必须是 8 个数字或 4 个 { x, y } 点',
    400,
    'INVALID_IMAGE_SHAP_POINTS'
  );
}

export function orderImageShapQuad(
  value: number[] | ImageShapPoint[]
): ImageShapQuad {
  const points = normalizePointInput(value);
  if (
    points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))
  ) {
    throw new BusinessError(
      'points 坐标必须是有限数字',
      400,
      'INVALID_IMAGE_SHAP_POINTS'
    );
  }

  const sortedBySum = [...points].sort(
    (left, right) => left.x + left.y - (right.x + right.y)
  );
  const topLeft = sortedBySum[0];
  const bottomRight = sortedBySum[sortedBySum.length - 1];
  const remaining = points.filter(
    point => point !== topLeft && point !== bottomRight
  );
  remaining.sort((left, right) => right.x - right.y - (left.x - left.y));
  const topRight = remaining[0];
  const bottomLeft = remaining[1];

  const quad = [topLeft, topRight, bottomRight, bottomLeft] as [
    ImageShapPoint,
    ImageShapPoint,
    ImageShapPoint,
    ImageShapPoint
  ];
  const uniqueKeys = new Set(
    quad.map(point => `${point.x.toFixed(3)},${point.y.toFixed(3)}`)
  );
  const crosses = quad.map((point, index) =>
    crossProduct(
      point,
      quad[(index + 1) % quad.length],
      quad[(index + 2) % quad.length]
    )
  );
  const isConvex =
    crosses.every(value => value > 0) || crosses.every(value => value < 0);
  if (uniqueKeys.size !== 4 || polygonArea(quad) < 1 || !isConvex) {
    throw new BusinessError(
      'points 必须组成有效凸四边形',
      400,
      'INVALID_IMAGE_SHAP_POINTS'
    );
  }
  return quad;
}

let openCvPromise: Promise<any> | undefined;

async function getOpenCv() {
  if (!openCvPromise) {
    openCvPromise = (async () => {
      const module = require('@techstark/opencv-js');
      if (module instanceof Promise) {
        return module;
      }
      if (module.Mat) {
        return module;
      }
      await new Promise(resolve => {
        module.onRuntimeInitialized = resolve;
      });
      return module;
    })();
  }
  return openCvPromise;
}

interface DecodedImage {
  rgba: Buffer;
  width: number;
  height: number;
}

interface DocumentCandidate {
  points: ImageShapQuad;
  area: number;
}

async function decodeImage(input: Buffer): Promise<DecodedImage> {
  if (!Buffer.isBuffer(input) || input.length === 0) {
    throw new BusinessError(
      '图片内容不能为空',
      400,
      'IMAGE_SHAP_INPUT_REQUIRED'
    );
  }

  try {
    const decoded = await sharp(input)
      .rotate()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      rgba: decoded.data,
      width: decoded.info.width,
      height: decoded.info.height,
    };
  } catch {
    throw new BusinessError('无法解析图片', 400, 'INVALID_IMAGE_SHAP_INPUT');
  }
}

function readApproxPoints(approx: any) {
  return Array.from({ length: approx.rows }, (_, index) => ({
    x: approx.data32S[index * 2],
    y: approx.data32S[index * 2 + 1],
  }));
}

function tryOrderQuad(points: ImageShapPoint[]) {
  if (points.length !== 4) {
    return undefined;
  }
  try {
    return orderImageShapQuad(points);
  } catch {
    return undefined;
  }
}

function scanDocumentContours(
  cv: any,
  binary: any,
  minimumArea: number,
  detection: NormalizedImageShapDetectionOptions
) {
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  let exact: DocumentCandidate | undefined;
  let fallback: DocumentCandidate | undefined;

  try {
    cv.findContours(
      binary,
      contours,
      hierarchy,
      cv.RETR_LIST,
      cv.CHAIN_APPROX_SIMPLE
    );
    for (let index = 0; index < contours.size(); index += 1) {
      const contour = contours.get(index);
      try {
        const area = cv.contourArea(contour);
        if (area < minimumArea) {
          continue;
        }
        const perimeter = cv.arcLength(contour, true);
        for (const ratio of detection.approxEpsilonRatios) {
          const approx = new cv.Mat();
          try {
            cv.approxPolyDP(contour, approx, ratio * perimeter, true);
            const points = tryOrderQuad(readApproxPoints(approx));
            if (points && (!exact || area > exact.area)) {
              exact = { points, area };
            }
          } finally {
            approx.delete();
          }
        }

        if (
          detection.allowMinAreaRectFallback &&
          (!fallback || area > fallback.area)
        ) {
          const rotatedRect = cv.minAreaRect(contour);
          const points = tryOrderQuad(cv.boxPoints(rotatedRect));
          if (points) {
            fallback = { points, area };
          }
        }
      } finally {
        contour.delete();
      }
    }
  } finally {
    contours.delete();
    hierarchy.delete();
  }
  return { exact, fallback };
}

function scaleDetectedQuad(
  quad: ImageShapQuad,
  scaleX: number,
  scaleY: number,
  width: number,
  height: number
) {
  return orderImageShapQuad(
    quad.map(point => ({
      x: Math.min(width - 1, Math.max(0, point.x * scaleX)),
      y: Math.min(height - 1, Math.max(0, point.y * scaleY)),
    }))
  );
}

function detectDocumentCorners(
  cv: any,
  source: any,
  sourceWidth: number,
  sourceHeight: number,
  detectionOptions: NormalizedImageShapDetectionOptions
): ImageShapQuad {
  const scale = Math.min(
    1,
    detectionOptions.maxDetectionEdge / Math.max(sourceWidth, sourceHeight)
  );
  const detectionWidth = Math.max(1, Math.round(sourceWidth * scale));
  const detectionHeight = Math.max(1, Math.round(sourceHeight * scale));
  let detection = source;
  let ownsDetection = false;
  if (detectionWidth !== sourceWidth || detectionHeight !== sourceHeight) {
    detection = new cv.Mat();
    cv.resize(
      source,
      detection,
      new cv.Size(detectionWidth, detectionHeight),
      0,
      0,
      cv.INTER_AREA
    );
    ownsDetection = true;
  }

  const gray = new cv.Mat();
  const blurred = new cv.Mat();
  const edges = new cv.Mat();
  let thresholded: any;
  let inverted: any;
  try {
    cv.cvtColor(detection, gray, cv.COLOR_RGBA2GRAY);
    const kernelSize = detectionOptions.gaussianBlurKernelSize;
    cv.GaussianBlur(gray, blurred, new cv.Size(kernelSize, kernelSize), 0);
    cv.Canny(
      blurred,
      edges,
      detectionOptions.cannyThreshold1,
      detectionOptions.cannyThreshold2
    );
    const minimumArea =
      detectionWidth * detectionHeight * detectionOptions.minDocumentAreaRatio;

    const edgeResult = scanDocumentContours(
      cv,
      edges,
      minimumArea,
      detectionOptions
    );
    let exact = edgeResult.exact;
    let fallback = edgeResult.fallback;

    if (!exact && detectionOptions.enableThresholdFallback) {
      thresholded = new cv.Mat();
      inverted = new cv.Mat();
      cv.threshold(
        blurred,
        thresholded,
        0,
        255,
        cv.THRESH_BINARY + cv.THRESH_OTSU
      );
      cv.bitwise_not(thresholded, inverted);
      for (const binary of [thresholded, inverted]) {
        const result = scanDocumentContours(
          cv,
          binary,
          minimumArea,
          detectionOptions
        );
        if (result.exact && (!exact || result.exact.area > exact.area)) {
          exact = result.exact;
        }
        if (
          result.fallback &&
          (!fallback || result.fallback.area > fallback.area)
        ) {
          fallback = result.fallback;
        }
      }
    }

    const detected = exact || fallback;
    if (!detected) {
      throw new BusinessError(
        '未识别到文档边缘，请重新拍摄并确保文档完整入镜',
        422,
        'IMAGE_SHAP_DOCUMENT_NOT_FOUND'
      );
    }
    return scaleDetectedQuad(
      detected.points,
      sourceWidth / detectionWidth,
      sourceHeight / detectionHeight,
      sourceWidth,
      sourceHeight
    );
  } finally {
    gray.delete();
    blurred.delete();
    edges.delete();
    thresholded?.delete();
    inverted?.delete();
    if (ownsDetection) {
      detection.delete();
    }
  }
}

export async function findDocumentCornersImage(
  input: Buffer,
  detectionOptions: ImageShapDetectionOptions = {}
): Promise<ImageShapQuad> {
  const detection = normalizeImageShapDetectionOptions(detectionOptions);
  const decoded = await decodeImage(input);
  const cv = await getOpenCv();
  const source = new cv.Mat(decoded.height, decoded.width, cv.CV_8UC4);
  try {
    source.data.set(decoded.rgba);
    return detectDocumentCorners(
      cv,
      source,
      decoded.width,
      decoded.height,
      detection
    );
  } finally {
    source.delete();
  }
}

export async function correctPerspectiveImage(
  input: Buffer,
  options: ImageShapOptions = {}
): Promise<Buffer> {
  const normalizedOptions = normalizeImageShapOptions(options);
  const decoded = await decodeImage(input);
  const cv = await getOpenCv();
  let source: any;
  let destination: any;
  let sourcePoints: any;
  let destinationPoints: any;
  let transform: any;

  try {
    source = new cv.Mat(decoded.height, decoded.width, cv.CV_8UC4);
    source.data.set(decoded.rgba);
    const [topLeft, topRight, bottomRight, bottomLeft] = detectDocumentCorners(
      cv,
      source,
      decoded.width,
      decoded.height,
      normalizedOptions.detection
    );
    const quad = [topLeft, topRight, bottomRight, bottomLeft];

    const targetWidth = Math.max(
      1,
      Math.round(
        Math.max(distance(topLeft, topRight), distance(bottomLeft, bottomRight))
      )
    );
    const targetHeight = Math.max(
      1,
      Math.round(
        Math.max(distance(topLeft, bottomLeft), distance(topRight, bottomRight))
      )
    );
    destination = new cv.Mat();
    sourcePoints = cv.matFromArray(
      4,
      1,
      cv.CV_32FC2,
      quad.reduce<number[]>((coordinates, point) => {
        coordinates.push(point.x, point.y);
        return coordinates;
      }, [])
    );
    destinationPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0,
      0,
      targetWidth - 1,
      0,
      targetWidth - 1,
      targetHeight - 1,
      0,
      targetHeight - 1,
    ]);
    transform = cv.getPerspectiveTransform(sourcePoints, destinationPoints);
    cv.warpPerspective(
      source,
      destination,
      transform,
      new cv.Size(targetWidth, targetHeight),
      cv.INTER_LINEAR,
      cv.BORDER_REPLICATE
    );

    const output = sharp(Buffer.from(destination.data), {
      raw: {
        width: targetWidth,
        height: targetHeight,
        channels: 4,
      },
    });
    if (normalizedOptions.format === 'png') {
      return await output.png().toBuffer();
    }
    return await output
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: normalizedOptions.quality })
      .toBuffer();
  } finally {
    source?.delete();
    destination?.delete();
    sourcePoints?.delete();
    destinationPoints?.delete();
    transform?.delete();
  }
}
