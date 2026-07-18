import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/color-trace/route';

jest.mock('potrace', () => ({
  trace: jest.fn((_input, _options, callback) => {
    callback(
      null,
      '<svg><path d="M0 0L10 0L10 10L0 10Z M3 3L7 3L7 7L3 7Z"/></svg>',
    );
  }),
}));

jest.setTimeout(30000);

function buildRequest(body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/color-trace', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
    },
  });
}

function getThreadGroup(svg: string, color: string): string {
  const escaped = color.replace('#', '\\#');
  return svg.match(new RegExp(`<g id="color-\\d+" data-thread-color="${escaped}">([\\s\\S]*?)<\\/g>`))?.[1] ?? '';
}

async function createSolidImageDataUrl(color: [number, number, number]): Promise<string> {
  const width = 4;
  const height = 4;
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    pixels[i * 3] = color[0];
    pixels[i * 3 + 1] = color[1];
    pixels[i * 3 + 2] = color[2];
  }

  const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createLineArtImageDataUrl(): Promise<string> {
  const width = 96;
  const height = 96;
  const pixels = Buffer.alloc(width * height * 3, 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const onLine = Math.abs(x - 48) <= 2 || Math.abs(y - 48) <= 2 || Math.abs(x - y) <= 1;
      if (!onLine) continue;
      const index = (y * width + x) * 3;
      pixels[index] = 0;
      pixels[index + 1] = 0;
      pixels[index + 2] = 0;
    }
  }

  const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createBlackHeavyLogoImageDataUrl(): Promise<string> {
  const width = 96;
  const height = 48;
  const pixels = Buffer.alloc(width * height * 4, 255);

  for (let y = 10; y < 38; y++) {
    for (let x = 8; x < 78; x++) {
      const index = (y * width + x) * 4;
      pixels[index] = 0;
      pixels[index + 1] = 0;
      pixels[index + 2] = 0;
      pixels[index + 3] = 255;
    }
  }

  for (let y = 6; y < 14; y++) {
    for (let x = 38; x < 46; x++) {
      const index = (y * width + x) * 4;
      pixels[index] = 53;
      pixels[index + 1] = 147;
      pixels[index + 2] = 249;
      pixels[index + 3] = 255;
    }
  }

  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createBroadGrayscaleLogoImageDataUrl(): Promise<string> {
  const width = 96;
  const height = 96;
  const pixels = Buffer.alloc(width * height * 4, 255);

  const fillRect = (x0: number, y0: number, x1: number, y1: number, value: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const index = (y * width + x) * 4;
        pixels[index] = value;
        pixels[index + 1] = value;
        pixels[index + 2] = value;
        pixels[index + 3] = 255;
      }
    }
  };

  fillRect(6, 6, 90, 90, 0);
  fillRect(16, 16, 80, 80, 170);
  fillRect(28, 28, 68, 68, 85);
  fillRect(40, 40, 56, 56, 0);

  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createLogoWithSmallWhiteEyeImageDataUrl(): Promise<string> {
  const width = 400;
  const height = 400;
  const pixels = Buffer.alloc(width * height * 4, 0);

  const fillRect = (
    left: number,
    top: number,
    right: number,
    bottom: number,
    color: [number, number, number, number],
  ) => {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = color[0];
        pixels[i + 1] = color[1];
        pixels[i + 2] = color[2];
        pixels[i + 3] = color[3];
      }
    }
  };

  fillRect(80, 80, 320, 320, [50, 57, 114, 255]);
  fillRect(190, 150, 196, 156, [255, 255, 255, 255]);

  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createLogoWithSmallChromaticAccentImageDataUrl(): Promise<string> {
  const width = 600;
  const height = 600;
  const pixels = Buffer.alloc(width * height * 4, 0);

  const fillRect = (
    left: number,
    top: number,
    right: number,
    bottom: number,
    color: [number, number, number, number],
  ) => {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = color[0];
        pixels[i + 1] = color[1];
        pixels[i + 2] = color[2];
        pixels[i + 3] = color[3];
      }
    }
  };

  fillRect(120, 120, 480, 480, [20, 68, 140, 255]);
  fillRect(292, 292, 302, 302, [38, 176, 92, 255]);

  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createSameHueRedLogoImageDataUrl(): Promise<string> {
  const width = 160;
  const height = 80;
  const pixels = Buffer.alloc(width * height * 4, 255);

  const fillRect = (
    left: number,
    top: number,
    right: number,
    bottom: number,
    color: [number, number, number, number],
  ) => {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = color[0];
        pixels[i + 1] = color[1];
        pixels[i + 2] = color[2];
        pixels[i + 3] = color[3];
      }
    }
  };

  fillRect(22, 22, 138, 58, [209, 23, 16, 255]);
  fillRect(24, 24, 136, 32, [203, 47, 41, 255]);
  fillRect(24, 48, 136, 56, [222, 129, 125, 255]);
  fillRect(42, 32, 118, 48, [209, 23, 16, 255]);

  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createTwoHueAliasLogoImageDataUrl(): Promise<string> {
  const width = 180;
  const height = 96;
  const pixels = Buffer.alloc(width * height * 4, 255);

  const fillRect = (
    left: number,
    top: number,
    right: number,
    bottom: number,
    color: [number, number, number, number],
  ) => {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = color[0];
        pixels[i + 1] = color[1];
        pixels[i + 2] = color[2];
        pixels[i + 3] = color[3];
      }
    }
  };

  fillRect(18, 24, 84, 72, [221, 24, 16, 255]);
  fillRect(20, 26, 82, 34, [237, 69, 54, 255]);
  fillRect(20, 62, 82, 70, [239, 153, 145, 255]);
  fillRect(96, 24, 162, 72, [18, 30, 145, 255]);
  fillRect(98, 26, 160, 34, [44, 55, 166, 255]);
  fillRect(98, 62, 160, 70, [117, 122, 197, 255]);

  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createRenderedCharacterImageDataUrl(): Promise<string> {
  const width = 80;
  const height = 80;
  const pixels = Buffer.alloc(width * height * 4, 0);
  const fillRect = (
    left: number,
    top: number,
    right: number,
    bottom: number,
    color: [number, number, number, number],
  ) => {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = color[0];
        pixels[i + 1] = color[1];
        pixels[i + 2] = color[2];
        pixels[i + 3] = color[3];
      }
    }
  };

  fillRect(12, 8, 68, 46, [218, 60, 165, 255]);
  fillRect(20, 38, 62, 70, [126, 164, 188, 255]);
  fillRect(26, 58, 56, 74, [32, 30, 28, 255]);
  fillRect(40, 44, 45, 49, [226, 225, 222, 255]);

  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

