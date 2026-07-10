import { formatManualQaFamilyReadinessDecisionMatrix } from '@/lib/embroidery/manual-qa-family-readiness-decision-matrix';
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
        countDelta: 1,
        coverageFloorDelta: 0,
        meetsCoverageFloorChanged: false,
        currentMeetsCoverageFloor: true,
        previousMeetsCoverageFloor: true,
      },
      'patch-illustration': {
        countDelta: 1,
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
      mixed: 1,
      promising: -1,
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

describe('manual QA family readiness decision matrix', () => {
  it('includes each family with verdict, reason, threshold reference, and manual-review-only handling', () => {
    const matrix = formatManualQaFamilyReadinessDecisionMatrix({
      summary: makeSummary(),
      diff: makeTrendDiff(),
      readinessSnapshot: 'Family Readiness Snapshot\n',
      readinessDelta: 'Family Readiness Delta\n',
      readinessScorecard: 'Family Readiness Scorecard\n',
    });

    expect(matrix).toContain('Family Readiness Decision Matrix');
    expect(matrix).toContain('Source readiness artifacts:');
    expect(matrix).toContain('snapshot yes');
    expect(matrix).toContain('delta yes');
    expect(matrix).toContain('scorecard yes');
    expect(matrix).toContain('Decisions:');
    expect(matrix).toContain('logo-flat | verdict beta-ready | reason');
    expect(matrix).toContain('line-art | verdict beta-ready | reason');
    expect(matrix).toContain('patch-illustration | verdict beta-ready | reason');
    expect(matrix).toContain('photo-like-manual-review | verdict manual-review-only | reason');
    expect(matrix).toContain('threshold fixtures>=2; stress>=1; required-missing<=0; policy-drift<=0; manual-block yes');
  });

  it('returns blocked verdicts when required-field or policy-drift thresholds are exceeded', () => {
    const matrix = formatManualQaFamilyReadinessDecisionMatrix({
      summary: makeSummary({
        requiredFieldPresence: {
          allRequiredPresent: false,
          missingCount: 1,
          missingByImage: [{ image: 'line-art-1', missingFields: ['quality'] }],
        },
        policyDriftWarnings: ['line-art-1: missing required fields (quality)'],
      }),
      diff: makeTrendDiff({
        requiredFieldPresenceDelta: {
          missingCountDelta: 1,
          allRequiredPresentChanged: true,
        },
        policyDriftWarningsDelta: {
          countDelta: 1,
        },
      }),
      readinessSnapshot: 'Family Readiness Snapshot\n',
      readinessDelta: 'Family Readiness Delta\n',
      readinessScorecard: 'Family Readiness Scorecard\n',
    });

    expect(matrix).toContain('| verdict blocked | reason required-field missing 1 exceeds 0; policy drift 1 exceeds 0');
  });

  it('shows explicit first-run message when there is no previous summary', () => {
    const matrix = formatManualQaFamilyReadinessDecisionMatrix({
      summary: makeSummary(),
      diff: makeTrendDiff({
        compared: false,
        previousSummaryPath: null,
      }),
      readinessSnapshot: 'Family Readiness Snapshot\n',
      readinessDelta: 'Family Readiness Delta\n',
      readinessScorecard: 'Family Readiness Scorecard\n',
    });

    expect(matrix).toContain('Compared: no');
    expect(matrix).toContain('Previous: none');
    expect(matrix).toContain('First-run baseline: no previous summary for family decision matrix comparison.');
  });

  it('declares the matrix as the canonical family beta gate with a verdict legend', () => {
    const matrix = formatManualQaFamilyReadinessDecisionMatrix({
      summary: makeSummary(),
      diff: makeTrendDiff(),
      readinessSnapshot: 'Family Readiness Snapshot\n',
      readinessDelta: 'Family Readiness Delta\n',
      readinessScorecard: 'Family Readiness Scorecard\n',
    });

    expect(matrix).toContain('Beta gate: canonical family-level go/no-go checkpoint.');
    expect(matrix).toContain(
      'Beta gate verdict legend: beta-ready=go; not-yet-ready=hold; blocked=no-go; manual-review-only=no-go by design.',
    );
  });

  it('enforces a beta-gate verdict, reason, and threshold reference for every family', () => {
    const matrix = formatManualQaFamilyReadinessDecisionMatrix({
      summary: makeSummary(),
      diff: makeTrendDiff(),
      readinessSnapshot: 'Family Readiness Snapshot\n',
      readinessDelta: 'Family Readiness Delta\n',
      readinessScorecard: 'Family Readiness Scorecard\n',
    });

    const families = ['logo-flat', 'line-art', 'patch-illustration', 'photo-like-manual-review'];
    for (const family of families) {
      const familyLine = matrix
        .split('\n')
        .find((line) => line.startsWith(`- ${family} | `));

      expect(familyLine).toBeDefined();
      expect(familyLine).toMatch(/\| verdict (beta-ready|not-yet-ready|blocked|manual-review-only) \|/u);
      expect(familyLine).toContain('| reason ');
      expect(familyLine).toContain('| threshold ');
    }
  });

  it('keeps photo-like/manual-review blocked by design as manual-review-only', () => {
    const matrix = formatManualQaFamilyReadinessDecisionMatrix({
      summary: makeSummary(),
      diff: makeTrendDiff(),
      readinessSnapshot: 'Family Readiness Snapshot\n',
      readinessDelta: 'Family Readiness Delta\n',
      readinessScorecard: 'Family Readiness Scorecard\n',
    });

    const photoLine = matrix
      .split('\n')
      .find((line) => line.startsWith('- photo-like-manual-review | '));

    expect(photoLine).toContain('verdict manual-review-only');
    expect(photoLine).toContain('manual-block yes');
  });
});