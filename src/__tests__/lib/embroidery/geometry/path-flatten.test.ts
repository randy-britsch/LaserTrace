import { flattenSvgPathData } from '@/lib/embroidery/geometry/path-flatten';

describe('geometry/path-flatten', () => {
  it('flattens rectangle path into a closed ring', () => {
    const result = flattenSvgPathData('M 0 0 L 10 0 L 10 6 L 0 6 Z');
    expect(result.warnings.length).toBe(0);
    expect(result.rings).toHaveLength(1);
    expect(result.rings[0][0]).toEqual({ x: 0, y: 0 });
    expect(result.rings[0][result.rings[0].length - 1]).toEqual({ x: 0, y: 0 });
  });

  it('flattens H/V/Z commands', () => {
    const result = flattenSvgPathData('M 1 2 H 9 V 7 H 1 Z');
    const ring = result.rings[0];
    expect(ring).toEqual([
      { x: 1, y: 2 },
      { x: 9, y: 2 },
      { x: 9, y: 7 },
      { x: 1, y: 7 },
      { x: 1, y: 2 },
    ]);
  });

  it('flattens a simple quadratic curve', () => {
    const result = flattenSvgPathData('M 0 0 Q 5 10 10 0 Z', {
      curveToleranceMm: 1,
      maxCurveSegments: 16,
    });
    expect(result.rings).toHaveLength(1);
    expect(result.rings[0].length).toBeGreaterThan(5);
  });

  it('flattens a simple cubic curve', () => {
    const result = flattenSvgPathData('M 0 0 C 3 10 7 10 10 0 Z', {
      curveToleranceMm: 1,
      maxCurveSegments: 16,
    });
    expect(result.rings).toHaveLength(1);
    expect(result.rings[0].length).toBeGreaterThan(5);
  });

  it('flattens standard arc commands', () => {
    const result = flattenSvgPathData('M 0 0 A 5 5 0 0 1 10 0 Z');
    expect(result.warnings).toHaveLength(0);
    expect(result.rings).toHaveLength(1);
    expect(result.rings[0].length).toBeGreaterThan(5);
  });
});