describe('POST /api/color-trace', () => {
  it('preserves compound trace paths so nested holes remain holes downstream', async () => {
    const imageData = await createSolidImageDataUrl([229, 16, 20]);
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'auto',
      threadColors: ['#e51014', '#000000'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.svg).toContain('M0 0L10 0L10 10L0 10Z M3 3L7 3L7 7L3 7Z');
    expect(data.svg).not.toContain('data-fill-mode="solid"');
    expect(data.svg.match(/<path\b/g)).toHaveLength(1);
  });

  it('auto-detects one-color black line art and leaves white as fabric', async () => {
    const imageData = await createLineArtImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 42.93,
      hoopHeight: 76.2,
      artworkStyle: 'auto',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('line_art');
    expect(data.recommendedStitchType).toBe('outline_light_fill');
    expect(data.detectedColors).toEqual(['#000000']);
    expect(data.svg).toContain('data-fill-mode="sparse"');
    expect(data.svg.match(/data-thread-color=/g)).toHaveLength(1);
  });

  it('honors explicit logo style as flat graphic even when black dominates the image', async () => {
    const imageData = await createBlackHeavyLogoImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('flat_graphic');
    expect(data.recommendedStitchType).toBe('auto_fill');
    expect(data.svg).not.toContain('data-fill-mode="sparse"');
  });

  it('preserves broad neutral grayscale logo regions as separate thread colors', async () => {
    const imageData = await createBroadGrayscaleLogoImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('flat_graphic');
    expect(data.detectedColors).toEqual(expect.arrayContaining(['#000000', '#555555', '#aaaaaa']));
    expect(data.svg).toContain('data-thread-color="#555555"');
    expect(data.svg).toContain('data-thread-color="#aaaaaa"');
  });

  it('preserves small white logo components such as mascot eyes', async () => {
    const imageData = await createLogoWithSmallWhiteEyeImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('flat_graphic');
    expect(data.detectedColors).toContain('#ffffff');
    expect(getThreadGroup(data.svg, '#ffffff')).toContain('<path');
  });

  it('preserves small chromatic logo accent components without hard-coded hues', async () => {
    const imageData = await createLogoWithSmallChromaticAccentImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    const accentColor = data.detectedColors.find((color: string) => color !== '#14448c');

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('flat_graphic');
    expect(accentColor).toBeDefined();
    expect(getThreadGroup(data.svg, accentColor)).toContain('<path');
  });

  it('collapses same-hue saturated logo anti-alias shades into one foreground color', async () => {
    const imageData = await createSameHueRedLogoImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    const redColors = data.detectedColors.filter((color: string) => color !== '#ffffff' && color !== '#c3c7c9');

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('flat_graphic');
    expect(redColors).toHaveLength(1);
    expect(data.svg.match(new RegExp(`data-thread-color="${redColors[0]}"`, 'g'))).toHaveLength(1);
  });

  it('collapses saturated logo anti-alias shades within each hue family', async () => {
    const imageData = await createTwoHueAliasLogoImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    const threadColors = data.detectedColors.filter((color: string) => color !== '#ffffff' && color !== '#c3c7c9');

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('flat_graphic');
    expect(threadColors).toHaveLength(2);
  });

  it('keeps tiny off-white cartoon eye details as white thread', async () => {
    const imageData = await createRenderedCharacterImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('cartoon_render');
    expect(data.recommendedStitchType).toBe('auto_fill');
    expect(data.detectedColors).toContain('#ffffff');
    expect(getThreadGroup(data.svg, '#ffffff')).not.toContain('data-fill-mode="sparse"');
  });

  it('marks dark cartoon clothing colors as solid fill', async () => {
    const width = 80;
    const height = 80;
    const pixels = Buffer.alloc(width * height * 4, 0);
    const fillRect = (
      left: number,
      top: number,
      right: number,
      bottom: number,
      color: [number, number, number, number],
    ) => {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = (y * width + x) * 4;
          pixels[i] = color[0];
          pixels[i + 1] = color[1];
          pixels[i + 2] = color[2];
          pixels[i + 3] = color[3];
        }
      }
    };

    fillRect(12, 8, 68, 46, [218, 60, 165, 255]);
    fillRect(20, 38, 62, 70, [126, 164, 188, 255]);
    fillRect(26, 58, 56, 74, [108, 89, 69, 255]);
    fillRect(32, 62, 46, 74, [29, 28, 28, 255]);
    fillRect(40, 44, 45, 49, [226, 225, 222, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#e65da9', '#8fb0c2', '#6c5945', '#1d1c1c', '#ffffff'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(getThreadGroup(data.svg, '#6c5945')).toContain('data-fill-mode="solid"');
    expect(getThreadGroup(data.svg, '#6c5945')).not.toContain('data-fill-mode="sparse"');
    expect(getThreadGroup(data.svg, '#1d1c1c')).toContain('data-fill-mode="solid"');
    expect(data.svg.indexOf('data-thread-color="#1d1c1c"')).toBeGreaterThan(data.svg.indexOf('data-thread-color="#8fb0c2"'));
    expect(data.svg.indexOf('data-thread-color="#1d1c1c"')).toBeGreaterThan(data.svg.indexOf('data-thread-color="#e65da9"'));
  });

  it('adds neutral hardware detail over cartoon clothing', async () => {
    const width = 96;
    const height = 96;
    const pixels = Buffer.alloc(width * height * 4, 0);
    const fillRect = (
      left: number,
      top: number,
      right: number,
      bottom: number,
      color: [number, number, number, number],
    ) => {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = (y * width + x) * 4;
          pixels[i] = color[0];
          pixels[i + 1] = color[1];
          pixels[i + 2] = color[2];
          pixels[i + 3] = color[3];
        }
      }
    };

    fillRect(8, 8, 88, 90, [126, 181, 207, 255]);
    fillRect(28, 56, 76, 84, [29, 28, 28, 255]);
    fillRect(42, 62, 60, 76, [190, 194, 196, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#7eb5cf', '#1d1c1c', '#c3c7c9'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).toContain('#c3c7c9');
    expect(data.svg).toMatch(/<g id="color-hardware" data-thread-color="#c3c7c9">[\s\S]*data-fill-mode="solid"/);
    expect(data.svg.indexOf('data-thread-color="#c3c7c9"')).toBeGreaterThan(data.svg.indexOf('data-thread-color="#1d1c1c"'));
  });

  it('keeps long black cartoon outlines out of solid fill mode', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    const defaultTrace = potrace.trace.getMockImplementation();
    potrace.trace.mockImplementation((_input, _options, callback) => {
      callback(null, '<svg><path d="M0 0L80 0L80 4L0 4Z"/></svg>');
    });

    const width = 80;
    const height = 80;
    const pixels = Buffer.alloc(width * height * 4, 255);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = 230;
        pixels[i + 1] = 30;
        pixels[i + 2] = 24;
        pixels[i + 3] = 255;
      }
    }
    for (let y = 36; y < 40; y++) {
      for (let x = 8; x < 72; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = 0;
        pixels[i + 1] = 0;
        pixels[i + 2] = 0;
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#000000', '#e61e18'],
    }));
    const data = await response.json();
    potrace.trace.mockImplementation(defaultTrace);

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('cartoon_render');
    expect(getThreadGroup(data.svg, '#000000')).not.toContain('data-fill-mode="solid"');
  });

  it('absorbs cool and white islands inside dark cartoon clothing', async () => {
    const width = 96;
    const height = 96;
    const pixels = Buffer.alloc(width * height * 4, 0);
    const fillRect = (
      left: number,
      top: number,
      right: number,
      bottom: number,
      color: [number, number, number, number],
    ) => {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = (y * width + x) * 4;
          pixels[i] = color[0];
          pixels[i + 1] = color[1];
          pixels[i + 2] = color[2];
          pixels[i + 3] = color[3];
        }
      }
    };

    fillRect(8, 8, 88, 90, [126, 181, 207, 255]);
    fillRect(28, 56, 76, 84, [29, 28, 28, 255]);
    fillRect(34, 64, 42, 72, [204, 42, 156, 255]);
    fillRect(46, 66, 54, 74, [245, 245, 242, 255]);
    fillRect(58, 60, 72, 70, [183, 119, 40, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#7eb5cf', '#1d1c1c', '#cc2a9c', '#ffffff', '#b77728'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(getThreadGroup(data.svg, '#1d1c1c')).toContain('data-fill-mode="solid"');
    expect(getThreadGroup(data.svg, '#cc2a9c')).toBe('');
    expect(getThreadGroup(data.svg, '#ffffff')).toBe('');
    expect(getThreadGroup(data.svg, '#b77728')).not.toBe('');
  });

  it('adds line overlays for thin cartoon shadow details', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    potrace.trace.mockImplementationOnce((_input, _options, callback) => {
      callback(null, '<svg><path d="M0 0L16 0L16 3L0 3Z"/></svg>');
    });

    const width = 80;
    const height = 80;
    const pixels = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      pixels[i * 4] = 50;
      pixels[i * 4 + 1] = 69;
      pixels[i * 4 + 2] = 92;
      pixels[i * 4 + 3] = 255;
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#32455c'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('cartoon_render');
    expect(getThreadGroup(data.svg, '#32455c')).toContain('data-detail-mode="line"');
    expect(getThreadGroup(data.svg, '#32455c')).toContain('fill="none" stroke="#32455c"');
  });

  it('absorbs pinprick off-white clothing highlights into nearby colors', async () => {
    const width = 80;
    const height = 80;
    const pixels = Buffer.alloc(width * height * 4, 0);
    const fillRect = (
      left: number,
      top: number,
      right: number,
      bottom: number,
      color: [number, number, number, number],
    ) => {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = (y * width + x) * 4;
          pixels[i] = color[0];
          pixels[i + 1] = color[1];
          pixels[i + 2] = color[2];
          pixels[i + 3] = color[3];
        }
      }
    };

    fillRect(12, 8, 68, 46, [218, 60, 165, 255]);
    fillRect(20, 38, 62, 70, [126, 164, 188, 255]);
    fillRect(26, 58, 56, 74, [32, 30, 28, 255]);
    fillRect(42, 64, 44, 66, [226, 225, 222, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).not.toContain('#ffffff');
  });

  // M-perc-7b step 4: route exposes the perception verdict on the
  // response so the UI can render a "Detected: <category>" badge.
  describe('perception verdict on response (M-perc-7b step 4)', () => {
    afterEach(() => {
      delete process.env.COLOR_TRACE_PERCEPTION;
    });

    it('omits perception fields when the env flag is off (default)', async () => {
      // Default production behavior — no perception work, no fields
      // populated. The shape stays present (undefined values) so the
      // UI doesn't have to feature-detect.
      const imageData = await createLineArtImageDataUrl();
      const response = await POST(buildRequest({
        imageData,
        hoopWidth: 42.93,
        hoopHeight: 76.2,
        artworkStyle: 'auto',
      }));
      const data = await response.json();

      expect(data.success).toBe(true);
      expect(data.perceptionCategory).toBeUndefined();
      expect(data.perceptionConfidence).toBeUndefined();
      expect(data.perceptionSource).toBe('perception-disabled');
    });

    it('populates perception fields when the env flag is on', async () => {
      process.env.COLOR_TRACE_PERCEPTION = '1';
      const imageData = await createRenderedCharacterImageDataUrl();
      const response = await POST(buildRequest({
        imageData,
        hoopWidth: 100,
        hoopHeight: 100,
        artworkStyle: 'auto',
      }));
      const data = await response.json();

      expect(data.success).toBe(true);
      // Perception either classified the image or returned 'unknown';
      // either way the category + source fields must be present so the
      // UI can decide whether to render the badge.
      expect(typeof data.perceptionCategory).toBe('string');
      expect(data.perceptionSource).toMatch(/^perception/);
      if (data.perceptionSource === 'perception') {
        expect(typeof data.perceptionConfidence).toBe('number');
      }
    });

    it('reports perceptionSource=requested when the caller pinned a style', async () => {
      process.env.COLOR_TRACE_PERCEPTION = '1';
      const imageData = await createLineArtImageDataUrl();
      const response = await POST(buildRequest({
        imageData,
        hoopWidth: 42.93,
        hoopHeight: 76.2,
        // Explicit pin: perception is skipped entirely so the UI
        // suppresses the badge.
        artworkStyle: 'line_art',
      }));
      const data = await response.json();

      expect(data.success).toBe(true);
      expect(data.perceptionSource).toBe('requested');
      expect(data.perceptionCategory).toBeUndefined();
    });

    it('user-supplied hint drives dispatch independent of env flag (M-perc-7b step 3)', async () => {
      // The user-supplied perceptionCategoryHint short-circuits the
      // classifier and feeds 'user-supplied' into the route's
      // `resolvedStyle.source`. This is the perception-confident path
      // that retires `likelyFlatCartoon` — the route trusts the hint's
      // 'cartoon' verdict directly rather than computing the palette
      // heuristic. Env flag intentionally OFF: the hint path works
      // without auto-classification, so users can pick the right
      // category even when perception itself is disabled.
      const imageData = await createRenderedCharacterImageDataUrl();
      const response = await POST(buildRequest({
        imageData,
        hoopWidth: 100,
        hoopHeight: 100,
        artworkStyle: 'auto',
        perceptionCategoryHint: 'cartoon',
      }));
      const data = await response.json();

      expect(data.success).toBe(true);
      expect(data.perceptionSource).toBe('user-supplied');
      expect(data.perceptionCategory).toBe('cartoon');
      expect(data.perceptionConfidence).toBe(1);
      // Cartoon hint maps to 'cartoon_render' style → cartoon_render trace mode.
      expect(data.traceMode).toBe('cartoon_render');
    });
  });

});
