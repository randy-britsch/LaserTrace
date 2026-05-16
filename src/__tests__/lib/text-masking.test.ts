import sharp from 'sharp';
import { preprocessImage } from '@/lib/processing/preprocess';
import { DEFAULT_SETTINGS } from '@/lib/types';
import type { ConversionSettings } from '@/lib/types';

async function createTestImageWithDarkRect(
  width: number, height: number,
  rectX: number, rectY: number, rectW: number, rectH: number,
): Promise<Buffer> {
  const bg = await sharp({
    create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } },
  }).png().toBuffer();

  const darkRect = Buffer.alloc(rectW * rectH * 3, 0);
  const overlay = await sharp(darkRect, { raw: { width: rectW, height: rectH, channels: 3 } })
    .png().toBuffer();

  return sharp(bg)
    .composite([{ input: overlay, left: rectX, top: rectY }])
    .png().toBuffer();
}

describe('text masking in preprocessImage', () => {
  it('paints white over text mask regions before processing', async () => {
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);
    const settings: ConversionSettings = {
      ...DEFAULT_SETTINGS,
      textMasks: [{ x: 60, y: 40, width: 80, height: 20, padding: 5 }],
    };
    const result = await preprocessImage(img, settings);
    // sharp().raw() returns 3-channel RGB for PNG; use channels-aware indexing
    const { data: pixels, info } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
    // Center of masked region should be white
    const cx = 100, cy = 50;
    const idx = (cy * result.width + cx) * info.channels;
    expect(pixels[idx]).toBeGreaterThan(240);
  });

  it('does not modify image when textMasks is undefined', async () => {
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);
    const settings: ConversionSettings = { ...DEFAULT_SETTINGS };
    const result = await preprocessImage(img, settings);
    const { data: pixels, info } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
    const idx = (50 * result.width + 100) * info.channels;
    expect(pixels[idx]).toBeLessThan(128);
  });

  it('does not modify image when textMasks is empty array', async () => {
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);
    const settings: ConversionSettings = { ...DEFAULT_SETTINGS, textMasks: [] };
    const result = await preprocessImage(img, settings);
    const { data: pixels, info } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true });
    const idx = (50 * result.width + 100) * info.channels;
    expect(pixels[idx]).toBeLessThan(128);
  });
});
