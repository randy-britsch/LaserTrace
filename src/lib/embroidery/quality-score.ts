import type { EmbroideryPipelineRecommendation } from './types';

export type EmbroideryQualityBand = 'blocked' | 'poor' | 'mixed' | 'promising';

export type EmbroideryQualityFamily =
  | 'logo-flat'
  | 'line-art'
  | 'patch-illustration'
  | 'photo-like-manual-review';

export interface EmbroideryQualityScore {
  overallQuality: EmbroideryQualityBand;
  coverageScore: number;
  safetyScore: number;
  confidenceScore: number;
  reviewBurdenScore: number;
  debugCompletenessScore: number;
  reasons: string[];
}

interface ObjectCountsByRole {
  fill: number;
  satin: number;
  running: number;
  ignored: number;
  review: number;
  total: number;
}

interface ExportDebugInput {
  succeeded?: boolean;
  warningCount?: number;
  errorMessage?: string;
}

interface LogoPrepInput {
  promotedFillCount?: number;
  promotedSatinCount?: number;
  recoveredFillCount?: number;
  recoveredSatinCount?: number;
  keptReviewCount?: number;
  keptBackgroundLikeCount?: number;
  overBudgetReviewCount?: number;
  remainingReviewObjects?: Array<{ reason?: string }>;
}

interface PatchPrepInput {
  objectCount: number;
  reviewCount: number;
  reviewRatio: number;
  openPathCount: number;
  closedPathCount: number;
  tinyIgnoredCount: number;
  reviewDetailCount: number;
  likelyCauses: string[];
}

interface PatchPipelineDebugInput {
  objectSummary?: {
    fill?: number;
    satin?: number;
    running?: number;
    review?: number;
  };
  stitchPlanSummary?: {
    fillOps?: number;
    satinOps?: number;
    runningOps?: number;
    skippedReview?: number;
    warningCount?: number;
  };
  coordinateSafety?: {
    estimatedFillStitchesTotal?: number;
    maxCoordinateCommands?: number;
    capped?: boolean;
    warnings?: string[];
  };
  coordinateSummary?: {
    stitchCount?: number;
    commandCount?: number;
    fillCommandCount?: number;
    warningCount?: number;
  };
  exportDebug?: ExportDebugInput;
}

