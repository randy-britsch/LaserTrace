import { autorouteRunningStitchPolylines } from '@/lib/processing/stitch-pipeline/running-stitch-autoroute';
import type { Point } from '@/lib/processing/svg-path';

function key(a: Point, b: Point): string {
  const first = `${a.x},${a.y}`;
  const second = `${b.x},${b.y}`;
  return first < second ? `${first}:${second}` : `${second}:${first}`;
}

function segments(polylines: Point[][]): string[] {
  return polylines.flatMap(line => line.slice(1).map((point, index) => key(line[index], point)));
}

describe('experimental cycle-aware running-stitch routing', () => {
  it('replaces a third graph-edge pass with a jump while keeping every source edge sewn', () => {
    const source: Point[][] = [];
    for (let x = 0; x < 4; x++) {
      for (let y = 0; y < 4; y++) {
        if (x < 3 && !(x === 2 && y === 0) && !(x === 0 && y === 3)) {
          source.push([{ x, y }, { x: x + 1, y }]);
        }
        if (y < 3 && !(x === 3 && y === 0)) {
          source.push([{ x, y }, { x, y: y + 1 }]);
        }
      }
    }
    const cycle = segments(autorouteRunningStitchPolylines(source, { strategy: 'experimental-cycle-aware' }));
    const limitedRoutes = autorouteRunningStitchPolylines(source, { strategy: 'experimental-limited-retrace' });
    const limited = segments(limitedRoutes);
    const counts = new Map<string, number>();
    for (const segment of limited) counts.set(segment, (counts.get(segment) ?? 0) + 1);

    expect(Math.max(...[...new Set(cycle)].map(segment => cycle.filter(item => item === segment).length))).toBe(3);
    expect(limitedRoutes).toHaveLength(2);
    expect(new Set(limited)).toEqual(new Set(segments(source)));
    expect(Math.max(...counts.values())).toBe(2);
  });

  it('covers every source edge and traverses a cycle without retracing it', () => {
    const source = [
      [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }],
      [{ x: 0, y: 0 }, { x: -5, y: 0 }],
      [{ x: 10, y: 0 }, { x: 15, y: 0 }],
      [{ x: 10, y: 10 }, { x: 15, y: 10 }],
      [{ x: 0, y: 10 }, { x: -5, y: 10 }],
    ];
    const routed = autorouteRunningStitchPolylines(source, { strategy: 'experimental-cycle-aware' });
    const sourceEdges = new Set(segments(source));
    const routedEdges = segments(routed);
    expect(routed).toHaveLength(1);
    expect(new Set(routedEdges)).toEqual(sourceEdges);
    expect(routedEdges.length).toBeLessThan(segments(autorouteRunningStitchPolylines(source)).length);
    expect(autorouteRunningStitchPolylines(source, { strategy: 'experimental-cycle-aware' })).toEqual(routed);
  });

  describe('experimental component-aware running-stitch routing', () => {
    const options = {
      strategy: 'experimental-cycle-aware' as const,
      experimentalComponentRouting: { maxSewnGapMm: 3 },
    };

    it('joins nearby components with a bounded sewn connection', () => {
      const source = [
        [{ x: 0, y: 0 }, { x: 5, y: 0 }],
        [{ x: 6, y: 0 }, { x: 10, y: 0 }],
      ];
      const routed = autorouteRunningStitchPolylines(source, options);
      expect(routed).toHaveLength(1);
      expect(new Set(segments(routed))).toEqual(new Set(['0,0:5,0', '5,0:6,0', '10,0:6,0']));
      expect(autorouteRunningStitchPolylines(source, options)).toEqual(routed);
      expect(autorouteRunningStitchPolylines(source)).toHaveLength(2);
    });

    it('retains a jump for a gap above the configured limit', () => {
      const source = [
        [{ x: 0, y: 0 }, { x: 5, y: 0 }],
        [{ x: 9, y: 0 }, { x: 12, y: 0 }],
      ];
      const routed = autorouteRunningStitchPolylines(source, options);
      expect(routed).toHaveLength(2);
      expect(new Set(segments(routed))).toEqual(new Set(['0,0:5,0', '12,0:9,0']));
    });

    it('visits each separated component once rather than retracing long jumps', () => {
      const source = [
        [{ x: 0, y: 0 }, { x: 5, y: 0 }],
        [{ x: 20, y: 0 }, { x: 25, y: 0 }],
        [{ x: 0, y: 20 }, { x: 5, y: 20 }],
        [{ x: 0, y: -20 }, { x: 5, y: -20 }],
      ];
      const routed = autorouteRunningStitchPolylines(source, options);
      expect(routed).toHaveLength(source.length);
      expect(segments(routed).sort()).toEqual(segments(source).sort());
      expect(autorouteRunningStitchPolylines(source, options)).toEqual(routed);
    });

    it('uses the configured boundary and supports disabling sewn gaps', () => {
      const source = [
        [{ x: 0, y: 0 }, { x: 1, y: 0 }],
        [{ x: 4, y: 0 }, { x: 5, y: 0 }],
      ];
      expect(autorouteRunningStitchPolylines(source, options)).toHaveLength(1);
      expect(autorouteRunningStitchPolylines(source, {
        ...options, experimentalComponentRouting: { maxSewnGapMm: 0 },
      })).toHaveLength(2);
    });

    it('can connect to multiple interior points without losing the source edge', () => {
      const source = [
        [{ x: 0, y: 0 }, { x: 10, y: 0 }],
        [{ x: 2, y: 1 }, { x: 2, y: 2 }],
        [{ x: 8, y: 1 }, { x: 8, y: 2 }],
      ];
      const routed = autorouteRunningStitchPolylines(source, options);
      expect(routed).toHaveLength(1);
      expect(new Set(segments(routed))).toEqual(new Set([
        '0,0:2,0', '2,0:8,0', '10,0:8,0',
        '2,0:2,1', '2,1:2,2', '8,0:8,1', '8,1:8,2',
      ]));
    });

    it('connects components using shortest available links without losing source edges', () => {
      const source = [
        [{ x: 0, y: 0 }, { x: 1, y: 0 }],
        [{ x: 10, y: 0 }, { x: 11, y: 0 }],
        [{ x: 2, y: 0 }, { x: 3, y: 0 }],
      ];
      const routed = autorouteRunningStitchPolylines(source, options);
      const routedEdges = new Set(segments(routed));
      expect(routedEdges).toEqual(new Set(['0,0:1,0', '1,0:2,0', '2,0:3,0', '10,0:11,0']));
      expect(routed).toHaveLength(2);
    });

    it('rejects invalid limits instead of changing routing silently', () => {
      const source = [[{ x: 0, y: 0 }, { x: 1, y: 0 }]];
      for (const maxSewnGapMm of [-1, NaN, Infinity]) {
        expect(() => autorouteRunningStitchPolylines(source, {
          experimentalComponentRouting: { maxSewnGapMm },
        })).toThrow(/non-negative, finite/);
      }
    });

    it('rejects graphs exceeding the component-comparison budget', () => {
      const source = Array.from({ length: 3200 }, (_, index) => [
        { x: index * 10, y: 0 }, { x: index * 10 + 1, y: 0 },
      ]);
      expect(() => autorouteRunningStitchPolylines(source, options)).toThrow(/exceeds the supported graph size/);
    }, 15000);
  });

  it('keeps disconnected components separate and handles intersections', () => {
    const source = [
      [{ x: 0, y: 5 }, { x: 10, y: 5 }],
      [{ x: 5, y: 0 }, { x: 5, y: 10 }],
      [{ x: 50, y: 0 }, { x: 60, y: 0 }],
    ];
    const routed = autorouteRunningStitchPolylines(source, { strategy: 'experimental-cycle-aware' });
    expect(routed).toHaveLength(2);
    const expected = new Set([
      '0,5:5,5', '10,5:5,5', '5,0:5,5', '5,10:5,5', '50,0:60,0',
    ]);
    expect(new Set(segments(routed))).toEqual(expected);
    expect(autorouteRunningStitchPolylines([], { strategy: 'experimental-cycle-aware' })).toEqual([]);
  });

  it('covers every grid edge without introducing off-graph travel', () => {
    const source: Point[][] = [];
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        if (x < 4) source.push([{ x, y }, { x: x + 1, y }]);
        if (y < 4) source.push([{ x, y }, { x, y: y + 1 }]);
      }
    }
    const routed = autorouteRunningStitchPolylines(source, { strategy: 'experimental-cycle-aware' });
    expect(routed).toHaveLength(1);
    expect(new Set(segments(routed))).toEqual(new Set(segments(source)));
  });

  it('joins partially overlapping collinear segments without doubling their shared edge', () => {
    const source = [
      [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      [{ x: 5, y: 0 }, { x: 15, y: 0 }],
    ];
    const routed = autorouteRunningStitchPolylines(source, { strategy: 'experimental-cycle-aware' });
    expect(routed).toHaveLength(1);
    expect(segments(routed)).toHaveLength(3);
    expect(new Set(segments(routed))).toEqual(new Set(['0,0:5,0', '10,0:5,0', '10,0:15,0']));
  });

  it('does not connect nearby parallel lines without an intersection', () => {
    const source = [
      [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      [{ x: 5, y: 0.01 }, { x: 15, y: 0.01 }],
    ];
    expect(autorouteRunningStitchPolylines(source, { strategy: 'experimental-cycle-aware' })).toHaveLength(2);
  });

  it('splits nested and reversed collinear paths into unique source edges', () => {
    const source = [
      [{ x: 0, y: 0 }, { x: 12, y: 0 }],
      [{ x: 9, y: 0 }, { x: 3, y: 0 }],
      [{ x: 12, y: 0 }, { x: 15, y: 0 }],
    ];
    const routed = autorouteRunningStitchPolylines(source, { strategy: 'experimental-cycle-aware' });
    expect(routed).toHaveLength(1);
    expect(new Set(segments(routed))).toEqual(new Set(['0,0:3,0', '3,0:9,0', '12,0:9,0', '12,0:15,0']));
    expect(segments(routed)).toHaveLength(4);
  });
});
