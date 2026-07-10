import {
  embroideryFamilyCoverageFloors,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import {
  type ManualQaGuardSummary,
} from './manual-qa-guard-summary';

type QualityBand = 'blocked' | 'poor' | 'mixed' | 'promising';

const QUALITY_BANDS: QualityBand[] = ['blocked', 'poor', 'mixed', 'promising'];

export interface ManualQaGuardTrendDiff {
  generatedAt: string;
  currentSummaryPath: string;
  previousSummaryPath: string | null;
  compared: boolean;
  familyCoverageDelta: Record<EmbroideryFixtureFamily, {
    countDelta: number;
    coverageFloorDelta: number;
    meetsCoverageFloorChanged: boolean;
    currentMeetsCoverageFloor: boolean;
    previousMeetsCoverageFloor: boolean;
  }>;
  overallQualityBandsDelta: Record<QualityBand, number>;
  blockedManualReviewExceptionsDelta: {
    countDelta: number;
  };
  requiredFieldPresenceDelta: {
    missingCountDelta: number;
    allRequiredPresentChanged: boolean;
  };
  policyDriftWarningsDelta: {
    countDelta: number;
  };
  coverageFloorRegressions: string[];
  surfacedWarnings: string[];
}

function asCount(value: unknown): number {
  return Number.isFinite(value) ? Number(value) : 0;
}

function delta(current: unknown, previous: unknown): number {
  return asCount(current) - asCount(previous);
}

function emptyFamilyCoverageDelta() {
  const output: ManualQaGuardTrendDiff['familyCoverageDelta'] = {
    'logo-flat': {
      countDelta: 0,
      coverageFloorDelta: 0,
      meetsCoverageFloorChanged: false,
      currentMeetsCoverageFloor: false,
      previousMeetsCoverageFloor: false,
    },
    'line-art': {
      countDelta: 0,
      coverageFloorDelta: 0,
      meetsCoverageFloorChanged: false,
      currentMeetsCoverageFloor: false,
      previousMeetsCoverageFloor: false,
    },
    'patch-illustration': {
      countDelta: 0,
      coverageFloorDelta: 0,
      meetsCoverageFloorChanged: false,
      currentMeetsCoverageFloor: false,
      previousMeetsCoverageFloor: false,
    },
    'photo-like-manual-review': {
      countDelta: 0,
      coverageFloorDelta: 0,
      meetsCoverageFloorChanged: false,
      currentMeetsCoverageFloor: false,
      previousMeetsCoverageFloor: false,
    },
  };
  return output;
}

function emptyQualityBandDelta(): Record<QualityBand, number> {
  return {
    blocked: 0,
    poor: 0,
    mixed: 0,
    promising: 0,
  };
}

export function buildManualQaGuardTrendDiff(args: {
  generatedAt: string;
  currentSummaryPath: string;
  current: ManualQaGuardSummary;
  previousSummaryPath: string | null;
  previous: ManualQaGuardSummary | null;
}): ManualQaGuardTrendDiff {
  const familyCoverageDelta = emptyFamilyCoverageDelta();
  const overallQualityBandsDelta = emptyQualityBandDelta();
  const coverageFloorRegressions: string[] = [];
  const surfacedWarnings = new Set<string>();

  const previous = args.previous;

  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    const currentCoverage = args.current.familyCoverage?.[family];
    const previousCoverage = previous?.familyCoverage?.[family];

    const currentCount = asCount(currentCoverage?.count);
    const previousCount = asCount(previousCoverage?.count);
    const currentFloor = asCount(currentCoverage?.coverageFloor);
    const previousFloor = asCount(previousCoverage?.coverageFloor);
    const currentMeets = Boolean(currentCoverage?.meetsCoverageFloor);
    const previousMeets = Boolean(previousCoverage?.meetsCoverageFloor);

    familyCoverageDelta[family] = {
      countDelta: currentCount - previousCount,
      coverageFloorDelta: currentFloor - previousFloor,
      meetsCoverageFloorChanged: currentMeets !== previousMeets,
      currentMeetsCoverageFloor: currentMeets,
      previousMeetsCoverageFloor: previousMeets,
    };

    if (!currentMeets && previousMeets) {
      coverageFloorRegressions.push(
        `${family}: coverage floor regression (${currentCount}/${currentFloor}) after previously meeting floor`,
      );
      surfacedWarnings.add(
        `${family}: coverage floor regression (${currentCount}/${currentFloor}) after previously meeting floor`,
      );
    }

    if (currentFloor !== previousFloor) {
      surfacedWarnings.add(
        `${family}: coverage floor changed by ${currentFloor - previousFloor} (${previousFloor} -> ${currentFloor})`,
      );
    }
  }

  for (const band of QUALITY_BANDS) {
    overallQualityBandsDelta[band] = delta(
      args.current.overallQualityBands?.[band],
      previous?.overallQualityBands?.[band],
    );
  }

  const blockedCountDelta = delta(
    args.current.blockedManualReviewExceptions?.count,
    previous?.blockedManualReviewExceptions?.count,
  );
  const requiredMissingCountDelta = delta(
    args.current.requiredFieldPresence?.missingCount,
    previous?.requiredFieldPresence?.missingCount,
  );
  const policyDriftCountDelta = delta(
    args.current.policyDriftWarnings?.length,
    previous?.policyDriftWarnings?.length,
  );

  if (requiredMissingCountDelta > 0) {
    surfacedWarnings.add(`required-field missing count increased by ${requiredMissingCountDelta}`);
  }
  if (policyDriftCountDelta > 0) {
    surfacedWarnings.add(`policy drift warnings increased by ${policyDriftCountDelta}`);
  }

  return {
    generatedAt: args.generatedAt,
    currentSummaryPath: args.currentSummaryPath,
    previousSummaryPath: args.previousSummaryPath,
    compared: Boolean(previous),
    familyCoverageDelta,
    overallQualityBandsDelta,
    blockedManualReviewExceptionsDelta: {
      countDelta: blockedCountDelta,
    },
    requiredFieldPresenceDelta: {
      missingCountDelta: requiredMissingCountDelta,
      allRequiredPresentChanged:
        Boolean(args.current.requiredFieldPresence?.allRequiredPresent)
        !== Boolean(previous?.requiredFieldPresence?.allRequiredPresent),
    },
    policyDriftWarningsDelta: {
      countDelta: policyDriftCountDelta,
    },
    coverageFloorRegressions,
    surfacedWarnings: [...surfacedWarnings].sort(),
  };
}

