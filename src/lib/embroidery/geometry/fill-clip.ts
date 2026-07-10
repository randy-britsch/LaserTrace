import {
  flattenSvgPathData,
  type FlattenPathOptions,
} from './path-flatten';
import {
  boundsOfPoints,
  normalizeRings,
  type Point,
} from './polygon';
import {
  generateClippedScanlineSegments,
  type CompoundFillRule,
  type ScanlineSegment,
} from './scanline';

export interface FillClipResult {
  rings: Point[][];
  segments: ScanlineSegment[];
  warnings: string[];
}

export interface FillClipOptions extends FlattenPathOptions {
  spacingMm: number;
  marginMm?: number;
  /** Optional millimeter-space bounds used to fit source SVG rings before clipping. */
  targetBounds?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  /**
   * Compound fill rule. Defaults to `independent` (legacy: each ring filled
   * solid). `even-odd` subtracts true counters/holes and is used by the
   * logo-flat wordmark fill so letter apertures stay open.
   */
  fillRule?: CompoundFillRule;
}

export function clipPathDataToScanlineSegments(
  pathData: string,
  options: FillClipOptions,
): FillClipResult {
  const flatten = flattenSvgPathData(pathData, options);
  const normalized = normalizeRings(flatten.rings);
  const rings = options.targetBounds
    ? fitRingsToBounds(normalized.rings, options.targetBounds)
    : normalized.rings;
  const fillRule: CompoundFillRule = options.fillRule ?? 'independent';
  const segments = generateClippedScanlineSegments(rings, {
    spacingMm: options.spacingMm,
    marginMm: options.marginMm,
    fillRule,
  });

  // The "independent filled rings" approximation note no longer applies when
  // even-odd parity is used, because counters/holes are correctly subtracted.
  const normalizedWarnings = fillRule === 'even-odd'
    ? normalized.warnings.filter(
        (warning) => warning !== 'Compound paths are approximated as independent filled rings.',
      )
    : normalized.warnings;

  return {
    rings,
    segments,
    warnings: dedupeWarnings([...flatten.warnings, ...normalizedWarnings]),
  };
}

export function fitRingsToBounds(
  rings: Point[][],
  targetBounds: { x: number; y: number; width: number; height: number },
): Point[][] {
  const sourceBounds = boundsOfPoints(rings.flat());
  if (
    sourceBounds.width <= 1e-9
    || sourceBounds.height <= 1e-9
    || targetBounds.width <= 0
    || targetBounds.height <= 0
  ) {
    return rings;
  }

  const scaleX = targetBounds.width / sourceBounds.width;
  const scaleY = targetBounds.height / sourceBounds.height;

  return rings.map((ring) =>
    ring.map((point) => ({
      x: targetBounds.x + (point.x - sourceBounds.x) * scaleX,
      y: targetBounds.y + (point.y - sourceBounds.y) * scaleY,
    })),
  );
}

function dedupeWarnings(warnings: string[]): string[] {
  return [...new Set(warnings.map((warning) => warning.trim()).filter(Boolean))];
}
