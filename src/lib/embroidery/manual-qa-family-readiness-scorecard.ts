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

function familyCoverageLine(family: EmbroideryFixtureFamily, summary: ManualQaGuardSummary): string {
  const coverage = summary.familyCoverage[family];
  return [family, `${coverage.count}/${coverage.coverageFloor}`, `meets-floor ${yesNo(coverage.meetsCoverageFloor)}`].join(' | ');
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

function buildDeltaHighlights(diff: ManualQaGuardTrendDiff): string[] {
  const highlights: string[] = [];

  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    const familyDelta = diff.familyCoverageDelta[family];
    if (familyDelta.countDelta !== 0 || familyDelta.meetsCoverageFloorChanged) {
      highlights.push(`${family} ${signed(familyDelta.countDelta)}`);
    }
  }

  for (const [band, delta] of Object.entries(diff.overallQualityBandsDelta)) {
    if (delta !== 0) {
      highlights.push(`quality ${band} ${signed(delta)}`);
    }
  }

  if (diff.blockedManualReviewExceptionsDelta.countDelta !== 0) {
    highlights.push(`exceptions ${signed(diff.blockedManualReviewExceptionsDelta.countDelta)}`);
  }
  if (diff.requiredFieldPresenceDelta.missingCountDelta !== 0 || diff.requiredFieldPresenceDelta.allRequiredPresentChanged) {
    highlights.push(
      `required-fields missing ${signed(diff.requiredFieldPresenceDelta.missingCountDelta)}, changed ${yesNo(diff.requiredFieldPresenceDelta.allRequiredPresentChanged)}`,
    );
  }
  if (diff.policyDriftWarningsDelta.countDelta !== 0) {
    highlights.push(`policy-drift ${signed(diff.policyDriftWarningsDelta.countDelta)}`);
  }

  return highlights;
}

export function formatManualQaFamilyReadinessScorecard(args: {
  summary: ManualQaGuardSummary;
  diff: ManualQaGuardTrendDiff;
}): string {
  const { summary, diff } = args;
  const lines: string[] = [];

  lines.push('Family Readiness Scorecard');
  lines.push(`Current: ${diff.currentSummaryPath}`);
  lines.push(`Previous: ${diff.previousSummaryPath ?? 'none'}`);
  lines.push(`Compared: ${diff.compared ? 'yes' : 'no'}`);

  if (!diff.compared) {
    lines.push('First-run baseline: no previous readiness scorecard comparison is available.');
  }

  lines.push('');
  lines.push('Family coverage:');
  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    lines.push(`- ${familyCoverageLine(family, summary)}`);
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
  lines.push(`Blocked/manual-review: ${summary.blockedManualReviewExceptions.count}`);
  lines.push(
    `Required fields: all-present ${yesNo(summary.requiredFieldPresence.allRequiredPresent)}, missing ${summary.requiredFieldPresence.missingCount}`,
  );
  lines.push(`Policy drift warnings: ${summary.policyDriftWarnings.length}`);

  const deltaHighlights = buildDeltaHighlights(diff);
  lines.push('');
  lines.push('Delta highlights:');
  if (deltaHighlights.length === 0) {
    lines.push('- none');
  } else {
    for (const highlight of deltaHighlights) {
      lines.push(`- ${highlight}`);
    }
  }

  return `${lines.join('\n')}\n`;
}