import {
  formatManualQaFamilyBetaWorkflow,
  STRONGEST_BETA_FAMILY,
} from '@/lib/embroidery/manual-qa-family-beta-workflow';
import type { ManualQaGuardSummary } from '@/lib/embroidery/manual-qa-guard-summary';
import type { ManualQaGuardTrendDiff } from '@/lib/embroidery/manual-qa-guard-trend';

function makeSummary(overrides: Partial<ManualQaGuardSummary> = {}): ManualQaGuardSummary {
  return {
    generatedAt: '2026-06-25T12:00:00.000Z',
    resultsCount: 10,
    familyCoverage: {
      'logo-flat': { count: 2, coverageFloor: 2, meetsCoverageFloor: true },
      'line-art': { count: 2, coverageFloor: 2, meetsCoverageFloor: true },
      'patch-illustration': { count: 4, coverageFloor: 4, meetsCoverageFloor: true },
      'photo-like-manual-review': { count: 2, coverageFloor: 2, meetsCoverageFloor: true },
    },
    overallQualityBands: {
      blocked: 2,
      poor: 0,
      mixed: 5,
      promising: 3,
    },
    blockedManualReviewExceptions: {
      count: 2,
      items: [
        {
          image: 'photo-1',
          fixtureFamily: 'photo-like-manual-review',
          detectedPipeline: 'manual-review',
          overallQuality: 'blocked',
          reasons: ['manual-review required'],
        },
        {
          image: 'photo-2',
          fixtureFamily: 'photo-like-manual-review',
          detectedPipeline: 'manual-review',
          overallQuality: 'blocked',
          reasons: ['manual-review required'],
        },
      ],
    },
    requiredFieldPresence: {
      allRequiredPresent: true,
      missingCount: 0,
      missingByImage: [],
    },
    policyDriftWarnings: [],
    ...overrides,
  };
}

function makeTrendDiff(overrides: Partial<ManualQaGuardTrendDiff> = {}): ManualQaGuardTrendDiff {
  return {
    generatedAt: '2026-06-25T12:00:00.000Z',
    currentSummaryPath: 'test-results/manual-qa/qa-guard-summary-2026-06-25.json',
    previousSummaryPath: 'test-results/manual-qa/qa-guard-summary-2026-06-24.json',
    compared: true,
    familyCoverageDelta: {
      'logo-flat': {
        countDelta: 0,
        coverageFloorDelta: 0,
        meetsCoverageFloorChanged: false,
        currentMeetsCoverageFloor: true,
        previousMeetsCoverageFloor: true,
      },
      'line-art': {
        countDelta: 0,
        coverageFloorDelta: 0,
        meetsCoverageFloorChanged: false,
        currentMeetsCoverageFloor: true,
        previousMeetsCoverageFloor: true,
      },
      'patch-illustration': {
        countDelta: 0,
        coverageFloorDelta: 0,
        meetsCoverageFloorChanged: false,
        currentMeetsCoverageFloor: true,
        previousMeetsCoverageFloor: true,
      },
      'photo-like-manual-review': {
        countDelta: 0,
        coverageFloorDelta: 0,
        meetsCoverageFloorChanged: false,
        currentMeetsCoverageFloor: true,
        previousMeetsCoverageFloor: true,
      },
    },
    overallQualityBandsDelta: {
      blocked: 0,
      poor: 0,
      mixed: 0,
      promising: 0,
    },
    blockedManualReviewExceptionsDelta: {
      countDelta: 0,
    },
    requiredFieldPresenceDelta: {
      missingCountDelta: 0,
      allRequiredPresentChanged: false,
    },
    policyDriftWarningsDelta: {
      countDelta: 0,
    },
    coverageFloorRegressions: [],
    surfacedWarnings: [],
    ...overrides,
  };
}

