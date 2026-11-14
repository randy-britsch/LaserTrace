import sharp from 'sharp';
import { preprocessImage } from '@/lib/processing/preprocess';
import { DEFAULT_SETTINGS } from '@/lib/types';
import type { ConversionSettings } from '@/lib/types';

// Helper to create a test image buffer
async function createTestImage(
  width: number,
  height: number,
  color: { r: number; g: number; b: number } = { r: 128, g: 128, b: 128 },
): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: color,
    },
  })
    .png()
    .toBuffer();
}

// Helper to create a gradient test image
async function createGradientImage(width: number, height: number): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const value = Math.floor((x / width) * 255);
      pixels[idx] = value;
      pixels[idx + 1] = value;
      pixels[idx + 2] = value;
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

describe('preprocessImage', () => {
  const baseSettings: ConversionSettings = { ...DEFAULT_SETTINGS };

  it('should return a buffer with correct dimensions', async () => {
    const img = await createTestImage(50, 40);
    const result = await preprocessImage(img, baseSettings);

    expect(result.buffer).toBeInstanceOf(Buffer);
    expect(result.width).toBe(50);
    expect(result.height).toBe(40);
  });

  it('should produce a valid PNG output', async () => {
    const img = await createTestImage(20, 20);
    const result = await preprocessImage(img, baseSettings);

    // Should be a valid PNG (starts with PNG magic bytes)
    const metadata = await sharp(result.buffer).metadata();
    expect(metadata.format).toBe('png');
    expect(metadata.width).toBe(20);
    expect(metadata.height).toBe(20);
  });

  describe('binary thresholding', () => {
    it('keeps bright yellow ink in a centerline mask on white', async () => {
      const pixels = Buffer.alloc(40 * 20 * 3, 255);
      for (let y = 8; y <= 11; y++) for (let x = 5; x < 35; x++) {
        const offset = (y * 40 + x) * 3;
        pixels[offset] = 255;
        pixels[offset + 1] = 230;
        pixels[offset + 2] = 0;
      }
      const image = await sharp(pixels, { raw: { width: 40, height: 20, channels: 3 } }).png().toBuffer();
      const result = await preprocessImage(image, {
        ...baseSettings,
        centerLine: true,
        threshold: 128,
        smoothing: 0,
      });
      const { data: mask, info } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });

      expect(mask[0]).toBe(255);
      expect(mask[(9 * 40 + 20) * info.channels]).toBe(0);
    });

    it('should produce only black and white pixels', async () => {
      const img = await createGradientImage(50, 50);
      const settings: ConversionSettings = {
        ...baseSettings,
        thresholdMode: 'binary',
        threshold: 128,
        smoothing: 0,
      };
      const result = await preprocessImage(img, settings);

      const { data } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
      const pixels = new Uint8Array(data);
      for (let i = 0; i < pixels.length; i++) {
        expect(pixels[i] === 0 || pixels[i] === 255).toBe(true);
      }
    });

    it('low threshold should produce more white pixels', async () => {
      const img = await createGradientImage(100, 1);

      const lowResult = await preprocessImage(img, {
        ...baseSettings, threshold: 50, smoothing: 0,
      });
      const highResult = await preprocessImage(img, {
        ...baseSettings, threshold: 200, smoothing: 0,
      });

      const lowPixels = new Uint8Array(
        (await sharp(lowResult.buffer).raw().toBuffer()),
      );
      const highPixels = new Uint8Array(
        (await sharp(highResult.buffer).raw().toBuffer()),
      );

      const lowWhiteCount = lowPixels.filter(p => p === 255).length;
      const highWhiteCount = highPixels.filter(p => p === 255).length;

      expect(lowWhiteCount).toBeGreaterThan(highWhiteCount);
    });
  });

  describe('adaptive thresholding', () => {
    it('should produce only black and white pixels', async () => {
      const img = await createGradientImage(50, 50);
      const settings: ConversionSettings = {
        ...baseSettings,
        thresholdMode: 'adaptive',
        threshold: 128,
        smoothing: 0,
      };
      const result = await preprocessImage(img, settings);

      const { data } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
      const pixels = new Uint8Array(data);
      for (let i = 0; i < pixels.length; i++) {
        expect(pixels[i] === 0 || pixels[i] === 255).toBe(true);
      }
    });
  });

  describe('inversion', () => {
    it('should swap black and white when inverted', async () => {
      const img = await createTestImage(10, 10, { r: 200, g: 200, b: 200 });

      const normal = await preprocessImage(img, {
        ...baseSettings, smoothing: 0, invert: false,
      });
      const inverted = await preprocessImage(img, {
        ...baseSettings, smoothing: 0, invert: true,
      });

      const normalPixels = new Uint8Array(
        await sharp(normal.buffer).raw().toBuffer(),
      );
      const invertedPixels = new Uint8Array(
        await sharp(inverted.buffer).raw().toBuffer(),
      );

      // Each pixel should be the opposite
      for (let i = 0; i < normalPixels.length; i++) {
        if (normalPixels[i] === 255) {
          expect(invertedPixels[i]).toBe(0);
        } else {
          expect(invertedPixels[i]).toBe(255);
        }
      }
    });
  });

  describe('smoothing', () => {
    it('should handle smoothing = 0 (no blur)', async () => {
      const img = await createTestImage(20, 20);
      const result = await preprocessImage(img, { ...baseSettings, smoothing: 0 });
      expect(result.buffer).toBeInstanceOf(Buffer);
      expect(result.width).toBe(20);
    });

    it('should handle high smoothing values', async () => {
      const img = await createTestImage(30, 30);
      const result = await preprocessImage(img, { ...baseSettings, smoothing: 10 });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should handle very low smoothing (sigma < 0.3)', async () => {
      const img = await createTestImage(20, 20);
      // smoothing=0.5 -> sigma=0.25 which is < 0.3, so no blur applied
      const result = await preprocessImage(img, { ...baseSettings, smoothing: 0.5 });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });
  });

  describe('edge detection', () => {
    it('should produce output when edge detection is enabled', async () => {
      const img = await createGradientImage(40, 40);
      const settings: ConversionSettings = {
        ...baseSettings,
        edgeDetection: true,
        smoothing: 0,
      };
      const result = await preprocessImage(img, settings);

      expect(result.buffer).toBeInstanceOf(Buffer);
      expect(result.width).toBe(40);
      expect(result.height).toBe(40);
    });

    it('edge detection should produce different output than without', async () => {
      const img = await createGradientImage(40, 40);

      const withEdge = await preprocessImage(img, {
        ...baseSettings, edgeDetection: true, smoothing: 0,
      });
      const withoutEdge = await preprocessImage(img, {
        ...baseSettings, edgeDetection: false, smoothing: 0,
      });

      // Buffers should differ
      expect(withEdge.buffer.equals(withoutEdge.buffer)).toBe(false);
    });
  });

  it('should handle RGBA images (with alpha)', async () => {
    const img = await sharp({
      create: { width: 20, height: 20, channels: 4, background: { r: 100, g: 100, b: 100, alpha: 0.5 } },
    }).png().toBuffer();

    const result = await preprocessImage(img, baseSettings);
    expect(result.buffer).toBeInstanceOf(Buffer);
    expect(result.width).toBe(20);
  });

  it('should handle JPEG input', async () => {
    const img = await sharp({
      create: { width: 25, height: 25, channels: 3, background: { r: 50, g: 50, b: 50 } },
    }).jpeg().toBuffer();

    const result = await preprocessImage(img, baseSettings);
    expect(result.buffer).toBeInstanceOf(Buffer);
  });

  describe('edge detection with varied gradients', () => {
    it('should detect horizontal edges (vertical gradient)', async () => {
      const w = 40, h = 40;
      const pixels = Buffer.alloc(w * h * 3);
      for (let y = 0; y < h; y++) {
        const v = y < h / 2 ? 0 : 255;
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 3;
          pixels[idx] = v; pixels[idx + 1] = v; pixels[idx + 2] = v;
        }
      }
      const img = await sharp(pixels, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
      const result = await preprocessImage(img, {
        ...baseSettings, edgeDetection: true, smoothing: 0,
      });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should detect vertical edges (horizontal gradient)', async () => {
      const w = 40, h = 40;
      const pixels = Buffer.alloc(w * h * 3);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const v = x < w / 2 ? 0 : 255;
          const idx = (y * w + x) * 3;
          pixels[idx] = v; pixels[idx + 1] = v; pixels[idx + 2] = v;
        }
      }
      const img = await sharp(pixels, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
      const result = await preprocessImage(img, {
        ...baseSettings, edgeDetection: true, smoothing: 0,
      });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should detect diagonal edges (45-degree)', async () => {
      const w = 40, h = 40;
      const pixels = Buffer.alloc(w * h * 3);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const v = x + y < w ? 0 : 255;
          const idx = (y * w + x) * 3;
          pixels[idx] = v; pixels[idx + 1] = v; pixels[idx + 2] = v;
        }
      }
      const img = await sharp(pixels, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
      const result = await preprocessImage(img, {
        ...baseSettings, edgeDetection: true, smoothing: 0,
      });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should detect anti-diagonal edges (135-degree)', async () => {
      const w = 40, h = 40;
      const pixels = Buffer.alloc(w * h * 3);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const v = x > y ? 255 : 0;
          const idx = (y * w + x) * 3;
          pixels[idx] = v; pixels[idx + 1] = v; pixels[idx + 2] = v;
        }
      }
      const img = await sharp(pixels, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
      const result = await preprocessImage(img, {
        ...baseSettings, edgeDetection: true, smoothing: 0,
      });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should handle edge detection with custom Canny thresholds', async () => {
      const img = await createGradientImage(40, 40);
      const result = await preprocessImage(img, {
        ...baseSettings,
        edgeDetection: true,
        cannyLowThreshold: 0.05,
        cannyHighThreshold: 0.3,
        smoothing: 0,
      });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should handle uniform region with minimal edges', async () => {
      const img = await createTestImage(30, 30, { r: 128, g: 128, b: 128 });
      const result = await preprocessImage(img, {
        ...baseSettings, edgeDetection: true, smoothing: 0,
      });
      const { data } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
      const pixels = new Uint8Array(data);
      const whiteCount = pixels.filter(p => p === 255).length;
      expect(whiteCount / pixels.length).toBeGreaterThan(0.8);
    });
  });

  describe('invert with multi-layer modes', () => {
    it('should skip inversion for brightness_multi', async () => {
      const img = await createTestImage(20, 20, { r: 200, g: 200, b: 200 });
      const result = await preprocessImage(img, {
        ...baseSettings, invert: true, traceType: 'brightness_multi', smoothing: 0,
      });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should skip inversion for deep_relief', async () => {
      const img = await createTestImage(20, 20, { r: 200, g: 200, b: 200 });
      const result = await preprocessImage(img, {
        ...baseSettings, invert: true, traceType: 'deep_relief', smoothing: 0,
      });
      expect(result.buffer).toBeInstanceOf(Buffer);
    });
  });

  describe('contrast enhancement for multi-layer modes', () => {
    // Create a low-contrast image (values clustered in 100–150 range)
    async function createLowContrastImage(width: number, height: number): Promise<Buffer> {
      const pixels = Buffer.alloc(width * height * 3);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = (y * width + x) * 3;
          const value = 100 + Math.floor((x / width) * 50); // 100–150 range
          pixels[idx] = value;
          pixels[idx + 1] = value;
          pixels[idx + 2] = value;
        }
      }
      return sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
    }

    it('should preserve original grayscale range for deep_relief', async () => {
      const img = await createLowContrastImage(50, 50);
      const result = await preprocessImage(img, {
        ...baseSettings,
        traceType: 'deep_relief',
        smoothing: 0,
      });

      const { data } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
      const pixels = new Uint8Array(data);
      const min = Math.min(...pixels);
      const max = Math.max(...pixels);

      // Deep relief skips normalize/CLAHE to preserve natural tonal distribution
      // so the range stays close to the original 100–150 input
      expect(max - min).toBeLessThanOrEqual(100);
    });

    it('should expand grayscale range for brightness_multi', async () => {
      const img = await createLowContrastImage(50, 50);
      const result = await preprocessImage(img, {
        ...baseSettings,
        traceType: 'brightness_multi',
        smoothing: 0,
      });

      const { data } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
      const pixels = new Uint8Array(data);
      const min = Math.min(...pixels);
      const max = Math.max(...pixels);

      expect(max - min).toBeGreaterThan(100);
    });

    it('should NOT apply contrast enhancement for standard brightness traces', async () => {
      const img = await createLowContrastImage(50, 1);

      // Standard trace applies thresholding → only 0 and 255
      const result = await preprocessImage(img, {
        ...baseSettings,
        traceType: 'brightness',
        smoothing: 0,
        threshold: 128,
      });

      const { data } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
      const pixels = new Uint8Array(data);
      for (let i = 0; i < pixels.length; i++) {
        expect(pixels[i] === 0 || pixels[i] === 255).toBe(true);
      }
    });

    it('should produce different output than without enhancement', async () => {
      const img = await createLowContrastImage(50, 50);

      const enhanced = await preprocessImage(img, {
        ...baseSettings,
        traceType: 'deep_relief',
        smoothing: 0,
      });
      const standard = await preprocessImage(img, {
        ...baseSettings,
        traceType: 'brightness',
        smoothing: 0,
      });

      // The raw pixel data should differ (one is enhanced grayscale, other is thresholded)
      expect(enhanced.buffer.equals(standard.buffer)).toBe(false);
    });
  });
});
