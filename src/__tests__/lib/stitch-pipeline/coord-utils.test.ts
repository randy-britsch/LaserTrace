import {
  interpolateSegment,
  pointOnSegment,
  computePathLength,
  walkPath,
  resamplePath,
  isFinite as isFinitePoint,
  clampToFinite,
} from '@/lib/processing/stitch-pipeline/coord-utils';

describe('coord-utils', () => {
  describe('interpolateSegment', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 10, y: 20 };

    it('returns point a at t=0', () => {
      const p = interpolateSegment(a, b, 0);
      expect(p.x).toBeCloseTo(0, 10);
      expect(p.y).toBeCloseTo(0, 10);
    });

    it('returns point b at t=1', () => {
      const p = interpolateSegment(a, b, 1);
      expect(p.x).toBeCloseTo(10, 10);
      expect(p.y).toBeCloseTo(20, 10);
    });

    it('returns midpoint at t=0.5', () => {
      const p = interpolateSegment(a, b, 0.5);
      expect(p.x).toBeCloseTo(5, 10);
      expect(p.y).toBeCloseTo(10, 10);
    });

    it('extrapolates for negative t', () => {
      const p = interpolateSegment(a, b, -1);
      expect(p.x).toBeCloseTo(-10, 10);
      expect(p.y).toBeCloseTo(-20, 10);
    });

    it('extrapolates for t > 1', () => {
      const p = interpolateSegment(a, b, 2);
      expect(p.x).toBeCloseTo(20, 10);
      expect(p.y).toBeCloseTo(40, 10);
    });
  });

  describe('pointOnSegment', () => {
    it('returns point a for a zero-length segment', () => {
      const a = { x: 5, y: 5 };
      const p = pointOnSegment(a, a, 10);
      expect(p.x).toBeCloseTo(5, 10);
      expect(p.y).toBeCloseTo(5, 10);
    });

    it('returns point a when dist=0', () => {
      const a = { x: 0, y: 0 };
      const b = { x: 10, y: 0 };
      const p = pointOnSegment(a, b, 0);
      expect(p.x).toBeCloseTo(0, 10);
      expect(p.y).toBeCloseTo(0, 10);
    });

    it('returns point b when dist equals segment length', () => {
      const a = { x: 0, y: 0 };
      const b = { x: 3, y: 4 }; // length = 5
      const p = pointOnSegment(a, b, 5);
      expect(p.x).toBeCloseTo(3, 10);
      expect(p.y).toBeCloseTo(4, 10);
    });

    it('returns midpoint when dist is half the segment length', () => {
      const a = { x: 0, y: 0 };
      const b = { x: 10, y: 0 }; // length = 10
      const p = pointOnSegment(a, b, 5);
      expect(p.x).toBeCloseTo(5, 10);
      expect(p.y).toBeCloseTo(0, 10);
    });
  });

  describe('computePathLength', () => {
    it('returns 0 for empty array', () => {
      expect(computePathLength([])).toBe(0);
    });

    it('returns 0 for single point', () => {
      expect(computePathLength([{ x: 5, y: 5 }])).toBe(0);
    });

    it('computes length of a single segment', () => {
      const pts = [{ x: 0, y: 0 }, { x: 3, y: 4 }];
      expect(computePathLength(pts)).toBeCloseTo(5, 10);
    });

    it('computes length of multiple segments', () => {
      // L-shape: (0,0)->(10,0)->(10,10), lengths 10 + 10 = 20
      const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
      expect(computePathLength(pts)).toBeCloseTo(20, 10);
    });
  });

  describe('isFinite', () => {
    it('returns true for valid point', () => {
      expect(isFinitePoint({ x: 1.5, y: -3.7 })).toBe(true);
    });

    it('returns false for NaN x', () => {
      expect(isFinitePoint({ x: NaN, y: 5 })).toBe(false);
    });

    it('returns false for NaN y', () => {
      expect(isFinitePoint({ x: 5, y: NaN })).toBe(false);
    });

    it('returns false for Infinity x', () => {
      expect(isFinitePoint({ x: Infinity, y: 5 })).toBe(false);
    });

    it('returns false for -Infinity y', () => {
      expect(isFinitePoint({ x: 5, y: -Infinity })).toBe(false);
    });

    it('returns true for zero coordinates', () => {
      expect(isFinitePoint({ x: 0, y: 0 })).toBe(true);
    });
  });

  describe('clampToFinite', () => {
    it('returns all points when all are valid', () => {
      const pts = [{ x: 1, y: 2 }, { x: 3, y: 4 }];
      const result = clampToFinite(pts);
      expect(result).toEqual(pts);
    });

    it('removes points with NaN and keeps valid ones', () => {
      const pts = [
        { x: 1, y: 2 },
        { x: NaN, y: 4 },
        { x: 3, y: NaN },
        { x: 5, y: 6 },
      ];
      const result = clampToFinite(pts);
      expect(result).toEqual([
        { x: 1, y: 2 },
        { x: 5, y: 6 },
      ]);
    });

    it('returns empty array when all points are invalid', () => {
      const pts = [
        { x: NaN, y: 0 },
        { x: Infinity, y: -Infinity },
      ];
      expect(clampToFinite(pts)).toEqual([]);
    });

    it('logs a warning when points are removed', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      clampToFinite([{ x: NaN, y: 0 }, { x: 1, y: 1 }]);
      expect(warnSpy).toHaveBeenCalledWith(
        'clampToFinite: removed 1 non-finite point(s)'
      );
      warnSpy.mockRestore();
    });

    it('does not log a warning when no points are removed', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      clampToFinite([{ x: 1, y: 1 }]);
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });

  describe('walkPath', () => {
    it('returns empty array for empty input', () => {
      expect(walkPath([], 5)).toEqual([]);
    });

    it('returns single copy of point for single-point input', () => {
      const result = walkPath([{ x: 7, y: 3 }], 5);
      expect(result).toEqual([{ x: 7, y: 3 }]);
    });

    it('returns single copy when two identical points (zero length)', () => {
      const result = walkPath([{ x: 2, y: 2 }, { x: 2, y: 2 }], 5);
      expect(result).toEqual([{ x: 2, y: 2 }]);
    });

    it('distributes stitches evenly along a straight line', () => {
      // Line from (0,0) to (10,0), stitch length 3
      // Total length = 10, numStitches = ceil(10/3) = 4
      // evenLength = 10/4 = 2.5
      // Expected points: (0,0), (2.5,0), (5,0), (7.5,0), (10,0)
      const result = walkPath([{ x: 0, y: 0 }, { x: 10, y: 0 }], 3);
      expect(result).toHaveLength(5);
      expect(result[0].x).toBeCloseTo(0, 6);
      expect(result[1].x).toBeCloseTo(2.5, 6);
      expect(result[2].x).toBeCloseTo(5, 6);
      expect(result[3].x).toBeCloseTo(7.5, 6);
      expect(result[4].x).toBeCloseTo(10, 6);
      // All y values should be 0
      for (const p of result) {
        expect(p.y).toBeCloseTo(0, 6);
      }
    });

    it('handles an L-shaped path across a corner', () => {
      // (0,0) -> (10,0) -> (10,10), total length = 20
      // stitch length 7 => numStitches = ceil(20/7) = 3
      // evenLength = 20/3 ~= 6.6667
      const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
      const result = walkPath(pts, 7);
      // First point is (0,0)
      expect(result[0].x).toBeCloseTo(0, 6);
      expect(result[0].y).toBeCloseTo(0, 6);
      // Last point should be at or very close to (10,10)
      const last = result[result.length - 1];
      expect(last.x).toBeCloseTo(10, 1);
      expect(last.y).toBeCloseTo(10, 1);
      // Should have exactly 4 points: start + 3 stitches
      expect(result).toHaveLength(4);
    });

    it('produces no short final segment (Ink/Stitch even distribution)', () => {
      // Line from (0,0) to (100,0), stitch length = 30
      // numStitches = ceil(100/30) = 4, evenLength = 25
      const result = walkPath([{ x: 0, y: 0 }, { x: 100, y: 0 }], 30);
      expect(result).toHaveLength(5); // start + 4 stitches
      // Check even spacing: each gap should be 25
      for (let i = 1; i < result.length; i++) {
        const gap = result[i].x - result[i - 1].x;
        expect(gap).toBeCloseTo(25, 6);
      }
    });

    it('handles a very short path (shorter than stitch length)', () => {
      // Line of length 2, stitch length 10
      // numStitches = ceil(2/10) = 1, evenLength = 2
      const result = walkPath([{ x: 0, y: 0 }, { x: 2, y: 0 }], 10);
      expect(result).toHaveLength(2);
      expect(result[0].x).toBeCloseTo(0, 6);
      expect(result[1].x).toBeCloseTo(2, 6);
    });

    it('handles two distinct points', () => {
      const result = walkPath([{ x: 0, y: 0 }, { x: 5, y: 0 }], 5);
      // Total length = 5, numStitches = ceil(5/5) = 1, evenLength = 5
      expect(result).toHaveLength(2);
      expect(result[0].x).toBeCloseTo(0, 6);
      expect(result[1].x).toBeCloseTo(5, 6);
    });
  });

  describe('resamplePath', () => {
    it('returns empty array for empty input', () => {
      expect(resamplePath([], 5)).toEqual([]);
    });

    it('returns single copy of point for single-point input', () => {
      const result = resamplePath([{ x: 7, y: 3 }], 5);
      expect(result).toEqual([{ x: 7, y: 3 }]);
    });

    it('produces evenly spaced points along a straight line', () => {
      // Line from (0,0) to (10,0), spacing 3
      // Samples at 0, 3, 6, 9, then last point at 10
      const result = resamplePath([{ x: 0, y: 0 }, { x: 10, y: 0 }], 3);
      expect(result[0].x).toBeCloseTo(0, 6);
      expect(result[1].x).toBeCloseTo(3, 6);
      expect(result[2].x).toBeCloseTo(6, 6);
      expect(result[3].x).toBeCloseTo(9, 6);
      // Last point included (10 - 9 = 1 > 1e-6)
      expect(result[4].x).toBeCloseTo(10, 6);
      expect(result).toHaveLength(5);
    });

    it('includes the last point when it differs from the last sample', () => {
      // Line from (0,0) to (7,0), spacing 3 => samples at 0, 3, 6; last = 7
      const result = resamplePath([{ x: 0, y: 0 }, { x: 7, y: 0 }], 3);
      const last = result[result.length - 1];
      expect(last.x).toBeCloseTo(7, 6);
    });

    it('does not duplicate the last point when it coincides with a sample', () => {
      // Line from (0,0) to (9,0), spacing 3 => samples at 0, 3, 6, 9
      // Last point at 9, distance from last sample = 0 < 1e-6 => not duplicated
      const result = resamplePath([{ x: 0, y: 0 }, { x: 9, y: 0 }], 3);
      expect(result).toHaveLength(4);
      expect(result[result.length - 1].x).toBeCloseTo(9, 6);
    });

    it('handles degenerate segment (two identical points)', () => {
      const result = resamplePath([{ x: 5, y: 5 }, { x: 5, y: 5 }], 3);
      // segLen < 1e-9 so the segment is skipped; last point distance is 0 => not appended
      // Result is just the first point
      expect(result).toHaveLength(1);
      expect(result[0].x).toBeCloseTo(5, 6);
    });
  });
});
