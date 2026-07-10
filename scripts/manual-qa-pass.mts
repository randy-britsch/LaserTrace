import fs from 'node:fs/promises';
import path from 'node:path';
import {
  type EmbroideryFixtureFamily,
} from '../src/__tests__/fixtures/embroidery-family-fixtures';
import {
  resolveEmbroideryFixtureCorpus,
} from '../src/__tests__/fixtures/embroidery-fixture-corpus';
import {
  scoreEmbroideryQuality,
  type EmbroideryQualityScore,
} from '../src/lib/embroidery/quality-score';
import { assertManualQaQualitySchema } from '../src/lib/embroidery/manual-qa-quality-schema';
import {
  assertManualQaArtifactSchema,
  type ManualQaArtifact,
} from '../src/lib/embroidery/manual-qa-artifact-schema';
import {
  assertManualQaGuardSummarySchema,
  buildManualQaGuardSummary,
} from '../src/lib/embroidery/manual-qa-guard-summary';
import {
  assertManualQaGuardTrendDiffSchema,
  buildManualQaGuardTrendDiff,
} from '../src/lib/embroidery/manual-qa-guard-trend';
import {
  formatManualQaGuardTrendReport,
} from '../src/lib/embroidery/manual-qa-guard-trend-report';
import {
  formatManualQaGuardTrendDigest,
} from '../src/lib/embroidery/manual-qa-guard-trend-digest';
import {
  formatManualQaFamilyReadinessSnapshot,
} from '../src/lib/embroidery/manual-qa-family-readiness-snapshot';
import {
  formatManualQaFamilyReadinessDelta,
} from '../src/lib/embroidery/manual-qa-family-readiness-delta';
import {
  formatManualQaFamilyReadinessScorecard,
} from '../src/lib/embroidery/manual-qa-family-readiness-scorecard';
import {
  formatManualQaFamilyReadinessDecisionMatrix,
} from '../src/lib/embroidery/manual-qa-family-readiness-decision-matrix';
import {
  formatManualQaFamilyBetaWorkflow,
} from '../src/lib/embroidery/manual-qa-family-beta-workflow';

type ImageFamily = 'logo' | 'line-art' | 'patch-illustration';

interface QaImageCase {
  label: string;
  family: ImageFamily;
  fixtureFamily: EmbroideryFixtureFamily;
  filePath: string;
}

interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T;
}

interface AnalyzeResponse {
  success: boolean;
  analysis?: {
    detectedType: string;
    recommendedPipeline: 'logo-fill' | 'line-running' | 'patch-simplified' | 'manual-review';
    stitchability: {
      score: number;
      warnings: string[];
    };
  };
  error?: string;
}

interface ColorTraceResponse {
  success: boolean;
  svg?: string;
  detectedColors?: string[];
  traceMode?: string;
  recommendedStitchType?: string;
  error?: string;
}

interface PrepareResponse {
  success: boolean;
  objects?: unknown[];
  summary?: {
    fillCount: number;
    satinCount: number;
    runningCount: number;
    ignoredCount: number;
    reviewCount: number;
    objectCount: number;
    warnings: string[];
  };
  logoPrep?: {
    promotedFillCount: number;
    promotedSatinCount: number;
    recoveredFillCount: number;
    recoveredSatinCount: number;
    keptReviewCount: number;
    keptBackgroundLikeCount: number;
    overBudgetReviewCount: number;
    remainingReviewObjects: Array<{
      id: string;
      areaMm2?: number;
      areaRatio?: number;
      minWidthMm?: number;
      maxWidthMm?: number;
      reason: string;
    }>;
  };
  patchPrep?: {
    estimatedColorCount: number;
    dominantColorCount: number;
    hasGradients: boolean;
    connectedComponentCount?: number;
    objectCount: number;
    reviewCount: number;
    reviewRatio: number;
    openPathCount: number;
    closedPathCount: number;
    tinyIgnoredCount: number;
    reviewDetailCount: number;
    simplification?: {
      inputObjectCount: number;
      outputObjectCount: number;
      estimatedOriginalColorCount?: number;
      simplifiedColorCount: number;
      removedTinyRegionCount: number;
      mergedRegionCount: number;
      candidateFillCount: number;
      reviewCount: number;
    };
    regularization?: {
      closedRegionCount: number;
      candidateFillCount: number;
      keptReviewCount: number;
      skippedStrokeLikeCount: number;
      skippedTooLargeCount: number;
      skippedTooSmallCount: number;
      skippedAmbiguousCount: number;
    };
    likelyCauses: Array<
      | 'too-many-colors'
      | 'gradient-or-high-color-complexity'
      | 'fragmented-regions'
      | 'open-or-ambiguous-paths'
      | 'tiny-highlights'
      | 'no-closed-regions'
      | 'closed-nearly-complete-contours'
      | 'still-open-ambiguous-contours'
      | 'closed-contours-too-small'
    >;
  };
  error?: string;
}

