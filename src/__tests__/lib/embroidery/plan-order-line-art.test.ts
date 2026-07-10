import { sortEmbroideryObjectsForPlanning } from '@/lib/embroidery/plan-order';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject>): EmbroideryObject {
  return {
    id: 'obj',
    source: { kind: 'centerline', sourceId: 'obj' },
    role: 'running',
    color: { hex: '#111111' },
    geometry: {
      points: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      bounds: { x: 0, y: 0, width: 10, height: 0 },
      areaMm2: 0,
      minWidthMm: 0,
      maxWidthMm: 10,
    },
    stitch: { density: 1, underlay: false },
    order: 0,
    warnings: [],
    ...overrides,
  };
}

describe('plan-order line-art integration', () => {
  it('reorders recovered running objects for line-art flows', () => {
    const objects = [
      makeObject({
        id: 'late',
        source: { kind: 'centerline', sourceId: 'late:subpath:2' },
        recovery: { recoveredAs: 'line-art-running', reason: 'test' },
        geometry: {
          points: [{ x: 40, y: 0 }, { x: 50, y: 0 }],
          bounds: { x: 40, y: 0, width: 10, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 10,
        },
      }),
      makeObject({
        id: 'first',
        source: { kind: 'centerline', sourceId: 'first:subpath:1' },
        recovery: { recoveredAs: 'line-art-running', reason: 'test' },
        geometry: {
          points: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
          bounds: { x: 0, y: 0, width: 10, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 10,
        },
      }),
      makeObject({
        id: 'middle',
        source: { kind: 'centerline', sourceId: 'middle:subpath:3' },
        recovery: { recoveredAs: 'line-art-running', reason: 'test' },
        geometry: {
          points: [{ x: 12, y: 0 }, { x: 20, y: 0 }],
          bounds: { x: 12, y: 0, width: 8, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 8,
        },
      }),
    ];

    const ordered = sortEmbroideryObjectsForPlanning(objects, true, { mode: 'generic' });

    expect(ordered.map((object) => object.id)).toEqual(['first', 'middle', 'late']);
  });

  it('reverses running points when that reduces travel', () => {
    const objects = [
      makeObject({
        id: 'a',
        source: { kind: 'centerline', sourceId: 'a:subpath:1' },
        recovery: { recoveredAs: 'line-art-running', reason: 'test' },
        geometry: {
          points: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
          bounds: { x: 0, y: 0, width: 10, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 10,
        },
      }),
      makeObject({
        id: 'b',
        source: { kind: 'centerline', sourceId: 'b:subpath:2' },
        recovery: { recoveredAs: 'line-art-running', reason: 'test' },
        geometry: {
          points: [{ x: 30, y: 0 }, { x: 12, y: 0 }],
          bounds: { x: 12, y: 0, width: 18, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 18,
        },
      }),
    ];

    const ordered = sortEmbroideryObjectsForPlanning(objects, true, { mode: 'generic' });

    expect(ordered[1].geometry.points).toEqual([{ x: 12, y: 0 }, { x: 30, y: 0 }]);
  });

  it('does not affect logo-like non-recovered ordering', () => {
    const objects = [
      makeObject({
        id: 'large-fill',
        role: 'fill',
        source: { kind: 'svg-path', sourceId: 'fill-1' },
        recovery: undefined,
        geometry: {
          pathData: 'M 0 0 L 10 0 L 10 10 Z',
          bounds: { x: 0, y: 0, width: 10, height: 10 },
          areaMm2: 100,
          minWidthMm: 10,
          maxWidthMm: 10,
        },
      }),
      makeObject({
        id: 'small-fill',
        role: 'fill',
        source: { kind: 'svg-path', sourceId: 'fill-2' },
        recovery: undefined,
        geometry: {
          pathData: 'M 0 0 L 4 0 L 4 4 Z',
          bounds: { x: 0, y: 0, width: 4, height: 4 },
          areaMm2: 16,
          minWidthMm: 4,
          maxWidthMm: 4,
        },
      }),
    ];

    const ordered = sortEmbroideryObjectsForPlanning(objects, true, { mode: 'logo-fill' });

    expect(ordered.map((object) => object.id)).toEqual(['large-fill', 'small-fill']);
  });
});