import {
  signedArea,
  isClockwise,
  closeRing,
  boundsOfPoints,
  normalizeRings,
} from '@/lib/embroidery/geometry/polygon';

describe('geometry/polygon', () => {
  it('computes signed area', () => {
    const ccw = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
    const cw = [...ccw].reverse();

    expect(signedArea(ccw)).toBeGreaterThan(0);
    expect(signedArea(cw)).toBeLessThan(0);
  });

  it('detects clockwise orientation', () => {
    const ccw = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }, { x: 0, y: 2 }];
    expect(isClockwise(ccw)).toBe(false);
    expect(isClockwise([...ccw].reverse())).toBe(true);
  });

  it('closes open rings and computes bounds', () => {
    const open = [{ x: 2, y: 3 }, { x: 8, y: 3 }, { x: 8, y: 9 }, { x: 2, y: 9 }];
    const closed = closeRing(open);
    const bounds = boundsOfPoints(closed);

    expect(closed[0]).toEqual(closed[closed.length - 1]);
    expect(bounds).toEqual({ x: 2, y: 3, width: 6, height: 6 });
  });

  it('normalizes multiple rings with deterministic warning', () => {
    const result = normalizeRings([
      [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }],
      [{ x: 20, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 5 }, { x: 20, y: 5 }],
    ]);

    expect(result.rings).toHaveLength(2);
    expect(result.warnings).toContain('Compound paths are approximated as independent filled rings.');
  });
});