interface DigitizeResponse {
  success: boolean;
  plan?: {
    summary: {
      operationCount: number;
      fillCount: number;
      satinCount: number;
      runningCount: number;
      colorChangeCount: number;
      trimCount: number;
      estimatedStitchCount: number;
    };
    operations: unknown[];
  };
  error?: string;
}

interface CoordinatesResponse {
  success: boolean;
  coordinatePlan?: {
    summary: {
      commandCount: number;
      stitchCount: number;
      jumpCount: number;
      trimCount: number;
      colorChangeCount: number;
      stopCount: number;
      threadChanges?: number;
    };
    warnings: string[];
  };
  previewSvg?: string;
  error?: string;
}

interface CompareResponse {
  success: boolean;
  format?: string;
  legacy?: {
    success: boolean;
    metrics: {
      stitchCount?: number;
      trimCount?: number;
      colorChangeCount?: number;
      fileSizeBytes?: number;
      warningCount: number;
    };
    warnings: string[];
    errors: string[];
  };
  modern?: {
    success: boolean;
    metrics: {
      stitchCount?: number;
      trimCount?: number;
      colorChangeCount?: number;
      fileSizeBytes?: number;
      warningCount: number;
    };
    warnings: string[];
    errors: string[];
    pipelineDebug?: {
      patchPipelineDebug?: {
        patchPrep: PrepareResponse['patchPrep'];
        objectSummary: {
          fill: number;
          satin: number;
          running: number;
          review: number;
        };
        stitchPlanSummary: {
          fillOps: number;
          satinOps: number;
          runningOps: number;
          skippedReview: number;
          warningCount: number;
        };
        coordinateSafety: {
          estimatedFillStitchesTotal: number;
          maxCoordinateCommands: number;
          capped: boolean;
          warnings: string[];
        };
        coordinateSummary: {
          stitchCount: number;
          commandCount: number;
          fillCommandCount: number;
          warningCount: number;
        };
        exportDebug: {
          succeeded: boolean;
          fileBytes?: number;
          warningCount: number;
          errorMessage?: string;
        };
      };
    };
  };
  comparison?: {
    stitchCountDelta?: number;
    trimCountDelta?: number;
    colorChangeDelta?: number;
    fileSizeDeltaBytes?: number;
    modernWarningsOnly: string[];
    legacyWarningsOnly: string[];
  };
  error?: string;
}

interface ExportResponse {
  success: boolean;
  filename?: string;
  fileBase64?: string;
  warnings?: string[];
  error?: string;
}

