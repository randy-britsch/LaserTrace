import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';
import type { PatchPrepDebug } from '@/lib/embroidery/object-model';

const PATCH_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#88aacc" stroke="#224466"/></svg>';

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

describe('compare pipelines patch safety', () => {
  it('includes patchPipelineDebug when patch preview gate is satisfied', async () => {
    const result = await runModernPipelineSafely({
      svg: PATCH_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        enablePatchModernPreview: true,
        patchPrep: makePatchPrep(2),
        preparedFillCount: 2,
        patchCoordinateSafety: {
          maxCoordinateCommands: 75000,
          maxEstimatedFillStitchesPerObject: 15000,
          maxEstimatedFillStitchesTotal: 50000,
          minFillSpacingMm: 0.7,
          pathAwareFill: true,
          fillAngleDeg: 45,
        },
      },
    });

    expect(result.success).toBe(true);
    expect(result.pipelineDebug?.patchPipelineDebug).toBeDefined();
    expect(result.pipelineDebug?.patchPipelineDebug?.coordinateSummary.commandCount).toBeLessThanOrEqual(75000);
    expect(result.pipelineDebug?.patchPipelineDebug?.exportDebug.succeeded).toBe(true);
  });

  it('does not include patchPipelineDebug when candidate fills are missing', async () => {
    const result = await runModernPipelineSafely({
      svg: PATCH_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        enablePatchModernPreview: true,
        patchPrep: makePatchPrep(0),
        preparedFillCount: 0,
      },
    });

    expect(result.success).toBe(true);
    expect(result.pipelineDebug?.patchPipelineDebug).toBeUndefined();
  });
});
