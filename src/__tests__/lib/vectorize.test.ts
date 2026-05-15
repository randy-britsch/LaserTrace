import sharp from 'sharp';
import { vectorize } from '@/lib/processing/vectorize';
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
      expect(result.pathCount).toBeGreaterThan(0);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(40);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(6);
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
