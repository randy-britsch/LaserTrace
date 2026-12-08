import sharp from 'sharp';
import { analyzeEmbroideryImage } from '@/lib/embroidery/analyze';
import {
  hasNoisyTranslucentFringe,
  removeNoisyTranslucentFringe,
} from '@/lib/embroidery/alpha-artifact-cleanup';

const WIDTH = 128;
const HEIGHT = 128;

function makeFlatArtworkWithFringe(): Uint8Array {
  const rgba = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let y = 28; y < 84; y++) {
    for (let x = 20; x < 108; x++) {
      if (y >= 47 && y < 63) continue;
      const i = (y * WIDTH + x) * 4;
      rgba[i] = y < 47 ? 185 : 233;
      rgba[i + 1] = y < 47 ? 25 : 175;
      rgba[i + 2] = y < 47 ? 45 : 10;
      rgba[i + 3] = 255;
    }
  }
  for (let n = 0; n < 600; n++) {
    const x = 4 + (n % 120);
    const y = 2 + Math.floor(n / 120);
    const i = (y * WIDTH + x) * 4;
    if (rgba[i + 3] === 255) continue;
    rgba[i] = (n * 73) % 256;
    rgba[i + 1] = (n * 37) % 256;
    rgba[i + 2] = (n * 113) % 256;
    rgba[i + 3] = 180;
  }
  return rgba;
}

describe('transparent artifact cleanup', () => {
  it('removes color-rich translucent residue while retaining opaque artwork', () => {
    const rgba = makeFlatArtworkWithFringe();
    expect(hasNoisyTranslucentFringe(rgba)).toBe(true);
    expect(removeNoisyTranslucentFringe(rgba)).toBe(true);
    expect([...rgba.slice((28 * WIDTH + 20) * 4, (28 * WIDTH + 20) * 4 + 4)])
      .toEqual([185, 25, 45, 255]);
    let remainingTranslucentPixels = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] > 0 && rgba[i + 3] < 255) remainingTranslucentPixels++;
    }
    expect(remainingTranslucentPixels).toBe(0);
  });

  it('does not erase ordinary translucent edges around a flat design', () => {
    const rgba = makeFlatArtworkWithFringe();
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] !== 180) continue;
      rgba[i] = 185;
      rgba[i + 1] = 25;
      rgba[i + 2] = 45;
    }
    expect(hasNoisyTranslucentFringe(rgba)).toBe(false);
    expect(removeNoisyTranslucentFringe(rgba)).toBe(false);
    expect(rgba.some((_, i) => i % 4 === 3 && rgba[i] === 180)).toBe(true);
  });

  it('classifies the opaque design instead of the residue', async () => {
    const png = await sharp(Buffer.from(makeFlatArtworkWithFringe()), {
      raw: { width: WIDTH, height: HEIGHT, channels: 4 },
    }).png().toBuffer();
    const analysis = await analyzeEmbroideryImage(png);
    expect(analysis.recommendedPipeline).not.toBe('manual-review');
    expect(analysis.color.estimatedColorCount).toBeLessThan(10);
    expect(analysis.stitchability.warnings.join(' ')).not.toMatch(/Many tiny regions/);
  });

  it('keeps color-rich translucent noise without an opaque design in manual review', async () => {
    const rgba = makeFlatArtworkWithFringe();
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] === 255) rgba.fill(0, i, i + 4);
    }
    expect(hasNoisyTranslucentFringe(rgba)).toBe(false);
    const png = await sharp(Buffer.from(rgba), {
      raw: { width: WIDTH, height: HEIGHT, channels: 4 },
    }).png().toBuffer();
    const analysis = await analyzeEmbroideryImage(png);
    expect(analysis.recommendedPipeline).toBe('manual-review');
  });
});
