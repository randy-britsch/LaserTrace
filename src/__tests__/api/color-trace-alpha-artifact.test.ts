import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/color-trace/route';
import { hasNoisyTranslucentFringe } from '@/lib/embroidery/alpha-artifact-cleanup';

jest.setTimeout(30000);

it('traces flat opaque artwork without translucent color residue', async () => {
  const width = 128;
  const height = 128;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 25; y < 100; y++) {
    for (let x = 20; x < 108; x++) {
      if (x >= 62 && x < 68) continue;
      const i = (y * width + x) * 4;
      rgba[i] = x < 62 ? 190 : 20;
      rgba[i + 1] = x < 62 ? 20 : 140;
      rgba[i + 2] = 25;
      rgba[i + 3] = 255;
    }
  }
  for (let n = 0; n < 800; n++) {
    const x = 4 + (n % 120);
    const y = 3 + Math.floor(n / 120);
    const i = (y * width + x) * 4;
    rgba[i] = (n * 73) % 256;
    rgba[i + 1] = (n * 37) % 256;
    rgba[i + 2] = (n * 113) % 256;
    rgba[i + 3] = 180;
  }
  expect(hasNoisyTranslucentFringe(rgba)).toBe(true);
  const png = await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer();
  const request = new NextRequest('http://localhost/api/color-trace', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      imageData: `data:image/png;base64,${png.toString('base64')}`,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }),
  });

  const response = await POST(request);
  const result = await response.json();
  expect(response.status).toBe(200);
  expect(result.success).toBe(true);
  expect(result.colorCount).toBeLessThanOrEqual(3);
  expect(result.svg).toContain('<path');
});
