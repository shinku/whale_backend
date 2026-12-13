const { mkdir, readFile } = require('fs/promises');
const { existsSync } = require('fs');
const { join } = require('path');
const sharp = require('sharp');
const cvModule = require('@techstark/opencv-js');

const ROOT_DIR = join(__dirname, '..');
const INPUT_FILE = join(ROOT_DIR, 'output', 'IMG_1547.png');
const OUTPUT_DIR = join(ROOT_DIR, 'output', 'temp');
const OUTPUT_FILE = join(OUTPUT_DIR, 'IMG_1547_corrected.jpg');

function distance(left, right) {
  return Math.hypot(right.x - left.x, right.y - left.y);
}

function orderCorners(points) {
  const topLeft = points.reduce((left, right) =>
    left.x + left.y <= right.x + right.y ? left : right
  );
  const bottomRight = points.reduce((left, right) =>
    left.x + left.y >= right.x + right.y ? left : right
  );
  const topRight = points.reduce((left, right) =>
    left.x - left.y >= right.x - right.y ? left : right
  );
  const bottomLeft = points.reduce((left, right) =>
    left.x - left.y <= right.x - right.y ? left : right
  );
  return { topLeft, topRight, bottomRight, bottomLeft };
}

async function getOpenCv() {
  if (cvModule instanceof Promise) {
    return cvModule;
  }
  if (cvModule.Mat) {
    return cvModule;
  }
  return new Promise(resolve => {
    cvModule.onRuntimeInitialized = () => resolve(cvModule);
  });
}

async function detectCornersWithOpenCv(inputBuffer) {
  const cv = await getOpenCv();
  const decoded = await sharp(inputBuffer)
    .rotate()
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = decoded.info;
  const pixelCount = width * height;
  const source = new cv.Mat(height, width, cv.CV_8UC3);
  const samples = new cv.Mat(pixelCount, 3, cv.CV_32F);
  const labels = new cv.Mat();
  const centers = new cv.Mat();
  const mask = new cv.Mat(height, width, cv.CV_8UC1);
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  let contour;
  let hull;

  try {
    source.data.set(decoded.data);
    for (let index = 0; index < pixelCount; index += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        samples.data32F[index * 3 + channel] =
          decoded.data[index * 3 + channel];
      }
    }

    const criteria = new cv.TermCriteria(
      cv.TERM_CRITERIA_EPS + cv.TERM_CRITERIA_MAX_ITER,
      20,
      1
    );
    cv.kmeans(samples, 2, labels, criteria, 3, cv.KMEANS_PP_CENTERS, centers);

    const centerLabel =
      labels.data32S[Math.floor(height / 2) * width + Math.floor(width / 2)];
    for (let index = 0; index < pixelCount; index += 1) {
      mask.data[index] = labels.data32S[index] === centerLabel ? 255 : 0;
    }

    const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
    cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, kernel);
    cv.morphologyEx(mask, mask, cv.MORPH_OPEN, kernel);
    kernel.delete();

    cv.findContours(
      mask,
      contours,
      hierarchy,
      cv.RETR_EXTERNAL,
      cv.CHAIN_APPROX_SIMPLE
    );
    let largestArea = 0;
    for (let index = 0; index < contours.size(); index += 1) {
      const current = contours.get(index);
      const area = cv.contourArea(current);
      if (area > largestArea) {
        contour?.delete();
        contour = current;
        largestArea = area;
      } else {
        current.delete();
      }
    }
    if (!contour || largestArea < width * height * 0.1) {
      throw new Error('OpenCV 未识别到有效的文档区域');
    }

    hull = new cv.Mat();
    cv.convexHull(contour, hull);
    const perimeter = cv.arcLength(hull, true);
    let points;
    for (const ratio of [0.03, 0.04, 0.05, 0.06, 0.08, 0.1]) {
      const approximation = new cv.Mat();
      cv.approxPolyDP(hull, approximation, ratio * perimeter, true);
      if (approximation.rows === 4) {
        points = Array.from({ length: 4 }, (_, index) => ({
          x: approximation.data32S[index * 2],
          y: approximation.data32S[index * 2 + 1],
        }));
        approximation.delete();
        break;
      }
      approximation.delete();
    }
    if (!points) {
      const rotatedRect = cv.minAreaRect(contour);
      points = cv.boxPoints(rotatedRect).map(point => ({
        x: point.x,
        y: point.y,
      }));
    }

    return orderCorners(points);
  } finally {
    contour?.delete();
    hull?.delete();
    contours.delete();
    hierarchy.delete();
    mask.delete();
    centers.delete();
    labels.delete();
    samples.delete();
    source.delete();
  }
}

/**
 * 计算从目标矩形坐标到原图坐标的单应性矩阵。
 */
