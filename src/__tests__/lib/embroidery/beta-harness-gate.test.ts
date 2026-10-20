import {
  BETA_HARNESS_ENABLED_FAMILIES,
  BETA_HARNESS_FAMILY,
  betaFamilyRole,
  betaHarnessFamilyRoster,
  deriveLogoFlatBetaVerdict,
  evaluateBetaHarnessGate,
  familyFromAnalysis,
  isBetaHarnessFamily,
  selectLogoFlatPreviewSource,
  diagnoseLogoFlatPreview,
} from '@/lib/embroidery/beta-harness-gate';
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
    overallQualityBands: { blocked: 2, poor: 0, mixed: 5, promising: 3 },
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
    requiredFieldPresence: { allRequiredPresent: true, missingCount: 0, missingByImage: [] },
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
    overallQualityBandsDelta: { blocked: 0, poor: 0, mixed: 0, promising: 0 },
    blockedManualReviewExceptionsDelta: { countDelta: 0 },
    requiredFieldPresenceDelta: { missingCountDelta: 0, allRequiredPresentChanged: false },
    policyDriftWarningsDelta: { countDelta: 0 },
    coverageFloorRegressions: [],
    surfacedWarnings: [],
    ...overrides,
  };
}

describe('beta harness gate', () => {
  it('enables only the logo-flat family', () => {
    expect(BETA_HARNESS_FAMILY).toBe('logo-flat');
    expect(BETA_HARNESS_ENABLED_FAMILIES).toEqual(['logo-flat']);
    expect(isBetaHarnessFamily('logo-flat')).toBe(true);
    expect(isBetaHarnessFamily('line-art')).toBe(false);
    expect(isBetaHarnessFamily('patch-illustration')).toBe(false);
    expect(isBetaHarnessFamily('photo-like-manual-review')).toBe(false);
  });

  it('maps analyze results to the correct fixture family', () => {
    expect(familyFromAnalysis({ recommendedPipeline: 'logo-fill', detectedType: 'logo' })).toBe('logo-flat');
    expect(familyFromAnalysis({ recommendedPipeline: 'line-running', detectedType: 'line-art' })).toBe('line-art');
    expect(familyFromAnalysis({ recommendedPipeline: 'patch-simplified', detectedType: 'illustration' })).toBe('patch-illustration');
    expect(familyFromAnalysis({ recommendedPipeline: 'manual-review', detectedType: 'photo' })).toBe('photo-like-manual-review');
  });

  it('stays opt-in: harness is disabled until the operator opts in', () => {
    const gate = evaluateBetaHarnessGate({
      optedIn: false,
      detectedFamily: 'logo-flat',
      logoFlatVerdict: 'beta-ready',
    });

    expect(gate.harnessEnabled).toBe(false);
    expect(gate.exportAllowed).toBe(false);
    expect(gate.status).toContain('opt-in');
  });

  it('enables logo-flat diagnostics when opted in and unlocks export only when beta-ready', () => {
    const ready = evaluateBetaHarnessGate({
      optedIn: true,
      detectedFamily: 'logo-flat',
      logoFlatVerdict: 'beta-ready',
    });
    expect(ready.harnessEnabled).toBe(true);
    expect(ready.exportAllowed).toBe(true);
    expect(ready.status).toContain('go');
    expect(ready.reasons).toContain('canonical decision matrix is the go/no-go checkpoint');

    const notReady = evaluateBetaHarnessGate({
      optedIn: true,
      detectedFamily: 'logo-flat',
      logoFlatVerdict: 'not-yet-ready',
    });
    expect(notReady.harnessEnabled).toBe(true);
    expect(notReady.exportAllowed).toBe(false);
    expect(notReady.status).toContain('hold');
  });

  it('keeps photo-like/manual-review blocked by design even when opted in', () => {
    const gate = evaluateBetaHarnessGate({
      optedIn: true,
      detectedFamily: 'photo-like-manual-review',
      logoFlatVerdict: 'beta-ready',
    });

    expect(gate.harnessEnabled).toBe(false);
    expect(gate.exportAllowed).toBe(false);
    expect(gate.status).toContain('blocked');
    expect(gate.reasons.join(' ')).toContain('blocked by design');
  });

  it('does not promote any other family into the harness and treats it as compare-only evidence', () => {
    for (const family of ['line-art', 'patch-illustration'] as const) {
      const gate = evaluateBetaHarnessGate({
        optedIn: true,
        detectedFamily: family,
        logoFlatVerdict: 'beta-ready',
      });
      expect(gate.harnessEnabled).toBe(false);
      expect(gate.exportAllowed).toBe(false);
      expect(gate.familyRole).toBe('compare-evidence');
      expect(gate.status).toContain('compare-only');
      expect(gate.reasons.join(' ')).toContain('compare-only/manual-review evidence, not a beta candidate');
    }
  });

  it('classifies family roles so logo-flat is the only beta path', () => {
    expect(betaFamilyRole('logo-flat')).toBe('beta-path');
    expect(betaFamilyRole('line-art')).toBe('compare-evidence');
    expect(betaFamilyRole('patch-illustration')).toBe('compare-evidence');
    expect(betaFamilyRole('photo-like-manual-review')).toBe('blocked-by-design');
  });

  it('exposes a roster with exactly one beta-path family and no other beta candidates', () => {
    const roster = betaHarnessFamilyRoster();
    const betaPaths = roster.filter((entry) => entry.role === 'beta-path');
    expect(betaPaths).toHaveLength(1);
    expect(betaPaths[0].family).toBe('logo-flat');
    expect(roster.find((entry) => entry.family === 'photo-like-manual-review')?.role).toBe('blocked-by-design');
    expect(
      roster.filter((entry) => entry.role === 'compare-evidence').map((entry) => entry.family),
    ).toEqual(['line-art', 'patch-illustration']);
  });

  it('derives the logo-flat verdict from the canonical decision matrix', () => {
    expect(
      deriveLogoFlatBetaVerdict({ summary: makeSummary(), diff: makeTrendDiff() }),
    ).toBe('beta-ready');

    const belowFloor = deriveLogoFlatBetaVerdict({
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
    expect(belowFloor).toBe('not-yet-ready');
  });
});

describe('selectLogoFlatPreviewSource (preview routing)', () => {
  it('routes logo-flat to the modern preview when beta-ready and a modern artifact exists', () => {
    const routing = selectLogoFlatPreviewSource({
      optedIn: true,
      detectedFamily: 'logo-flat',
      logoFlatVerdict: 'beta-ready',
      modernPreviewAvailable: true,
    });
    expect(routing.source).toBe('modern-logo-flat');
    expect(routing.reason).toContain('beta-ready');
  });

  it('keeps logo-flat on the legacy preview when no modern artifact is available yet', () => {
    const routing = selectLogoFlatPreviewSource({
      optedIn: true,
      detectedFamily: 'logo-flat',
      logoFlatVerdict: 'beta-ready',
      modernPreviewAvailable: false,
    });
    expect(routing.source).toBe('legacy');
    expect(routing.reason).toContain('not available');
  });

  it('keeps logo-flat on the legacy preview until the decision matrix says beta-ready', () => {
    const routing = selectLogoFlatPreviewSource({
      optedIn: true,
      detectedFamily: 'logo-flat',
      logoFlatVerdict: 'not-yet-ready',
      modernPreviewAvailable: true,
    });
    expect(routing.source).toBe('legacy');
    expect(routing.reason).toContain('not beta-ready');
  });

  it('routes logo-flat preview even before the operator opts into modern export', () => {
    const routing = selectLogoFlatPreviewSource({
      optedIn: false,
      detectedFamily: 'logo-flat',
      logoFlatVerdict: 'beta-ready',
      modernPreviewAvailable: true,
    });
    expect(routing.source).toBe('modern-logo-flat');
  });

  it('keeps every non-logo family on the legacy preview even when beta-ready', () => {
    for (const family of ['line-art', 'patch-illustration'] as const) {
      const routing = selectLogoFlatPreviewSource({
        optedIn: true,
        detectedFamily: family,
        logoFlatVerdict: 'beta-ready',
        modernPreviewAvailable: true,
      });
      expect(routing.source).toBe('legacy');
      expect(routing.reason).toContain(family);
    }
  });

  it('keeps photo-like/manual-review blocked on the legacy preview by design', () => {
    const routing = selectLogoFlatPreviewSource({
      optedIn: true,
      detectedFamily: 'photo-like-manual-review',
      logoFlatVerdict: 'beta-ready',
      modernPreviewAvailable: true,
    });
    expect(routing.source).toBe('legacy');
  });
});

describe('diagnoseLogoFlatPreview (operator-facing status)', () => {
  const base = {
    hasAnalysis: true,
    optedIn: true,
    detectedFamily: 'logo-flat' as const,
    logoFlatVerdict: 'beta-ready' as const,
    modernPreviewAvailable: true,
  };

  it('reports modern-logo-flat with no action when every condition is open', () => {
    const d = diagnoseLogoFlatPreview(base);
    expect(d.status).toBe('modern-logo-flat');
    expect(d.actionNeeded).toBeNull();
  });

  it('reports unknown and asks to run Analyze before any analysis exists', () => {
    const d = diagnoseLogoFlatPreview({ ...base, hasAnalysis: false });
    expect(d.status).toBe('unknown');
    expect(d.actionNeeded).toContain('Analyze');
  });

  it('reports modern-logo-flat before the modern export opt-in is enabled', () => {
    const d = diagnoseLogoFlatPreview({ ...base, optedIn: false });
    expect(d.status).toBe('modern-logo-flat');
    expect(d.actionNeeded).toBeNull();
  });

  it('reports legacy and asks to generate coordinates when no modern preview exists yet', () => {
    const d = diagnoseLogoFlatPreview({ ...base, modernPreviewAvailable: false });
    expect(d.status).toBe('legacy');
    expect(d.actionNeeded).toContain('Generate Stitch Coordinates');
  });

  it('reports blocked (no action) when the decision-matrix verdict is not beta-ready', () => {
    const d = diagnoseLogoFlatPreview({ ...base, logoFlatVerdict: 'not-yet-ready' });
    expect(d.status).toBe('blocked');
    expect(d.actionNeeded).toBeNull();
  });

  it('uses an available modern preview when the logo-flat verdict is unavailable', () => {
    const d = diagnoseLogoFlatPreview({ ...base, logoFlatVerdict: 'unknown' });
    expect(d.status).toBe('modern-logo-flat');
  });

  it('reports unknown when the verdict and modern preview are unavailable', () => {
    const d = diagnoseLogoFlatPreview({ ...base, logoFlatVerdict: 'unknown', modernPreviewAvailable: false });
    expect(d.status).toBe('unknown');
  });

  it('keeps photo-like/manual-review blocked by design with no action', () => {
    const d = diagnoseLogoFlatPreview({ ...base, detectedFamily: 'photo-like-manual-review' });
    expect(d.status).toBe('blocked');
    expect(d.actionNeeded).toBeNull();
  });

  it('keeps non-logo families on legacy with no unlocking action', () => {
    for (const family of ['line-art', 'patch-illustration'] as const) {
      const d = diagnoseLogoFlatPreview({ ...base, detectedFamily: family });
      expect(d.status).toBe('legacy');
      expect(d.actionNeeded).toBeNull();
    }
  });

  it('agrees with selectLogoFlatPreviewSource on when the source is modern-logo-flat', () => {
    const cases = [
      base,
      { ...base, optedIn: false },
      { ...base, modernPreviewAvailable: false },
      { ...base, logoFlatVerdict: 'not-yet-ready' as const },
      { ...base, detectedFamily: 'line-art' as const },
      { ...base, detectedFamily: 'photo-like-manual-review' as const },
    ];
    for (const c of cases) {
      const diagnosisModern = diagnoseLogoFlatPreview(c).status === 'modern-logo-flat';
      const routingModern = selectLogoFlatPreviewSource(c).source === 'modern-logo-flat';
      expect(diagnosisModern).toBe(routingModern);
    }
  });
});
