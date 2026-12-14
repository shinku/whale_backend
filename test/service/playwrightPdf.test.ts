import { PlaywrightService } from '../../src/service/PlaywrightService';
import { join } from 'path';

function createPlaywrightService() {
  const pdf = jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4'));
  const page = {
    setContent: jest.fn().mockResolvedValue(undefined),
    pdf,
    close: jest.fn().mockResolvedValue(undefined),
  };
  const context = {
    newPage: jest.fn().mockResolvedValue(page),
  };
  const service = new PlaywrightService();
  service.config = { timeout: 5000 } as any;
  (service as any).context = context;
  return { service, page, pdf };
}

describe('PlaywrightService HTML to PDF', () => {
  it('uses A4 by default when no custom size is passed', async () => {
    const { service, pdf } = createPlaywrightService();

    await service.renderHtmlToPdf('<h1>标题</h1>');

    expect(pdf).toHaveBeenCalledWith({
      format: 'A4',
      landscape: false,
      printBackground: true,
      margin: {
        top: '12mm',
        bottom: '12mm',
        left: '10mm',
        right: '10mm',
      },
    });
  });

  it('uses custom width and height without format', async () => {
    const { service, pdf } = createPlaywrightService();

    await service.renderHtmlToPdf('<h1>标题</h1>', {
      format: 'A4',
      width: '120mm',
      height: '180mm',
    });

    expect(pdf).toHaveBeenCalledWith({
      width: '120mm',
      height: '180mm',
      landscape: false,
      printBackground: true,
      margin: {
        top: '12mm',
        bottom: '12mm',
        left: '10mm',
        right: '10mm',
      },
    });
  });

  it('falls back to the default A4 dimension when only one side is passed', async () => {
    const { service, pdf } = createPlaywrightService();

    await service.renderHtmlToPdf('<h1>标题</h1>', {
      width: '120mm',
    });

    expect(pdf).toHaveBeenCalledWith(
      expect.objectContaining({
        width: '120mm',
        height: '297mm',
      })
    );
  });

  it('applies browsersPath config before loading Playwright', async () => {
    const previousBrowsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
    delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    const { service } = createPlaywrightService();
    service.playwrightConfig = { browsersPath: '/data/ms-playwright' };

    try {
      await expect((service as any).getChromium()).resolves.toBeDefined();
      expect(process.env.PLAYWRIGHT_BROWSERS_PATH).toBe('/data/ms-playwright');
    } finally {
      if (previousBrowsersPath === undefined) {
        delete process.env.PLAYWRIGHT_BROWSERS_PATH;
      } else {
        process.env.PLAYWRIGHT_BROWSERS_PATH = previousBrowsersPath;
      }
    }
  });

  it('uses the project browsers directory when config is empty', async () => {
    const previousBrowsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
    delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    const { service } = createPlaywrightService();
    service.playwrightConfig = { browsersPath: '' };

    try {
      await expect((service as any).getChromium()).resolves.toBeDefined();
      expect(process.env.PLAYWRIGHT_BROWSERS_PATH).toBe(
        join(__dirname, '../../.playwright-browsers')
      );
    } finally {
      if (previousBrowsersPath === undefined) {
        delete process.env.PLAYWRIGHT_BROWSERS_PATH;
      } else {
        process.env.PLAYWRIGHT_BROWSERS_PATH = previousBrowsersPath;
      }
    }
  });
});
