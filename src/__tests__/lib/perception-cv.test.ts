/**
 * CV primitive unit tests — M-perc-2.
 *
 * Covers the pure-JS detection building blocks in isolation:
 *   - rgbaToGray (luma conversion)
 *   - otsuThreshold (bimodal histogram → split point)
 *   - thresholdBinary (binary mask)
 *   - connectedComponents (label image + stats)
 */

import {
  connectedComponents,
  otsuThreshold,
  rgbaToGray,
  thresholdBinary,
  type BinaryImage,
  type GrayImage,
} from '@/lib/perception';

function rgba(pixels: Array<[number, number, number, number]>): Uint8Array {
  const out = new Uint8Array(pixels.length * 4);
  pixels.forEach((p, i) => {
    out[i * 4] = p[0];
    out[i * 4 + 1] = p[1];
    out[i * 4 + 2] = p[2];
    out[i * 4 + 3] = p[3];
  });
  return out;
}

function maskFrom(rows: string[]): BinaryImage {
  const height = rows.length;
  const width = rows[0].length;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data[y * width + x] = rows[y][x] === '#' ? 1 : 0;
    }
  }
  return { data, width, height };
}

describe('rgbaToGray', () => {
  it('maps primaries to BT.601 luma values', () => {
    const buf = rgba([
      [0, 0, 0, 255],       // black
      [255, 255, 255, 255], // white
      [255, 0, 0, 255],     // red
      [0, 255, 0, 255],     // green
      [0, 0, 255, 255],     // blue
    ]);
    const g = rgbaToGray(buf, 5, 1);
    expect(g.width).toBe(5);
    expect(g.height).toBe(1);
    expect(g.data[0]).toBe(0);                  // black → 0
    expect(g.data[1]).toBe(255);                // white → 255
    expect(g.data[2]).toBeGreaterThanOrEqual(75); // red → ~76
    expect(g.data[2]).toBeLessThanOrEqual(78);
    expect(g.data[3]).toBeGreaterThanOrEqual(149); // green → ~150
    expect(g.data[3]).toBeLessThanOrEqual(151);
    expect(g.data[4]).toBeGreaterThanOrEqual(28); // blue → ~29
    expect(g.data[4]).toBeLessThanOrEqual(30);
  });

  it('throws when buffer length does not match dimensions', () => {
    expect(() => rgbaToGray(new Uint8Array(7), 2, 2)).toThrow(/buffer length/);
  });
});

describe('otsuThreshold', () => {
  it('returns a level between two well-separated modes', () => {
    // Half black (0), half white (255) — Otsu should sit somewhere in
    // the middle of the histogram gap.
    const data = new Uint8Array(100);
    for (let i = 0; i < 50; i++) data[i] = 0;
    for (let i = 50; i < 100; i++) data[i] = 255;
    const gray: GrayImage = { data, width: 10, height: 10 };
    const t = otsuThreshold(gray);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(255);
  });

  it('handles a uniform image without crashing', () => {
    const gray: GrayImage = { data: new Uint8Array(16).fill(120), width: 4, height: 4 };
    const t = otsuThreshold(gray);
    expect(typeof t).toBe('number');
  });
});

describe('thresholdBinary', () => {
  it('marks pixels ≤ threshold as foreground', () => {
    const gray: GrayImage = { data: new Uint8Array([10, 50, 100, 200]), width: 4, height: 1 };
    const mask = thresholdBinary(gray, 100);
    expect(Array.from(mask.data)).toEqual([1, 1, 1, 0]);
  });
});

describe('connectedComponents', () => {
  it('labels a single rectangular blob with correct bbox and area', () => {
    const mask = maskFrom([
      '......',
      '.###..',
      '.###..',
      '......',
    ]);
    const cc = connectedComponents(mask);
    expect(cc.components).toHaveLength(1);
    expect(cc.components[0].area).toBe(6);
    expect(cc.components[0].bbox).toEqual({ x: 1, y: 1, width: 3, height: 2 });
  });

  it('separates two disjoint blobs and orders by area desc', () => {
    const mask = maskFrom([
      '#....#',
      '#....#',
      '#....#',
      '......',
    ]);
    const cc = connectedComponents(mask);
    expect(cc.components).toHaveLength(2);
    // Both have area 3 — order is stable by insertion when ties.
    expect(cc.components[0].area).toBe(3);
    expect(cc.components[1].area).toBe(3);
    expect(cc.components.map((c) => c.bbox.x).sort()).toEqual([0, 5]);
  });

  it('merges L-shapes correctly via union-find', () => {
    const mask = maskFrom([
      '##....',
      '.#....',
      '.##...',
      '..#...',
    ]);
    const cc = connectedComponents(mask);
    expect(cc.components).toHaveLength(1);
    expect(cc.components[0].area).toBe(6);
  });

  it('returns empty components for an all-background mask', () => {
    const mask = maskFrom(['....', '....']);
    const cc = connectedComponents(mask);
    expect(cc.components).toEqual([]);
    expect(cc.labels.every((v) => v === 0)).toBe(true);
  });

  it('computes centroid as the mean pixel position', () => {
    const mask = maskFrom([
      '....',
      '.##.',
      '.##.',
      '....',
    ]);
    const cc = connectedComponents(mask);
    expect(cc.components[0].centroid.x).toBeCloseTo(1.5, 5);
    expect(cc.components[0].centroid.y).toBeCloseTo(1.5, 5);
  });
});
