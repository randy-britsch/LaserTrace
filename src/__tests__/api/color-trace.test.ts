import { NextRequest } from 'next/server';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { POST } from '@/app/api/color-trace/route';
import {
  collapseDominantNeutralLogoAliases,
  collapseSubtleLogoGradient,
  isCompactCartoonSourceOutlinePath,
  preserveBlackRegionSeparationWhileMergingAliases,
  reconcileRecoveredDetailsWithCounters,
  shouldDiscardBroadSourceInkComponent,
} from '@/lib/color-trace-helpers';
import { flattenPath } from '@/lib/processing/svg-path';
import { adaptSvgToEmbroideryObjects } from '@/lib/embroidery/object-adapter';

jest.mock('potrace', () => ({
  trace: jest.fn((_input, _options, callback) => {
    callback(
      null,
      '<svg><path d="M0 0L10 0L10 10L0 10Z M3 3L7 3L7 7L3 7Z"/></svg>',
    );
  }),
}));

jest.setTimeout(30000);

describe('logo alias topology', () => {
  it('absorbs a single-glyph fringe but drops alias bridges between separate glyphs', () => {
    const width = 13;
    const height = 7;
    const assignment = new Uint8Array(width * height).fill(255);
    const set = (x: number, y: number, color: number) => {
      assignment[y * width + x] = color;
    };

    for (let y = 2; y <= 4; y++) {
      set(1, y, 0);
      set(2, y, 0);
      set(10, y, 0);
      set(11, y, 0);
    }
    for (let x = 3; x <= 6; x++) set(x, 3, 1);
    for (let x = 7; x <= 9; x++) set(x, 3, 2);
    set(1, 1, 2);

    preserveBlackRegionSeparationWhileMergingAliases(assignment, width, height, [1, 2], 0);

    expect(assignment[1 * width + 1]).toBe(0);
    for (let x = 3; x <= 9; x++) expect(assignment[3 * width + x]).toBe(255);
  });
});

describe('dominant neutral logo aliases', () => {
  it('merges a neutral fringe above six percent into dominant ink', () => {
    const assignment = new Uint8Array(100).fill(255);
    assignment.fill(0, 0, 74);
    assignment.fill(1, 74, 80);
    const paletteStats = [
      { luminance: 30, saturation: 0 },
      { luminance: 140, saturation: 0 },
      { luminance: 255, saturation: 0 },
    ];

    expect(collapseDominantNeutralLogoAliases(assignment, paletteStats, [false, false, true])).toBe(true);
    expect([...assignment.slice(74, 80)]).toEqual(new Array(6).fill(0));
  });

  it('preserves grayscale logos without a clearly dominant neutral shade', () => {
    const assignment = new Uint8Array(100);
    assignment.fill(0, 0, 45);
    assignment.fill(1, 45, 80);
    assignment.fill(2, 80);
    const originalAssignment = new Uint8Array(assignment);
    const paletteStats = [
      { luminance: 0, saturation: 0 },
      { luminance: 85, saturation: 0 },
      { luminance: 170, saturation: 0 },
    ];

    expect(collapseDominantNeutralLogoAliases(assignment, paletteStats, [false, false, false])).toBe(false);
    expect(assignment).toEqual(originalAssignment);
  });
});

describe('subtle single-hue logo gradients', () => {
  const palette = [[157, 178, 94], [172, 188, 118], [255, 255, 255]];
  const stats = [
    { hue: 77, saturation: 0.47, luminance: 162 },
    { hue: 77, saturation: 0.37, luminance: 175 },
    { hue: null, saturation: 0, luminance: 255 },
  ];

  it('sews a subtle gradient as one color instead of fragmenting a silhouette', () => {
    const assignment = new Uint8Array(100).fill(0);
    assignment.fill(1, 85);
    const source = new Uint8Array(assignment.length * 3);
    for (let index = 0; index < assignment.length; index++) {
      source[index * 3] = 157 + (index % 6);
      source[index * 3 + 1] = 178 + (index % 5);
      source[index * 3 + 2] = 94 + index % 14;
    }

    expect(collapseSubtleLogoGradient(assignment, palette, stats, [false, false, true], source)).toBe(true);
    expect([...assignment]).toEqual(new Array(100).fill(0));
  });

  it('keeps an intentional flat accent color', () => {
    const assignment = new Uint8Array(100).fill(0);
    assignment.fill(1, 85);
    const source = new Uint8Array(assignment.length * 3);
    for (let index = 85; index < 100; index++) {
      source.set([172, 188, 118], index * 3);
    }

    expect(collapseSubtleLogoGradient(assignment, palette, stats, [false, false, true], source)).toBe(false);
    expect(assignment[85]).toBe(1);
  });

  it('rejoins a source color that the classifier split between nearby threads', () => {
    const assignment = new Uint8Array(100).fill(0);
    assignment.fill(1, 85);
    const source = new Uint8Array(assignment.length * 3);
    for (let index = 0; index < assignment.length; index++) {
      source.set([157, 178, 94], index * 3);
    }

    expect(collapseSubtleLogoGradient(assignment, palette, stats, [false, false, true], source)).toBe(true);
    expect(assignment[85]).toBe(0);
  });
});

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

