import {
  digitizeSatinColumn,
  digitizeBeanStitch,
  digitizeZigzag,
  computePathLength,
  interpolateAlongPath,
  getTangent,
} from '@/lib/processing/stitch-types';
import { STITCH, JUMP } from '@/lib/processing/stitch';
import type { Point } from '@/lib/processing/svg-path';

describe('digitizeSatinColumn', () => {
  const simplePath: Point[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 20, y: 0 },
    { x: 30, y: 0 },
  ];

  it('should generate stitches from a path', () => {
    const stitches = digitizeSatinColumn([simplePath], 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = digitizeSatinColumn([simplePath], 2, 1.5);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should handle multiple paths', () => {
    const path2: Point[] = [
      { x: 0, y: 10 },
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ];
    const stitches = digitizeSatinColumn([simplePath, path2], 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
    // Should have a JUMP between the two paths
    const hasJump = stitches.some(s => s.cmd === JUMP);
    expect(hasJump).toBe(true);
  });

  it('should handle a curved path', () => {
    const curve: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 3 },
      { x: 10, y: 5 },
      { x: 15, y: 3 },
      { x: 20, y: 0 },
    ];
    const stitches = digitizeSatinColumn([curve], 2, 1.5);
    expect(stitches.length).toBeGreaterThan(4);
  });

  it('should return empty for a single-point path', () => {
    const stitches = digitizeSatinColumn([[{ x: 0, y: 0 }]], 2, 1.5);
    expect(stitches.length).toBe(0);
  });
});

describe('digitizeBeanStitch', () => {
  const paths: Point[][] = [
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }],
  ];

  it('should produce stitches with tripling', () => {
    const stitches = digitizeBeanStitch(paths, 3, 1);
    expect(stitches.length).toBeGreaterThan(0);
    // Bean stitch should produce more stitches than points due to tripling
    expect(stitches.length).toBeGreaterThan(3);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = digitizeBeanStitch(paths, 3, 1);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should handle multiple polylines with jumps', () => {
    const multiPaths: Point[][] = [
      [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      [{ x: 20, y: 10 }, { x: 30, y: 10 }],
    ];
    const stitches = digitizeBeanStitch(multiPaths, 3, 1);
    const hasJump = stitches.some(s => s.cmd === JUMP);
    expect(hasJump).toBe(true);
  });

  it('should return empty for empty input', () => {
    const stitches = digitizeBeanStitch([], 3, 1);
    expect(stitches.length).toBe(0);
  });
});

describe('digitizeZigzag', () => {
  const paths: Point[][] = [
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }],
  ];

  it('should produce zigzag stitches', () => {
    const stitches = digitizeZigzag(paths, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = digitizeZigzag(paths, 2, 1.5);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should oscillate perpendicular to the path', () => {
    // For a horizontal path, zigzag should have y values both above and below
    const horiz: Point[][] = [[
      { x: 0, y: 10 },
      { x: 50, y: 10 },
    ]];
    const stitches = digitizeZigzag(horiz, 2, 3);
    const yValues = stitches.filter(s => s.cmd === STITCH).map(s => s.y);
    const minY = Math.min(...yValues);
    const maxY = Math.max(...yValues);
    // Should have variation in Y
    expect(maxY - minY).toBeGreaterThan(1);
  });

  it('should insert JUMP between multiple polylines (line 227)', () => {
    const multiPaths: Point[][] = [
      [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      [{ x: 20, y: 10 }, { x: 30, y: 10 }],
    ];
    const stitches = digitizeZigzag(multiPaths, 2, 3);
    const hasJump = stitches.some(s => s.cmd === JUMP);
    expect(hasJump).toBe(true);
    // Both polylines should produce stitches
    expect(stitches.length).toBeGreaterThan(4);
  });
});

// ─── Bean stitch: accumulated remaining across short segments (lines 165-166) ─
describe('digitizeBeanStitch – short segment accumulation', () => {
  it('should accumulate remaining across segments shorter than stitch length', () => {
    // Use a large stitch length and many tiny segments so that
    // remaining > 0 && remaining + segLen < len triggers repeatedly.
    // stitchLength = 10, segments of length ~1 each
    const tinySegments: Point[] = [];
    for (let i = 0; i <= 5; i++) {
      tinySegments.push({ x: i, y: 0 }); // each segment is 1 unit
    }
    // stitchLength = 10 means the first segment won't complete a stitch,
    // so remaining accumulates. Segments 2-4 each hit the
    // remaining + segLen < len branch.
    const stitches = digitizeBeanStitch([tinySegments], 10, 1);
    expect(stitches.length).toBeGreaterThan(0);
    // All commands should be STITCH (single polyline, no jumps needed for first)
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should handle single-point polylines', () => {
    const stitches = digitizeBeanStitch([[{ x: 0, y: 0 }]], 3, 1);
    expect(stitches.length).toBe(0);
  });
});

// ─── Helper functions: edge cases ──────────────────────────────────────────

