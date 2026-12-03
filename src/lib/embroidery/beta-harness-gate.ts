import type {
  EmbroideryImageType,
  EmbroideryPipelineRecommendation,
} from './types';
import type { EmbroideryFixtureFamily } from '@/__tests__/fixtures/embroidery-family-fixtures';
import {
  evaluateFamilyDecisions,
  type FamilyVerdict,
} from './manual-qa-family-readiness-decision-matrix';
import { STRONGEST_BETA_FAMILY } from './manual-qa-family-beta-workflow';
import type { ManualQaGuardSummary } from './manual-qa-guard-summary';
import type { ManualQaGuardTrendDiff } from './manual-qa-guard-trend';

/**
 * The only family enabled in the opt-in UI beta harness. This is governance/UI
 * framing that reuses the canonical strongest beta family; it does not change any
 * embroidery behavior path and does not broaden the default export.
 */
export const BETA_HARNESS_FAMILY: EmbroideryFixtureFamily = STRONGEST_BETA_FAMILY;

/**
 * The allow-list of families the UI beta harness may enable. Intentionally a single
 * family (logo-flat) so the harness cannot accidentally promote another family.
 */
export const BETA_HARNESS_ENABLED_FAMILIES: readonly EmbroideryFixtureFamily[] = [BETA_HARNESS_FAMILY];

export type BetaHarnessVerdict = FamilyVerdict | 'unknown';

/**
 * The role each family plays in the UI beta harness:
 * - `beta-path`: eligible for the opt-in beta conversion path (logo-flat only).
 * - `compare-evidence`: usable only as compare/manual-review evidence, never a beta candidate.
 * - `blocked-by-design`: photo-like/manual-review, blocked by design.
 */
export type BetaFamilyRole = 'beta-path' | 'compare-evidence' | 'blocked-by-design';

export interface BetaHarnessGate {
  /** Whether the harness UI may run the diagnostic pipeline for the detected image. */
  harnessEnabled: boolean;
  /** Whether opt-in export is permitted (only when logo-flat is beta-ready). */
  exportAllowed: boolean;
  /** The detected family's role in the beta harness. */
  familyRole: BetaFamilyRole;
  /** Short go/hold/blocked status string for display. */
  status: string;
  /** Human-readable reasons backing the gate decision. */
  reasons: string[];
}

export interface BetaFamilyRosterEntry {
  family: EmbroideryFixtureFamily;
  role: BetaFamilyRole;
  label: string;
}

export function isBetaHarnessFamily(family: EmbroideryFixtureFamily): boolean {
  return BETA_HARNESS_ENABLED_FAMILIES.includes(family);
}

/**
 * Classify a family's role in the UI beta harness. Only logo-flat is a beta path;
 * photo-like/manual-review is blocked by design; everything else is compare-only
 * evidence and is never a beta conversion candidate.
 */
export function betaFamilyRole(family: EmbroideryFixtureFamily): BetaFamilyRole {
  if (family === BETA_HARNESS_FAMILY) return 'beta-path';
  if (family === 'photo-like-manual-review') return 'blocked-by-design';
  return 'compare-evidence';
}

/**
 * An ordered roster of every family and its beta harness role, so the UI can show
 * unambiguously that logo-flat is the only beta conversion path.
 */
export function betaHarnessFamilyRoster(): BetaFamilyRosterEntry[] {
  const labels: Record<BetaFamilyRole, string> = {
    'beta-path': 'beta conversion path (opt-in)',
    'compare-evidence': 'compare-only / manual-review evidence (not a beta candidate)',
    'blocked-by-design': 'blocked by design (manual-review-only=no-go)',
  };
  const families: EmbroideryFixtureFamily[] = [
    'logo-flat',
    'line-art',
    'patch-illustration',
    'photo-like-manual-review',
  ];
  return families.map((family) => {
    const role = betaFamilyRole(family);
    return { family, role, label: labels[role] };
  });
}

/**
 * Map an analyze result to the fixture family used by the canonical beta gate.
 * Filled lettering uses the logo-flat technical family in the beta harness,
 * while its visible preview and classification remain lettering & graphics.
 * Photo content maps to the blocked-by-design manual-review family.
 */
export function familyFromAnalysis(args: {
  recommendedPipeline: EmbroideryPipelineRecommendation;
  detectedType: EmbroideryImageType;
}): EmbroideryFixtureFamily {
  const { recommendedPipeline, detectedType } = args;
  if (recommendedPipeline === 'logo-fill') return 'logo-flat';
  if (recommendedPipeline === 'lettering-graphics') return 'logo-flat';
  if (recommendedPipeline === 'line-running') return 'line-art';
  if (recommendedPipeline === 'patch-simplified') return 'patch-illustration';
  if (detectedType === 'photo') return 'photo-like-manual-review';
  return 'line-art';
}

/**
 * Derive the canonical logo-flat beta verdict straight from the decision matrix,
 * so the UI harness uses the same go/no-go checkpoint as the governance artifacts.
 */
