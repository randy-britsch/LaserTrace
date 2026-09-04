import { FillStitchElement } from '@/lib/processing/stitch-pipeline/elements/fill-stitch';
import { JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/types';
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

  it('can append very large fill groups without overflowing the call stack', () => {
    const denseSettings = {
      ...settings,
      rowSpacing: 0.1,
      fillStitchLength: 0.5,
      pullCompensation: 0,
    };
    const el = new FillStitchElement([cwSquare], '#000');

    expect(() => el.digitize(denseSettings)).not.toThrow();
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

  it('connects adjacent serpentine fill rows without unnecessary jumps', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);
    const jumps = stitches.filter(s => s.cmd === JUMP);

    expect(jumps.length).toBeLessThan(20);
  });

  it('routes disjoint scanline spans as connected components instead of jumping every row', () => {
    const left: Point[] = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 30 },
      { x: 0, y: 30 },
    ];
    const right: Point[] = [
      { x: 20, y: 0 },
      { x: 28, y: 0 },
      { x: 28, y: 30 },
      { x: 20, y: 30 },
    ];
    const stitches = new FillStitchElement([left, right], '#000').digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 4,
      pullCompensation: 0,
    });
    const jumps = stitches.filter(stitch => stitch.cmd === JUMP);

    expect(jumps.length).toBeLessThanOrEqual(2);
  });

  it('routes separated span tracks without repeatedly jumping across open gap rows', () => {
    const splitGarment: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    const stitches = new FillStitchElement([splitGarment], '#000').digitize({
      ...settings,
      rowSpacing: 1,
      fillStitchLength: 2,
      pullCompensation: 0,
    });

    const jumpsInOpenGapRows = stitches.filter(stitch =>
      stitch.cmd === JUMP
      && stitch.y > 4
      && stitch.y < 10
      && (Math.abs(stitch.x - 6) < 0.01 || Math.abs(stitch.x - 4) < 0.01),
    );

    expect(stitches.some(stitch => stitch.cmd === JUMP)).toBe(true);
    expect(jumpsInOpenGapRows).toHaveLength(0);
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

  it('solid fill mode ignores contained hole contours instead of filling each as a separate island', () => {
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

    const outerOnly = new FillStitchElement([outer], '#000', { solidFill: true }).digitize(coarseSettings);
    const withContained = new FillStitchElement([outer, inner], '#000', { solidFill: true }).digitize(coarseSettings);

    expect(withContained.length).toBe(outerOnly.length);
  });

  it('can skip tiny generated cartoon fill islands', () => {
    const large: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const tiny: Point[] = [
      { x: 20, y: 20 },
      { x: 21, y: 20 },
      { x: 21, y: 21 },
      { x: 20, y: 21 },
    ];
    const filtered = new FillStitchElement([large, tiny], '#000', { minPolygonArea: 4 }).digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 2,
      pullCompensation: 0,
    });

    expect(filtered.some(stitch => stitch.x > 19 && stitch.y > 19)).toBe(false);
  });

  it('can trim between separate solid fill islands', () => {
    const leftLeg: Point[] = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 20 },
      { x: 0, y: 20 },
    ];
    const rightLeg: Point[] = [
      { x: 18, y: 0 },
      { x: 26, y: 0 },
      { x: 26, y: 20 },
      { x: 18, y: 20 },
    ];

    const stitches = new FillStitchElement([leftLeg, rightLeg], '#000', {
      solidFill: true,
      respectHoles: true,
      trimBetweenGroups: true,
    }).digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 4,
      pullCompensation: 0,
    });

    const commands = stitches.map(stitch => stitch.cmd);
    const trimIndex = commands.indexOf(TRIM);
    expect(trimIndex).toBeGreaterThan(-1);
    expect(commands[trimIndex + 1]).toBe(JUMP);
  });

  it('trims fill-component jumps above an explicit unsafe-travel threshold', () => {
    const splitShape: Point[] = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 20 },
      { x: 28, y: 20 },
      { x: 28, y: 6 },
      { x: 12, y: 6 },
      { x: 12, y: 20 },
      { x: 0, y: 20 },
    ];

    const stitches = new FillStitchElement([splitShape], '#000', {
      solidFill: true,
      trimJumpDistance: 12,
    }).digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 4,
      pullCompensation: 0,
    });

    const trimIndex = stitches.findIndex(stitch => stitch.cmd === TRIM);
    expect(trimIndex).toBeGreaterThan(-1);
    expect(stitches[trimIndex + 1]?.cmd).toBe(JUMP);
  });

  it('keeps local fill-component jumps untrimmed below an explicit unsafe-travel threshold', () => {
    const splitShape: Point[] = [
      { x: 0, y: 0 },
      { x: 24, y: 0 },
      { x: 24, y: 20 },
      { x: 14, y: 20 },
      { x: 14, y: 6 },
      { x: 10, y: 6 },
      { x: 10, y: 20 },
      { x: 0, y: 20 },
    ];

    const stitches = new FillStitchElement([splitShape], '#000', {
      solidFill: true,
      trimJumpDistance: 100,
    }).digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 4,
      pullCompensation: 0,
    });

    expect(stitches.some(stitch => stitch.cmd === JUMP)).toBe(true);
    expect(stitches.some(stitch => stitch.cmd === TRIM)).toBe(false);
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
