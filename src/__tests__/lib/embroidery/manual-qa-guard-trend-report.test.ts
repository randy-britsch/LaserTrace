import { formatManualQaGuardTrendReport } from '@/lib/embroidery/manual-qa-guard-trend-report';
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

describe('manual QA guard trend report', () => {
  it('includes required compact sections from trend diff', () => {
    const report = formatManualQaGuardTrendReport(makeTrendDiff());

    expect(report).toContain('Manual QA Guard Trend Report');
    expect(report).toContain('Family coverage changes:');
    expect(report).toContain('- logo-flat:');
    expect(report).toContain('- line-art:');
    expect(report).toContain('- patch-illustration:');
    expect(report).toContain('- photo-like-manual-review:');
    expect(report).toContain('Quality-band changes: blocked +1, poor +0, mixed +1, promising -2');
    expect(report).toContain('Blocked/manual-review exceptions delta: +1');
    expect(report).toContain('Required-field drift: missing +1, all-required-present changed yes');
    expect(report).toContain('Policy drift warnings delta: +1');
    expect(report).toContain('Coverage floor regressions:');
    expect(report).toContain('Surfaced warnings:');
  });

  it('shows explicit first-run baseline message when previous summary is missing', () => {
    const report = formatManualQaGuardTrendReport(makeTrendDiff({
      compared: false,
      previousSummaryPath: null,
    }));

    expect(report).toContain('Compared: no');
    expect(report).toContain('Previous summary: none');
    expect(report).toContain('First-run baseline: no previous guard summary was found for comparison.');
  });
});