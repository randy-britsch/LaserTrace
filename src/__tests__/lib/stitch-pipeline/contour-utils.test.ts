import {
  signedArea,
  isOuterContour,
  classifyContours,
  getOuterContours,
  getHoles,
} from '@/lib/processing/stitch-pipeline/contour-utils';

// Clockwise square in Y-down coordinate system => positive signed area
const CW_SQUARE = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

// Counterclockwise square in Y-down coordinate system => negative signed area
const CCW_SQUARE = [
  { x: 0, y: 0 },
  { x: 0, y: 10 },
  { x: 10, y: 10 },
  { x: 10, y: 0 },
];

// Right triangle: (0,0), (10,0), (0,10) — clockwise in Y-down
const CW_TRIANGLE = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 0, y: 10 },
];

// Collinear points along the x-axis
const COLLINEAR = [
  { x: 0, y: 0 },
  { x: 5, y: 0 },
  { x: 10, y: 0 },
];

describe('contour-utils', () => {
  describe('signedArea', () => {
    it('returns positive area for clockwise square (Y-down)', () => {
      // Shoelace formula for CW_SQUARE:
      // 0.5 * |sum of (x_i * y_{i+1} - x_{i+1} * y_i)|
      // Expected area: 100, signed = +100
      expect(signedArea(CW_SQUARE)).toBeCloseTo(100, 6);
    });

    it('returns negative area for counterclockwise square (Y-down)', () => {
      expect(signedArea(CCW_SQUARE)).toBeCloseTo(-100, 6);
    });

    it('computes correct area for a triangle', () => {
      // Area of right triangle with legs 10: 0.5 * 10 * 10 = 50
      expect(signedArea(CW_TRIANGLE)).toBeCloseTo(50, 6);
    });

    it('returns 0 for fewer than 3 points', () => {
      expect(signedArea([])).toBe(0);
      expect(signedArea([{ x: 0, y: 0 }])).toBe(0);
      expect(signedArea([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(0);
    });

    it('returns 0 for collinear points', () => {
      expect(signedArea(COLLINEAR)).toBeCloseTo(0, 6);
    });
  });

  describe('isOuterContour', () => {
    it('returns true for clockwise winding (positive area)', () => {
      expect(isOuterContour(CW_SQUARE)).toBe(true);
    });

    it('returns false for counterclockwise winding (negative area)', () => {
      expect(isOuterContour(CCW_SQUARE)).toBe(false);
    });

    it('returns false for collinear points (area = 0)', () => {
      expect(isOuterContour(COLLINEAR)).toBe(false);
    });
  });

  describe('classifyContours', () => {
    it('classifies a mix of outer and hole contours', () => {
      const result = classifyContours([CW_SQUARE, CCW_SQUARE]);

      // Sorted by absolute area descending; both have |area| = 100
      expect(result).toHaveLength(2);

      const outer = result.filter(c => c.isOuter);
      const holes = result.filter(c => !c.isOuter);
      expect(outer).toHaveLength(1);
      expect(holes).toHaveLength(1);
    });

    it('applies Ink/Stitch fallback: largest contour is always outer even if negative area', () => {
      // Large CCW (negative area) + small CW (positive area)
      const largeCCW = [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
        { x: 100, y: 100 },
        { x: 100, y: 0 },
      ]; // area = -10000
      const smallCW = [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 5 },
        { x: 0, y: 5 },
      ]; // area = +25

      const result = classifyContours([largeCCW, smallCW]);
      // Sorted by |area|: largeCCW first (|10000|), smallCW second (|25|)
      // Ink/Stitch fallback: classified[0].isOuter = true
      expect(result[0].isOuter).toBe(true);
      expect(Math.abs(result[0].area)).toBeCloseTo(10000, 0);
    });

    it('marks zero-area contours (index > 0) as holes', () => {
      const result = classifyContours([CW_SQUARE, COLLINEAR]);
      // CW_SQUARE has |area| = 100, COLLINEAR has area = 0
      // Sorted: CW_SQUARE first, COLLINEAR second
      // classified[0].isOuter = true (largest)
      // classified[1].area === 0 => isOuter = false
      const collinearEntry = result.find(c => c.area === 0);
      expect(collinearEntry).toBeDefined();
      expect(collinearEntry!.isOuter).toBe(false);
    });

    it('handles a single contour (always outer)', () => {
      const result = classifyContours([CCW_SQUARE]);
      expect(result).toHaveLength(1);
      expect(result[0].isOuter).toBe(true); // Ink/Stitch fallback
    });

    it('returns empty array for empty input', () => {
      expect(classifyContours([])).toEqual([]);
    });

    it('preserves original points in classified output', () => {
      const result = classifyContours([CW_SQUARE]);
      expect(result[0].points).toBe(CW_SQUARE);
    });
  });

  describe('getOuterContours', () => {
    it('returns only outer contour point arrays', () => {
      const outers = getOuterContours([CW_SQUARE, CCW_SQUARE]);
      // One of the two will be classified as outer
      expect(outers.length).toBeGreaterThanOrEqual(1);
      // All returned arrays should reference the original points
      for (const pts of outers) {
        expect(pts === CW_SQUARE || pts === CCW_SQUARE).toBe(true);
      }
    });

    it('returns empty array for empty input', () => {
      expect(getOuterContours([])).toEqual([]);
    });

    it('returns the single contour when only one is provided', () => {
      const outers = getOuterContours([CW_SQUARE]);
      expect(outers).toHaveLength(1);
      expect(outers[0]).toBe(CW_SQUARE);
    });
  });

  describe('getHoles', () => {
    it('returns only hole contour point arrays', () => {
      const holes = getHoles([CW_SQUARE, CCW_SQUARE]);
      expect(holes.length).toBeGreaterThanOrEqual(1);
      for (const pts of holes) {
        expect(pts === CW_SQUARE || pts === CCW_SQUARE).toBe(true);
      }
    });

    it('returns empty array for empty input', () => {
      expect(getHoles([])).toEqual([]);
    });

    it('returns empty when single contour (always classified as outer)', () => {
      const holes = getHoles([CCW_SQUARE]);
      expect(holes).toHaveLength(0);
    });
  });
});
