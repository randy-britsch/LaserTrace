import {
  hexToRgb,
  rgbToHex,
  colorDistanceSq,
  simpleColorDistanceSq,
  medianCut,
  detectEdgeBackground,
  extractDominantColors,
  shouldSkipNearWhitePixel,
  smoothShadedColorAssignment,
} from '@/lib/color-quantization';

describe('hexToRgb', () => {
  it('parses black', () => {
    expect(hexToRgb('#000000')).toEqual([0, 0, 0]);
  });

  it('parses white', () => {
    expect(hexToRgb('#ffffff')).toEqual([255, 255, 255]);
  });

  it('parses red', () => {
    expect(hexToRgb('#ff0000')).toEqual([255, 0, 0]);
  });

  it('parses green', () => {
    expect(hexToRgb('#00ff00')).toEqual([0, 255, 0]);
  });

  it('parses blue', () => {
    expect(hexToRgb('#0000ff')).toEqual([0, 0, 255]);
  });

  it('parses arbitrary color', () => {
    expect(hexToRgb('#1a2b3c')).toEqual([26, 43, 60]);
  });

  it('handles without hash prefix', () => {
    expect(hexToRgb('ff8800')).toEqual([255, 136, 0]);
  });
});

describe('rgbToHex', () => {
  it('converts black', () => {
    expect(rgbToHex(0, 0, 0)).toBe('#000000');
  });

  it('converts white', () => {
    expect(rgbToHex(255, 255, 255)).toBe('#ffffff');
  });

  it('converts red', () => {
    expect(rgbToHex(255, 0, 0)).toBe('#ff0000');
  });

  it('converts arbitrary color', () => {
    expect(rgbToHex(26, 43, 60)).toBe('#1a2b3c');
  });

  it('clamps values below 0', () => {
    expect(rgbToHex(-10, 0, 0)).toBe('#000000');
  });

  it('clamps values above 255', () => {
    expect(rgbToHex(300, 255, 255)).toBe('#ffffff');
  });

  it('rounds fractional values', () => {
    expect(rgbToHex(127.6, 0, 0)).toBe('#800000');
  });
});

describe('colorDistanceSq', () => {
  it('returns 0 for identical colors', () => {
    expect(colorDistanceSq(100, 100, 100, 100, 100, 100)).toBe(0);
  });

  it('returns positive for different colors', () => {
    expect(colorDistanceSq(255, 0, 0, 0, 255, 0)).toBeGreaterThan(0);
  });

  it('is symmetric', () => {
    const d1 = colorDistanceSq(255, 0, 0, 0, 0, 255);
    const d2 = colorDistanceSq(0, 0, 255, 255, 0, 0);
    expect(d1).toBeCloseTo(d2, 5);
  });

  it('weighs green channel higher than red', () => {
    const dRed = colorDistanceSq(200, 100, 100, 100, 100, 100);
    const dGreen = colorDistanceSq(100, 200, 100, 100, 100, 100);
    expect(dGreen).toBeGreaterThan(dRed);
  });

  it('black vs white produces large distance', () => {
    const d = colorDistanceSq(0, 0, 0, 255, 255, 255);
    expect(d).toBeGreaterThan(100000);
  });
});

describe('simpleColorDistanceSq', () => {
  it('returns 0 for identical colors', () => {
    expect(simpleColorDistanceSq(50, 50, 50, 50, 50, 50)).toBe(0);
  });

  it('returns sum of squared differences', () => {
    expect(simpleColorDistanceSq(10, 20, 30, 13, 24, 25)).toBe(9 + 16 + 25);
  });

  it('is symmetric', () => {
    const d1 = simpleColorDistanceSq(255, 0, 0, 0, 255, 0);
    const d2 = simpleColorDistanceSq(0, 255, 0, 255, 0, 0);
    expect(d1).toBe(d2);
  });
});