function solveHomography(destination, source) {
  const matrix = [];

  for (let index = 0; index < 4; index += 1) {
    const { x, y } = destination[index];
    const { x: sourceX, y: sourceY } = source[index];

    matrix.push([x, y, 1, 0, 0, 0, -x * sourceX, -y * sourceX, sourceX]);
    matrix.push([0, 0, 0, x, y, 1, -x * sourceY, -y * sourceY, sourceY]);
  }

  for (let column = 0; column < 8; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < 8; row += 1) {
      if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) {
        pivot = row;
      }
    }
    if (Math.abs(matrix[pivot][column]) < 1e-12) {
      throw new Error('无法计算透视矩阵：四个角点可能共线或重叠');
    }
    [matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]];

    const divisor = matrix[column][column];
    for (let value = column; value < 9; value += 1) {
      matrix[column][value] /= divisor;
    }

    for (let row = 0; row < 8; row += 1) {
      if (row === column) {
        continue;
      }
      const factor = matrix[row][column];
      for (let value = column; value < 9; value += 1) {
        matrix[row][value] -= factor * matrix[column][value];
      }
    }
  }

  return [
    matrix[0][8],
    matrix[1][8],
    matrix[2][8],
    matrix[3][8],
    matrix[4][8],
    matrix[5][8],
    matrix[6][8],
    matrix[7][8],
  ];
}

function applyPerspectiveCorrection(
  source,
  sourceWidth,
  sourceHeight,
  corners
) {
  const topWidth = distance(corners.topLeft, corners.topRight);
  const bottomWidth = distance(corners.bottomLeft, corners.bottomRight);
  const leftHeight = distance(corners.topLeft, corners.bottomLeft);
  const rightHeight = distance(corners.topRight, corners.bottomRight);
  const targetWidth = Math.max(1, Math.round(Math.max(topWidth, bottomWidth)));
  const targetHeight = Math.max(
    1,
    Math.round(Math.max(leftHeight, rightHeight))
  );
  const sourceCorners = [
    corners.topLeft,
    corners.topRight,
    corners.bottomRight,
    corners.bottomLeft,
  ];
  const destinationCorners = [
    { x: 0, y: 0 },
    { x: targetWidth - 1, y: 0 },
    { x: targetWidth - 1, y: targetHeight - 1 },
    { x: 0, y: targetHeight - 1 },
  ];
  const transform = solveHomography(destinationCorners, sourceCorners);
  const output = Buffer.alloc(targetWidth * targetHeight * 4);

  for (let y = 0; y < targetHeight; y += 1) {
    for (let x = 0; x < targetWidth; x += 1) {
      const denominator = transform[6] * x + transform[7] * y + 1;
      const sourceX =
        (transform[0] * x + transform[1] * y + transform[2]) / denominator;
      const sourceY =
        (transform[3] * x + transform[4] * y + transform[5]) / denominator;

      const left = Math.max(0, Math.min(sourceWidth - 1, sourceX));
      const top = Math.max(0, Math.min(sourceHeight - 1, sourceY));
      const x0 = Math.floor(left);
      const y0 = Math.floor(top);
      const x1 = Math.min(sourceWidth - 1, x0 + 1);
      const y1 = Math.min(sourceHeight - 1, y0 + 1);
      const fx = left - x0;
      const fy = top - y0;
      const targetOffset = (y * targetWidth + x) * 4;
      const topLeftOffset = (y0 * sourceWidth + x0) * 4;
      const topRightOffset = (y0 * sourceWidth + x1) * 4;
      const bottomLeftOffset = (y1 * sourceWidth + x0) * 4;
      const bottomRightOffset = (y1 * sourceWidth + x1) * 4;

      for (let channel = 0; channel < 4; channel += 1) {
        const topValue =
          source[topLeftOffset + channel] * (1 - fx) +
          source[topRightOffset + channel] * fx;
        const bottomValue =
          source[bottomLeftOffset + channel] * (1 - fx) +
          source[bottomRightOffset + channel] * fx;
        output[targetOffset + channel] = Math.round(
          topValue * (1 - fy) + bottomValue * fy
        );
      }
    }
  }

  return { output, targetWidth, targetHeight };
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  if (!existsSync(INPUT_FILE)) {
    throw new Error(`找不到输入图片：${INPUT_FILE}`);
  }

  const inputBuffer = await readFile(INPUT_FILE);
  const corners = await detectCornersWithOpenCv(inputBuffer);
  const decoded = await sharp(inputBuffer)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const corrected = applyPerspectiveCorrection(
    decoded.data,
    decoded.info.width,
    decoded.info.height,
    corners
  );

  await sharp(corrected.output, {
    raw: {
      width: corrected.targetWidth,
      height: corrected.targetHeight,
      channels: 4,
    },
  })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 92 })
    .toFile(OUTPUT_FILE);

  console.log('sharp perspective correction:', OUTPUT_FILE, {
    input: INPUT_FILE,
    inputSize: {
      width: decoded.info.width,
      height: decoded.info.height,
    },
    corners,
    width: corrected.targetWidth,
    height: corrected.targetHeight,
  });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
