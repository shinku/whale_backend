const sharp = require('sharp');
import { mkdtemp, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  ImageShapService,
  normalizeImageShapDetectionOptions,
  orderImageShapQuad,
} from '../../src/service/ImageShapService';

function createTestImage() {
  const svg = Buffer.from(`
    <svg width="120" height="100" xmlns="http://www.w3.org/2000/svg">
      <rect width="120" height="100" fill="white"/>
      <polygon points="20,10 110,20 100,90 10,80" fill="red"/>
    </svg>
  `);
  return sharp(svg).jpeg().toBuffer();
}

describe('ImageShapService', () => {
  const service = new ImageShapService();
  let outputDir: string;

  beforeAll(async () => {
    outputDir = await mkdtemp(join(tmpdir(), 'image-shap-test-'));
    service.outputDir = outputDir;
  });

  afterAll(async () => {
    await service.close();
    await rm(outputDir, { recursive: true, force: true });
  });

  it('orders shuffled points as top-left, top-right, bottom-right, bottom-left', () => {
    expect(orderImageShapQuad([100, 90, 20, 10, 10, 80, 110, 20])).toEqual([
      { x: 20, y: 10 },
      { x: 110, y: 20 },
      { x: 100, y: 90 },
      { x: 10, y: 80 },
    ]);
  });

  it('normalizes custom document detection options', () => {
    expect(
      normalizeImageShapDetectionOptions({
        maxDetectionEdge: 2400,
        minDocumentAreaRatio: 0.08,
        gaussianBlurKernelSize: 7,
        cannyThreshold1: 35,
        cannyThreshold2: 120,
        approxEpsilonRatios: [0.015, 0.025],
        allowMinAreaRectFallback: true,
      })
    ).toEqual({
      maxDetectionEdge: 2400,
      minDocumentAreaRatio: 0.08,
      gaussianBlurKernelSize: 7,
      cannyThreshold1: 35,
      cannyThreshold2: 120,
      approxEpsilonRatios: [0.015, 0.025],
      allowMinAreaRectFallback: true,
      enableThresholdFallback: true,
    });
  });

  it('rectifies a quadrilateral into a front-facing PNG', async () => {
    const input = await createTestImage();
    const output = await service.correctPerspective(input, { format: 'png' });
    const metadata = await sharp(output).metadata();

    expect(metadata.format).toBe('png');
    expect(metadata.width).toBeGreaterThan(85);
    expect(metadata.width).toBeLessThan(100);
    expect(metadata.height).toBeGreaterThan(65);
    expect(metadata.height).toBeLessThan(80);
    const savedFiles = await readdir(join(outputDir, 'temp'));
    expect(savedFiles.some(file => file.endsWith('.png'))).toBe(true);
  });

  it('automatically finds the document corners', async () => {
    const input = await createTestImage();
    const corners = await service.findDocumentCorners(input);

    expect(corners).toHaveLength(4);
    expect(corners[0].x).toBeCloseTo(20, -1);
    expect(corners[0].y).toBeCloseTo(10, -1);
    expect(corners[1].x).toBeCloseTo(110, -1);
    expect(corners[1].y).toBeCloseTo(20, -1);
    expect(corners[2].x).toBeCloseTo(100, -1);
    expect(corners[2].y).toBeCloseTo(90, -1);
    expect(corners[3].x).toBeCloseTo(10, -1);
    expect(corners[3].y).toBeCloseTo(80, -1);
  });

  it('handles multiple rectification jobs concurrently', async () => {
    const input = await createTestImage();
    const outputs = await Promise.all(
      Array.from({ length: 4 }, () =>
        service.correctPerspective(input, {
          format: 'jpeg',
          quality: 85,
        })
      )
    );
    const metadata = await Promise.all(
      outputs.map(output => sharp(output).metadata())
    );

    expect(service.workerCount).toBeGreaterThanOrEqual(1);
    expect(metadata.map(item => item.format)).toEqual([
      'jpeg',
      'jpeg',
      'jpeg',
      'jpeg',
    ]);
    expect(metadata.every(item => item.width === metadata[0].width)).toBe(true);
    expect(metadata.every(item => item.height === metadata[0].height)).toBe(
      true
    );
  });

  it('returns business errors from the worker for invalid image data', async () => {
    await expect(
      service.correctPerspective(Buffer.from('not-an-image'), {
        format: 'png',
      })
    ).rejects.toMatchObject({
      name: 'BusinessError',
      status: 400,
      code: 'INVALID_IMAGE_SHAP_INPUT',
    });
  });
});
