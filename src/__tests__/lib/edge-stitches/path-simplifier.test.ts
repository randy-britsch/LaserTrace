import {
  simplifyPath,
  resamplePath,
} from '@/lib/processing/edge-stitches/path-simplifier';
import type { Point } from '@/lib/processing/svg-path';

// ---------------------------------------------------------------------------
// simplifyPath (Ramer-Douglas-Peucker)
// ---------------------------------------------------------------------------
describe('simplifyPath', () => {
  it('reduces a straight line to its 2 endpoints', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 10, y: 0 },
      { x: 15, y: 0 },
      { x: 20, y: 0 },
    ];
    const simplified = simplifyPath(line, 1.0);

    expect(simplified).toHaveLength(2);
    expect(simplified[0]).toEqual({ x: 0, y: 0 });
    expect(simplified[1]).toEqual({ x: 20, y: 0 });
  });

  it('preserves the corner of an L-shape', () => {
    const lShape: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    // Tolerance 1: the corner at (10,0) is far from the line (0,0)-(10,10)
    const simplified = simplifyPath(lShape, 1.0);

    expect(simplified.length).toBeGreaterThanOrEqual(3);
    expect(simplified).toContainEqual({ x: 10, y: 0 });
  });

  it('returns the single point for a 1-point input', () => {
    const single: Point[] = [{ x: 5, y: 5 }];
    const simplified = simplifyPath(single, 1.0);

    expect(simplified).toHaveLength(1);
    expect(simplified[0]).toEqual({ x: 5, y: 5 });
  });

  it('returns 2 points unchanged for a 2-point input', () => {
    const two: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 10 }];
    const simplified = simplifyPath(two, 1.0);

    expect(simplified).toHaveLength(2);
  });

  it('simplifies more aggressively with high tolerance', () => {
    // A slight curve: middle points deviate up to 2 units from the baseline
    const curve: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 1 },
      { x: 10, y: 2 },
      { x: 15, y: 1 },
      { x: 20, y: 0 },
    ];
    const strict = simplifyPath(curve, 0.1);
    const loose = simplifyPath(curve, 10.0);

    expect(loose.length).toBeLessThanOrEqual(strict.length);
    // With tolerance 10, all points are within tolerance -> just endpoints
    expect(loose).toHaveLength(2);
  });

  it('handles an empty array gracefully', () => {
    const simplified = simplifyPath([], 1.0);
    expect(simplified).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// resamplePath
// ---------------------------------------------------------------------------
describe('resamplePath', () => {
  it('evenly spaces points along a straight line', () => {
    // Straight line from (0,0) to (10,0), spacing = 5
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 4, y: 0 },
      { x: 6, y: 0 },
      { x: 8, y: 0 },
      { x: 10, y: 0 },
    ];
    const resampled = resamplePath(line, 5);

    // Total length = 10, spacing = 5 => first point, point at ~5, point at 10
    expect(resampled.length).toBeGreaterThanOrEqual(2);
    // First point
    expect(resampled[0]).toEqual({ x: 0, y: 0 });
    // Last point included
    const last = resampled[resampled.length - 1];
    expect(last.x).toBeCloseTo(10, 1);
    expect(last.y).toBeCloseTo(0, 1);
  });

  it('always includes the last point', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 7, y: 0 },
    ];
    const resampled = resamplePath(line, 5);
    const last = resampled[resampled.length - 1];
    expect(last.x).toBeCloseTo(7, 1);
  });

  it('returns single point unchanged for a 1-point input', () => {
    const single: Point[] = [{ x: 5, y: 5 }];
    const resampled = resamplePath(single, 2);
    expect(resampled).toHaveLength(1);
    expect(resampled[0]).toEqual({ x: 5, y: 5 });
  });

  it('returns start + end when spacing is larger than total path length', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ];
    // Path length = 1, spacing = 100
    const resampled = resamplePath(line, 100);

    expect(resampled).toHaveLength(2);
    expect(resampled[0]).toEqual({ x: 0, y: 0 });
    expect(resampled[1]).toEqual({ x: 1, y: 0 });
  });

  it('handles a diagonal line correctly', () => {
    // Diagonal: (0,0) to (10,10), length = ~14.14
    const diag: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
      { x: 10, y: 10 },
    ];
    // spacing = 7.07 => should pick up roughly 2 intervals + endpoint
    const resampled = resamplePath(diag, 7.07);

    expect(resampled.length).toBeGreaterThanOrEqual(2);
    expect(resampled[0]).toEqual({ x: 0, y: 0 });
    const last = resampled[resampled.length - 1];
    expect(last.x).toBeCloseTo(10, 1);
    expect(last.y).toBeCloseTo(10, 1);
  });
});
