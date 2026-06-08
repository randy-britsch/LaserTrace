/**
 * Tests for cv/extract-edge-regions.
 *
 * Synthetic fixtures: a 64×64 white background with a hollow black
 * rectangle outline. Sobel should fire on every transition between
 * white and the rectangle's border; connected-components should bundle
 * them into edge components; the tracer should return stroke-only
 * regions with `renderAs: 'stroke'` and a single ring per component.
 */

import { extractEdgeRegions } from '@/lib/perception/cv/extract-edge-regions';

const W = 64;
const H = 64;

function blankRgba(rgb: [number, number, number] = [255, 255, 255]): Buffer {
  const buf = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    buf[i * 4 + 0] = rgb[0];
    buf[i * 4 + 1] = rgb[1];
    buf[i * 4 + 2] = rgb[2];
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function drawRectOutline(buf: Buffer, x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]): void {
  for (let x = x0; x <= x1; x++) {
    for (const y of [y0, y1]) {
      const i = (y * W + x) * 4;
      buf[i + 0] = rgb[0]; buf[i + 1] = rgb[1]; buf[i + 2] = rgb[2];
    }
  }
  for (let y = y0; y <= y1; y++) {
    for (const x of [x0, x1]) {
      const i = (y * W + x) * 4;
      buf[i + 0] = rgb[0]; buf[i + 1] = rgb[1]; buf[i + 2] = rgb[2];
    }
  }
}

describe('extractEdgeRegions', () => {
  it('returns an empty array on a uniformly coloured image (no edges)', () => {
    const buf = blankRgba();
    const regions = extractEdgeRegions(buf, W, H);
    expect(regions).toEqual([]);
  });

  it('emits stroke regions for a hollow black rectangle on white', () => {
    const buf = blankRgba();
    drawRectOutline(buf, 10, 10, 50, 50, [0, 0, 0]);
    const regions = extractEdgeRegions(buf, W, H, { minEdgeArea: 10 });
    expect(regions.length).toBeGreaterThan(0);
    // Every region must be a stroke (no fills from this module).
    for (const r of regions) {
      expect(r.renderAs).toBe('stroke');
      expect(r.rgb).toEqual([40, 40, 40]);
      expect(r.polygon.holes).toEqual([]);
      expect(r.polygon.outer.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('honours `strokeRgb` override', () => {
    const buf = blankRgba();
    drawRectOutline(buf, 10, 10, 50, 50, [0, 0, 0]);
    const regions = extractEdgeRegions(buf, W, H, { strokeRgb: [200, 0, 0] });
    expect(regions.every((r) => r.rgb[0] === 200 && r.rgb[1] === 0 && r.rgb[2] === 0)).toBe(true);
  });

  it('caps the region count via `maxRegions`', () => {
    const buf = blankRgba();
    // Sprinkle many small disjoint rect outlines to produce many CCs.
    for (let y = 4; y < H - 4; y += 8) {
      for (let x = 4; x < W - 4; x += 8) {
        drawRectOutline(buf, x, y, x + 4, y + 4, [0, 0, 0]);
      }
    }
    const capped = extractEdgeRegions(buf, W, H, { minEdgeArea: 4, maxRegions: 3 });
    expect(capped.length).toBeLessThanOrEqual(3);
  });

  it('drops components smaller than `minEdgeArea`', () => {
    const buf = blankRgba();
    drawRectOutline(buf, 10, 10, 50, 50, [0, 0, 0]); // ~160 edge pixels
    const big = extractEdgeRegions(buf, W, H, { minEdgeArea: 10 }).length;
    // Threshold above any plausible CC area → zero regions.
    const none = extractEdgeRegions(buf, W, H, { minEdgeArea: 100_000 }).length;
    expect(big).toBeGreaterThan(0);
    expect(none).toBe(0);
  });
});
