import sharp from 'sharp';
import { dominantLineColor } from '@/lib/processing/line-color';

it('retains bright colored ink instead of treating a white background as the thread color', async () => {
  const pixels = Buffer.alloc(80 * 40 * 3, 255);
  for (let y = 10; y < 30; y++) for (let x = 5; x < 75; x++) {
    const offset = (y * 80 + x) * 3;
    pixels[offset] = 255;
    pixels[offset + 1] = 220;
    pixels[offset + 2] = 0;
  }
  const image = await sharp(pixels, { raw: { width: 80, height: 40, channels: 3 } }).png().toBuffer();

  expect(await dominantLineColor(image)).toBe('#ffdc00');
});