describe('medianCut', () => {
  it('returns single averaged color at depth 0', () => {
    const result = medianCut([[100, 0, 0], [200, 0, 0]], 0);
    expect(result).toEqual([[150, 0, 0]]);
  });

  it('handles single pixel', () => {
    const result = medianCut([[42, 100, 200]], 3);
    expect(result).toEqual([[42, 100, 200]]);
  });

  it('handles empty array', () => {
    const result = medianCut([], 3);
    expect(result).toEqual([[0, 0, 0]]);
  });

  it('splits into 2 buckets at depth 1', () => {
    const pixels = [
      [0, 0, 0], [10, 0, 0],
      [200, 0, 0], [210, 0, 0],
    ];
    const result = medianCut(pixels, 1);
    expect(result.length).toBe(2);
  });

  it('splits into 4 buckets at depth 2', () => {
    const pixels = [
      [0, 0, 0], [50, 0, 0],
      [100, 0, 0], [150, 0, 0],
      [200, 0, 0], [250, 0, 0],
      [0, 200, 0], [50, 200, 0],
    ];
    const result = medianCut(pixels, 2);
    expect(result.length).toBe(4);
  });

  it('splits on the channel with widest range', () => {
    const pixels = [
      [100, 0, 0], [100, 0, 255],
      [100, 0, 128], [100, 0, 64],
    ];
    const result = medianCut(pixels, 1);
    expect(result.length).toBe(2);
    expect(result[0][2]).toBeLessThan(result[1][2]);
  });

  it('averages colors within each bucket', () => {
    const result = medianCut([[0, 0, 0], [100, 100, 100]], 0);
    expect(result).toEqual([[50, 50, 50]]);
  });
});

describe('detectEdgeBackground', () => {
  function makePixels(w: number, h: number, fill: [number, number, number]): Uint8Array {
    const data = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      data[i * 3] = fill[0];
      data[i * 3 + 1] = fill[1];
      data[i * 3 + 2] = fill[2];
    }
    return data;
  }

  it('marks all-white image as background', () => {
    const pixels = makePixels(5, 5, [255, 255, 255]);
    const bg = detectEdgeBackground(pixels, 5, 5);
    for (let i = 0; i < 25; i++) {
      expect(bg[i]).toBe(1);
    }
  });

  it('marks all-black image as non-background', () => {
    const pixels = makePixels(5, 5, [0, 0, 0]);
    const bg = detectEdgeBackground(pixels, 5, 5);
    for (let i = 0; i < 25; i++) {
      expect(bg[i]).toBe(0);
    }
  });

  it('preserves interior white region surrounded by dark border', () => {
    const w = 10, h = 10;
    const pixels = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const isBorder = x === 0 || x === w - 1 || y === 0 || y === h - 1
                      || x === 1 || x === w - 2 || y === 1 || y === h - 2;
        pixels[i * 3] = isBorder ? 0 : 255;
        pixels[i * 3 + 1] = isBorder ? 0 : 255;
        pixels[i * 3 + 2] = isBorder ? 0 : 255;
      }
    }
    const bg = detectEdgeBackground(pixels, w, h);
    // Interior white (4,4) should NOT be background — it's enclosed
    expect(bg[4 * w + 4]).toBe(0);
    // Edge dark pixel should NOT be background
    expect(bg[0]).toBe(0);
  });

  it('respects custom threshold', () => {
    const w = 3, h = 3;
    const pixels = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      pixels[i * 3] = 200;
      pixels[i * 3 + 1] = 200;
      pixels[i * 3 + 2] = 200;
    }
    const bgDefault = detectEdgeBackground(pixels, w, h);
    expect(bgDefault[0]).toBe(0); // 200 < 230, not background

    const bgLow = detectEdgeBackground(pixels, w, h, 190);
    expect(bgLow[0]).toBe(1); // 200 > 190, is background
  });

  it('flood-fills from all four edges', () => {
    const w = 5, h = 5;
    const pixels = new Uint8Array(w * h * 3);
    // Dark center, white border
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const isEdge = x === 0 || x === w - 1 || y === 0 || y === h - 1;
        pixels[i * 3] = isEdge ? 255 : 0;
        pixels[i * 3 + 1] = isEdge ? 255 : 0;
        pixels[i * 3 + 2] = isEdge ? 255 : 0;
      }
    }
    const bg = detectEdgeBackground(pixels, w, h);
    expect(bg[0]).toBe(1); // top-left corner
    expect(bg[w - 1]).toBe(1); // top-right corner
    expect(bg[(h - 1) * w]).toBe(1); // bottom-left
    expect(bg[(h - 1) * w + w - 1]).toBe(1); // bottom-right
    expect(bg[2 * w + 2]).toBe(0); // center stays dark
  });

  it('handles 1x1 image', () => {
    const pixels = new Uint8Array([255, 255, 255]);
    const bg = detectEdgeBackground(pixels, 1, 1);
    expect(bg[0]).toBe(1);
  });
});

