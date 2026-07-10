import {
  embroideryFamilyCoverageFloors,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import type { ManualQaGuardTrendDiff } from './manual-qa-guard-trend';

function signed(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function familyLine(family: EmbroideryFixtureFamily, diff: ManualQaGuardTrendDiff): string {
  const familyDelta = diff.familyCoverageDelta[family];
  const meetsChange = familyDelta.meetsCoverageFloorChanged
    ? `${familyDelta.previousMeetsCoverageFloor} -> ${familyDelta.currentMeetsCoverageFloor}`
    : 'unchanged';

  return [
    `- ${family}:`,
    `count ${signed(familyDelta.countDelta)}`,
    `floor ${signed(familyDelta.coverageFloorDelta)}`,
    `meets-floor ${meetsChange}`,
  ].join(' | ');
}

export function formatManualQaGuardTrendReport(diff: ManualQaGuardTrendDiff): string {
  const lines: string[] = [];

  lines.push('Manual QA Guard Trend Report');
  lines.push(`Generated: ${diff.generatedAt}`);
  lines.push(`Current summary: ${diff.currentSummaryPath}`);
  lines.push(`Previous summary: ${diff.previousSummaryPath ?? 'none'}`);
  lines.push(`Compared: ${diff.compared ? 'yes' : 'no'}`);

  if (!diff.compared) {
    lines.push('First-run baseline: no previous guard summary was found for comparison.');
  }

  lines.push('');
  lines.push('Family coverage changes:');
  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    lines.push(familyLine(family, diff));
  }

  lines.push('');
  lines.push(
    `Quality-band changes: blocked ${signed(diff.overallQualityBandsDelta.blocked)}, poor ${signed(diff.overallQualityBandsDelta.poor)}, mixed ${signed(diff.overallQualityBandsDelta.mixed)}, promising ${signed(diff.overallQualityBandsDelta.promising)}`,
  );
  lines.push(
    `Blocked/manual-review exceptions delta: ${signed(diff.blockedManualReviewExceptionsDelta.countDelta)}`,
  );
  lines.push(
    `Required-field drift: missing ${signed(diff.requiredFieldPresenceDelta.missingCountDelta)}, all-required-present changed ${diff.requiredFieldPresenceDelta.allRequiredPresentChanged ? 'yes' : 'no'}`,
  );
  lines.push(`Policy drift warnings delta: ${signed(diff.policyDriftWarningsDelta.countDelta)}`);

  if (diff.coverageFloorRegressions.length > 0) {
    lines.push('');
    lines.push('Coverage floor regressions:');
    for (const regression of diff.coverageFloorRegressions) {
      lines.push(`- ${regression}`);
    }
  }

  if (diff.surfacedWarnings.length > 0) {
    lines.push('');
    lines.push('Surfaced warnings:');
    for (const warning of diff.surfacedWarnings) {
      lines.push(`- ${warning}`);
    }
  }

  return `${lines.join('\n')}\n`;
}