export function deriveLogoFlatBetaVerdict(args: {
  summary: ManualQaGuardSummary;
  diff: ManualQaGuardTrendDiff;
}): FamilyVerdict {
  const decision = evaluateFamilyDecisions(args).find(
    (entry) => entry.family === BETA_HARNESS_FAMILY,
  );
  return decision?.verdict ?? 'not-yet-ready';
}

/**
 * Evaluate the opt-in, family-gated UI beta harness access for an image.
 *
 * Rules:
 * - The harness is opt-in: it stays disabled until the operator explicitly opts in.
 * - The harness is family-gated: only logo-flat may run; every other family
 *   (including photo-like/manual-review) is blocked by design.
 * - Export is diagnostic-first and gated on the canonical decision matrix: it is
 *   allowed only when logo-flat's beta gate verdict is `beta-ready`.
 */
export function evaluateBetaHarnessGate(args: {
  optedIn: boolean;
  detectedFamily: EmbroideryFixtureFamily;
  logoFlatVerdict: BetaHarnessVerdict;
}): BetaHarnessGate {
  const { optedIn, detectedFamily, logoFlatVerdict } = args;
  const familyRole = betaFamilyRole(detectedFamily);
  const reasons: string[] = [];

  if (!optedIn) {
    return {
      harnessEnabled: false,
      exportAllowed: false,
      familyRole,
      status: 'hold - beta harness is opt-in; enable it to run diagnostics.',
      reasons: ['beta harness is opt-in and disabled by default'],
    };
  }

  if (!isBetaHarnessFamily(detectedFamily)) {
    const blockedByDesign = detectedFamily === 'photo-like-manual-review';
    reasons.push(
      blockedByDesign
        ? 'photo-like/manual-review stays blocked by design (manual-review-only=no-go)'
        : `${detectedFamily} is compare-only/manual-review evidence, not a beta candidate; only ${BETA_HARNESS_FAMILY} is promoted`,
    );
    return {
      harnessEnabled: false,
      exportAllowed: false,
      familyRole,
      status: blockedByDesign
        ? 'blocked - photo-like/manual-review is blocked by design.'
        : `compare-only - ${detectedFamily} is evidence, not a beta candidate; only ${BETA_HARNESS_FAMILY} is the beta path.`,
      reasons,
    };
  }

  const isBetaReady = logoFlatVerdict === 'beta-ready';
  reasons.push(`beta gate verdict for ${BETA_HARNESS_FAMILY}: ${logoFlatVerdict}`);
  reasons.push('canonical decision matrix is the go/no-go checkpoint');
  if (!isBetaReady) {
    reasons.push('export stays disabled until logo-flat is beta-ready');
  }

  return {
    harnessEnabled: true,
    exportAllowed: isBetaReady,
    familyRole,
    status: isBetaReady
      ? `go - ${BETA_HARNESS_FAMILY} is beta-ready; opt-in export is unlocked.`
      : `hold - ${BETA_HARNESS_FAMILY} diagnostics are available but export stays disabled.`,
    reasons,
  };
}

/**
 * Which preview output should drive the visible UI preview for the current image.
 * - `modern-logo-flat`: the corrected modern logo-flat preview output.
 * - `legacy`: the existing legacy preview (the default for every other case).
 */
export type LogoFlatPreviewSource = 'modern-logo-flat' | 'legacy';

export interface LogoFlatPreviewRouting {
  /** Which preview output should drive the visible UI preview. */
  source: LogoFlatPreviewSource;
  /** Human-readable reason backing the routing decision. */
  reason: string;
}

/**
 * Decide whether the UI preview should render the modern logo-flat output or stay
 * on the legacy preview. This narrowly routes only the preview; it never changes
 * the legacy/default export path.
 *
 * The modern preview is selected only when every canonical condition holds:
 * - the detected family is logo-flat (the only beta conversion path),
 * - the canonical beta gate reports the family is enabled and beta-ready
 *   (`harnessEnabled && exportAllowed`, sourced from the decision matrix verdict), and
 * - a modern logo-flat preview artifact is actually available to render.
 *
 * Every other case — non-logo families, photo-like/manual-review (blocked by
 * design), a not-yet-ready verdict, or a missing modern artifact — stays on the
 * legacy preview, so the default export path is never disturbed.
 */
