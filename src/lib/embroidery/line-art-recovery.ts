import type { EmbroideryAnalysis } from './types';
import type { EmbroideryObject } from './object-model';
import { extractSubpathsFromPathData } from './geometry/path-subpaths';
import { cleanupLineArtFragments } from './line-art-fragment-cleanup';

export interface LineArtRecoveryOptions {
  enabled?: boolean;
  maxStrokeWidthMm?: number;
  minPathLengthMm?: number;
  maxAreaMm2ForOpenPath?: number;
  allowManualReviewRecovery?: boolean;
  maxRecoveredSubpaths?: number;
  minSubpathLengthMm?: number;
  maxSubpathBoundsAreaMm2?: number;
}

interface RecoveryContext {
  analysis?: EmbroideryAnalysis;
  mode?: 'generic' | 'logo-fill' | 'line-running' | 'patch-simplified';
  scaleMm?: {
    x: number;
    y: number;
  };
}

const DEFAULT_OPTIONS: Required<LineArtRecoveryOptions> = {
  enabled: true,
  maxStrokeWidthMm: 1.2,
  minPathLengthMm: 1,
  maxAreaMm2ForOpenPath: 20,
  allowManualReviewRecovery: true,
  maxRecoveredSubpaths: 250,
  minSubpathLengthMm: 1,
  maxSubpathBoundsAreaMm2: 1000,
};

const RECOVERY_WARNING = 'Recovered open line-art path as running stitch candidate.';
const SUBPATH_RECOVERY_WARNING = 'Recovered SVG subpath as running stitch candidate.';
const TINY_OPEN_PATH_AREA_MM2 = 1.5;

export function shouldAttemptLineArtRecovery(context: RecoveryContext): boolean {
  if (context.mode === 'line-running') return true;

  const analysis = context.analysis;
  if (!analysis) return false;

  const grayscaleDominant = analysis.color.dominantColors.every(isGrayscaleHex);

  return (
    analysis.recommendedPipeline === 'manual-review'
    && analysis.color.isMostlyMonochrome
    && !analysis.color.hasGradients
    && analysis.geometry.edgeDensity >= 0.03
    && grayscaleDominant
  );
}

