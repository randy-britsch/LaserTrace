import { formatManualQaFamilyReadinessSnapshot } from '@/lib/embroidery/manual-qa-family-readiness-snapshot';
import type { ManualQaGuardSummary } from '@/lib/embroidery/manual-qa-guard-summary';
import type { ManualQaGuardTrendDiff } from '@/lib/embroidery/manual-qa-guard-trend';

function makeSummary(overrides: Partial<ManualQaGuardSummary> = {}): ManualQaGuardSummary {
  return {
    generatedAt: '2026-06-25T12:00:00.000Z',
    resultsCount: 4,
    familyCoverage: {
      'logo-flat': { count: 1, coverageFloor: 1, meetsCoverageFloor: true },
      'line-art': { count: 1, coverageFloor: 1, meetsCoverageFloor: true },
      'patch-illustration': { count: 1, coverageFloor: 3, meetsCoverageFloor: false },
      'photo-like-manual-review': { count: 1, coverageFloor: 1, meetsCoverageFloor: true },
    },
    overallQualityBands: {
      blocked: 1,
      poor: 0,
      mixed: 2,
      promising: 1,
    },
    blockedManualReviewExceptions: {
      count: 2,
      items: [],
    },
    requiredFieldPresence: {
      allRequiredPresent: false,
      missingCount: 1,
      missingByImage: [{ image: 'Broken fixture', missingFields: ['quality'] }],
    },
    policyDriftWarnings: ['family coverage floor not met for patch-illustration (1/3)'],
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
        countDelta: -2,
        coverageFloorDelta: 0,
        meetsCoverageFloorChanged: true,
        currentMeetsCoverageFloor: false,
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
      missingCountDelta: 1,
      allRequiredPresentChanged: true,
    },
    policyDriftWarningsDelta: {
      countDelta: 1,
    },
    coverageFloorRegressions: [
      'patch-illustration: coverage floor regression (1/3) after previously meeting floor',
    ],
    surfacedWarnings: [
      'required-field missing count increased by 1',
      'policy drift warnings increased by 1',
    ],
    ...overrides,
  };
}

describe('manual QA family readiness snapshot', () => {
  it('includes family readiness, quality, exceptions, required fields, and policy drift highlights', () => {
    const snapshot = formatManualQaFamilyReadinessSnapshot({
      summary: makeSummary(),
      diff: makeTrendDiff(),
    });

    expect(snapshot).toContain('Family Readiness Snapshot');
    expect(snapshot).toContain('Family readiness:');
    expect(snapshot).toContain('Beta readiness thresholds:');
    expect(snapshot).toContain('logo-flat');
    expect(snapshot).toContain('line-art');
    expect(snapshot).toContain('patch-illustration');
    expect(snapshot).toContain('photo-like-manual-review');
    expect(snapshot).toContain('fixtures>=2');
    expect(snapshot).toContain('required-missing<=0');
    expect(snapshot).toContain('policy-drift<=0');
    expect(snapshot).toContain('photo-like-manual-review | fixtures>=2 | stress>=1 | pipelines manual-review | quality blocked | required-missing<=0 | policy-drift<=0 | manual-block yes');
    expect(snapshot).toContain('Overall quality: blocked 1, poor 0, mixed 2, promising 1');
    expect(snapshot).toContain('Blocked/manual-review exceptions: 2 (delta +1)');
    expect(snapshot).toContain('Required fields: all-present no, missing 1 (delta +1)');
    expect(snapshot).toContain('Policy drift warnings: 1 (delta +1)');
    expect(snapshot).toContain('Readiness warning: one or more families fell below coverage floor.');
  });

  it('shows explicit first-run message when previous summary is missing', () => {
    const snapshot = formatManualQaFamilyReadinessSnapshot({
      summary: makeSummary({
        requiredFieldPresence: {
          allRequiredPresent: true,
          missingCount: 0,
          missingByImage: [],
        },
        policyDriftWarnings: [],
      }),
      diff: makeTrendDiff({
        compared: false,
        previousSummaryPath: null,
      }),
    });

    expect(snapshot).toContain('Compared: no');
    expect(snapshot).toContain('Previous: none');
    expect(snapshot).toContain('First-run baseline: no previous summary for readiness comparison.');
  });
});