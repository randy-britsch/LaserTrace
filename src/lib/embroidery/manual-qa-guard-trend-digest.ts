import {
  embroideryFamilyCoverageFloors,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import type { ManualQaGuardTrendDiff } from './manual-qa-guard-trend';

function signed(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function familyDigestLine(family: EmbroideryFixtureFamily, diff: ManualQaGuardTrendDiff): string {
  const delta = diff.familyCoverageDelta[family];
  return `${family} ${signed(delta.countDelta)} (floor ${signed(delta.coverageFloorDelta)})`;
}

export function formatManualQaGuardTrendDigest(diff: ManualQaGuardTrendDiff): string {
  const lines: string[] = [];

  lines.push('Family Trend Digest');
  lines.push(`Compared: ${diff.compared ? 'yes' : 'no'}`);
  lines.push(`Current: ${diff.currentSummaryPath}`);
  lines.push(`Previous: ${diff.previousSummaryPath ?? 'none'}`);

  if (!diff.compared) {
    lines.push('First-run baseline: no previous summary for trend comparison.');
  }

  lines.push('');
  lines.push('Family coverage:');
  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    lines.push(`- ${familyDigestLine(family, diff)}`);
  }

  lines.push('');
  lines.push(
    `Quality bands: blocked ${signed(diff.overallQualityBandsDelta.blocked)}, poor ${signed(diff.overallQualityBandsDelta.poor)}, mixed ${signed(diff.overallQualityBandsDelta.mixed)}, promising ${signed(diff.overallQualityBandsDelta.promising)}`,
  );
  lines.push(`Blocked/manual-review exceptions: ${signed(diff.blockedManualReviewExceptionsDelta.countDelta)}`);
  lines.push(`Policy drift warnings: ${signed(diff.policyDriftWarningsDelta.countDelta)}`);

  if (diff.policyDriftWarningsDelta.countDelta > 0) {
    lines.push('Policy drift signal: increased from previous summary.');
  }

  return `${lines.join('\n')}\n`;
}