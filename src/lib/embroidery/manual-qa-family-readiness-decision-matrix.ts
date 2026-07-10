import {
  embroideryFamilyCoverageFloors,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import { embroideryFamilyBetaReadinessPolicy } from '@/__tests__/fixtures/embroidery-beta-readiness-policy';
import type { ManualQaGuardSummary } from './manual-qa-guard-summary';
import type { ManualQaGuardTrendDiff } from './manual-qa-guard-trend';

export type FamilyVerdict = 'beta-ready' | 'not-yet-ready' | 'blocked' | 'manual-review-only';

export interface FamilyDecision {
  family: EmbroideryFixtureFamily;
  verdict: FamilyVerdict;
  reason: string;
  threshold: string;
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no';
}

function includesHeader(text: string, header: string): boolean {
  return text.includes(header);
}

function familyManualOrBlockedCount(summary: ManualQaGuardSummary, family: EmbroideryFixtureFamily): number {
  return summary.blockedManualReviewExceptions.items.filter((item) => item.fixtureFamily === family).length;
}

function thresholdReference(family: EmbroideryFixtureFamily): string {
  const threshold = embroideryFamilyBetaReadinessPolicy[family];
  return [
    `fixtures>=${threshold.minFixtureCount}`,
    `stress>=${threshold.minStressFixtureCount}`,
    `required-missing<=${threshold.requiredFieldMissingCountMax}`,
    `policy-drift<=${threshold.maxPolicyDriftWarnings}`,
    `manual-block ${yesNo(threshold.requireManualReviewBlock)}`,
  ].join('; ');
}

function evaluateFamily(args: {
  family: EmbroideryFixtureFamily;
  summary: ManualQaGuardSummary;
  diff: ManualQaGuardTrendDiff;
}): { verdict: FamilyVerdict; reason: string } {
  const { family, summary, diff } = args;
  const threshold = embroideryFamilyBetaReadinessPolicy[family];
  const coverage = summary.familyCoverage[family];
  const familyDelta = diff.familyCoverageDelta[family];
  const familyBlockedOrManual = familyManualOrBlockedCount(summary, family);

  const meetsFixtureThreshold = coverage.count >= threshold.minFixtureCount;
  const exceedsMissingThreshold = summary.requiredFieldPresence.missingCount > threshold.requiredFieldMissingCountMax;
  const exceedsPolicyDriftThreshold = summary.policyDriftWarnings.length > threshold.maxPolicyDriftWarnings;
  const allEvidenceBlockedOrManual = coverage.count > 0 && familyBlockedOrManual >= coverage.count;
  const regressed = diff.coverageFloorRegressions.some((regression) => regression.startsWith(`${family}:`));

  if (exceedsMissingThreshold || exceedsPolicyDriftThreshold) {
    const reason = [
      exceedsMissingThreshold
        ? `required-field missing ${summary.requiredFieldPresence.missingCount} exceeds ${threshold.requiredFieldMissingCountMax}`
        : null,
      exceedsPolicyDriftThreshold
        ? `policy drift ${summary.policyDriftWarnings.length} exceeds ${threshold.maxPolicyDriftWarnings}`
        : null,
    ].filter((value): value is string => Boolean(value)).join('; ');

    return {
      verdict: 'blocked',
      reason,
    };
  }

  if (!meetsFixtureThreshold) {
    return {
      verdict: 'not-yet-ready',
      reason: `fixture coverage ${coverage.count}/${threshold.minFixtureCount} below threshold`,
    };
  }

  if (threshold.requireManualReviewBlock) {
    if (!allEvidenceBlockedOrManual) {
      return {
        verdict: 'blocked',
        reason: `manual-review block policy violated by family evidence (${familyBlockedOrManual}/${coverage.count} blocked-or-manual)`,
      };
    }

    return {
      verdict: 'manual-review-only',
      reason: `policy requires manual-review block and evidence stays blocked/manual-review (${familyBlockedOrManual}/${coverage.count})`,
    };
  }

  if (allEvidenceBlockedOrManual) {
    return {
      verdict: 'not-yet-ready',
      reason: `all current evidence is blocked/manual-review (${familyBlockedOrManual}/${coverage.count})`,
    };
  }

  const reasonParts = [
    `fixture coverage ${coverage.count}/${threshold.minFixtureCount} meets threshold`,
    `delta ${familyDelta.countDelta >= 0 ? `+${familyDelta.countDelta}` : `${familyDelta.countDelta}`}`,
  ];
  if (regressed) {
    reasonParts.push('coverage regression flagged in trend diff');
  }

  return {
    verdict: regressed ? 'not-yet-ready' : 'beta-ready',
    reason: reasonParts.join('; '),
  };
}

export function evaluateFamilyDecisions(args: {
  summary: ManualQaGuardSummary;
  diff: ManualQaGuardTrendDiff;
}): FamilyDecision[] {
  const { summary, diff } = args;
  return (Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]).map((family) => {
    const decision = evaluateFamily({ family, summary, diff });
    return {
      family,
      verdict: decision.verdict,
      reason: decision.reason,
      threshold: thresholdReference(family),
    };
  });
}

export function formatManualQaFamilyReadinessDecisionMatrix(args: {
  summary: ManualQaGuardSummary;
  diff: ManualQaGuardTrendDiff;
  readinessSnapshot: string;
  readinessDelta: string;
  readinessScorecard: string;
}): string {
  const { summary, diff, readinessSnapshot, readinessDelta, readinessScorecard } = args;
  const lines: string[] = [];

  lines.push('Family Readiness Decision Matrix');
  lines.push('Beta gate: canonical family-level go/no-go checkpoint.');
  lines.push(`Current: ${diff.currentSummaryPath}`);
  lines.push(`Previous: ${diff.previousSummaryPath ?? 'none'}`);
  lines.push(`Compared: ${diff.compared ? 'yes' : 'no'}`);

  if (!diff.compared) {
    lines.push('First-run baseline: no previous summary for family decision matrix comparison.');
  }

  lines.push('');
  lines.push('Beta gate verdict legend: beta-ready=go; not-yet-ready=hold; blocked=no-go; manual-review-only=no-go by design.');

  lines.push('');
  lines.push('Source readiness artifacts:');
  lines.push(`- snapshot ${yesNo(includesHeader(readinessSnapshot, 'Family Readiness Snapshot'))}`);
  lines.push(`- delta ${yesNo(includesHeader(readinessDelta, 'Family Readiness Delta'))}`);
  lines.push(`- scorecard ${yesNo(includesHeader(readinessScorecard, 'Family Readiness Scorecard'))}`);

  lines.push('');
  lines.push('Decisions:');
  for (const decision of evaluateFamilyDecisions({ summary, diff })) {
    lines.push(
      `- ${decision.family} | verdict ${decision.verdict} | reason ${decision.reason} | threshold ${decision.threshold}`,
    );
  }

  return `${lines.join('\n')}\n`;
}