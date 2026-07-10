import { regularizePatchContours } from '@/lib/embroidery/patch-contour-regularization';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path', sourceId: 'p-1' },
    role: 'review',
    color: { hex: '#4477aa' },
    geometry: {
      pathData: 'M 0 0 L 8 0 L 8 8 L 0 8',
      bounds: { x: 0, y: 0, width: 8, height: 8 },
      areaMm2: 64,
      minWidthMm: 8,
      maxWidthMm: 8,
      points: [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 8, y: 8 },
        { x: 0, y: 8.8 },
      ],
    },
    stitch: {},
    warnings: ['Open illustration path requires manual review.'],
    ...overrides,
  };
}

describe('patch contour regularization', () => {
  it('promotes nearly closed review contours to fill candidates', () => {
    const objects = [
      makeObject({
        id: 'near',
        geometry: {
          pathData: 'M 0 0 L 8 0 L 8 8 L 0 8 L 0 0.9',
          bounds: { x: 0, y: 0, width: 8, height: 8 },
          areaMm2: 64,
          minWidthMm: 8,
          maxWidthMm: 8,
          points: [
            { x: 0, y: 0 },
            { x: 8, y: 0 },
            { x: 8, y: 8 },
            { x: 0, y: 8 },
            { x: 0.4, y: 0.4 },
          ],
        },
      }),
    ];

    const result = regularizePatchContours(objects, {
      enabled: true,
      maxEndpointGapMm: 2,
      minClosedAreaMm2: 4,
      maxClosureAreaRatio: 0.9,
    });

    expect(result.summary.closedRegionCount).toBe(1);
    expect(result.summary.candidateFillCount).toBe(1);
    expect(result.objects[0].role).toBe('fill');
    expect(result.objects[0].geometry.pathData).toContain('Z');
  });

  it('keeps open path in review when endpoint gap is too large', () => {
    const result = regularizePatchContours([
      makeObject({
        id: 'gap-large',
        geometry: {
          pathData: 'M 0 0 L 8 0 L 8 8',
          bounds: { x: 0, y: 0, width: 8, height: 8 },
          areaMm2: 40,
          minWidthMm: 3,
          maxWidthMm: 8,
          points: [
            { x: 0, y: 0 },
            { x: 8, y: 0 },
            { x: 8, y: 8 },
          ],
        },
      }),
    ], {
      enabled: true,
      maxEndpointGapMm: 1,
      minClosedAreaMm2: 4,
      maxClosureAreaRatio: 0.9,
    });

    expect(result.summary.candidateFillCount).toBe(0);
    expect(result.summary.skippedAmbiguousCount).toBe(1);
    expect(result.objects[0].role).toBe('review');
  });

  it('keeps too-small closed contours in review', () => {
    const result = regularizePatchContours([
      makeObject({
        id: 'small',
        geometry: {
          pathData: 'M 0 0 L 1 0 L 1 1 L 0 1 L 0 0.1',
          bounds: { x: 0, y: 0, width: 1, height: 1 },
          areaMm2: 1,
          minWidthMm: 1,
          maxWidthMm: 1,
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
            { x: 0.1, y: 0.1 },
          ],
        },
      }),
    ], {
      enabled: true,
      maxEndpointGapMm: 2,
      minClosedAreaMm2: 4,
      maxClosureAreaRatio: 0.9,
    });

    expect(result.summary.candidateFillCount).toBe(0);
    expect(result.summary.skippedTooSmallCount).toBe(1);
    expect(result.objects[0].role).toBe('review');
  });

  it('keeps huge closure in review when area ratio is too large', () => {
    const large = makeObject({
      id: 'huge',
      geometry: {
        pathData: 'M 0 0 L 90 0 L 90 90 L 0 90 L 0 0.5',
        bounds: { x: 0, y: 0, width: 90, height: 90 },
        areaMm2: 8100,
        minWidthMm: 90,
        maxWidthMm: 90,
        points: [
          { x: 0, y: 0 },
          { x: 90, y: 0 },
          { x: 90, y: 90 },
          { x: 0, y: 90 },
          { x: 0.2, y: 0.2 },
        ],
      },
    });
    const small = makeObject({
      id: 'small-ref',
      geometry: {
        pathData: 'M 95 95 L 100 95 L 100 100',
        bounds: { x: 95, y: 95, width: 5, height: 5 },
        areaMm2: 2,
        minWidthMm: 1,
        maxWidthMm: 5,
        points: [
          { x: 95, y: 95 },
          { x: 100, y: 95 },
          { x: 100, y: 100 },
        ],
      },
    });

    const result = regularizePatchContours([large, small], {
      enabled: true,
      maxEndpointGapMm: 2,
      minClosedAreaMm2: 4,
      maxClosureAreaRatio: 0.5,
    });

    expect(result.summary.candidateFillCount).toBe(0);
    expect(result.summary.skippedTooLargeCount).toBe(1);
    expect(result.objects[0].role).toBe('review');
  });

  it('regularizes pathData-only contours via flattening', () => {
    const result = regularizePatchContours([
      makeObject({
        id: 'path-only',
        geometry: {
          pathData: 'M 0 0 L 10 0 L 10 10 L 0 10 L 0 1',
          bounds: { x: 0, y: 0, width: 10, height: 10 },
          areaMm2: 80,
          minWidthMm: 5,
          maxWidthMm: 10,
          points: undefined,
        },
      }),
    ], {
      enabled: true,
      maxEndpointGapMm: 2,
      minClosedAreaMm2: 4,
      maxClosureAreaRatio: 0.9,
    });

    expect(result.summary.candidateFillCount).toBe(1);
    expect(result.objects[0].role).toBe('fill');
  });
});