describe('extractDominantColors', () => {
  function makeUniformPixels(count: number, r: number, g: number, b: number): Uint8Array {
    const data = new Uint8Array(count * 3);
    for (let i = 0; i < count; i++) {
      data[i * 3] = r;
      data[i * 3 + 1] = g;
      data[i * 3 + 2] = b;
    }
    return data;
  }

  it('returns fallback for all-white pixels', () => {
    const pixels = makeUniformPixels(100, 255, 255, 255);
    const result = extractDominantColors(pixels, 100);
    expect(result).toEqual(['#111827']);
  });

  it('detects a single dominant color', () => {
    const pixels = makeUniformPixels(100, 200, 50, 50);
    const result = extractDominantColors(pixels, 100);
    expect(result.length).toBeGreaterThanOrEqual(1);
    const [r, g, b] = hexToRgb(result[0]);
    expect(r).toBeGreaterThan(150);
    expect(g).toBeLessThan(100);
  });

  it('separates chromatic and achromatic pixels', () => {
    const data = new Uint8Array(200 * 3);
    // 100 red pixels
    for (let i = 0; i < 100; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 20;
      data[i * 3 + 2] = 20;
    }
    // 100 gray pixels
    for (let i = 100; i < 200; i++) {
      data[i * 3] = 80;
      data[i * 3 + 1] = 80;
      data[i * 3 + 2] = 80;
    }
    const result = extractDominantColors(data, 200);
    expect(result.length).toBeGreaterThanOrEqual(2);
  });

  it('merges down to maxColors when more distinct colors exist (greedy nearest-pair merge)', () => {
    // Five strongly-distinct colors, each with enough pixels to survive the
    // mergeThreshold floor. With maxColors=2 the merge-down loop must run.
    const data = new Uint8Array(500 * 3);
    const seeds: Array<[number, number, number]> = [
      [200, 20, 20],
      [20, 200, 20],
      [20, 20, 200],
      [200, 200, 20],
      [200, 20, 200],
    ];
    for (let s = 0; s < seeds.length; s++) {
      for (let i = s * 100; i < (s + 1) * 100; i++) {
        data[i * 3] = seeds[s][0];
        data[i * 3 + 1] = seeds[s][1];
        data[i * 3 + 2] = seeds[s][2];
      }
    }
    const result = extractDominantColors(data, 500, undefined, { maxColors: 2 });
    expect(result.length).toBeLessThanOrEqual(2);
  });

  it('skips transparent pixels via alphaMask', () => {
    const data = new Uint8Array(10 * 3);
    // All pixels are red
    for (let i = 0; i < 10; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 0;
      data[i * 3 + 2] = 0;
    }
    // But all are transparent
    const alpha = new Uint8Array(10).fill(0);
    const result = extractDominantColors(data, 10, alpha);
    expect(result).toEqual(['#111827']);
  });

  it('includes white thread when white pixels exceed 5%', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 180 red pixels (chromatic)
    for (let i = 0; i < 180; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 20;
      data[i * 3 + 2] = 20;
    }
    // 20 white pixels (10% = > 5% threshold)
    for (let i = 180; i < 200; i++) {
      data[i * 3] = 255;
      data[i * 3 + 1] = 255;
      data[i * 3 + 2] = 255;
    }
    const result = extractDominantColors(data, total);
    expect(result).toContain('#ffffff');
  });

  it('does not include white thread when white is under 5%', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 196 red pixels
    for (let i = 0; i < 196; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 20;
      data[i * 3 + 2] = 20;
    }
    // 4 white pixels (2% < 5%)
    for (let i = 196; i < 200; i++) {
      data[i * 3] = 255;
      data[i * 3 + 1] = 255;
      data[i * 3 + 2] = 255;
    }
    const result = extractDominantColors(data, total);
    expect(result).not.toContain('#ffffff');
  });

  it('can include small white subject details with a lower threshold', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 199 blue pixels
    for (let i = 0; i < 199; i++) {
      data[i * 3] = 40;
      data[i * 3 + 1] = 130;
      data[i * 3 + 2] = 210;
    }
    // 1 white detail pixel (0.5%)
    data[199 * 3] = 255;
    data[199 * 3 + 1] = 255;
    data[199 * 3 + 2] = 255;

    const result = extractDominantColors(data, total, undefined, { whiteMinRatio: 0.004 });

    expect(result).toContain('#ffffff');
  });

  it('caps output at 12 colors', () => {
    const total = 2000;
    const data = new Uint8Array(total * 3);
    for (let i = 0; i < total; i++) {
      data[i * 3] = (i * 17) % 200;
      data[i * 3 + 1] = (i * 31) % 200;
      data[i * 3 + 2] = (i * 47) % 200;
    }
    const result = extractDominantColors(data, total);
    expect(result.length).toBeLessThanOrEqual(12);
  });

  it('sorts output by luminance dark to light', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 100 dark blue
    for (let i = 0; i < 100; i++) {
      data[i * 3] = 0;
      data[i * 3 + 1] = 0;
      data[i * 3 + 2] = 100;
    }
    // 100 bright yellow
    for (let i = 100; i < 200; i++) {
      data[i * 3] = 220;
      data[i * 3 + 1] = 220;
      data[i * 3 + 2] = 0;
    }
    const result = extractDominantColors(data, total);
    if (result.length >= 2) {
      const [r0, g0, b0] = hexToRgb(result[0]);
      const [r1, g1, b1] = hexToRgb(result[result.length - 1]);
      const lum0 = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
      const lum1 = 0.299 * r1 + 0.587 * g1 + 0.114 * b1;
      expect(lum0).toBeLessThanOrEqual(lum1);
    }
  });

  it('merges perceptually similar colors', () => {
    const total = 200;
    const data = new Uint8Array(total * 3);
    // 100 pixels of rgb(200,50,50)
    for (let i = 0; i < 100; i++) {
      data[i * 3] = 200;
      data[i * 3 + 1] = 50;
      data[i * 3 + 2] = 50;
    }
    // 100 pixels of rgb(205,55,55) — very close
    for (let i = 100; i < 200; i++) {
      data[i * 3] = 205;
      data[i * 3 + 1] = 55;
      data[i * 3 + 2] = 55;
    }
    const result = extractDominantColors(data, total);
    expect(result.length).toBeLessThanOrEqual(2);
  });

  it('handles single achromatic pixel', () => {
    const data = new Uint8Array([80, 80, 80]);
    const result = extractDominantColors(data, 1);
    expect(result.length).toBeGreaterThanOrEqual(1);
  });

  it('handles single chromatic pixel', () => {
    const data = new Uint8Array([200, 30, 30]);
    const result = extractDominantColors(data, 1);
    expect(result.length).toBeGreaterThanOrEqual(1);
  });
});

describe('shouldSkipNearWhitePixel', () => {
  it('skips near-white only when no white thread or preserved subject alpha exists', () => {
    expect(shouldSkipNearWhitePixel(250, 250, 250, {
      hasWhiteThread: false,
      preserveOpaqueNearWhite: false,
    })).toBe(true);
  });

  it('keeps near-white pixels when a white thread is available', () => {
    expect(shouldSkipNearWhitePixel(250, 250, 250, {
      hasWhiteThread: true,
      preserveOpaqueNearWhite: false,
    })).toBe(false);
  });

  it('keeps near-white pixels after background masking has isolated the subject', () => {
    expect(shouldSkipNearWhitePixel(250, 250, 250, {
      hasWhiteThread: false,
      preserveOpaqueNearWhite: true,
    })).toBe(false);
  });
});

describe('smoothShadedColorAssignment', () => {
  it('fills isolated texture fragments with the local majority color', () => {
    const assignment = new Uint8Array([
      255, 1, 1,
      1, 0, 1,
      1, 1, 1,
    ]);

    const smoothed = smoothShadedColorAssignment(assignment, 3, 3, 2, 1);

    expect(smoothed[4]).toBe(1);
    expect(smoothed[0]).toBe(255);
  });
});
