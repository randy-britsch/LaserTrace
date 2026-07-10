import { cleanupLineArtFragments } from '@/lib/embroidery/line-art-fragment-cleanup';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeRecoveredRunning(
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
    source: { kind: 'centerline', sourceId: `${id}:subpath:1` },
    role: 'running',
    color: { hex: '#111111' },
    geometry: {
      points,
      bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      areaMm2: 0,
      minWidthMm: Math.min(maxX - minX, maxY - minY),
      maxWidthMm: Math.max(maxX - minX, maxY - minY),
    },
    recovery: {
      recoveredAs: 'line-art-running',
      reason: 'test',
    },
    stitch: { density: 1, underlay: false },
    order: 0,
    warnings: ['Recovered SVG subpath as running stitch candidate.'],
    ...overrides,
  };
}

describe('line-art fragment cleanup', () => {
  it('removes recovered running fragments below the minimum length', () => {
    const result = cleanupLineArtFragments([
      makeRecoveredRunning('short', [{ x: 0, y: 0 }, { x: 0.8, y: 0 }]),
      makeRecoveredRunning('long', [{ x: 2, y: 0 }, { x: 8, y: 0 }]),
    ], {
      minFragmentLengthMm: 1.5,
    });

    expect(result.objects.map((object) => object.id)).toEqual(['long']);
    expect(result.summary.removedShortFragmentCount).toBe(1);
    expect(result.summary.outputRunningCount).toBe(1);
  });

  it('does not remove non-recovered running objects', () => {
    const result = cleanupLineArtFragments([
      makeRecoveredRunning('short', [{ x: 0, y: 0 }, { x: 0.8, y: 0 }], {
        recovery: undefined,
        source: { kind: 'centerline', sourceId: 'short' },
      }),
    ], {
      minFragmentLengthMm: 1.5,
    });

    expect(result.objects).toHaveLength(1);
    expect(result.summary.removedShortFragmentCount).toBe(0);
  });

  it('merges nearby collinear fragments', () => {
    const result = cleanupLineArtFragments([
      makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 4, y: 0 }]),
      makeRecoveredRunning('b', [{ x: 4.6, y: 0.1 }, { x: 9, y: 0.2 }]),
    ], {
      maxMergeEndpointDistanceMm: 1,
      maxMergeAngleDeltaDeg: 25,
    });

    expect(result.objects).toHaveLength(1);
    expect(result.objects[0].geometry.points).toEqual([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4.6, y: 0.1 },
      { x: 9, y: 0.2 },
    ]);
    expect(result.summary.mergedFragmentCount).toBe(1);
  });

  it('reverses fragments as needed before merge', () => {
    const result = cleanupLineArtFragments([
      makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 4, y: 0 }]),
      makeRecoveredRunning('b', [{ x: 9, y: 0.2 }, { x: 4.6, y: 0.1 }]),
    ], {
      maxMergeEndpointDistanceMm: 1,
      maxMergeAngleDeltaDeg: 25,
    });

    expect(result.objects).toHaveLength(1);
    expect(result.objects[0].geometry.points).toEqual([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4.6, y: 0.1 },
      { x: 9, y: 0.2 },
    ]);
  });

  it('does not merge sharp-angle fragments', () => {
    const result = cleanupLineArtFragments([
      makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 4, y: 0 }]),
      makeRecoveredRunning('b', [{ x: 4.5, y: 0.1 }, { x: 4.5, y: 4 }]),
    ], {
      maxMergeEndpointDistanceMm: 1,
      maxMergeAngleDeltaDeg: 25,
    });

    expect(result.objects).toHaveLength(2);
    expect(result.summary.mergedFragmentCount).toBe(0);
  });
});