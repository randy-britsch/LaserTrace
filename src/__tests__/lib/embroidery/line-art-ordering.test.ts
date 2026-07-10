import {
  estimateRunningOrderMetrics,
  orderRunningObjectsForLineArt,
} from '@/lib/embroidery/line-art-ordering';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeRunningObject(
  id: string,
  points: Array<{ x: number; y: number }>,
  overrides: Partial<EmbroideryObject> = {},
): EmbroideryObject {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  return {
    id,
    source: { kind: 'centerline', sourceId: id },
    role: 'running',
    color: { hex: '#111111' },
    geometry: {
      points,
      bounds: {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      },
      areaMm2: 0,
      minWidthMm: Math.min(maxX - minX, maxY - minY),
      maxWidthMm: Math.max(maxX - minX, maxY - minY),
    },
    stitch: { density: 1, underlay: false },
    order: 0,
    warnings: [],
    ...overrides,
  };
}

describe('line-art ordering', () => {
  it('orders running objects by nearest-neighbor travel', () => {
    const objects = [
      makeRunningObject('a', [{ x: 50, y: 0 }, { x: 60, y: 0 }]),
      makeRunningObject('b', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
      makeRunningObject('c', [{ x: 12, y: 1 }, { x: 20, y: 1 }]),
    ];

    const ordered = orderRunningObjectsForLineArt(objects);

    expect(ordered.map((item) => item.object.id)).toEqual(['b', 'c', 'a']);
  });

  it('reverses a path when its end is closer than its start', () => {
    const objects = [
      makeRunningObject('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
      makeRunningObject('b', [{ x: 30, y: 0 }, { x: 12, y: 0 }]),
    ];

    const ordered = orderRunningObjectsForLineArt(objects);

    expect(ordered.map((item) => item.object.id)).toEqual(['a', 'b']);
    expect(ordered[1].reversed).toBe(true);
  });

  it('uses deterministic tie-breakers for equidistant candidates', () => {
    const objects = [
      makeRunningObject('anchor', [{ x: 0, y: 0 }, { x: 4, y: 0 }]),
      makeRunningObject('lower', [{ x: 10, y: 8 }, { x: 14, y: 8 }]),
      makeRunningObject('upper', [{ x: 10, y: 2 }, { x: 14, y: 2 }]),
    ];

    const ordered = orderRunningObjectsForLineArt(objects);

    expect(ordered.map((item) => item.object.id)).toEqual(['anchor', 'upper', 'lower']);
  });

  it('handles missing points with bounds fallback', () => {
    const objects = [
      makeRunningObject('a', [{ x: 0, y: 0 }, { x: 4, y: 0 }]),
      makeRunningObject('b', [{ x: 0, y: 0 }, { x: 1, y: 1 }], {
        geometry: {
          bounds: { x: 8, y: 0, width: 4, height: 2 },
        },
      }),
    ];

    const ordered = orderRunningObjectsForLineArt(objects);

    expect(ordered.map((item) => item.object.id)).toEqual(['a', 'b']);
  });

  it('reduces estimated travel on scattered synthetic paths', () => {
    const objects = [
      makeRunningObject('a', [{ x: 90, y: 40 }, { x: 100, y: 40 }]),
      makeRunningObject('b', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
      makeRunningObject('c', [{ x: 20, y: 5 }, { x: 32, y: 5 }]),
      makeRunningObject('d', [{ x: 55, y: 25 }, { x: 62, y: 25 }]),
    ];

    const baseline = estimateRunningOrderMetrics(objects.map((object) => ({ object, reversed: false })));
    const ordered = orderRunningObjectsForLineArt(objects);
    const optimized = estimateRunningOrderMetrics(ordered);

    expect(optimized.estimatedTravelMm).toBeLessThan(baseline.estimatedTravelMm);
  });
});