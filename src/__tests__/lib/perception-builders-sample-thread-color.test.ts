import sharp from 'sharp';
import {
  decodeImageToRgba,
  sampleMedianRgb,
  rgbToHex,
} from '@/lib/perception/builders/utils/sample-thread-color';

async function solidPng(rgb: [number, number, number], w = 20, h = 20): Promise<Buffer> {
  const channels = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    channels[i * 3] = rgb[0];
    channels[i * 3 + 1] = rgb[1];
    channels[i * 3 + 2] = rgb[2];
  }
  return sharp(Buffer.from(channels), { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

describe('builders/utils/sample-thread-color', () => {
  it('decodeImageToRgba returns rgba + dimensions', async () => {
    const png = await solidPng([255, 0, 0], 8, 6);
    const img = await decodeImageToRgba(png);
    expect(img.width).toBe(8);
    expect(img.height).toBe(6);
    expect(img.rgba.length).toBe(8 * 6 * 4);
    expect(img.rgba[0]).toBe(255);
    expect(img.rgba[1]).toBe(0);
    expect(img.rgba[2]).toBe(0);
  });

  it('sampleMedianRgb on a uniform image returns that color', async () => {
    const png = await solidPng([100, 150, 200], 20, 20);
    const img = await decodeImageToRgba(png);
    const { r, g, b } = sampleMedianRgb(img, { x: 10, y: 10 }, 2);
    expect([r, g, b]).toEqual([100, 150, 200]);
  });

  it('sampleMedianRgb clamps the patch to image bounds at edges', async () => {
    const png = await solidPng([50, 50, 50], 10, 10);
    const img = await decodeImageToRgba(png);
    const { r, g, b } = sampleMedianRgb(img, { x: 0, y: 0 }, 2);
    expect([r, g, b]).toEqual([50, 50, 50]);
  });

  it('rgbToHex formats lowercase 6-digit hex', () => {
    expect(rgbToHex({ r: 200, g: 50, b: 79 })).toBe('#c8324f');
    expect(rgbToHex({ r: 0, g: 0, b: 0 })).toBe('#000000');
    expect(rgbToHex({ r: 255, g: 255, b: 255 })).toBe('#ffffff');
  });
});
