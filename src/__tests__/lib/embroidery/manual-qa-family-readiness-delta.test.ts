import { formatManualQaFamilyReadinessDelta } from '@/lib/embroidery/manual-qa-family-readiness-delta';
import type { ManualQaGuardTrendDiff } from '@/lib/embroidery/manual-qa-guard-trend';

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

describe('manual QA family readiness delta', () => {
  it('includes family deltas, quality deltas, exception deltas, field drift, and policy drift highlights', () => {
    const deltaView = formatManualQaFamilyReadinessDelta(makeTrendDiff());

    expect(deltaView).toContain('Family Readiness Delta');
    expect(deltaView).toContain('Family deltas:');
    expect(deltaView).toContain('logo-flat');
    expect(deltaView).toContain('line-art');
    expect(deltaView).toContain('patch-illustration');
    expect(deltaView).toContain('photo-like-manual-review');
    expect(deltaView).toContain('Overall quality delta: blocked +1, poor +0, mixed +1, promising -2');
    expect(deltaView).toContain('Blocked/manual-review delta: +1');
    expect(deltaView).toContain('Required-field drift: missing +1, all-required-present changed yes');
    expect(deltaView).toContain('Policy drift warnings delta: +1');
    expect(deltaView).toContain('Delta warning: coverage floor regression detected.');
  });

  it('shows explicit first-run message when there is no previous summary', () => {
    const deltaView = formatManualQaFamilyReadinessDelta(makeTrendDiff({
      compared: false,
      previousSummaryPath: null,
    }));

    expect(deltaView).toContain('Compared: no');
    expect(deltaView).toContain('Previous: none');
    expect(deltaView).toContain('First-run baseline: no previous readiness snapshot was available for delta view.');
  });
});