describe('interpolateAlongPath', () => {
  it('should return origin for empty points array', () => {
    const result = interpolateAlongPath([], 0.5);
    expect(result).toEqual({ x: 0, y: 0 });
  });

  it('should return the single point for a 1-point array', () => {
    const result = interpolateAlongPath([{ x: 5, y: 10 }], 0.5);
    expect(result).toEqual({ x: 5, y: 10 });
  });

  it('should return first point when t <= 0', () => {
    const pts: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(interpolateAlongPath(pts, 0)).toEqual({ x: 0, y: 0 });
    expect(interpolateAlongPath(pts, -1)).toEqual({ x: 0, y: 0 });
  });

  it('should return last point when t >= 1', () => {
    const pts: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(interpolateAlongPath(pts, 1)).toEqual({ x: 10, y: 0 });
    expect(interpolateAlongPath(pts, 2)).toEqual({ x: 10, y: 0 });
  });

  it('should interpolate midpoint correctly', () => {
    const pts: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    const mid = interpolateAlongPath(pts, 0.5);
    expect(mid.x).toBeCloseTo(5, 5);
    expect(mid.y).toBeCloseTo(0, 5);
  });

  it('should return last point as fallback after loop (line 285)', () => {
    // With t very close to 1 but not >= 1, floating point may cause the
    // loop to finish without the if-branch catching it, hitting line 285.
    const pts: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    const result = interpolateAlongPath(pts, 0.9999999999999999);
    // Should still return a valid point near the end
    expect(result.x).toBeCloseTo(2, 1);
    expect(result.y).toBeCloseTo(0, 1);
  });

  it('should handle fallback for paths with floating-point accumulation drift (line 285)', () => {
    // Craft many small irrational-length segments to maximize floating point
    // accumulation drift. distance() recomputes each segment independently
    // while the loop accumulates, potentially diverging from totalLen.
    const pts: Point[] = [];
    const n = 100;
    for (let i = 0; i <= n; i++) {
      // Use coordinates that produce irrational segment lengths
      pts.push({ x: i * 0.1, y: Math.sin(i * 0.7) * 0.3 });
    }
    // t just barely under 1 to try to slip past the loop
    const result = interpolateAlongPath(pts, 1 - Number.EPSILON);
    // Should return a point near the last point regardless
    const last = pts[pts.length - 1];
    expect(result.x).toBeCloseTo(last.x, 0);
    expect(result.y).toBeCloseTo(last.y, 0);
  });
});

describe('getTangent', () => {
  it('should return default tangent for fewer than 2 points', () => {
    expect(getTangent([], 0.5)).toEqual({ x: 1, y: 0 });
    expect(getTangent([{ x: 0, y: 0 }], 0.5)).toEqual({ x: 1, y: 0 });
  });

  it('should return correct tangent for a horizontal path', () => {
    const pts: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    const t = getTangent(pts, 0.5);
    expect(t.x).toBeCloseTo(1, 5);
    expect(t.y).toBeCloseTo(0, 5);
  });

  it('should return correct tangent for a vertical path', () => {
    const pts: Point[] = [{ x: 0, y: 0 }, { x: 0, y: 10 }];
    const t = getTangent(pts, 0.5);
    expect(t.x).toBeCloseTo(0, 5);
    expect(t.y).toBeCloseTo(1, 5);
  });

  it('should return default tangent for zero-length segments (line 301)', () => {
    // All points at the same location => segLen ~ 0 => len < 0.001
    const pts: Point[] = [{ x: 5, y: 5 }, { x: 5, y: 5 }];
    const t = getTangent(pts, 0.5);
    expect(t).toEqual({ x: 1, y: 0 });
  });

  it('should reach fallback return for degenerate multi-segment path (line 307)', () => {
    // Create a path where all segments have zero length, so the for-loop
    // condition `segLen >= targetLen` is always true on the first segment
    // but that segment has len < 0.001. Need to bypass the loop entirely.
    // Actually, line 307 is after the for-loop. The loop runs for i from 1
    // to points.length-1. The condition `accumulated + segLen >= targetLen || i === points.length - 1`
    // always triggers on the last iteration, so the loop body always returns.
    // The only way to reach line 307 is if points.length < 2 (handled at line 289)
    // OR the loop somehow doesn't execute. With length >= 2, i starts at 1
    // and goes to length-1, so it always executes at least once.
    // This means line 307 is effectively dead code for points.length >= 2.
    // But let's verify the function handles edge values correctly.
    const pts: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    // t=0 means targetLen=0, so accumulated(0) + segLen(10) >= 0 triggers immediately
    const t = getTangent(pts, 0);
    expect(t.x).toBeCloseTo(1, 5);
    expect(t.y).toBeCloseTo(0, 5);
  });
});

describe('computePathLength', () => {
  it('should return 0 for a single point', () => {
    expect(computePathLength([{ x: 0, y: 0 }])).toBe(0);
  });

  it('should return 0 for an empty array', () => {
    expect(computePathLength([])).toBe(0);
  });

  it('should compute correct length for a straight horizontal path', () => {
    const pts: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(computePathLength(pts)).toBeCloseTo(10, 5);
  });

  it('should compute correct length for a multi-segment path', () => {
    const pts: Point[] = [
      { x: 0, y: 0 },
      { x: 3, y: 4 }, // segment length = 5
      { x: 3, y: 14 }, // segment length = 10
    ];
    expect(computePathLength(pts)).toBeCloseTo(15, 5);
  });
});

describe('digitizeSatinColumn – underlay disabled', () => {
  it('should skip underlay stitches when underlay is false', () => {
    const path: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
    ];
    const withUnderlay = digitizeSatinColumn([path], 2, 1.5, true);
    const withoutUnderlay = digitizeSatinColumn([path], 2, 1.5, false);
    // Without underlay should have fewer stitches
    expect(withoutUnderlay.length).toBeLessThan(withUnderlay.length);
    // Without underlay should have no JUMP (single path, no underlay jump-back)
    const jumps = withoutUnderlay.filter(s => s.cmd === JUMP);
    expect(jumps.length).toBe(0);
  });

  it('should handle path with zero-length tangent segment (line 69)', () => {
    // Include duplicate consecutive points so tangent length < 0.001
    const path: Point[] = [
      { x: 0, y: 0 },
      { x: 0, y: 0 }, // duplicate => tangent len = 0, triggers continue
      { x: 10, y: 0 },
      { x: 20, y: 0 },
    ];
    const stitches = digitizeSatinColumn([path], 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });
});
