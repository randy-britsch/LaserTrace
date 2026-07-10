import {
  comparePipelineResults,
} from './compare-metrics';
import {
  runLegacyPipelineSafely,
  runModernPipelineSafely,
  type EmbroideryComparisonFormat,
  type EmbroideryPipelineComparisonRequest,
  type EmbroideryPipelineResult,
} from './compare-pipelines';
import type { EmbroideryObjectClassificationMode } from './object-classifier';
import type { EmbroideryComparisonFixture } from './comparison-fixtures';

export interface EmbroiderySnapshotPipelineMetrics {
  success: boolean;
  fileSizeBytes?: number;
  commandCount?: number;
  stitchCount?: number;
  jumpCount?: number;
  trimCount?: number;
  colorChangeCount?: number;
  threadChanges?: number;
  warningCount: number;
  errorCount: number;
}

export interface EmbroideryComparisonSnapshot {
  fixtureName: string;
  format: EmbroideryComparisonFormat;
  generatedAt?: string;
  legacy: EmbroiderySnapshotPipelineMetrics;
  modern: EmbroiderySnapshotPipelineMetrics;
  deltas: {
    stitchCountDelta?: number;
    commandCountDelta?: number;
    trimCountDelta?: number;
    colorChangeDelta?: number;
    fileSizeDeltaBytes?: number;
  };
  warnings: {
    legacyCount: number;
    modernCount: number;
    legacyWarningsOnly: string[];
    modernWarningsOnly: string[];
  };
}

export interface RunComparisonSnapshotsInput {
  fixtures: EmbroideryComparisonFixture[];
  format: EmbroideryComparisonFormat;
  options?: {
    widthMm?: number;
    heightMm?: number;
    includeGeneratedAt?: boolean;
    classificationMode?: EmbroideryObjectClassificationMode;
    pathAwareFill?: boolean;
    defaultFillAngleDeg?: number;
    fillAngleOverrideDeg?: number;
  };
}

function toSnapshotMetrics(result: EmbroideryPipelineResult): EmbroiderySnapshotPipelineMetrics {
  return {
    success: result.success,
    fileSizeBytes: result.metrics.fileSizeBytes,
    commandCount: result.metrics.commandCount,
    stitchCount: result.metrics.stitchCount,
    jumpCount: result.metrics.jumpCount,
    trimCount: result.metrics.trimCount,
    colorChangeCount: result.metrics.colorChangeCount,
    threadChanges: result.metrics.threadChanges,
    warningCount: result.metrics.warningCount,
    errorCount: result.errors.length,
  };
}

export function buildEmbroideryComparisonSnapshot(input: {
  fixtureName: string;
  format: EmbroideryComparisonFormat;
  legacy: EmbroideryPipelineResult;
  modern: EmbroideryPipelineResult;
  includeGeneratedAt?: boolean;
}): EmbroideryComparisonSnapshot {
  const comparison = comparePipelineResults(input.legacy, input.modern);

  return {
    fixtureName: input.fixtureName,
    format: input.format,
    generatedAt: input.includeGeneratedAt ? new Date().toISOString() : undefined,
    legacy: toSnapshotMetrics(input.legacy),
    modern: toSnapshotMetrics(input.modern),
    deltas: {
      stitchCountDelta: comparison.stitchCountDelta,
      commandCountDelta: comparison.commandCountDelta,
      trimCountDelta: comparison.trimCountDelta,
      colorChangeDelta: comparison.colorChangeDelta,
      fileSizeDeltaBytes: comparison.fileSizeDeltaBytes,
    },
    warnings: {
      legacyCount: input.legacy.warnings.length,
      modernCount: input.modern.warnings.length,
      legacyWarningsOnly: comparison.legacyWarningsOnly,
      modernWarningsOnly: comparison.modernWarningsOnly,
    },
  };
}

export async function runComparisonSnapshots(
  input: RunComparisonSnapshotsInput,
): Promise<EmbroideryComparisonSnapshot[]> {
  const snapshots: EmbroideryComparisonSnapshot[] = [];

  for (const fixture of input.fixtures) {
    const request: EmbroideryPipelineComparisonRequest = {
      svg: fixture.svg,
      format: input.format,
      options: {
        widthMm: input.options?.widthMm ?? 100,
        heightMm: input.options?.heightMm ?? 100,
        includePreviewSvg: false,
        classificationMode: input.options?.classificationMode,
        pathAwareFill: input.options?.pathAwareFill,
        defaultFillAngleDeg: input.options?.defaultFillAngleDeg,
        fillAngleOverrideDeg: input.options?.fillAngleOverrideDeg,
      },
    };

    const [legacy, modern] = await Promise.all([
      runLegacyPipelineSafely(request),
      runModernPipelineSafely(request),
    ]);

    snapshots.push(buildEmbroideryComparisonSnapshot({
      fixtureName: fixture.fixtureName,
      format: input.format,
      legacy,
      modern,
      includeGeneratedAt: input.options?.includeGeneratedAt,
    }));
  }

  return snapshots.sort((a, b) => a.fixtureName.localeCompare(b.fixtureName));
}
