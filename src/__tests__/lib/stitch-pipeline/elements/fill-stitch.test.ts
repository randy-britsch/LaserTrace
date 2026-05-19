import { FillStitchElement } from '@/lib/processing/stitch-pipeline/elements/fill-stitch';
import { STITCH, JUMP } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  runningStitchLength: 2.5,
  fillStitchLength: 3.0,
  rowSpacing: 0.45,
  pullCompensation: 0.2,
};

// Clockwise square (outer contour in Y-down coords)
const cwSquare: Point[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

describe('FillStitchElement', () => {
  it('square polygon produces stitches that fill the area', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);

    // Verify there are actual STITCH commands inside the polygon area
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(10);
  });

  it('stitch count is reasonable (not 0, not millions)', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    // 100x100 area, row spacing 0.45 => ~222 rows, fill length 3.0 => ~33 stitches per row
    // Rough estimate: 222 * 33 ~ 7300, plus JUMPs. Should be between 1000 and 50000
    expect(stitches.length).toBeGreaterThan(1000);
    expect(stitches.length).toBeLessThan(100000);
  });

  it('boustrophedon: consecutive rows alternate direction', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    // Group stitches by rows (same y value within tolerance)
    const rows: { y: number; stitches: typeof stitches }[] = [];
    let currentRowY = -Infinity;

    for (const s of stitches) {
      if (s.cmd !== STITCH) continue;
      if (Math.abs(s.y - currentRowY) > 0.01) {
        rows.push({ y: s.y, stitches: [] });
        currentRowY = s.y;
      }
      rows[rows.length - 1].stitches.push(s);
    }

    // Check at least some consecutive rows go in opposite x-directions
    let directionChanges = 0;
    for (let i = 1; i < Math.min(rows.length, 20); i++) {
      const prevRow = rows[i - 1].stitches;
      const currRow = rows[i].stitches;
      if (prevRow.length < 2 || currRow.length < 2) continue;

      const prevDir = prevRow[prevRow.length - 1].x - prevRow[0].x;
      const currDir = currRow[currRow.length - 1].x - currRow[0].x;

      if (prevDir * currDir < 0) directionChanges++;
    }

    expect(directionChanges).toBeGreaterThan(0);
  });

  it('small polygon (< 3 points) falls back to running stitch outline', () => {
    const shortLine: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const el = new FillStitchElement([shortLine], '#000');
    const stitches = el.digitize(settings);

    // Should still produce output via running stitch fallback
    expect(stitches.length).toBeGreaterThan(0);
    // All should be STITCH commands (running stitch for single polyline)
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);
  });

  it('all coordinates are within bounding box of input polygon (with pull compensation margin)', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    const margin = settings.pullCompensation + 1.0; // pull compensation + small tolerance
    for (const s of stitches) {
      expect(s.x).toBeGreaterThanOrEqual(0 - margin);
      expect(s.x).toBeLessThanOrEqual(100 + margin);
      expect(s.y).toBeGreaterThanOrEqual(0 - margin);
      expect(s.y).toBeLessThanOrEqual(100 + margin);
    }
  });

  it('empty input returns empty output', () => {
    const el = new FillStitchElement([], '#000');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('all output coordinates are finite', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('fills narrow polygons (like text glyph strokes) even with wide row spacing', () => {
    const narrowRect: Point[] = [
      { x: 0, y: 0 },
      { x: 1.5, y: 0 },
      { x: 1.5, y: 20 },
      { x: 0, y: 20 },
    ];
    const wideSpacingSettings = {
      ...settings,
      rowSpacing: 3.5,
    };
    const el = new FillStitchElement([narrowRect], '#000');
    const stitches = el.digitize(wideSpacingSettings);
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);
  });

  it('solid fill mode treats nested contours as filled photo regions instead of holes', () => {
    const outer: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    const inner: Point[] = [
      { x: 6, y: 6 },
      { x: 14, y: 6 },
      { x: 14, y: 14 },
      { x: 6, y: 14 },
    ];
    const coarseSettings = {
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 2,
      pullCompensation: 0,
    };

    const normal = new FillStitchElement([outer, inner], '#000').digitize(coarseSettings);
    const solid = new FillStitchElement([outer, inner], '#000', { solidFill: true }).digitize(coarseSettings);

    const hasNormalCenterStitch = normal.some(s =>
      s.cmd === STITCH && Math.abs(s.y - 10) < 0.01 && s.x > 8 && s.x < 12,
    );
    const hasSolidCenterStitch = solid.some(s =>
      s.cmd === STITCH && Math.abs(s.y - 10) < 0.01 && s.x > 8 && s.x < 12,
    );

    expect(hasNormalCenterStitch).toBe(false);
    expect(hasSolidCenterStitch).toBe(true);
  });

  it('handles multiple polygons including small ones', () => {
    const triangle: Point[] = [
      { x: 10, y: 10 },
      { x: 50, y: 10 },
      { x: 30, y: 40 },
    ];
    const tinyLine: Point[] = [
      { x: 70, y: 70 },
      { x: 80, y: 70 },
    ];
    const el = new FillStitchElement([triangle, tinyLine], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });
});
