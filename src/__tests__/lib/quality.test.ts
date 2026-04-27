import sharp from 'sharp';
import { analyzeAndEnhanceImage } from '@/lib/processing/quality';

async function createCheckerImage(width: number, height: number, blockSize = 8): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const isDark = (Math.floor(x / blockSize) + Math.floor(y / blockSize)) % 2 === 0;
      const value = isDark ? 0 : 255;
      pixels[idx] = value;
      pixels[idx + 1] = value;
      pixels[idx + 2] = value;
    }
  }

  return sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

async function createLowContrastImage(width: number, height: number): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const value = 118 + Math.floor((x / width) * 8);
      pixels[idx] = value;
      pixels[idx + 1] = value;
      pixels[idx + 2] = value;
    }
  }

  return sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

describe('image quality analysis and enhancement', () => {
  it('upscales low-resolution sources before tracing', async () => {
    const image = await createCheckerImage(40, 30, 4);
    const result = await analyzeAndEnhanceImage(image);
    const metadata = await sharp(result.buffer).metadata();

    expect(result.quality.needsUpscale).toBe(true);
    expect(result.quality.upscaled).toBe(true);
    expect(result.quality.originalWidth).toBe(40);
    expect(result.quality.originalHeight).toBe(30);
    expect(result.quality.effectiveWidth).toBeGreaterThan(40);
    expect(result.quality.effectiveHeight).toBeGreaterThan(30);
    expect(metadata.width).toBe(result.quality.effectiveWidth);
    expect(metadata.height).toBe(result.quality.effectiveHeight);
  });

  it('does not upscale sufficiently large sources', async () => {
    const image = await createCheckerImage(640, 480, 24);
    const result = await analyzeAndEnhanceImage(image);

    expect(result.quality.needsUpscale).toBe(false);
    expect(result.quality.upscaled).toBe(false);
    expect(result.quality.effectiveWidth).toBe(640);
    expect(result.quality.effectiveHeight).toBe(480);
  });

  it('reports contrast problems separately from resolution upscaling', async () => {
    const image = await createLowContrastImage(500, 500);
    const result = await analyzeAndEnhanceImage(image);

    expect(result.quality.upscaled).toBe(false);
    expect(result.quality.contrastScore).toBeLessThan(35);
    expect(result.quality.reasons.some((reason) => reason.includes('Low contrast'))).toBe(true);
  });
});
