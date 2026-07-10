import {
  embroideryFamilyCoverageFloors,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import { embroideryFamilyBetaReadinessPolicy } from '@/__tests__/fixtures/embroidery-beta-readiness-policy';
import type { ManualQaGuardSummary } from './manual-qa-guard-summary';
import type { ManualQaGuardTrendDiff } from './manual-qa-guard-trend';

function signed(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no';
}

function familyReadinessLine(family: EmbroideryFixtureFamily, summary: ManualQaGuardSummary, diff: ManualQaGuardTrendDiff): string {
  const coverage = summary.familyCoverage[family];
  const delta = diff.familyCoverageDelta[family];

  return [
    family,
    `${coverage.count}/${coverage.coverageFloor}`,
    `meets-floor ${yesNo(coverage.meetsCoverageFloor)}`,
    `delta ${signed(delta.countDelta)}`,
  ].join(' | ');
}

function familyThresholdLine(family: EmbroideryFixtureFamily): string {
  const thresholds = embroideryFamilyBetaReadinessPolicy[family];
  return [
    family,
    `fixtures>=${thresholds.minFixtureCount}`,
    `stress>=${thresholds.minStressFixtureCount}`,
    `pipelines ${thresholds.allowedPipelines.join('/')}`,
    `quality ${thresholds.allowedQualityBands.join('/')}`,
    `required-missing<=${thresholds.requiredFieldMissingCountMax}`,
    `policy-drift<=${thresholds.maxPolicyDriftWarnings}`,
    `manual-block ${yesNo(thresholds.requireManualReviewBlock)}`,
  ].join(' | ');
}

export function formatManualQaFamilyReadinessSnapshot(args: {
  summary: ManualQaGuardSummary;
  diff: ManualQaGuardTrendDiff;
}): string {
  const { summary, diff } = args;
  const lines: string[] = [];

  lines.push('Family Readiness Snapshot');
  lines.push(`Current: ${diff.currentSummaryPath}`);
  lines.push(`Previous: ${diff.previousSummaryPath ?? 'none'}`);
  lines.push(`Compared: ${diff.compared ? 'yes' : 'no'}`);

  if (!diff.compared) {
    lines.push('First-run baseline: no previous summary for readiness comparison.');
  }

  lines.push('');
  lines.push('Family readiness:');
  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    lines.push(`- ${familyReadinessLine(family, summary, diff)}`);
  }

  lines.push('');
  lines.push('Beta readiness thresholds:');
  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    lines.push(`- ${familyThresholdLine(family)}`);
  }

  lines.push('');
  lines.push(
    `Overall quality: blocked ${summary.overallQualityBands.blocked}, poor ${summary.overallQualityBands.poor}, mixed ${summary.overallQualityBands.mixed}, promising ${summary.overallQualityBands.promising}`,
  );
  lines.push(
    `Blocked/manual-review exceptions: ${summary.blockedManualReviewExceptions.count} (delta ${signed(diff.blockedManualReviewExceptionsDelta.countDelta)})`,
  );
  lines.push(
    `Required fields: all-present ${yesNo(summary.requiredFieldPresence.allRequiredPresent)}, missing ${summary.requiredFieldPresence.missingCount} (delta ${signed(diff.requiredFieldPresenceDelta.missingCountDelta)})`,
  );
  lines.push(
    `Policy drift warnings: ${summary.policyDriftWarnings.length} (delta ${signed(diff.policyDriftWarningsDelta.countDelta)})`,
  );

  if ((Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]).some((family) => !summary.familyCoverage[family].meetsCoverageFloor)) {
    lines.push('Readiness warning: one or more families fell below coverage floor.');
  }
  if (!summary.requiredFieldPresence.allRequiredPresent) {
    lines.push('Readiness warning: required-field coverage is incomplete.');
  }
  if (summary.policyDriftWarnings.length > 0) {
    lines.push('Readiness warning: policy drift warnings are present.');
  }

  return `${lines.join('\n')}\n`;
}