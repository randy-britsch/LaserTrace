import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/color-trace/route';

jest.setTimeout(60000);

const WIDTH = 360;
const HEIGHT = 720;
const INKS = [[180, 40, 50], [30, 60, 130], [235, 150, 30]];

async function tracePng(draw: (set: (x: number, y: number, rgb: number[], opacity?: number) => void) => void) {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 3, 255);
  draw((x, y, rgb, opacity = 1) => {
    for (let c = 0; c < 3; c++) pixels[(y * WIDTH + x) * 3 + c] = Math.round(255 + (rgb[c] - 255) * opacity);
  });
  const png = await sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }).png().toBuffer();
  const response = await POST(new NextRequest('http://localhost/api/color-trace', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      imageData: `data:image/png;base64,${png.toString('base64')}`,
      artworkStyle: 'logo',
      hoopWidth: 159,
      hoopHeight: 200,
    }),
  }));
  return response.json();
}

describe('color trace thin multicolor lettering on white fabric', () => {
  it('keeps small colored letter strokes that the generic logo cleanup would remove', async () => {
    const result = await tracePng(set => {
      for (let row = 0; row < 9; row++) {
        for (let column = 0; column < 8; column++) {
          const ink = INKS[(row + Math.floor(column / 3)) % 3];
          for (let dy = 0; dy < 16; dy++) {
            const x = 20 + column * 40;
            const y = 30 + row * 70 + dy;
            set(x - 1, y, ink, 0.5);
            for (let dx = 0; dx < 3; dx++) set(x + dx, y, ink);
            set(x + 3, y, ink, 0.5);
          }
        }
      }
    });

    expect(result.success).toBe(true);
    expect(result.sourceColorRampTrace).toBe(true);
    expect(result.detectedColors).toHaveLength(3);
    expect(result.preferredThreadOrder).toHaveLength(3);
    for (const color of result.detectedColors) expect(result.svg).toContain(`data-thread-color="${color}"`);
    // Each of the 72 strokes is its own traced outline.
    const outlines = (result.svg.match(/ d="[^"]*"/g) ?? []).flatMap((d: string) => d.match(/M/g) ?? []);
    expect(outlines.length).toBeGreaterThanOrEqual(72);
  });

  it('does not change how broad flat logos are traced', async () => {
    const result = await tracePng(set => {
      for (let y = 100; y < 300; y++) for (let x = 40; x < 180; x++) set(x, y, INKS[0]);
      for (let y = 400; y < 600; y++) for (let x = 180; x < 320; x++) set(x, y, INKS[1]);
    });

    expect(result.success).toBe(true);
    expect(result.sourceColorRampTrace).toBe(false);
  });
});
