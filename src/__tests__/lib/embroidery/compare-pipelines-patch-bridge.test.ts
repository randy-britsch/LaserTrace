import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';
import type { EmbroideryObject, PatchPrepDebug } from '@/lib/embroidery/object-model';

const PATCH_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#88aacc"/></svg>';

function makePatchPrep(candidateFillCount: number): PatchPrepDebug {
  return {
    estimatedColorCount: 120,
    dominantColorCount: 6,
    hasGradients: true,
    connectedComponentCount: 8,
    objectCount: 7,
    reviewCount: 4,
    reviewRatio: 4 / 7,
    openPathCount: 4,
    closedPathCount: 3,
    tinyIgnoredCount: 0,
    reviewDetailCount: 0,
    regularization: {
      inputReviewCount: 7,
      closedRegionCount: 3,
      candidateFillCount,
      keptReviewCount: 4,
      skippedStrokeLikeCount: 0,
      skippedTooLargeCount: 1,
      skippedTooSmallCount: 0,
      skippedAmbiguousCount: 3,
    },
    likelyCauses: [
      'too-many-colors',
      'gradient-or-high-color-complexity',
      'open-or-ambiguous-paths',
      'closed-nearly-complete-contours',
    ],
  };
}

function makePreparedFillObject(): EmbroideryObject {
  return {
    id: 'patch-fill-1',
    source: { kind: 'svg-path', sourceId: 'patch-fill-1' },
    role: 'fill',
    color: { hex: '#88aacc' },
    geometry: {
      pathData: 'M 10 10 L 90 10 L 90 90 L 10 90 Z',
      bounds: { x: 10, y: 10, width: 80, height: 80 },
      areaMm2: 6400,
      minWidthMm: 80,
      maxWidthMm: 80,
    },
    stitch: {
      density: 0.45,
      stitchAngle: 45,
      underlay: true,
    },
    warnings: [],
  };
}

describe('compare pipelines patch bridge', () => {
  it('preserves patch fill objects across object->plan->coordinate stages', async () => {
    const result = await runModernPipelineSafely({
      svg: PATCH_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        enablePatchModernPreview: true,
        patchPrep: makePatchPrep(1),
        preparedFillCount: 1,
        preparedObjects: [makePreparedFillObject()],
        patchCoordinateSafety: {
          pathAwareFill: true,
          fillAngleDeg: 45,
          maxEstimatedFillStitchesPerObject: 15000,
          maxEstimatedFillStitchesTotal: 50000,
          maxCoordinateCommands: 75000,
          minFillSpacingMm: 0.7,
        },
      },
    });

    expect(result.success).toBe(true);
    expect(result.pipelineDebug?.patchPipelineDebug).toBeDefined();
    expect(result.pipelineDebug?.patchPipelineDebug?.objectSummary.fill).toBeGreaterThan(0);
    expect(result.pipelineDebug?.patchPipelineDebug?.stitchPlanSummary.fillOps).toBeGreaterThan(0);
    expect(result.pipelineDebug?.patchPipelineDebug?.coordinateSummary.fillCommandCount).toBeGreaterThan(0);
    expect(result.pipelineDebug?.patchPipelineDebug?.coordinateSummary.commandCount).toBeGreaterThan(0);
  });

  it('reports exact drop stage when fill candidates do not reach stitch plan', async () => {
    const reviewOnly: EmbroideryObject = {
      ...makePreparedFillObject(),
      id: 'patch-review-1',
      role: 'review',
    };

    const result = await runModernPipelineSafely({
      svg: PATCH_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        enablePatchModernPreview: true,
        patchPrep: makePatchPrep(1),
        preparedFillCount: 1,
        preparedObjects: [reviewOnly],
      },
    });

    expect(result.pipelineDebug?.patchPipelineDebug).toBeDefined();
    expect(result.pipelineDebug?.patchPipelineDebug?.objectSummary.fill).toBe(0);
    expect(result.pipelineDebug?.patchPipelineDebug?.stitchPlanSummary.fillOps).toBe(0);
    expect(result.pipelineDebug?.patchPipelineDebug?.coordinateSummary.fillCommandCount).toBe(0);
  });
});
