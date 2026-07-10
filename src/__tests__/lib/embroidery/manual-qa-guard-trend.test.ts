import {
  assertManualQaGuardTrendDiffSchema,
  buildManualQaGuardTrendDiff,
} from '@/lib/embroidery/manual-qa-guard-trend';
import type { ManualQaGuardSummary } from '@/lib/embroidery/manual-qa-guard-summary';

function makeSummary(overrides: Partial<ManualQaGuardSummary> = {}): ManualQaGuardSummary {
  return {
    generatedAt: '2026-06-25T00:00:00.000Z',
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
      allRequiredPresent: true,
      missingCount: 0,
      missingByImage: [],
    },
    policyDriftWarnings: [],
    ...overrides,
  };
}

describe('manual QA guard trend diff', () => {
  it('builds family-based deltas between current and previous summaries', () => {
    const previous = makeSummary({
      familyCoverage: {
        'logo-flat': { count: 1, coverageFloor: 1, meetsCoverageFloor: true },
        'line-art': { count: 2, coverageFloor: 1, meetsCoverageFloor: true },
        'patch-illustration': { count: 3, coverageFloor: 3, meetsCoverageFloor: true },
        'photo-like-manual-review': { count: 1, coverageFloor: 1, meetsCoverageFloor: true },
      },
      overallQualityBands: {
        blocked: 0,
        poor: 0,
        mixed: 1,
        promising: 3,
      },
      blockedManualReviewExceptions: { count: 1, items: [] },
      requiredFieldPresence: {
        allRequiredPresent: true,
        missingCount: 0,
        missingByImage: [],
      },
      policyDriftWarnings: [],
    });

    const current = makeSummary({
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
      blockedManualReviewExceptions: { count: 2, items: [] },
      requiredFieldPresence: {
        allRequiredPresent: false,
        missingCount: 1,
        missingByImage: [{ image: 'Broken', missingFields: ['quality'] }],
      },
      policyDriftWarnings: ['family coverage floor not met for patch-illustration (1/3)'],
    });

    const diff = buildManualQaGuardTrendDiff({
      generatedAt: '2026-06-25T01:00:00.000Z',
      currentSummaryPath: 'test-results/manual-qa/qa-guard-summary-2026-06-25.json',
      current,
      previousSummaryPath: 'test-results/manual-qa/qa-guard-summary-2026-06-24.json',
      previous,
    });

    expect(() => assertManualQaGuardTrendDiffSchema(diff)).not.toThrow();
    expect(diff.compared).toBe(true);
    expect(diff.familyCoverageDelta['patch-illustration'].countDelta).toBe(-2);
    expect(diff.familyCoverageDelta['patch-illustration'].meetsCoverageFloorChanged).toBe(true);
    expect(diff.coverageFloorRegressions.length).toBeGreaterThan(0);
    expect(diff.overallQualityBandsDelta.blocked).toBe(1);
    expect(diff.requiredFieldPresenceDelta.missingCountDelta).toBe(1);
    expect(diff.policyDriftWarningsDelta.countDelta).toBe(1);
  });

  it('supports first run with no previous summary', () => {
    const current = makeSummary();

    const diff = buildManualQaGuardTrendDiff({
      generatedAt: '2026-06-25T01:00:00.000Z',
      currentSummaryPath: 'test-results/manual-qa/qa-guard-summary-2026-06-25.json',
      current,
      previousSummaryPath: null,
      previous: null,
    });

    expect(() => assertManualQaGuardTrendDiffSchema(diff)).not.toThrow();
    expect(diff.compared).toBe(false);
    expect(diff.previousSummaryPath).toBeNull();
    expect(diff.familyCoverageDelta['logo-flat'].countDelta).toBe(1);
  });
});