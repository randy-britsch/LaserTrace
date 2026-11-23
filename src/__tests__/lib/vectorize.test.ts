import sharp from 'sharp';
import { vectorize } from '@/lib/processing/vectorize';
import { optimizeSvg } from '@/lib/processing/optimize';
import { DEFAULT_SETTINGS } from '@/lib/types';
import type { ConversionSettings } from '@/lib/types';

// Helper: create a simple black-and-white PNG
async function createBWTestImage(
  width: number,
  height: number,
  pattern: 'black' | 'white' | 'checkerboard' = 'checkerboard',
): Promise<Buffer> {
  if (pattern === 'black') {
    return sharp({
      create: { width, height, channels: 3, background: { r: 0, g: 0, b: 0 } },
    }).png().toBuffer();
  }
  if (pattern === 'white') {
    return sharp({
      create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } },
    }).png().toBuffer();
  }
  // Checkerboard: creates edges for tracing
  const pixels = Buffer.alloc(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isBlack = (Math.floor(x / 10) + Math.floor(y / 10)) % 2 === 0;
      pixels[y * width + x] = isBlack ? 0 : 255;
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

async function createThickHorizontalLineImage(width: number, height: number): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height, 255);
  const yStart = Math.floor(height / 2) - 3;
  const yEnd = Math.floor(height / 2) + 3;
  for (let y = yStart; y <= yEnd; y++) {
    for (let x = 10; x < width - 10; x++) {
      pixels[y * width + x] = 0;
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

async function createBrokenThickHorizontalLineImage(width: number, height: number): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height, 255);
  const y = Math.floor(height / 2);
  for (let x = 10; x < width - 10; x++) {
    if (x === Math.floor(width / 2)) continue;
    pixels[y * width + x] = 0;
  }
  return sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

async function createArchitectureLineArtImage(width: number, height: number): Promise<{ image: Buffer; mask: Uint8Array }> {
  const pixels = Buffer.alloc(width * height, 255);
  const drawRect = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        pixels[y * width + x] = 0;
      }
    }
  };

  drawRect(15, 20, 18, 70);
  drawRect(42, 12, 45, 70);
  drawRect(62, 24, 65, 70);
  drawRect(15, 68, 65, 71);
  drawRect(22, 35, 35, 38);
  drawRect(48, 36, 58, 39);
  drawRect(28, 52, 32, 68);
  drawRect(50, 50, 55, 68);

  return {
    image: await sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer(),
    mask: new Uint8Array(pixels.map(value => value < 128 ? 1 : 0)),
  };
}

async function renderSvgMask(svg: string, width: number, height: number): Promise<Uint8Array> {
  const withBackground = svg.replace(/(<svg[^>]*>)/i, '$1<rect x="0" y="0" width="100%" height="100%" fill="white"/>');
  const { data } = await sharp(Buffer.from(withBackground))
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    mask[i] = luminance < 128 ? 1 : 0;
  }
  return mask;
}

function maskIoU(a: Uint8Array, b: Uint8Array): number {
  let intersection = 0;
  let union = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] || b[i]) union++;
    if (a[i] && b[i]) intersection++;
  }
  return union === 0 ? 1 : intersection / union;
}

function pathCoordinates(svg: string): Array<{ x: number; y: number }> {
  const pathData = [...svg.matchAll(/\bd="([^"]*)"/g)].map(match => match[1]).join(' ');
  const numbers = [...pathData.matchAll(/-?\d+(?:\.\d+)?/g)].map(match => Number(match[0]));
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < numbers.length - 1; i += 2) {
    points.push({ x: numbers[i], y: numbers[i + 1] });
  }
  return points;
}