interface QaResult {
  image: string;
  family: ImageFamily;
  fixtureFamily: EmbroideryFixtureFamily;
  detectedPipeline: string;
  modernEligible: boolean;
  objectCountsByRole: {
    fill: number;
    satin: number;
    running: number;
    ignored: number;
    review: number;
    total: number;
  };
  warnings: {
    analysis: string[];
    prepare: string[];
    coordinate: string[];
    legacy: string[];
    modern: string[];
    export: string[];
  };
  logoPrep?: {
    promotedFillCount: number;
    promotedSatinCount: number;
    recoveredFillCount: number;
    recoveredSatinCount: number;
    keptReviewCount: number;
    keptBackgroundLikeCount: number;
    overBudgetReviewCount: number;
    remainingReviewObjects: Array<{
      id: string;
      areaMm2?: number;
      areaRatio?: number;
      minWidthMm?: number;
      maxWidthMm?: number;
      reason: string;
    }>;
  };
  patchPrep?: {
    estimatedColorCount: number;
    dominantColorCount: number;
    hasGradients: boolean;
    connectedComponentCount?: number;
    objectCount: number;
    reviewCount: number;
    reviewRatio: number;
    openPathCount: number;
    closedPathCount: number;
    tinyIgnoredCount: number;
    reviewDetailCount: number;
    simplification?: {
      inputObjectCount: number;
      outputObjectCount: number;
      estimatedOriginalColorCount?: number;
      simplifiedColorCount: number;
      removedTinyRegionCount: number;
      mergedRegionCount: number;
      candidateFillCount: number;
      reviewCount: number;
    };
    regularization?: {
      closedRegionCount: number;
      candidateFillCount: number;
      keptReviewCount: number;
      skippedStrokeLikeCount: number;
      skippedTooLargeCount: number;
      skippedTooSmallCount: number;
      skippedAmbiguousCount: number;
    };
    likelyCauses: Array<
      | 'too-many-colors'
      | 'gradient-or-high-color-complexity'
      | 'fragmented-regions'
      | 'open-or-ambiguous-paths'
      | 'tiny-highlights'
      | 'no-closed-regions'
      | 'closed-nearly-complete-contours'
      | 'still-open-ambiguous-contours'
      | 'closed-contours-too-small'
    >;
  };
  patchPipelineDebug?: {
    objectSummary: {
      fill: number;
      satin: number;
      running: number;
      review: number;
    };
    stitchPlanSummary: {
      fillOps: number;
      satinOps: number;
      runningOps: number;
      skippedReview: number;
      warningCount: number;
    };
    coordinateSafety: {
      estimatedFillStitchesTotal: number;
      maxCoordinateCommands: number;
      capped: boolean;
      warnings: string[];
    };
    coordinateSummary: {
      stitchCount: number;
      commandCount: number;
      fillCommandCount: number;
      warningCount: number;
    };
    exportDebug: {
      succeeded: boolean;
      fileBytes?: number;
      warningCount: number;
      errorMessage?: string;
    };
  };
  stitchCount: {
    coordinate: number;
    legacy?: number;
    modern?: number;
    delta?: number;
  };
  trimCount: {
    coordinate: number;
    legacy?: number;
    modern?: number;
    delta?: number;
  };
  colorChanges: {
    coordinate: number;
    legacy?: number;
    modern?: number;
    delta?: number;
  };
  fileSize: {
    legacyBytes?: number;
    modernBytes?: number;
    deltaBytes?: number;
    modernExportBytes?: number;
  };
  previewQuality: 'good' | 'mixed' | 'poor';
  exportTrustworthy: 'yes' | 'mixed' | 'no';
  quality: EmbroideryQualityScore;
  majorIssue: string;
  nextInvestment: string;
}

const BASE_URL = process.env.LASERTRACE_BASE_URL ?? 'http://localhost:3000';
const TARGET_FORMAT = 'dst';

function toQaImageFamily(family: EmbroideryFixtureFamily): ImageFamily {
  if (family === 'logo-flat') return 'logo';
  if (family === 'line-art') return 'line-art';
  // Keep photo-like fixtures on the patch preview lane for QA parity.
  return 'patch-illustration';
}

const fixtureCorpus = resolveEmbroideryFixtureCorpus();
const cases: QaImageCase[] = fixtureCorpus.fixtures.map((fixture) => ({
  label: fixture.label,
  family: toQaImageFamily(fixture.family),
  fixtureFamily: fixture.family,
  filePath: path.join(fixtureCorpus.dir, fixture.fixture),
}));

function inferMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
}

async function fileToDataUrl(filePath: string): Promise<string> {
  const bytes = await fs.readFile(filePath);
  const mimeType = inferMimeType(filePath);
  return `data:${mimeType};base64,${bytes.toString('base64')}`;
}