export function selectLogoFlatPreviewSource(args: {
  /** Deprecated for preview routing: export remains opt-in, preview display does not. */
  optedIn: boolean;
  detectedFamily: EmbroideryFixtureFamily;
  logoFlatVerdict: BetaHarnessVerdict;
  modernPreviewAvailable: boolean;
}): LogoFlatPreviewRouting {
  const { detectedFamily, logoFlatVerdict, modernPreviewAvailable } = args;

  if (detectedFamily !== BETA_HARNESS_FAMILY) {
    return {
      source: 'legacy',
      reason: `${detectedFamily} stays on the legacy preview; only ${BETA_HARNESS_FAMILY} routes to the modern preview`,
    };
  }

  const gate = evaluateBetaHarnessGate({ optedIn: true, detectedFamily, logoFlatVerdict });

  if (!gate.harnessEnabled) {
    return {
      source: 'legacy',
      reason: 'beta harness is not enabled; legacy preview retained',
    };
  }

  if (!gate.exportAllowed) {
    return {
      source: 'legacy',
      reason: `${BETA_HARNESS_FAMILY} is not beta-ready (verdict: ${logoFlatVerdict}); legacy preview retained`,
    };
  }

  if (!modernPreviewAvailable) {
    return {
      source: 'legacy',
      reason: 'modern logo-flat preview output is not available yet; legacy preview retained',
    };
  }

  return {
    source: 'modern-logo-flat',
    reason: `${BETA_HARNESS_FAMILY} is beta-ready and a modern preview is available; routing preview to modern output`,
  };
}

/**
 * The four mutually-exclusive states the visible preview can be in, surfaced to the
 * operator so the UI is never silently wrong about what it is showing:
 * - `modern-logo-flat`: the modern filled logo-flat preview is rendered.
 * - `legacy`: the legacy stitch-plan preview is rendered (and modern is reachable
 *   only after a specific operator action — see `actionNeeded`).
 * - `blocked`: the canonical gate is closed by design (photo-like/manual-review or a
 *   not-yet-beta-ready verdict); modern is intentionally unavailable.
 * - `unknown`: the inputs are not yet known (no analysis, or verdict unavailable).
 */
export type LogoFlatPreviewStatus = 'modern-logo-flat' | 'legacy' | 'blocked' | 'unknown';

export interface LogoFlatPreviewDiagnosis {
  /** The decided preview status. */
  status: LogoFlatPreviewStatus;
  /** Human-readable reason backing the status. */
  reason: string;
  /**
   * The exact operator action required to reach `modern-logo-flat`, or `null` when
   * no action can change the outcome (blocked by design, or already modern).
   */
  actionNeeded: string | null;
}

/**
 * Diagnose, in operator-facing terms, why the visible preview is (or is not) the
 * modern logo-flat output. This is the display companion to
 * {@link selectLogoFlatPreviewSource}: the two agree exactly on when the source is
 * `modern-logo-flat`, but this also distinguishes `blocked` (gate closed by design)
 * and `unknown` (inputs not ready) and reports the precise unlocking action so the
 * UI never silently shows legacy without explaining what is needed.
 *
 * This changes no embroidery behavior, no writer, and no default export — it only
 * describes the preview-routing decision.
 */
export function diagnoseLogoFlatPreview(args: {
  hasAnalysis: boolean;
  /** Deprecated for preview routing: export remains opt-in, preview display does not. */
  optedIn: boolean;
  detectedFamily: EmbroideryFixtureFamily;
  logoFlatVerdict: BetaHarnessVerdict;
  modernPreviewAvailable: boolean;
}): LogoFlatPreviewDiagnosis {
  const { hasAnalysis, detectedFamily, logoFlatVerdict, modernPreviewAvailable } = args;

  if (!hasAnalysis) {
    return {
      status: 'unknown',
      reason: 'No analysis yet — the image family is undetermined.',
      actionNeeded: 'Run Analyze to detect the image family.',
    };
  }

  if (detectedFamily === 'photo-like-manual-review') {
    return {
      status: 'blocked',
      reason: 'Photo-like/manual-review is blocked by design (manual-review-only = no-go).',
      actionNeeded: null,
    };
  }

  if (detectedFamily !== BETA_HARNESS_FAMILY) {
    return {
      status: 'legacy',
      reason: `${detectedFamily} is not a beta path — only ${BETA_HARNESS_FAMILY} routes to the modern preview.`,
      actionNeeded: null,
    };
  }

  // Detected family is logo-flat (the only beta conversion path) from here down.
  if (logoFlatVerdict === 'unknown') {
    return modernPreviewAvailable
      ? {
          status: 'modern-logo-flat',
          reason: 'Modern logo-flat preview is available while the beta verdict is unavailable.',
          actionNeeded: null,
        }
      : {
          status: 'unknown',
          reason: 'Logo-flat beta verdict is unavailable.',
          actionNeeded: 'Beta verdict unavailable — confirm the governance artifacts / verdict endpoint.',
        };
  }

  if (logoFlatVerdict !== 'beta-ready') {
    return {
      status: 'blocked',
      reason: `Logo-flat is not beta-ready (verdict: ${logoFlatVerdict}); the canonical decision-matrix gate is closed.`,
      actionNeeded: null,
    };
  }

  if (!modernPreviewAvailable) {
    return {
      status: 'legacy',
      reason: 'Modern logo-flat preview has not been generated yet.',
      actionNeeded: 'Wait for the automatic logo-flat preview to finish, or run Prepare → Create Stitch Plan → Generate Stitch Coordinates.',
    };
  }

  return {
    status: 'modern-logo-flat',
    reason: `${BETA_HARNESS_FAMILY} is beta-ready and a modern preview is available.`,
    actionNeeded: null,
  };
}
