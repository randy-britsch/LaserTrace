import {
  scoreEmbroideryQuality,
  type EmbroideryQualityBand,
  type EmbroideryQualityInput,
} from '@/lib/embroidery/quality-score';

function makeInput(overrides: Partial<EmbroideryQualityInput> = {}): EmbroideryQualityInput {
  return {
    family: 'logo-flat',
    detectedPipeline: 'logo-fill',
    objectCountsByRole: {
      fill: 3,
      satin: 1,
      running: 0,
      ignored: 0,
      review: 1,
      total: 5,
    },
    stitchCount: {
      coordinate: 1200,
      legacy: 1400,
      modern: 1180,
    },
    commandCount: {
      coordinate: 1600,
      modern: 1580,
      maxAllowed: 75000,
    },
    coordinateWarnings: [],
    modernSuccess: true,
    modernErrors: [],
    modernWarnings: [],
    exportDebug: {
      succeeded: true,
      warningCount: 0,
    },
    logoPrep: {
      promotedFillCount: 2,
      promotedSatinCount: 1,
      recoveredFillCount: 0,
      recoveredSatinCount: 0,
      keptReviewCount: 1,
      keptBackgroundLikeCount: 0,
      overBudgetReviewCount: 0,
      remainingReviewObjects: [],
    },
    reasonsContext: {
      modernEligible: true,
    },
    ...overrides,
  };
}

describe('scoreEmbroideryQuality', () => {
  it('returns a promising score for low-review successful logo evidence', () => {
    const score = scoreEmbroideryQuality(makeInput());

    expect(score.overallQuality).toBe<EmbroideryQualityBand>('promising');
    expect(score.coverageScore).toBeGreaterThan(0.8);
    expect(score.safetyScore).toBeGreaterThan(0.9);
    expect(score.debugCompletenessScore).toBeGreaterThan(0.7);
    expect(score.reasons).toEqual(expect.arrayContaining([
      expect.stringContaining('modern coordinate output was produced'),
      expect.stringContaining('export-debug succeeded'),
    ]));
  });

  it('returns blocked for photo-like manual-review inputs without treating them as unsafe', () => {
    const score = scoreEmbroideryQuality(makeInput({
      family: 'photo-like-manual-review',
      detectedPipeline: 'manual-review',
      objectCountsByRole: {
        fill: 0,
        satin: 0,
        running: 0,
        ignored: 2,
        review: 8,
        total: 10,
      },
      stitchCount: {
        coordinate: 0,
        legacy: 600,
        modern: 0,
      },
      commandCount: {
        coordinate: 0,
        modern: 0,
        maxAllowed: 75000,
      },
      modernSuccess: true,
      exportDebug: undefined,
      patchPrep: {
        estimatedColorCount: 80,
        dominantColorCount: 12,
        hasGradients: true,
        connectedComponentCount: 40,
        objectCount: 10,
        reviewCount: 8,
        reviewRatio: 0.8,
        openPathCount: 4,
        closedPathCount: 6,
        tinyIgnoredCount: 2,
        reviewDetailCount: 5,
        likelyCauses: ['too-many-colors', 'gradient-or-high-color-complexity'],
      },
      patchPipelineDebug: undefined,
      reasonsContext: {
        modernEligible: false,
      },
    }));

    expect(score.overallQuality).toBe<EmbroideryQualityBand>('blocked');
    expect(score.safetyScore).toBeGreaterThan(0.75);
    expect(score.reasons).toEqual(expect.arrayContaining([
      'photo-like/manual-review input was not promoted to modern export',
      'no unsafe coordinate/export behavior was attempted',
    ]));
  });

  it('returns mixed when patch diagnostics are good but review burden stays high', () => {
    const score = scoreEmbroideryQuality(makeInput({
      family: 'patch-illustration',
      detectedPipeline: 'manual-review',
      objectCountsByRole: {
        fill: 2,
        satin: 0,
        running: 0,
        ignored: 1,
        review: 5,
        total: 8,
      },
      stitchCount: {
        coordinate: 2200,
        legacy: 2400,
        modern: 2100,
      },
      commandCount: {
        coordinate: 2800,
        modern: 2700,
        maxAllowed: 75000,
      },
      modernWarnings: ['review-heavy'],
      patchPrep: {
        estimatedColorCount: 36,
        dominantColorCount: 6,
        hasGradients: true,
        connectedComponentCount: 24,
        objectCount: 8,
        reviewCount: 5,
        reviewRatio: 0.625,
        openPathCount: 2,
        closedPathCount: 6,
        tinyIgnoredCount: 1,
        reviewDetailCount: 3,
        likelyCauses: ['gradient-or-high-color-complexity', 'open-or-ambiguous-paths'],
      },
      patchPipelineDebug: {
        objectSummary: {
          fill: 2,
          satin: 0,
          running: 0,
          review: 5,
        },
        stitchPlanSummary: {
          fillOps: 2,
          satinOps: 0,
          runningOps: 0,
          skippedReview: 5,
          warningCount: 1,
        },
        coordinateSafety: {
          estimatedFillStitchesTotal: 2100,
          maxCoordinateCommands: 75000,
          capped: false,
          warnings: [],
        },
        coordinateSummary: {
          stitchCount: 2100,
          commandCount: 2700,
          fillCommandCount: 1800,
          warningCount: 0,
        },
        exportDebug: {
          succeeded: true,
          fileBytes: 4096,
          warningCount: 0,
        },
      },
    }));

    expect(score.overallQuality).toBe<EmbroideryQualityBand>('mixed');
    expect(score.debugCompletenessScore).toBeGreaterThan(0.8);
    expect(score.reviewBurdenScore).toBeLessThan(0.5);
    expect(score.reasons).toEqual(expect.arrayContaining([
      expect.stringContaining('objects remain in review'),
      expect.stringContaining('patchPipelineDebug included object, stitch-plan, and coordinate summaries'),
    ]));
  });

  it('returns poor when a non-blocked modern attempt fails export or produces no meaningful commands', () => {
    const score = scoreEmbroideryQuality(makeInput({
      family: 'patch-illustration',
      detectedPipeline: 'patch-simplified',
      stitchCount: {
        coordinate: 40,
        legacy: 2000,
        modern: 0,
      },
      commandCount: {
        coordinate: 55,
        modern: 0,
        maxAllowed: 75000,
      },
      modernSuccess: false,
      modernErrors: ['Modern pipeline failed.'],
      exportDebug: {
        succeeded: false,
        errorMessage: 'writer failed',
        warningCount: 0,
      },
      reasonsContext: {
        modernEligible: true,
      },
    }));

    expect(score.overallQuality).toBe<EmbroideryQualityBand>('poor');
    expect(score.coverageScore).toBeLessThan(0.3);
    expect(score.safetyScore).toBeLessThan(0.6);
    expect(score.reasons).toEqual(expect.arrayContaining([
      expect.stringContaining('modern pipeline did not produce meaningful commands'),
      expect.stringContaining('export-debug failed'),
    ]));
  });
});