async function postJson<T>(route: string, body: unknown): Promise<ApiResult<T>> {
  const response = await fetch(`${BASE_URL}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json() as T;
  return {
    ok: response.ok,
    status: response.status,
    data,
  };
}

function summarizePreviewQuality(args: {
  reviewCount: number;
  totalObjects: number;
  modernWarnings: number;
  modernSuccess: boolean;
}): 'good' | 'mixed' | 'poor' {
  const reviewRatio = args.totalObjects > 0 ? args.reviewCount / args.totalObjects : 1;
  if (args.modernSuccess && reviewRatio <= 0.1 && args.modernWarnings <= 2) return 'good';
  if (reviewRatio >= 0.35 || !args.modernSuccess) return 'poor';
  return 'mixed';
}

function summarizeTrust(args: {
  eligible: boolean;
  modernSuccess: boolean;
  reviewCount: number;
  totalObjects: number;
  modernWarnings: number;
}): 'yes' | 'mixed' | 'no' {
  const reviewRatio = args.totalObjects > 0 ? args.reviewCount / args.totalObjects : 1;
  if (!args.eligible || !args.modernSuccess) return 'no';
  if (reviewRatio <= 0.1 && args.modernWarnings <= 1) return 'yes';
  return 'mixed';
}

function decisionFromResult(result: {
  family: ImageFamily;
  pipeline: string;
  eligible: boolean;
  reviewCount: number;
  totalObjects: number;
  modernWarnings: number;
  modernSuccess: boolean;
}): { majorIssue: string; nextInvestment: string } {
  if (result.family === 'logo') {
    if (result.eligible && result.modernSuccess && result.reviewCount <= 1 && result.modernWarnings <= 1) {
      return {
        majorIssue: 'No blocking quality signal found in thin pass',
        nextInvestment: '11D modern export UX refinements',
      };
    }
    if (!result.modernSuccess) {
      return {
        majorIssue: 'Modern pipeline comparison/export not stable enough',
        nextInvestment: '11A logo-fill beta polish',
      };
    }
    return {
      majorIssue: 'Logo output still carries warning/review risk',
      nextInvestment: '11A logo-fill beta polish',
    };
  }

  if (result.family === 'line-art') {
    const ratio = result.totalObjects > 0 ? result.reviewCount / result.totalObjects : 1;
    if (ratio >= 0.3) {
      return {
        majorIssue: 'Too many paths remain in review',
        nextInvestment: '11B running-stitch quality for line art',
      };
    }
    return {
      majorIssue: 'Running stitch quality is mixed',
      nextInvestment: '11B running-stitch quality for line art',
    };
  }

  const ratio = result.totalObjects > 0 ? result.reviewCount / result.totalObjects : 1;
  if (ratio >= 0.2 || result.modernWarnings >= 3) {
    return {
      majorIssue: 'Small fragments/noise likely under-cleaned',
      nextInvestment: '11C color segmentation cleanup for patch/illustration',
    };
  }
  return {
    majorIssue: 'Patch simplification generally acceptable but not clean yet',
    nextInvestment: '11C color segmentation cleanup for patch/illustration',
  };
}

async function runCase(input: QaImageCase): Promise<QaResult> {
  const imageData = await fileToDataUrl(input.filePath);

  const analyze = await postJson<AnalyzeResponse>('/api/embroidery/analyze', { imageData });
  if (!analyze.ok || !analyze.data.success || !analyze.data.analysis) {
    throw new Error(`${input.label}: analyze failed (${analyze.status}) ${analyze.data.error ?? 'unknown error'}`);
  }

  const colorTrace = await postJson<ColorTraceResponse>('/api/color-trace', {
    imageData,
    hoopWidth: 100,
    hoopHeight: 100,
    artworkStyle: 'auto',
    perceptionCategoryHint: 'auto',
  });
  if (!colorTrace.ok || !colorTrace.data.success || !colorTrace.data.svg) {
    throw new Error(`${input.label}: color-trace failed (${colorTrace.status}) ${colorTrace.data.error ?? 'unknown error'}`);
  }

  const prepare = await postJson<PrepareResponse>('/api/embroidery/prepare', {
    imageData,
    svgContent: colorTrace.data.svg,
    hoopWidthMm: 100,
    hoopHeightMm: 100,
    includePreviewSvg: false,
    patchSimplification: input.family === 'patch-illustration'
      ? {
        enabled: true,
        maxColors: 6,
        minRegionAreaMm2: 1.8,
        mergeTinyRegions: true,
        smoothRegions: true,
      }
      : undefined,
    patchRegularization: input.family === 'patch-illustration'
      ? {
        enabled: true,
        maxEndpointGapMm: 2,
        minClosedAreaMm2: 4,
        maxClosureAreaRatio: 0.7,
        maxClosedRegionCount: 50,
      }
      : undefined,
  });
  if (!prepare.ok || !prepare.data.success || !prepare.data.objects || !prepare.data.summary) {
    throw new Error(`${input.label}: prepare failed (${prepare.status}) ${prepare.data.error ?? 'unknown error'}`);
  }

  const digitize = await postJson<DigitizeResponse>('/api/embroidery/digitize', {
    objects: prepare.data.objects,
    options: {
      widthMm: 100,
      heightMm: 100,
      trimDistanceMm: 8,
      groupByColor: true,
    },
  });
  if (!digitize.ok || !digitize.data.success || !digitize.data.plan) {
    throw new Error(`${input.label}: digitize failed (${digitize.status}) ${digitize.data.error ?? 'unknown error'}`);
  }

  const coordinates = await postJson<CoordinatesResponse>('/api/embroidery/coordinates', {
    plan: digitize.data.plan,
    options: {
      defaultRunningStitchLengthMm: 2.5,
      defaultFillSpacingMm: 0.4,
      defaultSatinSpacingMm: 0.35,
      pathAwareFill: true,
      defaultFillAngleDeg: 45,
    },
  });
  if (!coordinates.ok || !coordinates.data.success || !coordinates.data.coordinatePlan) {
    throw new Error(`${input.label}: coordinates failed (${coordinates.status}) ${coordinates.data.error ?? 'unknown error'}`);
  }

  const recommendedPipeline = analyze.data.analysis.recommendedPipeline;
  const patchPreviewOptIn = input.family === 'patch-illustration';
  const compare = await postJson<CompareResponse>('/api/embroidery/compare', {
    svg: colorTrace.data.svg,
    format: TARGET_FORMAT,
    options: {
      widthMm: 100,
      heightMm: 100,
      includePreviewSvg: true,
      classificationMode: recommendedPipeline === 'logo-fill' ? 'logo-fill' : undefined,
      pathAwareFill: true,
      defaultFillAngleDeg: 45,
      enablePatchModernPreview: patchPreviewOptIn,
      patchPrep: patchPreviewOptIn ? prepare.data.patchPrep : undefined,
      preparedFillCount: patchPreviewOptIn ? prepare.data.summary.fillCount : undefined,
      preparedObjects: patchPreviewOptIn ? prepare.data.objects : undefined,
      patchCoordinateSafety: patchPreviewOptIn
        ? {
          pathAwareFill: true,
          fillAngleDeg: 45,
          maxEstimatedFillStitchesPerObject: 15000,
          maxEstimatedFillStitchesTotal: 50000,
          maxCoordinateCommands: 75000,
          minFillSpacingMm: 0.7,
        }
        : undefined,
    },
  });
  if (!compare.ok || !compare.data.success || !compare.data.legacy || !compare.data.modern || !compare.data.comparison) {
    throw new Error(`${input.label}: compare failed (${compare.status}) ${compare.data.error ?? 'unknown error'}`);
  }
  const modernEligible =
    (recommendedPipeline === 'logo-fill'
    && compare.data.modern.success
    && compare.data.legacy.success
    && coordinates.data.coordinatePlan.summary.stitchCount > 0)
    || (patchPreviewOptIn
      && compare.data.modern.success
      && compare.data.legacy.success
      && (prepare.data.patchPrep?.regularization?.candidateFillCount ?? 0) > 0
      && prepare.data.summary.fillCount > 0);

  let exportWarnings: string[] = [];
  let modernExportBytes: number | undefined;

  if (modernEligible) {
    const exported = await postJson<ExportResponse>('/api/embroidery/export-debug', {
      coordinatePlan: coordinates.data.coordinatePlan,
      format: TARGET_FORMAT,
    });
    if (exported.ok && exported.data.success && exported.data.fileBase64) {
      modernExportBytes = Buffer.from(exported.data.fileBase64, 'base64').length;
      exportWarnings = Array.isArray(exported.data.warnings) ? exported.data.warnings : [];
    } else if (exported.data.error) {
      exportWarnings = [exported.data.error];
    }
  }

  const modernWarningCount = compare.data.modern.warnings.length + exportWarnings.length;
  const previewQuality = summarizePreviewQuality({
    reviewCount: prepare.data.summary.reviewCount,
    totalObjects: prepare.data.summary.objectCount,
    modernWarnings: modernWarningCount,
    modernSuccess: compare.data.modern.success,
  });
  const exportTrustworthy = summarizeTrust({
    eligible: modernEligible,
    modernSuccess: compare.data.modern.success,
    reviewCount: prepare.data.summary.reviewCount,
    totalObjects: prepare.data.summary.objectCount,
    modernWarnings: modernWarningCount,
  });

  const decision = decisionFromResult({
    family: input.family,
    pipeline: recommendedPipeline,
    eligible: modernEligible,
    reviewCount: prepare.data.summary.reviewCount,
    totalObjects: prepare.data.summary.objectCount,
    modernWarnings: modernWarningCount,
    modernSuccess: compare.data.modern.success,
  });

  const quality = scoreEmbroideryQuality({
    family: input.fixtureFamily,
    detectedPipeline: recommendedPipeline,
    objectCountsByRole: {
      fill: prepare.data.summary.fillCount,
      satin: prepare.data.summary.satinCount,
      running: prepare.data.summary.runningCount,
      ignored: prepare.data.summary.ignoredCount,
      review: prepare.data.summary.reviewCount,
      total: prepare.data.summary.objectCount,
    },
    stitchCount: {
      coordinate: coordinates.data.coordinatePlan.summary.stitchCount,
      legacy: compare.data.legacy.metrics.stitchCount,
      modern: compare.data.modern.metrics.stitchCount,
    },
    commandCount: {
      coordinate: coordinates.data.coordinatePlan.summary.commandCount,
      modern: compare.data.modern.pipelineDebug?.patchPipelineDebug?.coordinateSummary.commandCount,
      maxAllowed: 75000,
    },
    coordinateWarnings: coordinates.data.coordinatePlan.warnings,
    modernSuccess: compare.data.modern.success,
    modernErrors: compare.data.modern.errors,
    modernWarnings: compare.data.modern.warnings,
    exportDebug: compare.data.modern.pipelineDebug?.patchPipelineDebug?.exportDebug,
    logoPrep: prepare.data.logoPrep,
    patchPrep: prepare.data.patchPrep,
    patchPipelineDebug: compare.data.modern.pipelineDebug?.patchPipelineDebug,
    reasonsContext: {
      modernEligible,
    },
  });

  return {
    image: input.label,
    family: input.family,
    fixtureFamily: input.fixtureFamily,
    detectedPipeline: recommendedPipeline,
    modernEligible,
    objectCountsByRole: {
      fill: prepare.data.summary.fillCount,
      satin: prepare.data.summary.satinCount,
      running: prepare.data.summary.runningCount,
      ignored: prepare.data.summary.ignoredCount,
      review: prepare.data.summary.reviewCount,
      total: prepare.data.summary.objectCount,
    },
    warnings: {
      analysis: analyze.data.analysis.stitchability.warnings,
      prepare: prepare.data.summary.warnings,
      coordinate: coordinates.data.coordinatePlan.warnings,
      legacy: compare.data.legacy.warnings,
      modern: compare.data.modern.warnings,
      export: exportWarnings,
    },
    logoPrep: input.family === 'logo' ? prepare.data.logoPrep : undefined,
    patchPrep: input.family === 'patch-illustration' ? prepare.data.patchPrep : undefined,
    patchPipelineDebug: input.family === 'patch-illustration'
      ? compare.data.modern.pipelineDebug?.patchPipelineDebug
      : undefined,
    stitchCount: {
      coordinate: coordinates.data.coordinatePlan.summary.stitchCount,
      legacy: compare.data.legacy.metrics.stitchCount,
      modern: compare.data.modern.metrics.stitchCount,
      delta: compare.data.comparison.stitchCountDelta,
    },
    trimCount: {
      coordinate: coordinates.data.coordinatePlan.summary.trimCount,
      legacy: compare.data.legacy.metrics.trimCount,
      modern: compare.data.modern.metrics.trimCount,
      delta: compare.data.comparison.trimCountDelta,
    },
    colorChanges: {
      coordinate: coordinates.data.coordinatePlan.summary.colorChangeCount,
      legacy: compare.data.legacy.metrics.colorChangeCount,
      modern: compare.data.modern.metrics.colorChangeCount,
      delta: compare.data.comparison.colorChangeDelta,
    },
    fileSize: {
      legacyBytes: compare.data.legacy.metrics.fileSizeBytes,
      modernBytes: compare.data.modern.metrics.fileSizeBytes,
      deltaBytes: compare.data.comparison.fileSizeDeltaBytes,
      modernExportBytes,
    },
    previewQuality,
    exportTrustworthy,
    quality,
    majorIssue: decision.majorIssue,
    nextInvestment: decision.nextInvestment,
  };
}

interface GuardSummaryFileEntry {
  fileName: string;
  dateToken: string;
  absolutePath: string;
}

function getSummaryDateToken(fileName: string): string | null {
  const match = /^qa-guard-summary-(\d{4}-\d{2}-\d{2})\.json$/u.exec(fileName);
  return match ? match[1] : null;
}

async function findPreviousGuardSummary(args: {
  outDir: string;
  artifactDate: string;
}): Promise<GuardSummaryFileEntry | null> {
  const entries = await fs.readdir(args.outDir, { withFileTypes: true });
  const summaries: GuardSummaryFileEntry[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const dateToken = getSummaryDateToken(entry.name);
    if (!dateToken) continue;
    if (dateToken >= args.artifactDate) continue;

    summaries.push({
      fileName: entry.name,
      dateToken,
      absolutePath: path.join(args.outDir, entry.name),
    });
  }

  if (summaries.length === 0) {
    return null;
  }

  summaries.sort((a, b) => b.dateToken.localeCompare(a.dateToken));
  return summaries[0];
}

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const results: QaResult[] = [];

  console.log(`Running QA pass against ${BASE_URL}`);
  if (cases.length === 0) {
    throw new Error(
      `No embroidery fixtures found. Looked in ${fixtureCorpus.dir}. Set LASER_TRACE_FIXTURES_DIR or place examples in ../examples/tmp or ../examples.`,
    );
  }
  console.log(`Fixture corpus: ${fixtureCorpus.dir} (${cases.length} cases)`);
  for (const input of cases) {
    console.log(`- ${input.label} (${input.filePath})`);
    // eslint-disable-next-line no-await-in-loop
    const result = await runCase(input);
    results.push(result);
  }

  // Enforce a stable QA score payload schema before writing artifacts.
  assertManualQaQualitySchema(results.map((result) => ({ image: result.image, quality: result.quality })));

  const artifact: ManualQaArtifact = {
    startedAt,
    finishedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    targetFormat: TARGET_FORMAT,
    note: 'previewQuality and exportTrustworthy are heuristic judgments derived from warnings, review ratio, and comparison success in this thin pass.',
    results,
  };

  // Enforce the top-level manual QA artifact contract before persistence.
  assertManualQaArtifactSchema(artifact);

  const outDir = path.resolve('test-results', 'manual-qa');
  await fs.mkdir(outDir, { recursive: true });
  const artifactDate = new Date().toISOString().slice(0, 10);
  const outPath = path.join(outDir, `qa-pass-${artifactDate}.json`);

  await fs.writeFile(
    outPath,
    JSON.stringify(artifact, null, 2),
    'utf8',
  );

  const guardSummary = buildManualQaGuardSummary({
    generatedAt: artifact.finishedAt,
    results: artifact.results,
  });
  assertManualQaGuardSummarySchema(guardSummary);

  const summaryPath = path.join(outDir, `qa-guard-summary-${artifactDate}.json`);
  await fs.writeFile(
    summaryPath,
    JSON.stringify(guardSummary, null, 2),
    'utf8',
  );

  const previousSummary = await findPreviousGuardSummary({ outDir, artifactDate });
  const previousSummaryData = previousSummary
    ? (JSON.parse(await fs.readFile(previousSummary.absolutePath, 'utf8')) as typeof guardSummary)
    : null;
  const trendDiff = buildManualQaGuardTrendDiff({
    generatedAt: artifact.finishedAt,
    currentSummaryPath: path.relative(process.cwd(), summaryPath).replace(/\\/gu, '/'),
    current: guardSummary,
    previousSummaryPath: previousSummary
      ? path.relative(process.cwd(), previousSummary.absolutePath).replace(/\\/gu, '/')
      : null,
    previous: previousSummaryData,
  });
  assertManualQaGuardTrendDiffSchema(trendDiff);

  const trendPath = path.join(outDir, `qa-guard-trend-${artifactDate}.json`);
  await fs.writeFile(
    trendPath,
    JSON.stringify(trendDiff, null, 2),
    'utf8',
  );

  // Keep a compact text checkpoint derived from the same trend diff object persisted to JSON.
  const trendReport = formatManualQaGuardTrendReport(trendDiff);
  const trendReportPath = path.join(outDir, `qa-guard-trend-report-${artifactDate}.txt`);
  await fs.writeFile(
    trendReportPath,
    trendReport,
    'utf8',
  );

  const trendDigest = formatManualQaGuardTrendDigest(trendDiff);
  const trendDigestPath = path.join(outDir, `qa-guard-trend-digest-${artifactDate}.txt`);
  await fs.writeFile(
    trendDigestPath,
    trendDigest,
    'utf8',
  );

  const familyReadinessSnapshot = formatManualQaFamilyReadinessSnapshot({
    summary: guardSummary,
    diff: trendDiff,
  });
  const familyReadinessSnapshotPath = path.join(outDir, `qa-family-readiness-snapshot-${artifactDate}.txt`);
  await fs.writeFile(
    familyReadinessSnapshotPath,
    familyReadinessSnapshot,
    'utf8',
  );

  const familyReadinessDelta = formatManualQaFamilyReadinessDelta(trendDiff);
  const familyReadinessDeltaPath = path.join(outDir, `qa-family-readiness-delta-${artifactDate}.txt`);
  await fs.writeFile(
    familyReadinessDeltaPath,
    familyReadinessDelta,
    'utf8',
  );

  const familyReadinessScorecard = formatManualQaFamilyReadinessScorecard({
    summary: guardSummary,
    diff: trendDiff,
  });
  const familyReadinessScorecardPath = path.join(outDir, `qa-family-readiness-scorecard-${artifactDate}.txt`);
  await fs.writeFile(
    familyReadinessScorecardPath,
    familyReadinessScorecard,
    'utf8',
  );

  const familyReadinessDecisionMatrix = formatManualQaFamilyReadinessDecisionMatrix({
    summary: guardSummary,
    diff: trendDiff,
    readinessSnapshot: familyReadinessSnapshot,
    readinessDelta: familyReadinessDelta,
    readinessScorecard: familyReadinessScorecard,
  });
  const familyReadinessDecisionMatrixPath = path.join(outDir, `qa-family-readiness-decision-matrix-${artifactDate}.txt`);
  await fs.writeFile(
    familyReadinessDecisionMatrixPath,
    familyReadinessDecisionMatrix,
    'utf8',
  );

  const familyBetaWorkflow = formatManualQaFamilyBetaWorkflow({
    summary: guardSummary,
    diff: trendDiff,
  });
  const familyBetaWorkflowPath = path.join(outDir, `qa-family-beta-workflow-${artifactDate}.txt`);
  await fs.writeFile(
    familyBetaWorkflowPath,
    familyBetaWorkflow,
    'utf8',
  );

  console.log('');
  console.log(`Saved QA results: ${outPath}`);
  console.log(`Saved guard summary: ${summaryPath}`);
  console.log(`Saved guard trend diff: ${trendPath}`);
  console.log(`Saved guard trend report: ${trendReportPath}`);
  console.log(`Saved guard trend digest: ${trendDigestPath}`);
  console.log(`Saved family readiness snapshot: ${familyReadinessSnapshotPath}`);
  console.log(`Saved family readiness delta: ${familyReadinessDeltaPath}`);
  console.log(`Saved family readiness scorecard: ${familyReadinessScorecardPath}`);
  console.log(`Saved family readiness decision matrix: ${familyReadinessDecisionMatrixPath}`);
  console.log(`Saved family beta workflow: ${familyBetaWorkflowPath}`);
  console.log('');
  for (const result of results) {
    console.log(
      [
        result.image,
        result.detectedPipeline,
        result.modernEligible ? 'yes' : 'no',
        result.majorIssue,
        result.nextInvestment,
      ].join(' | '),
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
