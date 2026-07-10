import { regularizePatchContours } from '@/lib/embroidery/patch-contour-regularization';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path', sourceId: 'p-1' },
    role: 'review',
    color: { hex: '#225588' },
    geometry: {
      pathData: 'M 0 0 L 12 0 L 12 0.6 L 0 0.6 L 0 0.4',
      bounds: { x: 0, y: 0, width: 12, height: 0.6 },
      areaMm2: 3.8,
      minWidthMm: 0.6,
      maxWidthMm: 12,
      points: [
        { x: 0, y: 0 },
        { x: 12, y: 0 },
        { x: 12, y: 0.6 },
        { x: 0, y: 0.6 },
        { x: 0.4, y: 0.2 },
      ],
    },
    stitch: {},
    warnings: ['Open illustration path requires manual review.'],
    ...overrides,
  };
}

describe('patch contour regularization stroke-like guard', () => {
  it('keeps near-closed stroke-like contour in review', () => {
    const result = regularizePatchContours([
      makeObject({ id: 'stroke-like' }),
      makeObject({
        id: 'context',
        geometry: {
          pathData: 'M 20 20 L 26 20 L 26 26',
          bounds: { x: 20, y: 20, width: 6, height: 6 },
          areaMm2: 5,
          minWidthMm: 2,
          maxWidthMm: 6,
          points: [{ x: 20, y: 20 }, { x: 26, y: 20 }, { x: 26, y: 26 }],
        },
      }),
    ], {
      enabled: true,
      maxEndpointGapMm: 2,
      minClosedAreaMm2: 2,
      maxClosureAreaRatio: 0.95,
    });

    const target = result.objects.find((object) => object.id === 'stroke-like');
    expect(target?.role).toBe('review');
    expect(result.summary.skippedStrokeLikeCount).toBeGreaterThanOrEqual(1);
  });

  it('promotes near-closed compact contour to fill', () => {
    const result = regularizePatchContours([
      makeObject({
        id: 'compact',
        geometry: {
          pathData: 'M 0 0 L 8 0 L 8 7 L 0 7 L 0 0.8',
          bounds: { x: 0, y: 0, width: 8, height: 7 },
          areaMm2: 42,
          minWidthMm: 7,
          maxWidthMm: 8,
          points: [
            { x: 0, y: 0 },
            { x: 8, y: 0 },
            { x: 8, y: 7 },
            { x: 0, y: 7 },
            { x: 0.4, y: 0.4 },
          ],
        },
      }),
    ], {
      enabled: true,
      maxEndpointGapMm: 2,
      minClosedAreaMm2: 4,
      maxClosureAreaRatio: 0.95,
    });

    const compact = result.objects.find((object) => object.id === 'compact');
    expect(compact?.role).toBe('fill');
    expect(result.summary.candidateFillCount).toBeGreaterThanOrEqual(1);
    expect(result.summary.skippedStrokeLikeCount).toBe(0);
  });
});