export interface EmbroideryQualityInput {
  family: EmbroideryQualityFamily;
  detectedPipeline?: EmbroideryPipelineRecommendation | string;
  objectCountsByRole?: ObjectCountsByRole;
  stitchCount?: {
    coordinate?: number;
    modern?: number;
    legacy?: number;
  };
  commandCount?: {
    coordinate?: number;
    modern?: number;
    maxAllowed?: number;
  };
  coordinateWarnings?: string[];
  modernSuccess?: boolean;
  modernErrors?: string[];
  modernWarnings?: string[];
  exportDebug?: ExportDebugInput;
  logoPrep?: LogoPrepInput;
  patchPrep?: PatchPrepInput;
  patchPipelineDebug?: PatchPipelineDebugInput;
  reasonsContext?: {
    modernEligible?: boolean;
  };
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function roundScore(value: number): number {
  return Math.round(clamp(value) * 1000) / 1000;
}

function hasLimitWarning(warnings: string[]): boolean {
  return warnings.some((warning) => /budget|limit|cap/i.test(warning));
}

function expectedPipelineMatchesFamily(
  family: EmbroideryQualityFamily,
  detectedPipeline?: string,
): boolean {
  if (!detectedPipeline) return false;
  if (family === 'logo-flat') return detectedPipeline === 'logo-fill';
  if (family === 'line-art') return detectedPipeline === 'line-running';
  if (family === 'photo-like-manual-review') return detectedPipeline === 'manual-review';
  return detectedPipeline === 'patch-simplified' || detectedPipeline === 'manual-review';
}

export function scoreEmbroideryQuality(input: EmbroideryQualityInput): EmbroideryQualityScore {
  const reasons: string[] = [];
  const objectCounts = input.objectCountsByRole;
  const reviewCount = objectCounts?.review ?? 0;
  const totalObjects = objectCounts?.total ?? 0;
  const reviewRatio = totalObjects > 0 ? reviewCount / totalObjects : 1;
  const modernStitchCount = input.stitchCount?.modern ?? 0;
  const coordinateStitchCount = input.stitchCount?.coordinate ?? 0;
  const modernCommandCount = input.commandCount?.modern ?? 0;
  const maxAllowedCommands = input.commandCount?.maxAllowed;
  const fillCommandCount = input.patchPipelineDebug?.coordinateSummary?.fillCommandCount ?? 0;
  const coordinateWarnings = input.coordinateWarnings ?? [];
  const modernWarnings = input.modernWarnings ?? [];
  const modernErrors = input.modernErrors ?? [];
  const exportDebug = input.exportDebug ?? input.patchPipelineDebug?.exportDebug;
  const patchSafety = input.patchPipelineDebug?.coordinateSafety;
  const intentionalManualReviewBlock =
    input.family === 'photo-like-manual-review'
    && input.detectedPipeline === 'manual-review';
  const modernAttempted =
    Boolean(input.modernSuccess)
    || modernStitchCount > 0
    || modernCommandCount > 0
    || modernWarnings.length > 0
    || modernErrors.length > 0
    || Boolean(exportDebug)
    || fillCommandCount > 0;
  const meaningfulModernCommands = fillCommandCount > 0 || modernStitchCount >= 100 || modernCommandCount >= 100;

  let coverageScore = 0;
  if (intentionalManualReviewBlock) {
    coverageScore = 0.1;
    reasons.push('photo-like/manual-review input was not promoted to modern export');
  } else if (meaningfulModernCommands) {
    coverageScore = 1;
    reasons.push('modern coordinate output was produced');
  } else if (modernStitchCount > 0 || (input.modernSuccess && coordinateStitchCount > 0)) {
    coverageScore = 0.5;
    reasons.push('modern path produced limited coordinate evidence');
  } else {
    reasons.push('modern pipeline did not produce meaningful commands');
  }
  if (fillCommandCount > 0) {
    reasons.push(`patch preview produced ${fillCommandCount} fill commands`);
  }

  let safetyScore = 1;
  if (intentionalManualReviewBlock) {
    reasons.push('no unsafe coordinate/export behavior was attempted');
  } else {
    const capped = patchSafety?.capped === true;
    const limitWarning = hasLimitWarning([...(patchSafety?.warnings ?? []), ...coordinateWarnings]);
    const commandLimitExceeded = typeof maxAllowedCommands === 'number'
      && typeof input.commandCount?.coordinate === 'number'
      && input.commandCount.coordinate > maxAllowedCommands;
    if (commandLimitExceeded || capped || limitWarning) {
      safetyScore -= 0.45;
      reasons.push('modern path hit or approached a safety cap');
    } else if (typeof maxAllowedCommands === 'number' && maxAllowedCommands > 0 && (input.commandCount?.coordinate ?? 0) > maxAllowedCommands * 0.9) {
      safetyScore -= 0.1;
      reasons.push('modern path stayed safe but ran close to the command cap');
    } else {
      reasons.push('modern path stayed within command safety limits');
    }

    if (exportDebug?.succeeded === true) {
      reasons.push('export-debug succeeded');
    } else if (exportDebug && exportDebug.succeeded === false) {
      safetyScore -= 0.45;
      reasons.push(`export-debug failed${exportDebug.errorMessage ? `: ${exportDebug.errorMessage}` : ''}`);
    }

    if (modernErrors.length > 0 || input.modernSuccess === false) {
      safetyScore -= 0.25;
      reasons.push('modern pipeline reported execution errors');
    }
  }
  safetyScore = roundScore(safetyScore);

  let confidenceScore = 0.35;
  if (expectedPipelineMatchesFamily(input.family, input.detectedPipeline)) {
    confidenceScore = 0.8;
    if (input.family === 'photo-like-manual-review') {
      reasons.push('detected pipeline matched photo-like/manual-review expectations');
    } else if (input.family === 'patch-illustration') {
      reasons.push('detected pipeline matched patch-family expectations');
    } else {
      reasons.push(`detected pipeline matched ${input.family} expectations`);
    }
  } else {
    reasons.push('detected pipeline did not fully match family expectations');
  }
  if (input.patchPrep) confidenceScore += 0.1;
  if (input.logoPrep) confidenceScore += 0.05;
  if (input.patchPipelineDebug?.coordinateSummary?.fillCommandCount && input.family === 'patch-illustration') confidenceScore += 0.05;
  confidenceScore = roundScore(confidenceScore);

  const reviewBurdenScore = roundScore(totalObjects > 0 ? 1 - reviewRatio : 0);
  if (totalObjects > 0) {
    reasons.push(`${reviewCount} objects remain in review`);
  }

  let debugCompletenessScore = 0;
  if (objectCounts && totalObjects >= 0) debugCompletenessScore += 0.25;
  if (typeof modernStitchCount === 'number' || typeof coordinateStitchCount === 'number') debugCompletenessScore += 0.15;
  if (input.logoPrep) {
    debugCompletenessScore += 0.35;
    reasons.push('logoPrep diagnostics were available');
  }
  if (input.patchPrep) {
    debugCompletenessScore += 0.2;
    reasons.push('patchPrep diagnostics were available');
  }
  if (
    input.patchPipelineDebug?.objectSummary
    && input.patchPipelineDebug?.stitchPlanSummary
    && input.patchPipelineDebug?.coordinateSummary
  ) {
    debugCompletenessScore += 0.35;
    reasons.push('patchPipelineDebug included object, stitch-plan, and coordinate summaries');
  }
  if (!input.logoPrep && !input.patchPrep && totalObjects > 0) {
    reasons.push('object and coordinate summaries were available');
  }
  debugCompletenessScore = roundScore(debugCompletenessScore);

  let overallQuality: EmbroideryQualityBand;
  if (intentionalManualReviewBlock) {
    overallQuality = 'blocked';
  } else if ((!modernAttempted && coverageScore < 0.25) || (coverageScore < 0.25 && safetyScore >= 0.75 && !meaningfulModernCommands)) {
    overallQuality = 'blocked';
  } else if (safetyScore < 0.45 || (modernAttempted && coverageScore < 0.25) || exportDebug?.succeeded === false) {
    overallQuality = 'poor';
  } else {
    const combinedScore = roundScore(
      coverageScore * 0.25
      + safetyScore * 0.25
      + confidenceScore * 0.15
      + reviewBurdenScore * 0.2
      + debugCompletenessScore * 0.15,
    );
    if (combinedScore >= 0.78 && coverageScore >= 0.75 && safetyScore >= 0.75 && reviewBurdenScore >= 0.45) {
      overallQuality = 'promising';
    } else if (combinedScore >= 0.45) {
      overallQuality = 'mixed';
    } else {
      overallQuality = 'poor';
    }
  }

  return {
    overallQuality,
    coverageScore,
    safetyScore,
    confidenceScore,
    reviewBurdenScore,
    debugCompletenessScore,
    reasons: [...new Set(reasons)],
  };
}
