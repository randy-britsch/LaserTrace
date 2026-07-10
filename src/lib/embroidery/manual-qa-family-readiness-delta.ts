import {
  embroideryFamilyCoverageFloors,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import type { ManualQaGuardTrendDiff } from './manual-qa-guard-trend';

function signed(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no';
}

function familyDeltaLine(family: EmbroideryFixtureFamily, diff: ManualQaGuardTrendDiff): string {
  const familyDelta = diff.familyCoverageDelta[family];
  return [
    family,
    `count ${signed(familyDelta.countDelta)}`,
    `floor ${signed(familyDelta.coverageFloorDelta)}`,
    `meets-floor changed ${yesNo(familyDelta.meetsCoverageFloorChanged)}`,
  ].join(' | ');
}

export function formatManualQaFamilyReadinessDelta(diff: ManualQaGuardTrendDiff): string {
  const lines: string[] = [];

  lines.push('Family Readiness Delta');
  lines.push(`Current: ${diff.currentSummaryPath}`);
  lines.push(`Previous: ${diff.previousSummaryPath ?? 'none'}`);
  lines.push(`Compared: ${diff.compared ? 'yes' : 'no'}`);

  if (!diff.compared) {
    lines.push('First-run baseline: no previous readiness snapshot was available for delta view.');
  }

  lines.push('');
  lines.push('Family deltas:');
  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    lines.push(`- ${familyDeltaLine(family, diff)}`);
  }

  lines.push('');
  lines.push(
    `Overall quality delta: blocked ${signed(diff.overallQualityBandsDelta.blocked)}, poor ${signed(diff.overallQualityBandsDelta.poor)}, mixed ${signed(diff.overallQualityBandsDelta.mixed)}, promising ${signed(diff.overallQualityBandsDelta.promising)}`,
  );
  lines.push(`Blocked/manual-review delta: ${signed(diff.blockedManualReviewExceptionsDelta.countDelta)}`);
  lines.push(
    `Required-field drift: missing ${signed(diff.requiredFieldPresenceDelta.missingCountDelta)}, all-required-present changed ${yesNo(diff.requiredFieldPresenceDelta.allRequiredPresentChanged)}`,
  );
  lines.push(`Policy drift warnings delta: ${signed(diff.policyDriftWarningsDelta.countDelta)}`);

  if (diff.coverageFloorRegressions.length > 0) {
    lines.push('Delta warning: coverage floor regression detected.');
  }
  if (diff.requiredFieldPresenceDelta.missingCountDelta > 0 || diff.requiredFieldPresenceDelta.allRequiredPresentChanged) {
    lines.push('Delta warning: required-field coverage changed since the previous run.');
  }
  if (diff.policyDriftWarningsDelta.countDelta > 0) {
    lines.push('Delta warning: policy drift warnings increased since the previous run.');
  }

  return `${lines.join('\n')}\n`;
}