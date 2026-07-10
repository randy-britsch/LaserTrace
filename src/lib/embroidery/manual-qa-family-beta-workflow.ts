import type { EmbroideryFixtureFamily } from '@/__tests__/fixtures/embroidery-family-fixtures';
import {
  evaluateFamilyDecisions,
  type FamilyDecision,
} from './manual-qa-family-readiness-decision-matrix';
import type { ManualQaGuardSummary } from './manual-qa-guard-summary';
import type { ManualQaGuardTrendDiff } from './manual-qa-guard-trend';

/**
 * The single strongest family that the opt-in beta workflow focuses on first.
 * This is governance/product framing only; it does not change embroidery behavior
 * and does not broaden the default export path.
 */
export const STRONGEST_BETA_FAMILY: EmbroideryFixtureFamily = 'logo-flat';

/**
 * Render an opt-in, diagnostic-first beta workflow guide for the strongest family.
 *
 * The canonical family readiness decision matrix remains the go/no-go checkpoint;
 * this helper only reuses those verdicts to make the logo-flat beta path easier to
 * reason about. It never promotes another family and keeps photo-like/manual-review
 * blocked by design.
 */
export function formatManualQaFamilyBetaWorkflow(args: {
  summary: ManualQaGuardSummary;
  diff: ManualQaGuardTrendDiff;
}): string {
  const { summary, diff } = args;
  const decisions: FamilyDecision[] = evaluateFamilyDecisions({ summary, diff });
  const decisionByFamily = new Map<EmbroideryFixtureFamily, FamilyDecision>(
    decisions.map((decision) => [decision.family, decision]),
  );

  const strongest = decisionByFamily.get(STRONGEST_BETA_FAMILY);
  const isBetaReady = strongest?.verdict === 'beta-ready';
  const otherBetaReady = decisions
    .filter((decision) => decision.family !== STRONGEST_BETA_FAMILY && decision.verdict === 'beta-ready')
    .map((decision) => decision.family);

  const lines: string[] = [];

  lines.push('Family Beta Workflow');
  lines.push('Mode: opt-in diagnostic-first; default export behavior unchanged.');
  lines.push('Beta gate: family readiness decision matrix is the go/no-go checkpoint.');

  lines.push('');
  lines.push(`Strongest beta family: ${STRONGEST_BETA_FAMILY}`);
  lines.push(`Beta gate verdict: ${strongest?.verdict ?? 'unknown'}`);
  lines.push(
    isBetaReady
      ? `Status: go - ${STRONGEST_BETA_FAMILY} is the active beta candidate.`
      : `Status: hold - ${STRONGEST_BETA_FAMILY} is not yet a beta candidate.`,
  );

  lines.push('');
  lines.push(`Opt-in workflow (${STRONGEST_BETA_FAMILY}, diagnostic-first):`);
  lines.push(`- Confirm the decision matrix lists ${STRONGEST_BETA_FAMILY} as beta-ready before opting in.`);
  lines.push('- Run analyze -> prepare -> digitize -> coordinates -> compare -> export-debug for opt-in diagnostics only.');
  lines.push('- Treat export-debug output as diagnostic; the default export path is unchanged.');

  lines.push('');
  lines.push('Guardrails:');
  lines.push('- Photo-like/manual-review stays blocked by design (manual-review-only=no-go).');
  lines.push(
    otherBetaReady.length > 0
      ? `- Other families stay out of the active beta path even when beta-ready: ${otherBetaReady.join(', ')}.`
      : '- No other family is promoted; only the strongest family is the active beta path.',
  );
  lines.push('- The decision matrix remains the canonical go/no-go checkpoint.');

  return `${lines.join('\n')}\n`;
}
