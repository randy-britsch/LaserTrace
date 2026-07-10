import {
  assertManualQaGuardSummarySchema,
  buildManualQaGuardSummary,
} from '@/lib/embroidery/manual-qa-guard-summary';
import type { ManualQaArtifactResult } from '@/lib/embroidery/manual-qa-artifact-schema';

function makeResult(overrides: Partial<ManualQaArtifactResult> = {}): ManualQaArtifactResult {
  return {
    image: 'Westlake logo',
    family: 'logo',
    fixtureFamily: 'logo-flat',
    detectedPipeline: 'logo-fill',
    modernEligible: true,
    objectCountsByRole: {
      fill: 2,
      satin: 1,
      running: 0,
      ignored: 1,
      review: 0,
      total: 4,
    },
    warnings: {
      analysis: [],
      prepare: [],
      coordinate: [],
      legacy: [],
      modern: [],
      export: [],
    },
    stitchCount: { coordinate: 100 },
    trimCount: { coordinate: 2 },
    colorChanges: { coordinate: 1 },
    fileSize: { modernExportBytes: 500 },
    previewQuality: 'good',
    exportTrustworthy: 'yes',
    quality: {
      overallQuality: 'promising',
      coverageScore: 0.95,
      safetyScore: 1,
      confidenceScore: 0.92,
      reviewBurdenScore: 0.9,
      debugCompletenessScore: 0.95,
      reasons: ['manual-review boundary not reached'],
    },
    majorIssue: 'none',
    nextInvestment: 'none',
    ...overrides,
  };
}

describe('manual QA guard summary', () => {
  it('builds machine-readable summary with required sections', () => {
    const summary = buildManualQaGuardSummary({
      generatedAt: '2026-06-19T00:00:00.000Z',
      results: [
        makeResult(),
        makeResult({
          image: 'SLC temple',
          family: 'line-art',
          fixtureFamily: 'line-art',
          detectedPipeline: 'manual-review',
          quality: {
            overallQuality: 'mixed',
            coverageScore: 0.6,
            safetyScore: 1,
            confidenceScore: 0.65,
            reviewBurdenScore: 0.5,
            debugCompletenessScore: 0.8,
            reasons: ['manual-review expected for line-art edge cases'],
          },
        }),
        makeResult({
          image: 'Mascot photo-like',
          family: 'patch-illustration',
          fixtureFamily: 'photo-like-manual-review',
          detectedPipeline: 'manual-review',
          quality: {
            overallQuality: 'blocked',
            coverageScore: 0.2,
            safetyScore: 1,
            confidenceScore: 0.9,
            reviewBurdenScore: 1,
            debugCompletenessScore: 0.8,
            reasons: ['photo-like/manual-review input was not promoted to modern export'],
          },
        }),
      ],
    });

    expect(() => assertManualQaGuardSummarySchema(summary)).not.toThrow();
    expect(summary.familyCoverage['logo-flat'].count).toBe(1);
    expect(summary.familyCoverage['line-art'].count).toBe(1);
    expect(summary.familyCoverage['photo-like-manual-review'].count).toBe(1);
    expect(summary.overallQualityBands.promising).toBe(1);
    expect(summary.overallQualityBands.mixed).toBe(1);
    expect(summary.overallQualityBands.blocked).toBe(1);
    expect(summary.blockedManualReviewExceptions.count).toBeGreaterThanOrEqual(2);
  });

  it('surfaces required-field and policy drift warnings', () => {
    const broken = {
      ...makeResult(),
      image: 'Broken fixture',
      fixtureFamily: 'line-art',
      detectedPipeline: 'logo-fill',
      quality: {
        ...makeResult().quality,
        overallQuality: 'promising',
        reasons: ['no explicit manual-review reason'],
      },
    } as ManualQaArtifactResult;

    const missing = {
      ...makeResult(),
      image: 'Missing quality',
      quality: undefined,
    } as unknown as ManualQaArtifactResult;

    const summary = buildManualQaGuardSummary({
      generatedAt: '2026-06-19T00:00:00.000Z',
      results: [broken, missing],
    });

    expect(summary.requiredFieldPresence.allRequiredPresent).toBe(false);
    expect(summary.requiredFieldPresence.missingCount).toBe(1);
    expect(summary.policyDriftWarnings.some((warning) => warning.includes('pipeline drift'))).toBe(true);
    expect(summary.policyDriftWarnings.some((warning) => warning.includes('missing required fields'))).toBe(true);
  });
});