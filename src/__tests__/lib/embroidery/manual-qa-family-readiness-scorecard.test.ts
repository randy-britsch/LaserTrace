import { formatManualQaFamilyReadinessScorecard } from '@/lib/embroidery/manual-qa-family-readiness-scorecard';
import type { ManualQaGuardSummary } from '@/lib/embroidery/manual-qa-guard-summary';
import type { ManualQaGuardTrendDiff } from '@/lib/embroidery/manual-qa-guard-trend';

function makeSummary(overrides: Partial<ManualQaGuardSummary> = {}): ManualQaGuardSummary {
  return {
    generatedAt: '2026-06-25T12:00:00.000Z',
    resultsCount: 7,
    familyCoverage: {
      'logo-flat': { count: 1, coverageFloor: 1, meetsCoverageFloor: true },
      'line-art': { count: 1, coverageFloor: 1, meetsCoverageFloor: true },
      'patch-illustration': { count: 4, coverageFloor: 3, meetsCoverageFloor: true },
      'photo-like-manual-review': { count: 1, coverageFloor: 1, meetsCoverageFloor: true },
    },
    overallQualityBands: {
      blocked: 2,
      poor: 0,
      mixed: 4,
      promising: 1,
    },
    blockedManualReviewExceptions: {
      count: 6,
      items: [],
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
        countDelta: -1,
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
      blocked: 1,
      poor: 0,
      mixed: 1,
      promising: -2,
    },
    blockedManualReviewExceptionsDelta: {
      countDelta: 1,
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

describe('manual QA family readiness scorecard', () => {
  it('includes family coverage, quality, exceptions, fields, policy drift, and delta highlights', () => {
    const scorecard = formatManualQaFamilyReadinessScorecard({
      summary: makeSummary(),
      diff: makeTrendDiff(),
    });

    expect(scorecard).toContain('Family Readiness Scorecard');
    expect(scorecard).toContain('Family coverage:');
    expect(scorecard).toContain('Beta readiness thresholds:');
    expect(scorecard).toContain('logo-flat');
    expect(scorecard).toContain('line-art');
    expect(scorecard).toContain('patch-illustration');
    expect(scorecard).toContain('photo-like-manual-review');
    expect(scorecard).toContain('fixtures>=2');
    expect(scorecard).toContain('required-missing<=0');
    expect(scorecard).toContain('policy-drift<=0');
    expect(scorecard).toContain('photo-like-manual-review | fixtures>=2 | stress>=1 | pipelines manual-review | quality blocked | required-missing<=0 | policy-drift<=0 | manual-block yes');
    expect(scorecard).toContain('Overall quality: blocked 2, poor 0, mixed 4, promising 1');
    expect(scorecard).toContain('Blocked/manual-review: 6');
    expect(scorecard).toContain('Required fields: all-present yes, missing 0');
    expect(scorecard).toContain('Policy drift warnings: 0');
    expect(scorecard).toContain('Delta highlights:');
    expect(scorecard).toContain('quality blocked +1');
    expect(scorecard).toContain('quality promising -2');
    expect(scorecard).toContain('exceptions +1');
  });

  it('shows explicit first-run message when no previous summary exists', () => {
    const scorecard = formatManualQaFamilyReadinessScorecard({
      summary: makeSummary(),
      diff: makeTrendDiff({
        compared: false,
        previousSummaryPath: null,
      }),
    });

    expect(scorecard).toContain('Compared: no');
    expect(scorecard).toContain('Previous: none');
    expect(scorecard).toContain('First-run baseline: no previous readiness scorecard comparison is available.');
  });
});