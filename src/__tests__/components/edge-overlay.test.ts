import { sobelEdgeDetect } from '@/components/stitch-preview/edge-overlay';

function makeImageData(width: number, height: number, fill: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = fill;
    data[i * 4 + 1] = fill;
    data[i * 4 + 2] = fill;
    data[i * 4 + 3] = 255;
  }
  return { data, width, height, colorSpace: 'srgb' } as ImageData;
}

describe('sobelEdgeDetect', () => {
  it('returns array of correct length', () => {
    const result = sobelEdgeDetect(makeImageData(10, 10, 128), 10, 10);
    expect(result.length).toBe(10 * 10 * 4);
  });

  it('produces white for uniform image (no edges)', () => {
    const result = sobelEdgeDetect(makeImageData(10, 10, 128), 10, 10);
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const idx = (y * 10 + x) * 4;
        expect(result[idx]).toBe(255);
      }
    }
  });

  it('detects edges at sharp transitions', () => {
    const w = 10, h = 10;
    const img = makeImageData(w, h, 0);
    // Left half black, right half white
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = x < w / 2 ? 0 : 255;
        const i = (y * w + x) * 4;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
      }
    }
    const result = sobelEdgeDetect(img, w, h);
    // Pixels at the boundary (x=4,5) should be darker (edge detected)
    const edgeIdx = (5 * w + 5) * 4;
    const flatIdx = (5 * w + 1) * 4;
    expect(result[edgeIdx]).toBeLessThan(result[flatIdx]);
  });

  it('border pixels stay white', () => {
    const w = 10, h = 10;
    const img = makeImageData(w, h, 0);
    // Set varied pixel values
    for (let i = 0; i < w * h; i++) {
      const v = (i * 37) % 256;
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
    }
    const result = sobelEdgeDetect(img, w, h);
    // Top-left corner should remain white (border pixel)
    expect(result[0]).toBe(255);
    expect(result[1]).toBe(255);
    expect(result[2]).toBe(255);
  });

  it('handles 3x3 image', () => {
    const img = makeImageData(3, 3, 100);
    const result = sobelEdgeDetect(img, 3, 3);
    expect(result.length).toBe(36);
  });

  it('RGBA output has alpha=255 for all pixels', () => {
    const result = sobelEdgeDetect(makeImageData(5, 5, 128), 5, 5);
    for (let i = 3; i < result.length; i += 4) {
      expect(result[i]).toBe(255);
    }
  });
});
