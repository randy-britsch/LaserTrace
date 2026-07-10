import { buildPatchPrepDebug } from '@/lib/embroidery/patch-prep-debug';
import type {
  EmbroideryObject,
  EmbroideryObjectSummary,
} from '@/lib/embroidery/object-model';
import type { EmbroideryAnalysis } from '@/lib/embroidery/types';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'color-region', sourceId: 'r-1' },
    role: 'review',
    color: { hex: '#4477aa' },
    geometry: {
      pathData: 'M 0 0 L 10 0 L 10 8',
      bounds: { x: 0, y: 0, width: 10, height: 8 },
      areaMm2: 80,
      minWidthMm: 1.2,
      maxWidthMm: 10,
    },
    stitch: {},
    warnings: [],
    ...overrides,
  };
}

function makeAnalysis(overrides: Partial<EmbroideryAnalysis> = {}): EmbroideryAnalysis {
  return {
    detectedType: 'illustration',
    recommendedPipeline: 'manual-review',
    confidence: 0.8,
    image: {
      width: 1000,
      height: 1000,
      hasAlpha: true,
      hasTransparentBackground: true,
    },
    color: {
      estimatedColorCount: 72,
      dominantColors: ['#113355', '#6699cc', '#f2d577', '#fff1ce'],
      hasGradients: true,
      isMostlyMonochrome: false,
    },
    geometry: {
      edgeDensity: 0.13,
      tinyDetailScore: 0.7,
      connectedComponentCount: 180,
    },
    stitchability: {
      score: 0.45,
      recommendedMinWidthMm: 1.2,
      warnings: [],
    },
    ...overrides,
  };
}

function makeSummary(overrides: Partial<EmbroideryObjectSummary> = {}): EmbroideryObjectSummary {
  return {
    objectCount: 24,
    fillCount: 5,
    satinCount: 0,
    runningCount: 0,
    ignoredCount: 3,
    reviewCount: 16,
    warnings: [],
    ...overrides,
  };
}

describe('patch prep debug diagnostics', () => {
  it('reports likely root causes for review-only patch flows', () => {
    const objects = [
      makeObject({
        id: 'open-1',
        warnings: ['Open illustration path requires manual review.'],
      }),
      makeObject({
        id: 'tiny-ignored',
        role: 'ignore',
        geometry: {
          pathData: 'M 1 1 L 2 1 L 2 2 z',
          bounds: { x: 1, y: 1, width: 1, height: 1 },
          areaMm2: 1,
          minWidthMm: 1,
          maxWidthMm: 1,
        },
        warnings: ['Tiny region (1.00 mm2) ignored.'],
      }),
      makeObject({
        id: 'small-detail',
        geometry: {
          pathData: 'M 2 2 L 4 2 L 4 3 z',
          bounds: { x: 2, y: 2, width: 2, height: 1 },
          areaMm2: 2,
          minWidthMm: 1,
          maxWidthMm: 2,
        },
        warnings: ['Small illustration detail requires manual review.'],
      }),
    ];

    const debug = buildPatchPrepDebug(makeAnalysis(), objects, makeSummary());

    expect(debug.openPathCount).toBeGreaterThan(0);
    expect(debug.tinyIgnoredCount).toBe(1);
    expect(debug.reviewDetailCount).toBe(1);
    expect(debug.reviewRatio).toBeCloseTo(16 / 24, 6);
    expect(debug.likelyCauses).toEqual(expect.arrayContaining([
      'too-many-colors',
      'gradient-or-high-color-complexity',
      'fragmented-regions',
      'open-or-ambiguous-paths',
      'tiny-highlights',
    ]));
  });

  it('flags no-closed-regions when every path remains open', () => {
    const objects = [
      makeObject({ id: 'open-a', geometry: { pathData: 'M 0 0 L 8 0', bounds: { x: 0, y: 0, width: 8, height: 1 }, areaMm2: 8, minWidthMm: 1, maxWidthMm: 8 } }),
      makeObject({ id: 'open-b', geometry: { pathData: 'M 0 2 L 8 2', bounds: { x: 0, y: 2, width: 8, height: 1 }, areaMm2: 8, minWidthMm: 1, maxWidthMm: 8 } }),
    ];

    const debug = buildPatchPrepDebug(
      makeAnalysis({ color: { estimatedColorCount: 20, dominantColors: ['#224466'], hasGradients: false, isMostlyMonochrome: false } }),
      objects,
      makeSummary({ objectCount: 2, reviewCount: 2, ignoredCount: 0 }),
    );

    expect(debug.closedPathCount).toBe(0);
    expect(debug.likelyCauses).toContain('no-closed-regions');
  });
});