export function assertManualQaGuardTrendDiffSchema(diff: ManualQaGuardTrendDiff): void {
  if (!diff || typeof diff !== 'object') {
    throw new Error('manual-qa guard trend diff: missing diff object');
  }

  if (typeof diff.generatedAt !== 'string' || diff.generatedAt.trim().length === 0) {
    throw new Error("manual-qa guard trend diff: missing required field 'generatedAt'");
  }
  if (typeof diff.currentSummaryPath !== 'string' || diff.currentSummaryPath.trim().length === 0) {
    throw new Error("manual-qa guard trend diff: missing required field 'currentSummaryPath'");
  }
  if (!(typeof diff.previousSummaryPath === 'string' || diff.previousSummaryPath === null)) {
    throw new Error("manual-qa guard trend diff: invalid 'previousSummaryPath'");
  }
  if (typeof diff.compared !== 'boolean') {
    throw new Error("manual-qa guard trend diff: invalid 'compared'");
  }

  for (const family of Object.keys(embroideryFamilyCoverageFloors) as EmbroideryFixtureFamily[]) {
    const coverageDelta = diff.familyCoverageDelta?.[family];
    if (!coverageDelta) {
      throw new Error(`manual-qa guard trend diff: missing familyCoverageDelta for '${family}'`);
    }
    if (!Number.isFinite(coverageDelta.countDelta)) {
      throw new Error(`manual-qa guard trend diff: invalid countDelta for '${family}'`);
    }
    if (!Number.isFinite(coverageDelta.coverageFloorDelta)) {
      throw new Error(`manual-qa guard trend diff: invalid coverageFloorDelta for '${family}'`);
    }
    if (typeof coverageDelta.meetsCoverageFloorChanged !== 'boolean') {
      throw new Error(`manual-qa guard trend diff: invalid meetsCoverageFloorChanged for '${family}'`);
    }
    if (typeof coverageDelta.currentMeetsCoverageFloor !== 'boolean') {
      throw new Error(`manual-qa guard trend diff: invalid currentMeetsCoverageFloor for '${family}'`);
    }
    if (typeof coverageDelta.previousMeetsCoverageFloor !== 'boolean') {
      throw new Error(`manual-qa guard trend diff: invalid previousMeetsCoverageFloor for '${family}'`);
    }
  }

  for (const band of QUALITY_BANDS) {
    if (!Number.isFinite(diff.overallQualityBandsDelta?.[band])) {
      throw new Error(`manual-qa guard trend diff: missing overallQualityBandsDelta '${band}'`);
    }
  }

  if (!Number.isFinite(diff.blockedManualReviewExceptionsDelta?.countDelta)) {
    throw new Error("manual-qa guard trend diff: invalid blockedManualReviewExceptionsDelta.countDelta");
  }
  if (!Number.isFinite(diff.requiredFieldPresenceDelta?.missingCountDelta)) {
    throw new Error("manual-qa guard trend diff: invalid requiredFieldPresenceDelta.missingCountDelta");
  }
  if (typeof diff.requiredFieldPresenceDelta?.allRequiredPresentChanged !== 'boolean') {
    throw new Error("manual-qa guard trend diff: invalid requiredFieldPresenceDelta.allRequiredPresentChanged");
  }
  if (!Number.isFinite(diff.policyDriftWarningsDelta?.countDelta)) {
    throw new Error("manual-qa guard trend diff: invalid policyDriftWarningsDelta.countDelta");
  }

  if (!Array.isArray(diff.coverageFloorRegressions)) {
    throw new Error("manual-qa guard trend diff: invalid 'coverageFloorRegressions'");
  }
  if (!Array.isArray(diff.surfacedWarnings)) {
    throw new Error("manual-qa guard trend diff: invalid 'surfacedWarnings'");
  }
}