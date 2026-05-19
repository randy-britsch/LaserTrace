import sharp from 'sharp';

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

async function applyTextMasks(
  imageBuffer: Buffer,
  textMasks: { x: number; y: number; width: number; height: number; padding: number }[],
): Promise<Buffer> {
  const meta = await sharp(imageBuffer).metadata();
  const imgW = meta.width ?? 0;
  const imgH = meta.height ?? 0;
  const composites: sharp.OverlayOptions[] = [];
  for (const mask of textMasks) {
    const pad = mask.padding || 0;
    const x = Math.max(0, Math.round(mask.x - pad));
    const y = Math.max(0, Math.round(mask.y - pad));
    const w = Math.min(imgW - x, Math.round(mask.width + pad * 2));
    const h = Math.min(imgH - y, Math.round(mask.height + pad * 2));
    if (w <= 0 || h <= 0) continue;
    const whiteBlock = await sharp({
      create: { width: w, height: h, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
    }).png().toBuffer();
    composites.push({ input: whiteBlock, left: x, top: y });
  }
  if (composites.length > 0) {
    return sharp(imageBuffer).composite(composites).toBuffer();
  }
  return imageBuffer;
}

describe('text masking', () => {
  it('paints white over text mask regions', async () => {
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);
    const result = await applyTextMasks(img, [{ x: 60, y: 40, width: 80, height: 20, padding: 5 }]);
    const { data: pixels, info } = await sharp(result).raw().toBuffer({ resolveWithObject: true });
    const cx = 100, cy = 50;
    const idx = (cy * info.width + cx) * info.channels;
    expect(pixels[idx]).toBeGreaterThan(240);
  });

  it('does not modify image when textMasks is empty array', async () => {
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);
    const result = await applyTextMasks(img, []);
    const { data: pixels, info } = await sharp(result).raw().toBuffer({ resolveWithObject: true });
    const idx = (50 * info.width + 100) * info.channels;
    expect(pixels[idx]).toBeLessThan(128);
  });

  it('preserves unmasked regions', async () => {
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);
    const result = await applyTextMasks(img, [{ x: 60, y: 40, width: 80, height: 20, padding: 0 }]);
    const { data: pixels, info } = await sharp(result).raw().toBuffer({ resolveWithObject: true });
    // Check a pixel outside the mask region — should still be white (background)
    const idx = (10 * info.width + 10) * info.channels;
    expect(pixels[idx]).toBeGreaterThan(240);
  });
});