describe('broad source ink ownership', () => {
  it('retains connected outline networks only for flat outlined illustrations', () => {
    expect(shouldDiscardBroadSourceInkComponent(true, false, false)).toBe(true);
    expect(shouldDiscardBroadSourceInkComponent(true, false, true)).toBe(false);
    expect(shouldDiscardBroadSourceInkComponent(true, true, false)).toBe(false);
  });

  it('keeps flower-scale source contours while rejecting oversized and elongated paths', () => {
    const flowerContour = '<path d="M94 710 L288 710 L288 908 L94 908 Z" />';
    const oversizedContour = '<path d="M56 27 L1258 27 L1258 1165 L56 1165 Z" />';
    const elongatedContour = '<path d="M100 800 L500 800 L500 850 L100 850 Z" />';

    expect(isCompactCartoonSourceOutlinePath(flowerContour, 1299, 1211)).toBe(true);
    expect(isCompactCartoonSourceOutlinePath(oversizedContour, 1299, 1211)).toBe(false);
    expect(isCompactCartoonSourceOutlinePath(elongatedContour, 1299, 1211)).toBe(false);
  });
});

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

  for (let x = 11; x < 75; x++) {
    for (const y of [9, 38]) {
      const index = (y * width + x) * 4;
      pixels[index] = 96;
      pixels[index + 1] = 96;
      pixels[index + 2] = 96;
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

async function createChromaticWordmarkWithNeutralAliasImageDataUrl(): Promise<string> {
  const width = 180;
  const height = 120;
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
        const index = (y * width + x) * 4;
        pixels[index] = color[0];
        pixels[index + 1] = color[1];
        pixels[index + 2] = color[2];
        pixels[index + 3] = color[3];
      }
    }
  };

  const ink: [number, number, number, number] = [0, 0, 0, 255];
  const roof: [number, number, number, number] = [202, 54, 51, 255];
  fillRect(54, 10, 126, 23, roof);
  fillRect(18, 23, 162, 36, roof);

  fillRect(28, 45, 44, 108, ink);
  fillRect(36, 45, 60, 55, ink);
  fillRect(36, 67, 56, 77, ink);
  fillRect(36, 98, 60, 108, ink);
  fillRect(68, 45, 84, 108, ink);
  fillRect(76, 45, 98, 55, ink);
  fillRect(76, 67, 94, 77, ink);
  fillRect(76, 98, 98, 108, ink);
  fillRect(108, 45, 124, 108, ink);
  fillRect(116, 45, 142, 55, ink);
  fillRect(116, 67, 138, 77, ink);
  fillRect(116, 98, 142, 108, ink);
  fillRect(146, 45, 152, 108, ink);

  const fringeColors: Array<[number, number, number, number]> = [
    [64, 64, 64, 255],
    [126, 126, 126, 255],
    [176, 176, 176, 255],
  ];
  const setFringePixel = (x: number, y: number) => {
    const color = fringeColors[(x + y) % fringeColors.length];
    const index = (y * width + x) * 4;
    pixels[index] = color[0];
    pixels[index + 1] = color[1];
    pixels[index + 2] = color[2];
    pixels[index + 3] = color[3];
  };
  for (let x = 27; x <= 153; x++) {
    setFringePixel(x, 44);
    setFringePixel(x, 109);
  }
  for (let y = 45; y <= 108; y++) {
    setFringePixel(27, y);
    setFringePixel(153, y);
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

async function createWarmColorLogoImageDataUrl(
  petalColor: [number, number, number, number] = [195, 148, 121, 255],
): Promise<string> {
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

  fillRect(20, 10, 140, 70, petalColor);
  fillRect(60, 25, 100, 55, [240, 189, 82, 255]);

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

async function createTwoShadeGreenLogoImageDataUrl(): Promise<string> {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80">'
    + '<rect width="160" height="80" fill="#ffffff"/>'
    + '<rect x="20" y="16" width="60" height="48" fill="#426c53"/>'
    + '<rect x="80" y="16" width="60" height="48" fill="#6d9c8c"/>'
    + '</svg>';
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function createGreenLogoWithNeutralFringeImageDataUrl(): Promise<string> {
  const width = 180;
  const height = 120;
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

  fillRect(30, 16, 150, 24, [35, 93, 57, 255]);
  fillRect(42, 38, 138, 72, [35, 93, 57, 255]);
  fillRect(30, 94, 150, 102, [35, 93, 57, 255]);
  fillRect(76, 50, 80, 56, [255, 255, 255, 255]);
  fillRect(44, 40, 136, 45, [195, 199, 201, 255]);
  fillRect(44, 65, 136, 70, [200, 215, 205, 255]);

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

async function createFlatOutlinedEyeImageDataUrl(): Promise<string> {
  const width = 96;
  const height = 96;
  const pixels = Buffer.alloc(width * height * 4);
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

  fillRect(0, 0, width, height, [255, 255, 255, 255]);
  fillRect(10, 10, 86, 82, [174, 168, 164, 255]);
  fillRect(37, 12, 51, 26, [255, 255, 255, 255]);
  fillRect(41, 17, 47, 20, [3, 2, 2, 255]);
  fillRect(23, 26, 45, 56, [255, 255, 255, 255]);
  fillRect(51, 26, 73, 56, [255, 255, 255, 255]);
  fillRect(23, 26, 45, 29, [3, 2, 2, 255]);
  fillRect(51, 26, 73, 29, [3, 2, 2, 255]);
  fillRect(27, 30, 42, 53, [116, 192, 228, 255]);
  fillRect(55, 30, 70, 53, [116, 192, 228, 255]);
  fillRect(31, 34, 37, 47, [3, 2, 2, 255]);
  fillRect(59, 34, 65, 47, [3, 2, 2, 255]);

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

  it('marks separated black logo wordmark regions as solid fill', async () => {
    const width = 100;
    const height = 60;
    const pixels = Buffer.alloc(width * height * 4, 255);
    for (const left of [8, 30, 52, 74]) {
      for (let y = 15; y < 45; y++) {
        for (let x = left; x < left + 12; x++) {
          const index = (y * width + x) * 4;
          pixels[index] = 0;
          pixels[index + 1] = 0;
          pixels[index + 2] = 0;
        }
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({ imageData, artworkStyle: 'logo' }));
    const data = await response.json();
    const blackGroup = getThreadGroup(data.svg, '#000000');

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(blackGroup.match(/data-source-region-id="src-fill-/g)).toHaveLength(4);
    expect(blackGroup).toContain('data-fill-mode="solid"');
    expect(blackGroup).toContain('data-stitch-role="fill-region"');
  });

  it('keeps a mostly solid wordmark separate when one hollow glyph is classified as an outline', async () => {
    const width = 180;
    const height = 80;
    const pixels = Buffer.alloc(width * height * 4, 255);
    const ink = (x: number, y: number) => {
      const index = (y * width + x) * 4;
      pixels[index] = 0;
      pixels[index + 1] = 0;
      pixels[index + 2] = 0;
    };
    for (const left of [8, 35, 62, 89, 116]) {
      for (let y = 20; y < 55; y++) {
        for (let x = left; x < left + 14; x++) ink(x, y);
      }
    }
    for (let y = 20; y < 55; y++) {
      for (let x = 145; x < 169; x++) {
        if (x < 147 || x >= 167 || y < 22 || y >= 53) ink(x, y);
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${buffer.toString('base64')}`,
      artworkStyle: 'logo',
    }));
    const data = await response.json();
    const blackGroup = getThreadGroup(data.svg, '#000000');
    const fillPaths = blackGroup.match(/<path[^>]*data-stitch-role="fill-region"[^>]*>/g) ?? [];

    expect(response.status).toBe(200);
    expect(fillPaths).toHaveLength(6);
    expect(fillPaths.every(path => path.includes('data-source-region-role="fill"'))).toBe(true);
    expect(blackGroup).not.toContain('fill="none"');
    const startPoints = fillPaths.map(path => path.match(/\bd="M ([-\d.]+) ([-\d.]+)/)?.slice(1).map(Number));
    expect(startPoints).toEqual([[6, 18], [33, 18], [60, 18], [87, 18], [114, 18], [143, 18]]);
  });

  it('traces a single-ink raster wordmark as filled image regions', async () => {
    const width = 240;
    const height = 80;
    const pixels = Buffer.alloc(width * height * 4, 255);
    for (const left of [8, 36, 64, 92, 120, 148, 176, 204]) {
      for (let y = 20; y < 55; y++) {
        for (let x = left; x < left + 16; x++) {
          const index = (y * width + x) * 4;
          pixels[index] = 0;
          pixels[index + 1] = 1;
          pixels[index + 2] = 60;
        }
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${buffer.toString('base64')}`,
      artworkStyle: 'logo',
    }));
    const data = await response.json();
    const group = getThreadGroup(data.svg, '#00013c');
    const paths = group.match(/<path[^>]*data-stitch-role="fill-region"[^>]*>/g) ?? [];

    expect(response.status).toBe(200);
    expect(data.detectedColors).toEqual(['#00013c']);
    expect(paths).toHaveLength(8);
    expect(paths.every(path => path.includes('data-fill-mode="solid"'))).toBe(true);
    expect(group).not.toContain('fill="none"');
  });

  it('preserves a connected monochrome silhouette through the detailed single-ink trace', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">
      <rect width="320" height="320" fill="#fff"/>
      <path fill="#000" d="M160 18 L176 78 H190 V96 H204 V120 H220 V292 H100 V120 H116 V96 H130 V78 Z"/>
      <rect fill="#fff" x="150" y="120" width="20" height="34" rx="10"/>
      <rect fill="#fff" x="122" y="164" width="10" height="24" rx="5"/>
      <rect fill="#fff" x="188" y="164" width="10" height="24" rx="5"/>
      <rect fill="#fff" x="150" y="168" width="20" height="52" rx="10"/>
      <rect fill="#fff" x="122" y="202" width="10" height="30" rx="5"/>
      <rect fill="#fff" x="188" y="202" width="10" height="30" rx="5"/>
      <rect fill="#fff" x="122" y="246" width="10" height="30" rx="5"/>
      <rect fill="#fff" x="188" y="246" width="10" height="30" rx="5"/>
    </svg>`;
    const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${buffer.toString('base64')}`,
      artworkStyle: 'logo',
    }));
    const data = await response.json();
    const group = getThreadGroup(data.svg, '#000000');
    const paths = group.match(/<path[^>]*data-stitch-role="fill-region"[^>]*>/g) ?? [];
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };

    expect(response.status).toBe(200);
    expect(data.traceMode).toBe('flat_graphic');
    expect(data.detectedColors).toEqual(['#000000']);
    expect(paths).toHaveLength(1);
    expect(paths[0]).toContain('data-fill-mode="solid"');
    expect(potrace.trace).toHaveBeenLastCalledWith(
      expect.any(Buffer),
      expect.objectContaining({ turdSize: 1, alphaMax: 0.6, optTolerance: 0.08 }),
      expect.any(Function),
    );
  });

  it('keeps a long monochrome quote as one ink beyond 100 letter components', async () => {
    const width = 400;
    const height = 330;
    const pixels = Buffer.alloc(width * height * 4, 255);
    for (let row = 0; row < 12; row++) {
      for (let column = 0; column < 13; column++) {
        for (let y = 8 + row * 26; y < 27 + row * 26; y++) {
          for (let x = 8 + column * 30; x < 25 + column * 30; x++) {
            const index = (y * width + x) * 4;
            pixels[index] = 16;
            pixels[index + 1] = 16;
            pixels[index + 2] = 16;
          }
        }
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${buffer.toString('base64')}`,
      artworkStyle: 'logo',
    }));
    const data = await response.json();
    const group = getThreadGroup(data.svg, '#101010');
    const paths = group.match(/<path[^>]*data-stitch-role="fill-region"[^>]*>/g) ?? [];

    expect(response.status).toBe(200);
    expect(data.detectedColors).toEqual(['#101010']);
    expect(paths).toHaveLength(156);
  });

  it('collapses dark-gray wordmark edge aliases while preserving a chromatic logo accent', async () => {
    const imageData = await createBlackHeavyLogoImageDataUrl();
    const response = await POST(buildRequest({ imageData, artworkStyle: 'logo' }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).not.toContain('#606060');
    expect(data.detectedColors).toContain('#000000');
    expect(data.detectedColors).toContain('#3593f9');
  });

  it('collapses neutral wordmark edge shades without losing a large red logo region', async () => {
    const imageData = await createChromaticWordmarkWithNeutralAliasImageDataUrl();
    const response = await POST(buildRequest({ imageData, artworkStyle: 'logo' }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).toContain('#000000');
    expect(data.detectedColors).not.toContain('#404040');
    expect(data.detectedColors).toContain('#ca3633');
    expect(data.detectedColors).not.toContain('#ffffff');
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

  it('preserves substantial distinct fills within one hue family', async () => {
    const imageData = await createTwoShadeGreenLogoImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).toEqual(expect.arrayContaining(['#426c53', '#6d9c8c']));
  });

  it('retains the Mountain Badge greens and pale tinted sky', async () => {
    const image = await readFile('public/samples/mountain-badge.png');
    const potraceTrace = jest.requireMock('potrace').trace as jest.Mock;
    potraceTrace.mockClear();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${image.toString('base64')}`,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).toEqual(expect.arrayContaining(['#426c53', '#6d9c8c', '#e8f0e9', '#ffffff']));
    const whiteHighlightGroup = getThreadGroup(data.svg, '#ffffff');
    expect(whiteHighlightGroup).toContain('data-source-region-role="highlight"');
    expect(whiteHighlightGroup).toContain('data-fill-mode="solid"');
    expect(whiteHighlightGroup).toContain('data-stitch-role="fill-region"');
    const navyGroup = getThreadGroup(data.svg, '#24384a');
    expect(navyGroup).toContain('data-source-region-role="outline"');
    expect(navyGroup).not.toContain('data-source-region-role="fill"');
    const navyOutlineCenterlines = navyGroup.match(/<path[^>]*src-outline-divider-[^>]*>/g) ?? [];
    expect(navyOutlineCenterlines.length).toBeGreaterThan(0);
    expect(navyOutlineCenterlines.every(path => path.includes('fill="none"') && path.includes('stroke="#24384a"'))).toBe(true);
    const navyOutlinePoints = navyOutlineCenterlines.flatMap(path => {
      const pathData = path.match(/\sd="([^"]+)"/)?.[1] ?? '';
      return [...pathData.matchAll(/(?:M|L)\s*([\d.]+)\s+([\d.]+)/g)]
        .map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
    });
    const hasCircleArc = (minAngle: number, maxAngle: number) => navyOutlinePoints.some(point => {
      const radius = Math.hypot(point.x - 250, point.y - 250);
      const angle = Math.atan2(point.y - 250, point.x - 250) * 180 / Math.PI;
      return radius >= 200 && radius <= 225 && angle >= minAngle && angle <= maxAngle;
    });
    expect(hasCircleArc(135, 165)).toBe(true);
    expect(hasCircleArc(15, 45)).toBe(true);
    const canonicalCircle = navyOutlineCenterlines.find(path => path.includes('src-outline-divider-24384a-circle'));
    expect(canonicalCircle).toBeDefined();
    expect(canonicalCircle).toMatch(/data-source-outline-width="[\d.]+"/);
    const measuredOutlineWidths = navyOutlineCenterlines.map(path => Number(path.match(/data-source-outline-width="([\d.]+)"/)?.[1]));
    const sortedOutlineWidths = [...measuredOutlineWidths].sort((a, b) => a - b);
    const medianOutlineWidth = sortedOutlineWidths[Math.floor(sortedOutlineWidths.length / 2)];
    const circleOutlineWidth = Number(canonicalCircle?.match(/data-source-outline-width="([\d.]+)"/)?.[1]);
    expect(Math.abs(circleOutlineWidth - medianOutlineWidth)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...measuredOutlineWidths)).toBeLessThanOrEqual(medianOutlineWidth * 1.25 + 0.5);
    expect(navyOutlineCenterlines.some(path => (
      !path.includes('src-outline-divider-24384a-circle')
      && /data-source-outline-width="[\d.]+"/.test(path)
    ))).toBe(true);
    const canonicalCircleData = canonicalCircle?.match(/\sd="([^"]+)"/)?.[1] ?? '';
    expect(canonicalCircleData.match(/\bA\b/g)).toHaveLength(2);
    const canonicalCirclePoints = flattenPath(canonicalCircleData)[0] ?? [];
    const circleCenterX = (Math.min(...canonicalCirclePoints.map(point => point.x)) + Math.max(...canonicalCirclePoints.map(point => point.x))) / 2;
    const circleCenterY = (Math.min(...canonicalCirclePoints.map(point => point.y)) + Math.max(...canonicalCirclePoints.map(point => point.y))) / 2;
    const circleRadii = canonicalCirclePoints.map(point => Math.hypot(point.x - circleCenterX, point.y - circleCenterY));
    expect(canonicalCirclePoints.length).toBeGreaterThan(8);
    expect(Math.max(...circleRadii) - Math.min(...circleRadii)).toBeLessThan(0.5);
    const residualCircleBins = new Set<number>();
    for (const path of navyOutlineCenterlines) {
      if (path === canonicalCircle) continue;
      const pathData = path.match(/\sd="([^"]+)"/)?.[1] ?? '';
      for (const polyline of flattenPath(pathData)) {
        for (const point of polyline) {
          const radius = Math.hypot(point.x - 250, point.y - 250);
          const angle = (Math.atan2(point.y - 250, point.x - 250) + Math.PI * 2) % (Math.PI * 2);
          if (radius >= 200 && radius <= 225) residualCircleBins.add(Math.floor(angle / (Math.PI * 2) * 72));
        }
      }
    }
    expect(residualCircleBins.size).toBeLessThan(20);

    const traceCalls = potraceTrace.mock.calls as Array<[Buffer, { color: string }] >;
    const traceColorClaimsSun = async (color: string) => {
      for (const [maskPng, options] of traceCalls) {
        if (options.color.toLowerCase() !== color) continue;
        const { data: mask, info } = await sharp(maskPng).raw().toBuffer({ resolveWithObject: true });
        const sunIndex = (145 * info.width + 350) * info.channels;
        if (mask[sunIndex] === 0) return true;
      }
      return false;
    };

    expect(await traceColorClaimsSun('#edb84c')).toBe(true);
    expect(await traceColorClaimsSun('#d7835f')).toBe(false);
  });

  it('keeps measured source widths on dark outlines in cartoon traces', async () => {
    const image = await readFile('public/samples/mountain-badge.png');
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${image.toString('base64')}`,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      perceptionCategoryHint: 'cartoon',
    }));
    const data = await response.json();
    const navyGroup = getThreadGroup(data.svg, '#24384a');
    const sourceOutlinePaths = navyGroup.match(/<path[^>]*data-stitch-role="source-outline"[^>]*>/g) ?? [];

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(sourceOutlinePaths.length).toBeGreaterThan(0);
    expect(sourceOutlinePaths.some(path => /data-source-outline-width="[\d.]+"/.test(path))).toBe(true);
  });

  it('preserves distinct warm colors in a flat logo', async () => {
    const imageData = await createWarmColorLogoImageDataUrl();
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
    expect(data.detectedColors).toEqual(expect.arrayContaining(['#c39479', '#f0bd52']));
  });

  it('groups antialias shades around slightly varied flat ink colors', async () => {
    const width = 160;
    const height = 100;
    const pixels = Buffer.alloc(width * height * 3, 255);
    const paint = (x: number, y: number, color: [number, number, number]) => {
      const index = (y * width + x) * 3;
      pixels[index] = color[0];
      pixels[index + 1] = color[1];
      pixels[index + 2] = color[2];
    };
    for (let y = 20; y < 80; y++) {
      for (let x = 12; x < 148; x++) {
        const red = x < 80;
        const edge = Math.min(y - 20, 79 - y, red ? x - 12 : x - 80, red ? 79 - x : 147 - x);
        const base = red ? [184, 14, 4] : [10, 81, 10];
        const ink = base.map((channel, index) => Math.max(0, Math.min(255,
          channel + ((x * 7 + y * 3 + index * 5) % 7) - 3))) as [number, number, number];
        const blend = edge === 0 ? 0.65 : edge === 1 ? 0.35 : edge === 2 ? 0.15 : 0;
        paint(x, y, ink.map(channel => Math.round(channel * (1 - blend) + 255 * blend)) as [number, number, number]);
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${buffer.toString('base64')}`,
      hoopWidth: 160,
      hoopHeight: 260,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    const inks = data.detectedColors.filter((color: string) => color.toLowerCase() !== '#ffffff');
    expect(inks).toHaveLength(2);
    for (const pigment of [[184, 14, 4], [10, 81, 10]]) {
      const matched = inks.find((hex: string) => pigment.every((channel, index) =>
        Math.abs(parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) - channel) <= 12));
      expect(matched).toBeDefined();
      expect(getThreadGroup(data.svg, matched!)).toContain('<path');
    }
  });

  it('traces separated red and green lettering as solid per-glyph fill regions', async () => {
    const width = 288;
    const height = 112;
    const pixels = Buffer.alloc(width * height * 3, 255);
    for (let glyph = 0; glyph < 8; glyph++) {
      for (const [row, color] of [[0, [185, 20, 4]], [1, [8, 76, 8]]] as const) {
        for (let y = 12 + row * 49; y < 44 + row * 49; y++) {
          for (let x = 10 + glyph * 35; x < 29 + glyph * 35; x++) {
            const offset = (y * width + x) * 3;
            const edge = Math.min(y - (12 + row * 49), 43 + row * 49 - y,
              x - (10 + glyph * 35), 28 + glyph * 35 - x);
            const blend = edge === 0 ? 0.35 : edge === 1 ? 0.12 : 0;
            for (let channel = 0; channel < 3; channel++) {
              pixels[offset + channel] = Math.round(color[channel] * (1 - blend) + 255 * blend);
            }
          }
        }
      }
    }
    // A softly shaded fabric counter must stay empty. With only red and green
    // in the palette, its near-neutral pixels otherwise classify as red.
    for (let y = 70; y < 80; y++) {
      for (let x = 15; x < 24; x++) {
        const offset = (y * width + x) * 3;
        pixels[offset] = 230;
        pixels[offset + 1] = 233;
        pixels[offset + 2] = 230;
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${buffer.toString('base64')}`,
      hoopWidth: 160,
      hoopHeight: 260,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).toHaveLength(2);
    expect(data.detectedColors).not.toContain('#ffffff');
    const fillPaths = data.svg.match(/<path[^>]*data-stitch-role="fill-region"[^>]*>/g) ?? [];
    expect(fillPaths.length).toBeGreaterThanOrEqual(12);
    expect(fillPaths.every((path: string) => path.includes('data-fill-mode="solid"'))).toBe(true);
    expect(data.svg).not.toContain('data-stitch-role="source-outline"');
    const counterPixel = await sharp(Buffer.from(data.svg))
      .extract({ left: 19, top: 74, width: 1, height: 1 })
      .ensureAlpha().raw().toBuffer();
    expect(counterPixel[3]).toBe(0);

    // A genuinely enclosed, substantial white mark still gets white thread.
    for (let y = 16; y < 40; y++) {
      for (let x = 13; x < 26; x++) {
        pixels.fill(255, (y * width + x) * 3, (y * width + x) * 3 + 3);
      }
    }
    const markedBuffer = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
    const markedResponse = await POST(buildRequest({
      imageData: `data:image/png;base64,${markedBuffer.toString('base64')}`,
      hoopWidth: 160,
      hoopHeight: 260,
      artworkStyle: 'logo',
    }));
    const marked = await markedResponse.json();
    expect(markedResponse.status).toBe(200);
    expect(marked.detectedColors).toContain('#ffffff');
    expect(getThreadGroup(marked.svg, '#ffffff')).toContain('<path');
  });

  it('keeps long multicolor wordmarks split into individual fill objects', async () => {
    const width = 1780;
    const height = 86;
    const pixels = Buffer.alloc(width * height * 3, 255);
    for (const [row, count, color] of [
      [0, 70, [185, 20, 4]],
      [1, 8, [8, 76, 8]],
    ] as const) {
      for (let glyph = 0; glyph < count; glyph++) {
        for (let y = 8 + row * 42; y < 36 + row * 42; y++) {
          for (let x = 10 + glyph * 25; x < 28 + glyph * 25; x++) {
            const offset = (y * width + x) * 3;
            for (let channel = 0; channel < 3; channel++) pixels[offset + channel] = color[channel];
          }
        }
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${buffer.toString('base64')}`,
      hoopWidth: 160,
      hoopHeight: 260,
      artworkStyle: 'logo',
    }));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.detectedColors).toHaveLength(2);
    const red = data.detectedColors.find((color: string) => {
      const r = parseInt(color.slice(1, 3), 16);
      const g = parseInt(color.slice(3, 5), 16);
      return r > g;
    });
    expect(red).toBeDefined();
    const redFills = getThreadGroup(data.svg, red!).match(/data-stitch-role="fill-region"/g) ?? [];
    expect(redFills.length).toBeGreaterThanOrEqual(65);
  });

  it.each([3, 4])('keeps %i unrelated flat inks while removing their edge shades', async (inkCount) => {
    const width = inkCount * 52 + 24;
    const height = 100;
    const pixels = Buffer.alloc(width * height * 3, 255);
    const pigments = [[27, 77, 148], [200, 88, 16], [71, 138, 45], [137, 55, 156]];
    for (let y = 18; y < 82; y++) {
      for (let x = 12; x < 12 + inkCount * 52; x++) {
        const band = Math.floor((x - 12) / 52);
        const edge = Math.min(y - 18, 81 - y, (x - 12) % 52, 51 - (x - 12) % 52);
        const blend = edge === 0 ? 0.65 : edge === 1 ? 0.35 : edge === 2 ? 0.15 : 0;
        const index = (y * width + x) * 3;
        for (let channel = 0; channel < 3; channel++) {
          const base = pigments[band][channel] + ((x * 7 + y * 3 + channel * 5) % 7) - 3;
          pixels[index + channel] = Math.round(base * (1 - blend) + 255 * blend);
        }
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
    const response = await POST(buildRequest({
      imageData: `data:image/png;base64,${buffer.toString('base64')}`,
      hoopWidth: 160,
      hoopHeight: 260,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    const inks = data.detectedColors.filter((color: string) => color.toLowerCase() !== '#ffffff');
    expect(inks).toHaveLength(inkCount);
    for (const pigment of pigments.slice(0, inkCount)) {
      const matched = inks.find((hex: string) => pigment.every((channel, index) =>
        Math.abs(parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) - channel) <= 12));
      expect(matched).toBeDefined();
      expect(getThreadGroup(data.svg, matched!)).toContain('<path');
    }
  });

  it('preserves Wildflower outline and fill regions for stitch planning', async () => {
    const sample = await readFile('public/samples/wildflower.png');
    const imageData = `data:image/png;base64,${sample.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).toEqual(expect.arrayContaining(['#e98679', '#f0bd52']));
    expect(data.detectedColors).not.toContain('#a06b49');
    expect(data.detectedColors).not.toContain('#c39479');
    const petalGroup = getThreadGroup(data.svg, '#e98679');
    const petalRegionIds = petalGroup.match(/data-source-region-ids="([^"]+)"/)?.[1].split(/\s+/) ?? [];
    expect(petalRegionIds).toHaveLength(6);
    const burgundyGroup = getThreadGroup(data.svg, '#6b3544');
    const burgundyOutline = burgundyGroup.match(/<path[^>]*data-source-region-role="outline"[^>]*>/g) ?? [];
    const petalDividers = burgundyOutline.filter((path: string) => path.includes('src-outline-divider-'));
    expect(petalDividers).toHaveLength(6);
    expect(petalDividers.every(path => path.includes('data-detail-mode="line"'))).toBe(true);
    expect(petalDividers.every(path => path.includes('fill="none"'))).toBe(true);
    expect(petalDividers.every(path => /data-source-outline-width="[\d.]+"/.test(path))).toBe(true);
    const dividerPaths = data.svg.match(/<path[^>]*src-outline-divider-[^>]*>/g) ?? [];
    expect(dividerPaths.every((path: string) => !path.includes('transform="translate('))).toBe(true);
    expect(dividerPaths.every((path: string) => Number(path.match(/\sd="M ([\d.]+)/)?.[1]) > 100)).toBe(true);
    expect(burgundyOutline.some(path => path.includes('src-outline-6b3544-'))).toBe(true);

    const pathDataForRole = (markup: string, role: 'fill' | 'outline') => (
      markup.match(new RegExp(`<path[^>]*data-source-region-role="${role}"[^>]*>`))?.[0]
        .match(/\bd="([^"]*)"/)?.[1] ?? ''
    );
    const petalPath = pathDataForRole(getThreadGroup(data.svg, '#e98679'), 'fill');
    const centerPath = pathDataForRole(getThreadGroup(data.svg, '#f0bd52'), 'fill');
    const leafPath = pathDataForRole(getThreadGroup(data.svg, '#80ad79'), 'fill');
    const foliage = getThreadGroup(data.svg, '#263b32');
    expect(petalPath).not.toBe('');
    expect(centerPath).not.toBe('');
    expect(leafPath).not.toBe('');
    expect(foliage).toContain('data-source-region-role="fill"');
    expect(foliage).not.toContain('src-outline-centerline-');
    expect(petalPath).toMatch(/^M/);
  });

  it('marks the Sailboat hull color as a fill region for stitch planning', async () => {
    const sample = await readFile('public/samples/sailboat.png');
    const imageData = `data:image/png;base64,${sample.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.detectedColors).toContain('#25394b');
    expect(data.detectedColors).toContain('#80adcf');
    const navyGroup = getThreadGroup(data.svg, '#25394b');
    expect(navyGroup).toMatch(/data-source-region-role="fill"/);
    const sailApex = (color: string) => {
      const fillPath = getThreadGroup(data.svg, color)
        .match(/<path[^>]*data-source-region-role="fill"[^>]*>/)?.[0] ?? '';
      const pathData = fillPath.match(/\sd="([^"]*)"/)?.[1] ?? '';
      const points = flattenPath(pathData).flat();
      const top = Math.min(...points.map(point => point.y));
      const topPoints = points.filter(point => point.y <= top + 1);
      return {
        top,
        width: Math.max(...topPoints.map(point => point.x)) - Math.min(...topPoints.map(point => point.x)),
      };
    };
    const leftSailApex = sailApex('#e98679');
    const rightSailApex = sailApex('#80adcf');
    expect(leftSailApex.top).toBeLessThan(160);
    expect(leftSailApex.width).toBeLessThan(12);
    expect(rightSailApex.top).toBeLessThan(165);
    expect(rightSailApex.width).toBeLessThan(12);
    const outlineCenterlines = navyGroup.match(/<path[^>]*src-outline-divider-[^>]*>/g) ?? [];
    expect(outlineCenterlines.some(path => path.includes('src-outline-divider-25394b-circle'))).toBe(false);
    const upperSailOutlinePointCount = outlineCenterlines
      .filter(path => {
        const pathData = path.match(/\sd="([^"]*)"/)?.[1] ?? '';
        const points = [...pathData.matchAll(/(?:M|L)\s*([\d.]+)\s+([\d.]+)/g)]
          .map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
        return points.some(point => point.x >= 180 && point.x <= 310 && point.y <= 180);
      })
      .reduce((total, path) => total + ([...path.matchAll(/(?:M|L)\s*[\d.]+\s+[\d.]+/g)].length), 0);
    expect(upperSailOutlinePointCount).toBeLessThan(100);
    const sunRingCenterlined = outlineCenterlines.some(path => {
      const pathData = path.match(/\sd="([^"]*)"/)?.[1] ?? '';
      const points = [...pathData.matchAll(/(?:M|L)\s*([\d.]+)\s+([\d.]+)/g)]
        .map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
      return points.some(point => point.x >= 315 && point.x <= 410 && point.y >= 60 && point.y <= 160);
    });
    expect(sunRingCenterlined).toBe(true);

    const embroideryObjects = adaptSvgToEmbroideryObjects({
      svgContent: data.svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });
    const wideSourceOutlines = embroideryObjects.filter((object) => (
      object.source.kind === 'centerline'
      && object.source.sourceRegionRole === 'outline'
      && (object.source.sourceOutlineWidthMm ?? 0) >= 1.1
    ));
    expect(wideSourceOutlines.length).toBeGreaterThan(0);
    expect(wideSourceOutlines.every((object) => (object.geometry.points?.filter((point) => point.jump).length ?? 0) >= 3)).toBe(true);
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

  it('treats opaque flat-logo neutral fringe and white counters as foreground/fabric', async () => {
    const imageData = await createGreenLogoWithNeutralFringeImageDataUrl();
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
    expect(data.detectedColors).toEqual(['#235d39']);
    expect(data.svg).not.toContain('data-thread-color="#c3c7c9"');
    expect(data.svg).not.toContain('data-thread-color="#ffffff"');
    expect(data.svg.match(/\bM\s*/g)?.length ?? 0).toBeGreaterThan(1);
  });

  it('preserves substantial enclosed white artwork in opaque chromatic logos', async () => {
    const width = 100;
    const height = 80;
    const pixels = Buffer.alloc(width * height * 4, 255);
    for (let y = 10; y < 70; y++) {
      for (let x = 15; x < 85; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = 35;
        pixels[i + 1] = 93;
        pixels[i + 2] = 57;
      }
    }
    for (let y = 24; y < 56; y++) {
      for (let x = 28; x < 72; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = 255;
        pixels[i + 1] = 255;
        pixels[i + 2] = 255;
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .jpeg()
      .toBuffer();
    const imageData = `data:image/jpeg;base64,${buffer.toString('base64')}`;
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

  it('preserves centered pupils in the flat outlined illustration profile', async () => {
    const imageData = await createFlatOutlinedEyeImageDataUrl();
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      traceProfile: 'flat-outlined-illustration',
    }));
    const data = await response.json();
    const pupilPaths = data.svg.match(/data-stitch-role="tiny-detail"/g) ?? [];

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(pupilPaths).toHaveLength(2);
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
    expect(getThreadGroup(data.svg, '#6c5945')).toContain('data-stitch-role="fill-region"');
    expect(getThreadGroup(data.svg, '#6c5945')).not.toContain('data-fill-mode="sparse"');
    expect(getThreadGroup(data.svg, '#1d1c1c')).toContain('data-fill-mode="solid"');
    expect(getThreadGroup(data.svg, '#1d1c1c')).toContain('data-stitch-role="underlay-fill"');
    expect(data.svg.indexOf('data-thread-color="#1d1c1c"')).toBeLessThan(data.svg.indexOf('data-thread-color="#8fb0c2"'));
    expect(data.svg.indexOf('data-thread-color="#1d1c1c"')).toBeLessThan(data.svg.indexOf('data-thread-color="#e65da9"'));
  });

  it('adds neutral hardware detail over cartoon clothing', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    const defaultTrace = potrace.trace.getMockImplementation();
    potrace.trace.mockImplementation((_input, options, callback) => {
      if (options?.color === '#c3c7c9') {
        callback(null, '<svg><path d="M42 62L60 62L60 76L42 76Z"/></svg>');
        return;
      }

      callback(null, '<svg><path d="M0 0L10 0L10 10L0 10Z"/></svg>');
    });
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
    try {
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
      expect(data.svg).toMatch(/<g id="color-hardware" data-thread-color="#c3c7c9">[\s\S]*data-stitch-role="source-detail"/);
      expect(data.svg.indexOf('data-thread-color="#c3c7c9"')).toBeGreaterThan(data.svg.indexOf('data-thread-color="#1d1c1c"'));
    } finally {
      potrace.trace.mockImplementation(defaultTrace);
    }
  });

  it('keeps neutral hardware out of detected cartoon eye whites while preserving lower hardware', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    const defaultTrace = potrace.trace.getMockImplementation();
    potrace.trace.mockImplementation((_input, options, callback) => {
      if (options?.color === '#c3c7c9') {
        callback(
          null,
          '<svg>'
            + '<path d="M92 84L122 84L122 112L92 112Z"/>'
            + '<path d="M82 170L135 170L135 215L82 215Z"/>'
            + '</svg>',
        );
        return;
      }

      callback(null, '<svg><path d="M0 0L10 0L10 10L0 10Z"/></svg>');
    });

    const width = 220;
    const height = 260;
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

    fillRect(32, 20, 188, 236, [126, 181, 207, 255]);
    fillRect(72, 72, 142, 124, [250, 250, 248, 255]);
    fillRect(94, 86, 120, 112, [190, 194, 196, 255]);
    fillRect(50, 156, 176, 232, [29, 28, 28, 255]);
    fillRect(82, 170, 135, 215, [190, 194, 196, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;

    try {
      const response = await POST(buildRequest({
        imageData,
        hoopWidth: 100,
        hoopHeight: 100,
        artworkStyle: 'cartoon_render',
        threadColors: ['#7eb5cf', '#1d1c1c', '#ffffff', '#c3c7c9'],
      }));
      const data = await response.json();
      const hardwareGroup = data.svg.match(/<g id="color-hardware" data-thread-color="#c3c7c9">([\s\S]*?)<\/g>/)?.[1] ?? '';

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(hardwareGroup).not.toContain('M92 84L122 84L122 112L92 112Z');
      expect(hardwareGroup).toContain('M82 170L135 170L135 215L82 215Z');
    } finally {
      potrace.trace.mockImplementation(defaultTrace);
    }
  });

  it('renders compact upper neutral cartoon accessories with the dark thread', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    const defaultTrace = potrace.trace.getMockImplementation();
    potrace.trace.mockImplementation((_input, options, callback) => {
      if (options?.color === '#c3c7c9') {
        callback(
          null,
          '<svg>'
            + '<path d="M22 24L34 24L34 34L22 34Z"/>'
            + '<path d="M82 170L135 170L135 215L82 215Z"/>'
            + '</svg>',
        );
        return;
      }

      callback(null, '<svg><path d="M0 0L10 0L10 10L0 10Z"/></svg>');
    });

    const width = 220;
    const height = 260;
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

    fillRect(32, 20, 188, 236, [126, 181, 207, 255]);
    fillRect(22, 24, 34, 34, [190, 194, 196, 255]);
    fillRect(50, 156, 176, 232, [29, 28, 28, 255]);
    fillRect(82, 170, 135, 215, [190, 194, 196, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;

    try {
      const response = await POST(buildRequest({
        imageData,
        hoopWidth: 100,
        hoopHeight: 100,
        artworkStyle: 'cartoon_render',
        threadColors: ['#7eb5cf', '#1d1c1c', '#ffffff', '#c3c7c9'],
      }));
      const data = await response.json();
      const darkHardwareGroup = data.svg.match(/<g id="color-hardware-dark" data-thread-color="#1d1c1c">([\s\S]*?)<\/g>/)?.[1] ?? '';
      const neutralHardwareGroup = data.svg.match(/<g id="color-hardware" data-thread-color="#c3c7c9">([\s\S]*?)<\/g>/)?.[1] ?? '';

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(darkHardwareGroup).toContain('M22 24L34 24L34 34L22 34Z');
      expect(darkHardwareGroup).toContain('data-stitch-role="tiny-detail"');
      expect(neutralHardwareGroup).not.toContain('M22 24L34 24L34 34L22 34Z');
      expect(neutralHardwareGroup).toContain('M82 170L135 170L135 215L82 215Z');
    } finally {
      potrace.trace.mockImplementation(defaultTrace);
    }
  });

  it('keeps tall-character ear accessories dark while preserving lower body hardware', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    const defaultTrace = potrace.trace.getMockImplementation();
    potrace.trace.mockImplementation((_input, options, callback) => {
      if (options?.color === '#c3c7c9') {
        callback(
          null,
          '<svg>'
            + '<path d="M24 148L34 148L34 158L24 158Z"/>'
            + '<path d="M82 180L135 180L135 215L82 215Z"/>'
            + '</svg>',
        );
        return;
      }

      callback(null, '<svg><path d="M0 0L10 0L10 10L0 10Z"/></svg>');
    });

    const width = 220;
    const height = 240;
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

    fillRect(32, 20, 188, 230, [126, 181, 207, 255]);
    fillRect(24, 148, 34, 158, [190, 194, 196, 255]);
    fillRect(50, 166, 176, 232, [29, 28, 28, 255]);
    fillRect(82, 180, 135, 215, [190, 194, 196, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();

    try {
      const response = await POST(buildRequest({
        imageData: `data:image/png;base64,${buffer.toString('base64')}`,
        hoopWidth: 100,
        hoopHeight: 100,
        artworkStyle: 'cartoon_render',
        threadColors: ['#7eb5cf', '#1d1c1c', '#ffffff', '#c3c7c9'],
      }));
      const data = await response.json();
      const darkHardwareGroup = data.svg.match(/<g id="color-hardware-dark" data-thread-color="#1d1c1c">([\s\S]*?)<\/g>/)?.[1] ?? '';
      const neutralHardwareGroup = data.svg.match(/<g id="color-hardware" data-thread-color="#c3c7c9">([\s\S]*?)<\/g>/)?.[1] ?? '';

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(darkHardwareGroup).toContain('M24 148L34 148L34 158L24 158Z');
      expect(neutralHardwareGroup).not.toContain('M24 148L34 148L34 158L24 158Z');
      expect(neutralHardwareGroup).toContain('M82 180L135 180L135 215L82 215Z');
    } finally {
      potrace.trace.mockImplementation(defaultTrace);
    }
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

  it('drops eye-contained broad black outlines without erasing nearby glove linework', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    const defaultTrace = potrace.trace.getMockImplementation();
    potrace.trace.mockImplementation((_input, _options, callback) => {
      callback(null, '<svg><path d="M34 18L54 18L54 42L34 42Z M18 44L70 44L70 54L18 54Z"/></svg>');
    });

    const width = 96;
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

    fillRect(0, 0, width, height, [225, 40, 34, 255]);
    fillRect(30, 14, 58, 46, [246, 246, 244, 255]);
    fillRect(32, 18, 56, 44, [0, 0, 0, 255]);
    fillRect(8, 42, 82, 70, [246, 246, 244, 255]);
    fillRect(18, 44, 70, 54, [0, 0, 0, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#000000', '#e61e18', '#ffffff'],
    }));
    const data = await response.json();
    const profiledResponse = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#000000', '#e61e18', '#ffffff'],
      traceProfile: 'flat-outlined-illustration',
    }));
    const profiledData = await profiledResponse.json();
    potrace.trace.mockImplementation(defaultTrace);

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('cartoon_render');
    const sourceOutlinePaths = [...getThreadGroup(data.svg, '#000000').matchAll(/<path[^>]*data-stitch-role="source-outline"[^>]*>/g)]
      .map(match => match[0]);
    expect(sourceOutlinePaths.join('\n')).toContain('M18 44L70 44L70 54L18 54Z');
    expect(sourceOutlinePaths.join('\n')).not.toContain('M34 18L54 18L54 42L34 42Z');
    expect(profiledResponse.status).toBe(200);
    expect(profiledData.svg).toMatch(
      /<g id="color-\d+-compact-source-outlines" data-thread-color="#000000">[\s\S]*?data-stitch-role="source-outline"/,
    );
  });

  it('removes recovered duplicate glyphs without dropping nearby linework', () => {
    const primaryPaths = [
      '<path d="M0 0L20 0L20 20L0 20Z M6 6L14 6L14 14L6 14Z M24 0L64 0L64 8L24 8Z"/>',
    ];
    const counterDetail = '<path d="M7 7L13 7L13 13L7 13Z"/>';
    const counterParentDetail = '<path d="M1 1L19 1L19 19L1 19Z"/>';
    const exteriorDetail = '<path d="M1 1L4 1L4 4L1 4Z"/>';
    const nearbyDetail = '<path d="M22 6L28 6L28 12L22 12Z"/>';
    const broadLineDetail = '<path d="M24 0L64 0L64 8L24 8Z"/>';

    expect(reconcileRecoveredDetailsWithCounters(primaryPaths, [counterDetail, counterParentDetail, exteriorDetail, nearbyDetail, broadLineDetail]))
      .toEqual([exteriorDetail, nearbyDetail, broadLineDetail]);
  });

  it.each([
    {
      label: 'curved single-counter contour',
      primary: '<path d="M0 10C0 3 4 0 10 0C16 0 20 3 20 10C20 17 16 20 10 20C4 20 0 17 0 10Z M6 10C6 6 8 5 10 5C12 5 14 6 14 10C14 14 12 15 10 15C8 15 6 14 6 10Z"/>',
      parent: '<path d="M1 10C1 4 4 1 10 1C16 1 19 4 19 10C19 16 16 19 10 19C4 19 1 16 1 10Z"/>',
      recoveredCounters: ['<path d="M7 10C7 7 8 6 10 6C12 6 13 7 13 10C13 13 12 14 10 14C8 14 7 13 7 10Z"/>'],
    },
    {
      label: 'angular single-counter contour',
      primary: '<path d="M0 20L8 0L16 20L12 20L10 15L6 15L4 20Z M7 12L9 12L8 8Z"/>',
      parent: '<path d="M1 20L8 1L15 20L12 20L10 14L6 14L4 20Z"/>',
      recoveredCounters: ['<path d="M7.2 11.8L8.8 11.8L8 8.5Z"/>'],
    },
    {
      label: 'two-counter contour',
      primary: '<path d="M0 0L12 0L16 3L16 17L12 20L0 20Z M4 3L10 3L12 5L10 8L4 8Z M4 12L10 12L12 15L10 17L4 17Z"/>',
      parent: '<path d="M1 1L11 1L15 4L15 16L11 19L1 19Z"/>',
      recoveredCounters: [
        '<path d="M5 4L10 4L11 5L10 7L5 7Z"/>',
        '<path d="M5 13L10 13L11 15L10 16L5 16Z"/>',
      ],
    },
    {
      label: 'tailed curved contour',
      primary: '<path d="M0 10C0 3 4 0 10 0C16 0 20 3 20 10C20 17 16 20 10 20C4 20 0 17 0 10Z M6 10C6 6 8 5 10 5C12 5 14 6 14 10C14 14 12 15 10 15C8 15 6 14 6 10Z M13 15L22 22L18 23L11 17Z"/>',
      parent: '<path d="M1 10C1 4 4 1 10 1C16 1 19 4 19 10C19 16 16 19 10 19C4 19 1 16 1 10Z"/>',
      recoveredCounters: ['<path d="M7 10C7 7 8 6 10 6C12 6 13 7 13 10C13 13 12 14 10 14C8 14 7 13 7 10Z"/>'],
    },
  ])('removes duplicate $label recovery independent of font geometry', ({ primary, parent, recoveredCounters }) => {
    const reconciled = reconcileRecoveredDetailsWithCounters([primary], [parent, ...recoveredCounters]);

    expect(reconciled).toHaveLength(0);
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

  it('does not recover dark cool source details through bright blue cartoon accents', async () => {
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
    fillRect(28, 56, 76, 84, [0, 0, 0, 255]);
    fillRect(34, 64, 70, 68, [14, 63, 134, 255]);
    fillRect(20, 20, 30, 30, [37, 99, 235, 255]);

    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#7eb5cf', '#000000', '#2563eb'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(getThreadGroup(data.svg, '#000000')).toContain('data-fill-mode="solid"');
    expect(getThreadGroup(data.svg, '#2563eb')).not.toContain('data-stitch-role="source-detail"');
    expect(getThreadGroup(data.svg, '#2563eb')).not.toContain('fill="#000000"');
  });

  it('adds line overlays for thin cartoon shadow details', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    const defaultTrace = potrace.trace.getMockImplementation();
    potrace.trace.mockImplementation((_input, _options, callback) => {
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
    const profiledResponse = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'cartoon_render',
      threadColors: ['#32455c'],
      traceProfile: 'flat-outlined-illustration',
    }));
    const profiledData = await profiledResponse.json();
    potrace.trace.mockImplementation(defaultTrace);

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.traceMode).toBe('cartoon_render');
    expect(getThreadGroup(data.svg, '#32455c')).toContain('data-detail-mode="line"');
    expect(getThreadGroup(data.svg, '#32455c')).toContain('data-stitch-role="detail-line"');
    expect(getThreadGroup(data.svg, '#32455c')).toContain('fill="none" stroke="#32455c"');
    const detailLinePath = getThreadGroup(data.svg, '#32455c').match(/<path[^>]*data-stitch-role="detail-line"[^>]*>/)?.[0] ?? '';
    expect(detailLinePath).toContain('data-source-region-id=');
    expect(detailLinePath).toContain('data-source-region-role=');
    expect(profiledResponse.status).toBe(200);
    expect(profiledData.svg).toContain('data-trace-profile="flat-outlined-illustration"');
    expect(profiledData.svg).not.toContain('data-stitch-role="detail-line"');
  });

  it('uses the black thread for dark cartoon detail overlay lines when available', async () => {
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
      threadColors: ['#32455c', '#000000'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(getThreadGroup(data.svg, '#32455c')).toContain('data-detail-mode="line"');
    expect(getThreadGroup(data.svg, '#32455c')).toContain('fill="none" stroke="#000000"');
  });

  it('uses a dark solid source detail for compact cool cartoon accessories', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    const defaultTrace = potrace.trace.getMockImplementation();
    potrace.trace.mockImplementation((_input, options, callback) => {
      if (options?.color === '#32455c') {
        callback(null, '<svg><path d="M24 24L34 24L34 34L24 34Z"/></svg>');
        return;
      }
      callback(null, '<svg><path d="M0 0L10 0L10 10L0 10Z"/></svg>');
    });

    const width = 100;
    const height = 100;
    const pixels = Buffer.alloc(width * height * 4, 0);
    for (let y = 8; y < 92; y++) {
      for (let x = 8; x < 92; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = 126;
        pixels[i + 1] = 181;
        pixels[i + 2] = 207;
        pixels[i + 3] = 255;
      }
    }
    for (let y = 20; y < 38; y++) {
      for (let x = 20; x < 38; x++) {
        const i = (y * width + x) * 4;
        pixels[i] = 50;
        pixels[i + 1] = 69;
        pixels[i + 2] = 92;
        pixels[i + 3] = 255;
      }
    }
    const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const imageData = `data:image/png;base64,${buffer.toString('base64')}`;

    try {
      const response = await POST(buildRequest({
        imageData,
        hoopWidth: 100,
        hoopHeight: 100,
        artworkStyle: 'cartoon_render',
        threadColors: ['#7eb5cf', '#32455c', '#000000'],
      }));
      const data = await response.json();
      const blueGroup = getThreadGroup(data.svg, '#32455c');

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(blueGroup).toContain('fill="#000000"');
      expect(blueGroup).toContain('data-fill-mode="solid"');
      expect(blueGroup).toContain('data-stitch-role="tiny-detail"');
      expect(blueGroup).not.toContain('fill="none" stroke="#000000"');
    } finally {
      potrace.trace.mockImplementation(defaultTrace);
    }
  });

  it('uses the black thread for light neutral cartoon detail overlay lines', async () => {
    const potrace = jest.requireMock('potrace') as { trace: jest.Mock };
    potrace.trace.mockImplementationOnce((_input, _options, callback) => {
      callback(null, '<svg><path d="M0 0L16 0L16 3L0 3Z"/></svg>');
    });

    const width = 80;
    const height = 80;
    const pixels = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      pixels[i * 4] = 198;
      pixels[i * 4 + 1] = 202;
      pixels[i * 4 + 2] = 210;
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
      threadColors: ['#c6cad2', '#000000'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(getThreadGroup(data.svg, '#c6cad2')).toContain('data-detail-mode="line"');
    expect(getThreadGroup(data.svg, '#c6cad2')).toContain('fill="none" stroke="#000000"');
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
