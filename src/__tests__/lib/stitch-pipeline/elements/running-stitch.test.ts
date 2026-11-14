import { RunningStitchElement } from '@/lib/processing/stitch-pipeline/elements/running-stitch';
import { STITCH, JUMP, TRIM } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, runningStitchLength: 2.5 };

describe('RunningStitchElement', () => {
  it('straight line produces evenly-spaced stitches', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const el = new RunningStitchElement([line], '#000');
    const stitches = el.digitize(settings);

    // Total length is 10, stitch length 2.5 => ceil(10/2.5) = 4 segments => 5 points (start + 4)
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThanOrEqual(4);

    // Check even spacing between consecutive stitches
    for (let i = 1; i < stitchOnly.length; i++) {
      const dx = stitchOnly[i].x - stitchOnly[i - 1].x;
      const dy = stitchOnly[i].y - stitchOnly[i - 1].y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      expect(dist).toBeCloseTo(2.5, 0); // within ~0.5mm tolerance
    }
  });

  it('all stitches have STITCH command for a single polyline', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
    ];
    const el = new RunningStitchElement([line], '#f00');
    const stitches = el.digitize(settings);

    // Single polyline: every stitch should be STITCH (no JUMP/TRIM needed)
    for (const s of stitches) {
      expect(s.cmd).toBe(STITCH);
    }
  });

  it('multiple polylines get JUMP+TRIM between them', () => {
    const line1: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const line2: Point[] = [
      { x: 50, y: 50 },
      { x: 60, y: 50 },
    ];
    const el = new RunningStitchElement([line1, line2], '#000');
    const stitches = el.digitize(settings);

    const trimCount = stitches.filter(s => s.cmd === TRIM).length;
    const jumpCount = stitches.filter(s => s.cmd === JUMP).length;
    expect(trimCount).toBeGreaterThanOrEqual(1);
    expect(jumpCount).toBeGreaterThanOrEqual(1);
  });

  it('autoroutes connected source branches without jump stitches', () => {
    const left: Point[] = [
      { x: 0, y: 5 },
      { x: 5, y: 5 },
    ];
    const right: Point[] = [
      { x: 5, y: 5 },
      { x: 10, y: 5 },
    ];
    const top: Point[] = [
      { x: 5, y: 0 },
      { x: 5, y: 5 },
    ];
    const stitches = new RunningStitchElement([left, right, top], '#000').digitize(settings);

    expect(stitches.some(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toBe(false);
    expect(stitches.every(stitch => stitch.x === 5 || stitch.y === 5)).toBe(true);
  });

  it('adds a routing node at source-polyline intersections without changing geometry', () => {
    const horizontal: Point[] = [
      { x: 0, y: 5 },
      { x: 10, y: 5 },
    ];
    const vertical: Point[] = [
      { x: 5, y: 0 },
      { x: 5, y: 10 },
    ];
    const stitches = new RunningStitchElement([horizontal, vertical], '#000').digitize(settings);

    expect(stitches.some(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toBe(false);
    expect(stitches.some(stitch => stitch.x === 5 && stitch.y === 5)).toBe(true);
    expect(stitches.every(stitch => stitch.x === 5 || stitch.y === 5)).toBe(true);
  });

  it('preserves short branch tips between regular stitch intervals', () => {
    const trunk: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const shortBranch: Point[] = [
      { x: 5, y: 0 },
      { x: 5, y: 0.8 },
    ];
    const stitches = new RunningStitchElement([trunk, shortBranch], '#000').digitize(settings);

    expect(stitches.some(stitch => stitch.x === 5 && stitch.y === 0.8)).toBe(true);
  });

  it('experimentally prefers a corner over a nearby regular sample', () => {
    const line: Point[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 3 }];
    const element = new RunningStitchElement([line], '#000');
    const stitches = element.digitize(
      { ...settings, runningStitchLength: 0.9 },
      { experimentalPreferCorners: true, minimumCornerAngleDegrees: 30 },
    );
    expect(stitches.some(stitch => stitch.x === 1 && stitch.y === 0)).toBe(true);
    for (let index = 1; index < stitches.length; index++) {
      expect(Math.hypot(stitches[index].x - stitches[index - 1].x, stitches[index].y - stitches[index - 1].y))
        .toBeGreaterThanOrEqual(0.45 - 1e-8);
    }
    expect(() => element.digitize(settings, {
      experimentalPreferCorners: true, minimumCornerAngleDegrees: NaN,
    })).toThrow(/angle/i);
  });

  it('only sews bounded links when experimental component routing is requested', () => {
    const lines: Point[][] = [
      [{ x: 0, y: 0 }, { x: 5, y: 0 }],
      [{ x: 6, y: 0 }, { x: 10, y: 0 }],
      [{ x: 30, y: 0 }, { x: 35, y: 0 }],
    ];
    const element = new RunningStitchElement(lines, '#000');
    const ordinary = element.digitize(settings);
    const experimental = element.digitize(settings, {
      experimentalComponentRouting: true,
      experimentalMaxSewnGapMm: 3,
      experimentalCycleAware: true,
    });
    expect(ordinary.filter(stitch => stitch.cmd === JUMP)).toHaveLength(2);
    expect(experimental.filter(stitch => stitch.cmd === JUMP)).toHaveLength(1);
    expect(experimental.some(stitch => stitch.cmd === TRIM)).toBe(true);
    expect(() => element.digitize(settings, { experimentalMaxSewnGapMm: 3 }))
      .toThrow(/requires experimental component routing/);
  });

  it.each([false, true])('preserves tiny source segments in the experimental route (corner preference %s)', preferCorners => {
    const element = new RunningStitchElement([[{ x: 0, y: 0 }, { x: 0.25, y: 0 }]], '#000');
    expect(element.digitize(settings).filter(stitch => stitch.cmd === STITCH)).toHaveLength(1);
    const stitches = element.digitize(settings, {
      experimentalComponentRouting: true,
      experimentalPreferCorners: preferCorners,
    });
    expect(stitches).toEqual([
      { x: 0, y: 0, cmd: STITCH },
      { x: 0.25, y: 0, cmd: STITCH },
    ]);
  });

  it('recognizes a tiny experimental run at its final fitted size', () => {
    const element = new RunningStitchElement([[{ x: 0, y: 0 }, { x: 0.8, y: 0 }]], '#000');
    const stitches = element.digitize({ ...settings, stitchScaleCompensation: 2 }, {
      experimentalComponentRouting: true,
    });
    expect(stitches.map(stitch => stitch.x)).toEqual([0, 0.8]);
  });

  it('preserves corners of compact closed line-art details', () => {
    const detail: Point[] = [
      { x: 0, y: 0 },
      { x: 0.8, y: 0 },
      { x: 0.8, y: 0.8 },
      { x: 0, y: 0.8 },
      { x: 0, y: 0 },
    ];
    const stitches = new RunningStitchElement([detail], '#000').digitize(settings);

    for (const corner of detail.slice(0, -1)) {
      expect(stitches.some(stitch => stitch.x === corner.x && stitch.y === corner.y)).toBe(true);
    }
  });

  it('single point polyline is skipped (< 2 points)', () => {
    const singlePt: Point[] = [{ x: 5, y: 5 }];
    const el = new RunningStitchElement([singlePt], '#000');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('empty polylines returns empty array', () => {
    const el = new RunningStitchElement([], '#000');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('all output coordinates are finite (not NaN)', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 50, y: 75 },
      { x: 100, y: 0 },
    ];
    const el = new RunningStitchElement([line], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('stitch spacing matches settings.runningStitchLength approximately', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 25, y: 0 },
    ];
    const customSettings = { ...DEFAULT_EMBROIDERY_SETTINGS, runningStitchLength: 5.0 };
    const el = new RunningStitchElement([line], '#000');
    const stitches = el.digitize(customSettings);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    // 25mm / 5mm = 5 segments => 6 points
    expect(stitchOnly.length).toBeGreaterThanOrEqual(5);

    for (let i = 1; i < stitchOnly.length; i++) {
      const dx = stitchOnly[i].x - stitchOnly[i - 1].x;
      const dy = stitchOnly[i].y - stitchOnly[i - 1].y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      expect(dist).toBeCloseTo(5.0, 0);
    }
  });

  it('handles polyline with NaN points gracefully', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: NaN, y: 5 },
      { x: 10, y: 10 },
    ];
    const el = new RunningStitchElement([line], '#000');
    const stitches = el.digitize(settings);

    // All output coordinates must be finite
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('respects minimum stitch length of 0.5', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const tinySettings = { ...DEFAULT_EMBROIDERY_SETTINGS, runningStitchLength: 0.01 };
    const el = new RunningStitchElement([line], '#000');
    const stitches = el.digitize(tinySettings);

    // Should use 0.5 minimum, not 0.01 => at most 10/0.5 = 20 segments + 1 = 21 stitches
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeLessThanOrEqual(25);
    expect(stitchOnly.length).toBeGreaterThan(0);
  });

  it('does not subdivide short running-stitch segments into micro-stitches', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 0.76, y: 0 },
      { x: 1.1, y: 0 },
    ];
    const el = new RunningStitchElement([line], '#000');
    const stitches = el.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, runningStitchLength: 0.5 });
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    const distances = stitchOnly.slice(1).map((stitch, index) => {
      const previous = stitchOnly[index];
      return Math.hypot(stitch.x - previous.x, stitch.y - previous.y);
    });

    expect(Math.min(...distances)).toBeGreaterThanOrEqual(0.5);
  });

  it('coalesces arc-length samples that form micro-stitches at sharp corners', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 0.55, y: 0 },
      { x: 0.1, y: 0.1 },
      { x: 1, y: 0.1 },
    ];
    const el = new RunningStitchElement([line], '#000');
    const stitches = el.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, runningStitchLength: 0.5 });
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    const distances = stitchOnly.slice(1).map((stitch, index) => {
      const previous = stitchOnly[index];
      return Math.hypot(stitch.x - previous.x, stitch.y - previous.y);
    });

    expect(Math.min(...distances)).toBeGreaterThanOrEqual(0.45);
  });
});