export function recoverLineArtObjects(
  objects: EmbroideryObject[],
  context: RecoveryContext = {},
  options: LineArtRecoveryOptions = {},
): EmbroideryObject[] {
  const cfg = { ...DEFAULT_OPTIONS, ...options };
  if (!cfg.enabled) return objects;

  const scaleX = context.scaleMm?.x ?? 1;
  const scaleY = context.scaleMm?.y ?? 1;
  const aggressiveManualRecovery =
    cfg.allowManualReviewRecovery
    && context.analysis?.recommendedPipeline === 'manual-review';
  const minSubpathLengthMm = cfg.minSubpathLengthMm ?? cfg.minPathLengthMm;
  const maxSubpathBoundsAreaMm2 = cfg.maxSubpathBoundsAreaMm2 ?? cfg.maxAreaMm2ForOpenPath;

  return objects.flatMap((object) => {
    if (object.source.kind !== 'svg-path') return object;
    if (object.source.sourceId?.startsWith('line-art-fill-overlay-')) return object;
    if (object.source.sourceId === 'line-art-source-ink') return object;
    if (!object.geometry.pathData) return object;

    const subpaths = extractSubpathsFromPathData(object.geometry.pathData, {
      scaleMm: { x: scaleX, y: scaleY },
    });
    if (subpaths.length === 0) return object;
    if (subpaths.length > 1 && !aggressiveManualRecovery) return object;

    const recovered: EmbroideryObject[] = [];
    let tinySkipped = 0;
    let ambiguousSkipped = 0;
    let limitReached = false;

    for (const subpath of subpaths) {
      if (recovered.length >= cfg.maxRecoveredSubpaths) {
        limitReached = true;
        break;
      }

      const pointCount = subpath.points.length;
      const lengthMm = subpath.lengthMm;
      const bounds = subpath.bounds;
      const minWidthMm = Math.min(bounds.width, bounds.height);
      const maxWidthMm = Math.max(bounds.width, bounds.height);
      const aspectRatio = minWidthMm > 0 ? maxWidthMm / minWidthMm : Number.POSITIVE_INFINITY;
      const boundsAreaMm2 = Math.max(0, bounds.width) * Math.max(0, bounds.height);
      const subpathNumber = Number.parseInt(subpath.id.replace(/^subpath:/, ''), 10) || recovered.length + 1;

      const isTinyByArea = boundsAreaMm2 < TINY_OPEN_PATH_AREA_MM2 && maxWidthMm < Math.max(minSubpathLengthMm * 2, cfg.maxStrokeWidthMm * 2);
      if (lengthMm < minSubpathLengthMm || isTinyByArea) {
        tinySkipped++;
        continue;
      }

      const estimatedStrokeWidthMm = lengthMm > 0 ? boundsAreaMm2 / lengthMm : Number.POSITIVE_INFINITY;
      const relaxedStrokeWidthMm = cfg.maxStrokeWidthMm * 3;
      const closedLoopLikeStroke = subpath.isClosed
        && estimatedStrokeWidthMm <= cfg.maxStrokeWidthMm * 1.5
        && aspectRatio >= 2.5;
      const complexOutlineRecovery = aggressiveManualRecovery
        && pointCount >= 12
        && (subpaths.length > 1 || lengthMm >= Math.max(bounds.width, bounds.height) * 4);

      const lineLike = subpath.isClosed
        ? (closedLoopLikeStroke || complexOutlineRecovery)
        : (
            minWidthMm <= cfg.maxStrokeWidthMm
            || estimatedStrokeWidthMm <= relaxedStrokeWidthMm
            || aspectRatio >= 4
            || complexOutlineRecovery
          );

      const withinRecoverySize = (
        boundsAreaMm2 <= maxSubpathBoundsAreaMm2
        || aspectRatio >= 4
        || estimatedStrokeWidthMm <= relaxedStrokeWidthMm
        || closedLoopLikeStroke
        || complexOutlineRecovery
      );

      if (!lineLike || !withinRecoverySize) {
        ambiguousSkipped++;
        continue;
      }

      const baseSourceId = object.source.sourceId ?? object.id;
      recovered.push({
        ...object,
        id: `${object.id}:subpath:${subpathNumber}`,
        source: {
          ...object.source,
          kind: 'centerline',
          sourceId: `${baseSourceId}:subpath:${subpathNumber}`,
        },
        recovery: {
          recoveredAs: 'line-art-running',
          reason: `${subpath.id} length ${lengthMm.toFixed(2)} mm`,
        },
        geometry: {
          pathData: undefined,
          points: subpath.points,
          bounds,
          areaMm2: 0,
          minWidthMm: roundTo(minWidthMm, 3),
          maxWidthMm: roundTo(maxWidthMm, 3),
        },
        order: (object.order ?? 0) * 1000 + subpathNumber,
        warnings: [SUBPATH_RECOVERY_WARNING],
      });
    }

    if (recovered.length === 0) return object;

    const cleanup = cleanupLineArtFragments(recovered);
    const cleanedRecovered = cleanup.objects;
    if (cleanedRecovered.length === 0) return object;

    const firstWarnings = cleanedRecovered[0].warnings.slice();
    firstWarnings.push(
      cleanedRecovered.length === 1
        ? RECOVERY_WARNING
        : `Recovered ${cleanedRecovered.length} open line-art subpaths as running stitch candidates.`,
    );
    if (tinySkipped > 0) {
      firstWarnings.push(`Skipped ${tinySkipped} tiny line-art subpaths.`);
    }
    if (ambiguousSkipped > 0) {
      firstWarnings.push(`Skipped ${ambiguousSkipped} ambiguous line-art subpaths.`);
    }
    if (limitReached) {
      firstWarnings.push('Line-art recovery reached subpath limit; remaining subpaths were left for review.');
    }
    for (const warning of cleanup.warnings) {
      firstWarnings.push(warning);
    }
    cleanedRecovered[0] = {
      ...cleanedRecovered[0],
      warnings: dedupe(firstWarnings),
    };

    return cleanedRecovered;
  });
}

function isGrayscaleHex(value: string): boolean {
  const match = value.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!match) return false;
  const hex = match[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return Math.abs(r - g) <= 10 && Math.abs(g - b) <= 10;
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}
