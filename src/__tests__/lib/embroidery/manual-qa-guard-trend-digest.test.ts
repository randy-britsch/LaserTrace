import { formatManualQaGuardTrendDigest } from '@/lib/embroidery/manual-qa-guard-trend-digest';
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

describe('manual QA guard trend digest', () => {
  it('includes required family, quality, exceptions, and policy drift highlights', () => {
    const digest = formatManualQaGuardTrendDigest(makeTrendDiff());

    expect(digest).toContain('Family Trend Digest');
    expect(digest).toContain('Family coverage:');
    expect(digest).toContain('logo-flat');
    expect(digest).toContain('line-art');
    expect(digest).toContain('patch-illustration');
    expect(digest).toContain('photo-like-manual-review');
    expect(digest).toContain('Quality bands: blocked +1, poor +0, mixed +1, promising -2');
    expect(digest).toContain('Blocked/manual-review exceptions: +1');
    expect(digest).toContain('Policy drift warnings: +1');
    expect(digest).toContain('Policy drift signal: increased from previous summary.');
  });

  it('shows explicit first-run message when previous summary is missing', () => {
    const digest = formatManualQaGuardTrendDigest(makeTrendDiff({
      compared: false,
      previousSummaryPath: null,
    }));

    expect(digest).toContain('Compared: no');
    expect(digest).toContain('Previous: none');
    expect(digest).toContain('First-run baseline: no previous summary for trend comparison.');
  });
});