describe('manual QA family beta workflow', () => {
  it('anchors the strongest beta family on logo-flat', () => {
    expect(STRONGEST_BETA_FAMILY).toBe('logo-flat');
  });

  it('identifies logo-flat as the active beta candidate when thresholds are met', () => {
    const workflow = formatManualQaFamilyBetaWorkflow({
      summary: makeSummary(),
      diff: makeTrendDiff(),
    });

    expect(workflow).toContain('Family Beta Workflow');
    expect(workflow).toContain('Strongest beta family: logo-flat');
    expect(workflow).toContain('Beta gate verdict: beta-ready');
    expect(workflow).toContain('Status: go - logo-flat is the active beta candidate.');
  });

  it('keeps the beta workflow opt-in and diagnostic-first', () => {
    const workflow = formatManualQaFamilyBetaWorkflow({
      summary: makeSummary(),
      diff: makeTrendDiff(),
    });

    expect(workflow).toContain('Mode: opt-in diagnostic-first; default export behavior unchanged.');
    expect(workflow).toContain('Opt-in workflow (logo-flat, diagnostic-first):');
    expect(workflow).toContain('Treat export-debug output as diagnostic; the default export path is unchanged.');
  });

  it('treats the decision matrix as the go/no-go checkpoint', () => {
    const workflow = formatManualQaFamilyBetaWorkflow({
      summary: makeSummary(),
      diff: makeTrendDiff(),
    });

    expect(workflow).toContain('Beta gate: family readiness decision matrix is the go/no-go checkpoint.');
    expect(workflow).toContain('The decision matrix remains the canonical go/no-go checkpoint.');
  });

  it('keeps photo-like/manual-review blocked by design', () => {
    const workflow = formatManualQaFamilyBetaWorkflow({
      summary: makeSummary(),
      diff: makeTrendDiff(),
    });

    expect(workflow).toContain('Photo-like/manual-review stays blocked by design (manual-review-only=no-go).');
  });

  it('does not promote any other family as the active beta candidate', () => {
    const workflow = formatManualQaFamilyBetaWorkflow({
      summary: makeSummary(),
      diff: makeTrendDiff(),
    });

    expect(workflow).not.toContain('line-art is the active beta candidate');
    expect(workflow).not.toContain('patch-illustration is the active beta candidate');
    expect(workflow).not.toContain('photo-like-manual-review is the active beta candidate');
    expect(workflow).toContain('Other families stay out of the active beta path even when beta-ready: line-art, patch-illustration.');
  });

  it('keeps the no-promotion guardrail when no other family is beta-ready', () => {
    const workflow = formatManualQaFamilyBetaWorkflow({
      summary: makeSummary({
        blockedManualReviewExceptions: {
          count: 8,
          items: [
            ...['line-1', 'line-2'].map((image) => ({
              image,
              fixtureFamily: 'line-art' as const,
              detectedPipeline: 'manual-review' as const,
              overallQuality: 'blocked' as const,
              reasons: ['manual-review required'],
            })),
            ...['patch-1', 'patch-2', 'patch-3', 'patch-4'].map((image) => ({
              image,
              fixtureFamily: 'patch-illustration' as const,
              detectedPipeline: 'manual-review' as const,
              overallQuality: 'blocked' as const,
              reasons: ['manual-review required'],
            })),
            ...['photo-1', 'photo-2'].map((image) => ({
              image,
              fixtureFamily: 'photo-like-manual-review' as const,
              detectedPipeline: 'manual-review' as const,
              overallQuality: 'blocked' as const,
              reasons: ['manual-review required'],
            })),
          ],
        },
      }),
      diff: makeTrendDiff(),
    });

    expect(workflow).toContain('Status: go - logo-flat is the active beta candidate.');
    expect(workflow).toContain('No other family is promoted; only the strongest family is the active beta path.');
  });

  it('holds the beta path when logo-flat falls below its fixture threshold', () => {
    const workflow = formatManualQaFamilyBetaWorkflow({
      summary: makeSummary({
        familyCoverage: {
          'logo-flat': { count: 1, coverageFloor: 2, meetsCoverageFloor: false },
          'line-art': { count: 2, coverageFloor: 2, meetsCoverageFloor: true },
          'patch-illustration': { count: 4, coverageFloor: 4, meetsCoverageFloor: true },
          'photo-like-manual-review': { count: 2, coverageFloor: 2, meetsCoverageFloor: true },
        },
      }),
      diff: makeTrendDiff(),
    });

    expect(workflow).toContain('Beta gate verdict: not-yet-ready');
    expect(workflow).toContain('Status: hold - logo-flat is not yet a beta candidate.');
  });
});
