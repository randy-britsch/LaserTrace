import { routeWithinFill, segmentWithinFill } from '@/lib/processing/stitch-pipeline/route-geometry';

const outer = [
  { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 },
];
const counter = [
  { x: 4, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 4, y: 6 },
];

describe('segmentWithinFill', () => {
  it('accepts interior travel with a pull-compensated start', () => {
    expect(segmentWithinFill({ x: -0.1, y: 2 }, { x: 3, y: 2 }, [outer], 0.15)).toBe(true);
  });

  it('rejects travel through a counter and across open fabric', () => {
    expect(segmentWithinFill({ x: 2, y: 5 }, { x: 8, y: 5 }, [outer, counter], 0.15)).toBe(false);
    expect(segmentWithinFill({ x: -1, y: 2 }, { x: 3, y: 2 }, [outer], 0.15)).toBe(false);
  });

  it('rejects a chord through a concave opening', () => {
    const concave = [
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 },
      { x: 7, y: 10 }, { x: 7, y: 3 }, { x: 3, y: 3 },
      { x: 3, y: 10 }, { x: 0, y: 10 },
    ];
    expect(segmentWithinFill({ x: 1, y: 8 }, { x: 9, y: 8 }, [concave], 0.15)).toBe(false);
  });

  it('does not treat a separate island or exposed edge as interior travel', () => {
    const island = [
      { x: 12, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 4 }, { x: 12, y: 4 },
    ];
    expect(segmentWithinFill({ x: 1, y: 2 }, { x: 9, y: 2 }, [outer, island], 0.15)).toBe(false);
    expect(segmentWithinFill({ x: 0, y: 1 }, { x: 0, y: 9 }, [outer], 0.15)).toBe(false);
  });

  it('routes around a counter while keeping every sewn chord inside the fill', () => {
    const route = routeWithinFill({ x: 2, y: 5 }, { x: 8, y: 5 }, [outer, counter], 0.15);
    expect(route).not.toBeNull();
    expect(route!.length).toBeGreaterThan(2);
    for (let index = 1; index < route!.length; index++) {
      expect(segmentWithinFill(route![index - 1], route![index], [outer, counter], 0.15)).toBe(true);
    }
  });

  it('cannot route between separate fill islands', () => {
    const island = [{ x: 12, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 4 }, { x: 12, y: 4 }];
    expect(routeWithinFill({ x: 2, y: 2 }, { x: 14, y: 2 }, [outer, island], 0.15)).toBeNull();
  });

  it('honors the supplied sewn travel limit, including direct interior travel', () => {
    const longFill = [
      { x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 10 }, { x: 0, y: 10 },
    ];
    const from = { x: 2, y: 5 };
    const to = { x: 52, y: 5 };
    expect(routeWithinFill(from, to, [longFill], 0, 40)).toBeNull();
    expect(routeWithinFill(from, to, [longFill], 0, 60)).toEqual([from, to]);
  });
});
