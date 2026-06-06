/**
 * Sobel edges + Hough lines primitive tests — M-perc-5.
 */

import {
  houghLines,
  sobelEdges,
  thresholdBinary,
  type BinaryImage,
  type GrayImage,
} from '@/lib/perception';

function gray(rows: string[]): GrayImage {
  // '.' = 255 (white), '#' = 0 (black), digits 0-9 = 25-225.
  const height = rows.length;
  const width = rows[0].length;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ch = rows[y][x];
      if (ch === '#') data[y * width + x] = 0;
      else if (ch === '.') data[y * width + x] = 255;
      else data[y * width + x] = parseInt(ch, 10) * 25;
    }
  }
  return { data, width, height };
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

describe('sobelEdges', () => {
  it('finds the boundary between black and white regions', () => {
    const g = gray([
      '........',
      '..####..',
      '..####..',
      '..####..',
      '..####..',
      '........',
    ]);
    const edges = sobelEdges(g);
    // Border pixels are always 0; interior of the rect should produce
    // edges along its outline.
    let onCount = 0;
    for (let i = 0; i < edges.data.length; i++) onCount += edges.data[i];
    expect(onCount).toBeGreaterThan(0);
  });

  it('returns all-zero mask on a uniform image', () => {
    const g: GrayImage = { data: new Uint8Array(8 * 8).fill(120), width: 8, height: 8 };
    const edges = sobelEdges(g);
    expect(edges.data.every((v) => v === 0)).toBe(true);
  });

  it('honours the threshold option', () => {
    const g = gray([
      '....',
      '##..',
      '##..',
      '....',
    ]);
    const lo = sobelEdges(g, { threshold: 1 });
    const hi = sobelEdges(g, { threshold: 10000 });
    let lc = 0, hc = 0;
    for (let i = 0; i < lo.data.length; i++) lc += lo.data[i];
    for (let i = 0; i < hi.data.length; i++) hc += hi.data[i];
    expect(lc).toBeGreaterThan(hc);
  });

  // Sanity: composing thresholdBinary → sobelEdges does not throw.
  it('composes with thresholdBinary', () => {
    const g = gray([
      '########',
      '########',
      '........',
      '........',
    ]);
    const mask = thresholdBinary(g, 100);
    expect(mask.width).toBe(8);
    const edges = sobelEdges(g, { threshold: 32 });
    expect(edges.width).toBe(8);
  });
});

describe('houghLines', () => {
  it('finds a vertical line near x = 4 in an 8x8 mask', () => {
    const mask = maskFrom([
      '....#...',
      '....#...',
      '....#...',
      '....#...',
      '....#...',
      '....#...',
      '....#...',
      '....#...',
    ]);
    const lines = houghLines(mask, { minVotes: 4, maxPeaks: 4, thetaBins: 90 });
    expect(lines.length).toBeGreaterThan(0);
    // Top peak should be near vertical (theta ≈ 0 or theta ≈ π).
    const top = lines[0];
    const isVertical = top.theta < 0.1 || top.theta > Math.PI - 0.1;
    expect(isVertical).toBe(true);
    // For a vertical line at x=4 with theta=0, rho ≈ 4.
    expect(Math.round(top.rho)).toBe(4);
  });

  it('finds a horizontal line at y = 3', () => {
    const mask = maskFrom([
      '........',
      '........',
      '........',
      '########',
      '........',
      '........',
      '........',
      '........',
    ]);
    const lines = houghLines(mask, { minVotes: 4, maxPeaks: 4, thetaBins: 90 });
    expect(lines.length).toBeGreaterThan(0);
    const top = lines[0];
    // Horizontal line: theta ≈ π/2, rho ≈ y.
    expect(Math.abs(top.theta - Math.PI / 2)).toBeLessThan(0.1);
    expect(Math.round(top.rho)).toBe(3);
  });

  it('returns no peaks when mask is empty', () => {
    const mask = maskFrom([
      '........',
      '........',
    ]);
    expect(houghLines(mask)).toEqual([]);
  });

  it('honours minVotes', () => {
    const mask = maskFrom([
      '....#...',
      '....#...',
    ]);
    expect(houghLines(mask, { minVotes: 100 })).toEqual([]);
  });

  it('NMS suppresses near-duplicate peaks', () => {
    const mask = maskFrom([
      '....#...',
      '....#...',
      '....#...',
      '....#...',
      '....#...',
    ]);
    const lines = houghLines(mask, { minVotes: 3, maxPeaks: 50, nmsRho: 4, nmsTheta: 4 });
    // Standard Hough on a 5-px line generates many oblique false peaks
    // (a line at any theta passing through one foreground pixel can
    // tally a vote). NMS should at least keep the count modest.
    expect(lines.length).toBeLessThan(16);
  });
});
