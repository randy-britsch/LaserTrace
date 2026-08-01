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
