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

  it('routes same-color source outlines to nearby contour starts in logo mode', () => {
    const objects = [
      makeObject({
        id: 'first',
        order: 0,
        source: { kind: 'centerline', sourceId: 'first', sourceRegionRole: 'outline' },
        geometry: {
          points: [{ x: 0, y: 0, jump: true }, { x: 10, y: 0 }],
          bounds: { x: 0, y: 0, width: 10, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 10,
        },
      }),
      makeObject({
        id: 'far',
        order: 1,
        source: { kind: 'centerline', sourceId: 'far', sourceRegionRole: 'outline' },
        geometry: {
          points: [{ x: 40, y: 0, jump: true }, { x: 30, y: 0 }],
          bounds: { x: 30, y: 0, width: 10, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 10,
        },
      }),
      makeObject({
        id: 'near',
        order: 2,
        source: { kind: 'centerline', sourceId: 'near', sourceRegionRole: 'outline' },
        geometry: {
          points: [{ x: 12, y: 0, jump: true }, { x: 20, y: 0 }],
          bounds: { x: 12, y: 0, width: 8, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 8,
        },
      }),
    ];

    const ordered = sortEmbroideryObjectsForPlanning(objects, false, { mode: 'logo-fill' });

    expect(ordered.map((object) => object.id)).toEqual(['first', 'near', 'far']);
    expect(ordered[2].geometry.points).toEqual([{ x: 30, y: 0, jump: true }, { x: 40, y: 0 }]);
  });

  it('chooses a lower-travel seed instead of the first traced outline', () => {
    const outline = (id: string, start: number, end: number, order: number) => makeObject({
      id,
      order,
      source: { kind: 'centerline', sourceId: id, sourceRegionRole: 'outline' },
      geometry: {
        points: [{ x: start, y: 0, jump: true }, { x: end, y: 0 }],
        bounds: { x: Math.min(start, end), y: 0, width: Math.abs(end - start), height: 0 },
        areaMm2: 0,
        minWidthMm: 0,
        maxWidthMm: Math.abs(end - start),
      },
    });
    const objects = [
      outline('far', 100, 110, 0),
      outline('near-a', 0, 10, 1),
      outline('near-b', 12, 20, 2),
      outline('near-c', 22, 30, 3),
    ];

    const ordered = sortEmbroideryObjectsForPlanning(objects, false, { mode: 'logo-fill' });

    expect(ordered.map((object) => object.id)).toEqual(['near-a', 'near-b', 'near-c', 'far']);
  });

  it('stitches compact light logo details after surrounding logo fills', () => {
    const objects = [
      makeObject({
        id: 'blue-logo-fill',
        role: 'fill',
        color: { hex: '#002e6d' },
        source: { kind: 'svg-path', sourceId: 'blue' },
        geometry: {
          pathData: 'M 0 0 L 20 0 L 20 20 Z',
          bounds: { x: 0, y: 0, width: 20, height: 20 },
          areaMm2: 400,
          minWidthMm: 20,
          maxWidthMm: 20,
        },
      }),
      makeObject({
        id: 'small-white-fang',
        role: 'satin',
        color: { hex: '#f8f8fa' },
        source: { kind: 'svg-path', sourceId: 'fang' },
        geometry: {
          pathData: 'M 0 0 L 2 0 L 1 4 Z',
          bounds: { x: 6, y: 6, width: 2, height: 4 },
          areaMm2: 4,
          minWidthMm: 2,
          maxWidthMm: 4,
        },
      }),
      makeObject({
        id: 'gold-mouth-detail',
        role: 'fill',
        color: { hex: '#c3aa7d' },
        source: { kind: 'svg-path', sourceId: 'mouth' },
        geometry: {
          pathData: 'M 0 0 L 8 0 L 8 8 Z',
          bounds: { x: 4, y: 4, width: 8, height: 8 },
          areaMm2: 32,
          minWidthMm: 8,
          maxWidthMm: 8,
        },
      }),
      makeObject({
        id: 'large-white-letter',
        role: 'fill',
        color: { hex: '#ffffff' },
        source: { kind: 'svg-path', sourceId: 'letter' },
        geometry: {
          pathData: 'M 0 0 L 30 0 L 30 30 Z',
          bounds: { x: 30, y: 30, width: 30, height: 30 },
          areaMm2: 900,
          minWidthMm: 30,
          maxWidthMm: 30,
        },
      }),
    ];

    const ordered = sortEmbroideryObjectsForPlanning(objects, true, { mode: 'logo-fill' });

    expect(ordered.map((object) => object.id)).toEqual([
      'blue-logo-fill',
      'gold-mouth-detail',
      'large-white-letter',
      'small-white-fang',
    ]);
  });
});