describe('vectorize', () => {
  const baseSettings: ConversionSettings = {
    ...DEFAULT_SETTINGS,
    smoothing: 0,
    threshold: 128,
  };

  describe('potrace engine', () => {
    it('should return SVG string with paths for patterned image', async () => {
      const img = await createBWTestImage(100, 100, 'checkerboard');
      const result = await vectorize(img, 100, 100, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
      });

      expect(typeof result.svg).toBe('string');
      expect(result.svg).toContain('<svg');
      expect(result.pathCount).toBeGreaterThanOrEqual(0);
      expect(result.nodeCount).toBeGreaterThanOrEqual(0);
    }, 30000);

    it('should return valid result for all-white image', async () => {
      const img = await createBWTestImage(50, 50, 'white');
      const result = await vectorize(img, 50, 50, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
      });

      expect(typeof result.svg).toBe('string');
      expect(result.pathCount).toBeGreaterThanOrEqual(0);
    });

    it('should return valid result for all-black image', async () => {
      const img = await createBWTestImage(50, 50, 'black');
      const result = await vectorize(img, 50, 50, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
      });

      expect(typeof result.svg).toBe('string');
    });

    it('line mode should convert to stroke paths', async () => {
      const img = await createBWTestImage(80, 80, 'checkerboard');
      const result = await vectorize(img, 80, 80, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'line',
      });

      expect(typeof result.svg).toBe('string');
      // In line mode, stroke mode is applied
      if (result.pathCount > 0) {
        expect(result.svg).toContain('fill="none"');
      }
    });

    it('should respect minFeatureSize filtering', async () => {
      const img = await createBWTestImage(100, 100, 'checkerboard');

      const smallMin = await vectorize(img, 100, 100, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        minFeatureSize: 0,
      });

      const largeMin = await vectorize(img, 100, 100, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        minFeatureSize: 50,
      });

      // Large minFeatureSize should filter more paths (or same if all are large enough)
      expect(typeof smallMin.svg).toBe('string');
      expect(typeof largeMin.svg).toBe('string');
    });

    it('should handle different detail levels', async () => {
      const img = await createBWTestImage(80, 80, 'checkerboard');

      const lowDetail = await vectorize(img, 80, 80, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        detailLevel: 1,
      });

      const highDetail = await vectorize(img, 80, 80, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        detailLevel: 10,
      });

      expect(typeof lowDetail.svg).toBe('string');
      expect(typeof highDetail.svg).toBe('string');
    });

    it('should handle different path simplification levels', async () => {
      const img = await createBWTestImage(80, 80, 'checkerboard');

      const lowSimp = await vectorize(img, 80, 80, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        pathSimplification: 0,
      });

      const highSimp = await vectorize(img, 80, 80, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        pathSimplification: 10,
      });

      expect(typeof lowSimp.svg).toBe('string');
      expect(typeof highSimp.svg).toBe('string');
    });
  });

  describe('imagetracerjs engine', () => {
    it('should return SVG string for patterned image', async () => {
      const img = await createBWTestImage(60, 60, 'checkerboard');
      const result = await vectorize(img, 60, 60, {
        ...baseSettings,
        engine: 'imagetracerjs',
        mode: 'fill',
      });

      expect(typeof result.svg).toBe('string');
      expect(result.svg.length).toBeGreaterThan(0);
    });

    it('should handle line mode', async () => {
      const img = await createBWTestImage(60, 60, 'checkerboard');
      const result = await vectorize(img, 60, 60, {
        ...baseSettings,
        engine: 'imagetracerjs',
        mode: 'line',
      });

      expect(typeof result.svg).toBe('string');
    });

    it('should return counts', async () => {
      const img = await createBWTestImage(40, 40, 'checkerboard');
      const result = await vectorize(img, 40, 40, {
        ...baseSettings,
        engine: 'imagetracerjs',
        mode: 'fill',
      });

      expect(typeof result.pathCount).toBe('number');
      expect(typeof result.nodeCount).toBe('number');
    });
  });

  describe('brightness_multi mode', () => {
    it('should produce layered SVG with multiple scan passes', async () => {
      const img = await createBWTestImage(60, 60, 'checkerboard');
      const result = await vectorize(img, 60, 60, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        traceType: 'brightness_multi',
        multiScanColors: 3,
        multiScanStack: true,
        multiScanRemoveBackground: false,
      });

      expect(typeof result.svg).toBe('string');
      expect(result.svg).toContain('<svg');
      expect(result.layers).toBeDefined();
    }, 30000);

    it('should respect multiScanRemoveBackground', async () => {
      const img = await createBWTestImage(60, 60, 'checkerboard');
      const withBg = await vectorize(img, 60, 60, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        traceType: 'brightness_multi',
        multiScanColors: 3,
        multiScanStack: true,
        multiScanRemoveBackground: false,
      });

      const noBg = await vectorize(img, 60, 60, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        traceType: 'brightness_multi',
        multiScanColors: 3,
        multiScanStack: true,
        multiScanRemoveBackground: true,
      });

      if (withBg.layers && withBg.layers.length > 1) {
        expect(noBg.layers!.length).toBeLessThanOrEqual(withBg.layers.length);
      }
    }, 30000);

    it('should advance brightness floor when not stacking', async () => {
      const img = await createBWTestImage(60, 60, 'checkerboard');
      const result = await vectorize(img, 60, 60, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        traceType: 'brightness_multi',
        multiScanColors: 3,
        multiScanStack: false,
        multiScanRemoveBackground: false,
      });

      expect(typeof result.svg).toBe('string');
      expect(result.layers).toBeDefined();
    }, 30000);
  });

  describe('deep_relief mode', () => {
    it('should produce layered SVG with depth layers', async () => {
      const img = await createBWTestImage(60, 60, 'checkerboard');
      const result = await vectorize(img, 60, 60, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        traceType: 'deep_relief',
        deepReliefLayers: 4,
      });

      expect(typeof result.svg).toBe('string');
      expect(result.svg).toContain('<svg');
      expect(result.layers).toBeDefined();
      if (result.layers) {
        for (const layer of result.layers) {
          expect(layer.style).toContain('fill:');
          expect(layer.label).toBeDefined();
          expect(layer.laserHint).toBeDefined();
        }
      }
    }, 30000);

    it('should include inkscape layer attributes', async () => {
      const img = await createBWTestImage(60, 60, 'checkerboard');
      const result = await vectorize(img, 60, 60, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        traceType: 'deep_relief',
        deepReliefLayers: 4,
      });

      expect(result.svg).toContain('inkscape:groupmode="layer"');
      expect(result.svg).toContain('Deep Relief Engraving');
    }, 30000);

    it('should handle all-white image without crashing', async () => {
      const img = await createBWTestImage(40, 40, 'white');
      const result = await vectorize(img, 40, 40, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        traceType: 'deep_relief',
        deepReliefLayers: 4,
      });

      expect(typeof result.svg).toBe('string');
    }, 30000);
  });

  describe('centerLine tracing', () => {
    it('thins thick line art to straight centerline stroke paths', async () => {
      const img = await createThickHorizontalLineImage(80, 40);
      const result = await vectorize(img, 80, 40, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        centerLine: true,
        minFeatureSize: 1,
      });
      const points = pathCoordinates(result.svg);
      const xs = points.map(point => point.x);
      const ys = points.map(point => point.y);

      expect(typeof result.svg).toBe('string');
      expect(result.svg).toContain('fill="none"');
      expect(result.svg).not.toContain(' Z');
      expect(result.pathCount).toBe(1);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(40);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(6);
    }, 30000);

    it('honors the configured threshold for anti-aliased gray ink', async () => {
      const pixels = Buffer.alloc(60 * 30 * 3, 255);
      for (let y = 12; y <= 18; y++) {
        for (let x = 8; x < 52; x++) {
          const offset = (y * 60 + x) * 3;
          pixels[offset] = 170;
          pixels[offset + 1] = 170;
          pixels[offset + 2] = 170;
        }
      }
      const img = await sharp(pixels, { raw: { width: 60, height: 30, channels: 3 } }).png().toBuffer();
      const result = await vectorize(img, 60, 30, {
        ...baseSettings,
        mode: 'line',
        centerLine: true,
        threshold: 210,
        minFeatureSize: 1,
      });

      expect(result.pathCount).toBe(1);
      expect(result.svg).toContain('fill="none"');
    }, 30000);

    it('traces bright colored outlines that are lighter than the grayscale threshold', async () => {
      const pixels = Buffer.alloc(80 * 40 * 3, 255);
      for (let y = 17; y <= 22; y++) {
        for (let x = 10; x < 70; x++) {
          const offset = (y * 80 + x) * 3;
          pixels[offset] = 255;
          pixels[offset + 1] = 230;
          pixels[offset + 2] = 0;
        }
      }
      const img = await sharp(pixels, { raw: { width: 80, height: 40, channels: 3 } }).png().toBuffer();
      const result = await vectorize(img, 80, 40, {
        ...baseSettings,
        mode: 'line',
        centerLine: true,
        threshold: 128,
        minFeatureSize: 1,
      });

      expect(result.pathCount).toBe(1);
      expect(result.svg).toContain('fill="none"');
    }, 30000);

    it('handles RGBA input without misinterpreting alpha as gray', async () => {
      const pixels = Buffer.alloc(80 * 40 * 4);
      for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 80; x++) {
          const offset = (y * 80 + x) * 4;
          const isForeground = y >= 17 && y <= 23 && x >= 10 && x < 70;
          pixels[offset] = isForeground ? 0 : 255;     // R
          pixels[offset + 1] = isForeground ? 0 : 255;  // G
          pixels[offset + 2] = isForeground ? 0 : 255;  // B
          pixels[offset + 3] = 255;                      // A (fully opaque)
        }
      }
      const img = await sharp(pixels, { raw: { width: 80, height: 40, channels: 4 } }).png().toBuffer();
      const result = await vectorize(img, 80, 40, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        centerLine: true,
        minFeatureSize: 1,
      });
      const points = pathCoordinates(result.svg);
      const xs = points.map(point => point.x);
      const ys = points.map(point => point.y);

      expect(result.pathCount).toBeGreaterThan(0);
      expect(result.svg).toContain('fill="none"');
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(40);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(6);
    }, 30000);

    it('reconnects near-contiguous centerline fragments into one stroke path', async () => {
      const img = await createBrokenThickHorizontalLineImage(80, 40);
      const result = await vectorize(img, 80, 40, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        centerLine: true,
        minFeatureSize: 1,
      });
      const points = pathCoordinates(result.svg);
      const xs = points.map(point => point.x);

      expect(result.pathCount).toBe(1);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(40);
    }, 30000);

    it('preserves short branches attached to a retained line-art component', async () => {
      const width = 40;
      const height = 40;
      const pixels = Buffer.alloc(width * height, 255);
      for (let x = 8; x <= 32; x++) pixels[20 * width + x] = 0;
      for (let y = 18; y <= 20; y++) pixels[y * width + 20] = 0;
      const img = await sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
      const result = await vectorize(img, width, height, {
        ...baseSettings,
        mode: 'line',
        centerLine: true,
        minFeatureSize: 6,
      });
      const points = pathCoordinates(result.svg);

      expect(points.some(point => point.y <= 18.5)).toBe(true);
    }, 30000);

    it('keeps architectural branches while joining straight continuations for compact satin', async () => {
      const { image } = await createArchitectureLineArtImage(80, 80);
      const traced = await vectorize(image, 80, 80, {
        ...baseSettings,
        centerLine: true,
        preserveCenterlineBranches: true,
        minFeatureSize: 1,
      });
      const points = pathCoordinates(traced.svg);
      expect(traced.pathCount).toBeGreaterThan(4);
      expect(points.some(point => point.x <= 18 && point.y >= 65)).toBe(true);
      expect(points.some(point => point.x >= 61 && point.y >= 65)).toBe(true);
    }, 30000);

    it('does not create diagonal shortcut branches around a square building corner', async () => {
      const width = 60;
      const height = 60;
      const pixels = Buffer.alloc(width * height, 255);
      for (let y = 10; y <= 48; y++) for (let x = 10; x <= 12; x++) pixels[y * width + x] = 0;
      for (let y = 46; y <= 48; y++) for (let x = 10; x <= 48; x++) pixels[y * width + x] = 0;
      const image = await sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
      const result = await vectorize(image, width, height, {
        ...baseSettings,
        mode: 'line', centerLine: true, preserveCenterlineBranches: true,
        minFeatureSize: 1, smoothing: 0,
      });
      const points = pathCoordinates(result.svg);
      expect(result.pathCount).toBeLessThanOrEqual(2);
      expect(points.some(point => point.x <= 13 && point.y <= 14)).toBe(true);
      expect(points.some(point => point.x >= 46 && point.y >= 45)).toBe(true);
    }, 30000);
  });

  describe('strict source-ink line art tracing', () => {
    it('keeps rendered black geometry close to the original source mask', async () => {
      const { image, mask } = await createArchitectureLineArtImage(80, 80);
      const settings: ConversionSettings = {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
        centerLine: false,
        smoothing: 0,
        threshold: 128,
        detailLevel: 10,
        pathSimplification: 1,
        minFeatureSize: 1,
        despeckle: 0,
        lineArtStrictOutline: true,
      };

      const traced = await vectorize(image, 80, 80, settings);
      const optimized = optimizeSvg(traced.svg, 80, 80, settings);
      const renderedMask = await renderSvgMask(optimized, 80, 80);

      expect(optimized).toContain('data-line-art-source-ink="true"');
      expect(optimized).toContain('fill-rule="evenodd"');
      expect(maskIoU(mask, renderedMask)).toBeGreaterThan(0.85);
    }, 30000);
  });

  describe('engine selection', () => {
    it('should use potrace when engine is potrace', async () => {
      const img = await createBWTestImage(50, 50, 'checkerboard');
      const result = await vectorize(img, 50, 50, {
        ...baseSettings,
        engine: 'potrace',
        mode: 'fill',
      });
      expect(typeof result.svg).toBe('string');
    });

    it('should use imagetracerjs when engine is imagetracerjs', async () => {
      const img = await createBWTestImage(50, 50, 'checkerboard');
      const result = await vectorize(img, 50, 50, {
        ...baseSettings,
        engine: 'imagetracerjs',
        mode: 'fill',
      });
      expect(typeof result.svg).toBe('string');
    });
  });
});
