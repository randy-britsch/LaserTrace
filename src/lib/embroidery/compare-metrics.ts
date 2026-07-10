import type {
  EmbroideryPipelineComparisonResult,
  EmbroideryPipelineResult,
} from './compare-pipelines';

function delta(a?: number, b?: number): number | undefined {
  if (typeof a !== 'number' || typeof b !== 'number') return undefined;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  return a - b;
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function difference(a: string[], b: string[]): string[] {
  const bSet = new Set(b.map((value) => value.toLowerCase()));
  return unique(a.filter((value) => !bSet.has(value.toLowerCase())));
}

export function comparePipelineResults(
  legacy: EmbroideryPipelineResult,
  modern: EmbroideryPipelineResult,
): EmbroideryPipelineComparisonResult {
  return {
    stitchCountDelta: delta(modern.metrics.stitchCount, legacy.metrics.stitchCount),
    commandCountDelta: delta(modern.metrics.commandCount, legacy.metrics.commandCount),
    trimCountDelta: delta(modern.metrics.trimCount, legacy.metrics.trimCount),
    colorChangeDelta: delta(modern.metrics.colorChangeCount, legacy.metrics.colorChangeCount),
    fileSizeDeltaBytes: delta(modern.metrics.fileSizeBytes, legacy.metrics.fileSizeBytes),
    modernWarningsOnly: difference(modern.warnings, legacy.warnings),
    legacyWarningsOnly: difference(legacy.warnings, modern.warnings),
  };
}
