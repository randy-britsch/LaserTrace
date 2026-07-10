import type { EmbroideryObject } from './object-model';
import {
  SATIN_MAX_WIDTH_MM,
  SATIN_MIN_WIDTH_MM,
} from './object-classifier';
import { computeShapeMetrics } from './shape-metrics';
import { evaluateFillSafety } from './fill-safety';

export interface LogoObjectPrepOptions {
  enabled?: boolean;
  minFillAreaMm2?: number;
  minSatinAreaMm2?: number;
  maxSatinWidthMm?: number;
  mergeSameColor?: boolean;
  convertOpenStrokesToReview?: boolean;
  /**
   * Logo-flat only: preserve wordmark-style letterforms instead of collapsing
   * solid letters into ignored outline fragments. Opt-in default-on; only
   * activates when a horizontal row of letter-like closed regions is detected.
   */
  preserveWordmarks?: boolean;
  /** Reduced fill floor applied to letterforms when a wordmark is detected. */
  wordmarkMinLetterAreaMm2?: number;
}

export interface LogoObjectPrepResult {
  objects: EmbroideryObject[];
  summary: {
    inputObjectCount: number;
    outputObjectCount: number;
    promotedFillCount: number;
    promotedSatinCount: number;
    suppressedRunningCount: number;
    reviewCount: number;
    wordmarkDetected: boolean;
    preservedWordmarkLetterCount: number;
  };
  warnings: string[];
}

const DEFAULT_OPTIONS: Required<Pick<
  LogoObjectPrepOptions,
  'enabled' | 'minFillAreaMm2' | 'minSatinAreaMm2' | 'maxSatinWidthMm' | 'mergeSameColor' | 'convertOpenStrokesToReview' | 'preserveWordmarks' | 'wordmarkMinLetterAreaMm2'
>> = {
  enabled: true,
  minFillAreaMm2: 2.0,
  minSatinAreaMm2: 2.0,
  maxSatinWidthMm: SATIN_MAX_WIDTH_MM,
  mergeSameColor: false,
  convertOpenStrokesToReview: true,
  preserveWordmarks: true,
  wordmarkMinLetterAreaMm2: 0.5,
};

const LOGO_SATIN_ASPECT_RATIO = 2.4;

/** Minimum letter-like regions sharing a baseline to call something a wordmark. */
const WORDMARK_MIN_LETTERS = 3;
/** Vertical-center alignment tolerance as a fraction of the median letter height. */
const WORDMARK_BASELINE_BAND_RATIO = 0.6;
/** Reject regions far taller than the median letter (likely a background block). */
const WORDMARK_MAX_LETTER_HEIGHT_RATIO = 1.8;

function isCompactSaturatedAccent(object: EmbroideryObject): boolean {
  const hex = object.color.hex.match(/^#?([0-9a-f]{6})$/i)?.[1];
  if (!hex) return false;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max > 0 ? (max - min) / max : 0;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  const area = object.geometry.areaMm2 ?? Math.max(0, object.geometry.bounds.width) * Math.max(0, object.geometry.bounds.height);
  const maxDim = Math.max(object.geometry.bounds.width, object.geometry.bounds.height);
  return saturation >= 0.25 && luminance >= 45 && area <= 36 && maxDim <= 8;
}

export function prepareLogoObjects(
  objects: EmbroideryObject[],
  options: LogoObjectPrepOptions = {},
): LogoObjectPrepResult {
  const resolved = {
    ...DEFAULT_OPTIONS,
    ...options,
  };

  if (!resolved.enabled) {
    return {
      objects,
      summary: {
        inputObjectCount: objects.length,
        outputObjectCount: objects.length,
        promotedFillCount: 0,
        promotedSatinCount: 0,
        suppressedRunningCount: 0,
        reviewCount: objects.filter((object) => object.role === 'review').length,
        wordmarkDetected: false,
        preservedWordmarkLetterCount: 0,
      },
      warnings: [],
    };
  }

  let promotedFillCount = 0;
  let promotedSatinCount = 0;
  let suppressedRunningCount = 0;
  let preservedWordmarkLetterCount = 0;
  const designAreaMm2 = resolveDesignAreaMm2(objects);
  const wordmarkDetected = resolved.preserveWordmarks && detectWordmarkContext(objects);
  const effectiveMinFillAreaMm2 = wordmarkDetected
    ? Math.min(resolved.minFillAreaMm2, resolved.wordmarkMinLetterAreaMm2)
    : resolved.minFillAreaMm2;

  const nextObjects = objects.map((object) => {
    const metrics = computeShapeMetrics({
      bounds: object.geometry.bounds,
      areaMm2: object.geometry.areaMm2,
      minWidthMm: object.geometry.minWidthMm,
      maxWidthMm: object.geometry.maxWidthMm,
      isClosed: isExplicitlyClosed(object),
    });

    const warnings = [...object.warnings];
    let role = object.role;

    if (isTextOverlayObject(object)) {
      return object;
    }

    if (role === 'ignore') {
      return object;
    }

    if (isLikelyLogoRegion(object)) {
      if (metrics.areaMm2 < effectiveMinFillAreaMm2) {
        role = 'ignore';
        if (!warnings.some((warning) => warning.includes('Tiny region'))) {
          warnings.push(`Tiny region (${metrics.areaMm2.toFixed(2)} mm2) ignored.`);
        }
      } else if (isCompactSaturatedAccent(object)) {
        role = 'fill';
        promotedFillCount++;
      } else if (isSatinCandidate(metrics, resolved.maxSatinWidthMm, resolved.minSatinAreaMm2)) {
        role = 'satin';
        promotedSatinCount++;
        if (wordmarkDetected && metrics.areaMm2 < resolved.minFillAreaMm2) {
          preservedWordmarkLetterCount++;
        }
      } else {
        role = 'fill';
        promotedFillCount++;
        if (wordmarkDetected && metrics.areaMm2 < resolved.minFillAreaMm2) {
          preservedWordmarkLetterCount++;
        }
      }
    } else if (role === 'running') {
      if (metrics.areaMm2 < resolved.minSatinAreaMm2 || metrics.minWidthMm < SATIN_MIN_WIDTH_MM) {
        if (wordmarkDetected) {
          role = 'review';
          suppressedRunningCount++;
          preservedWordmarkLetterCount++;
          if (!warnings.some((warning) => warning.includes('wordmark stroke'))) {
            warnings.push('Thin wordmark stroke kept for review instead of dropped.');
          }
        } else {
          role = 'ignore';
          if (!warnings.some((warning) => warning.includes('Thin logo stroke detail'))) {
            warnings.push('Thin logo stroke detail ignored.');
          }
        }
      } else if (isSatinCandidate(metrics, resolved.maxSatinWidthMm, resolved.minSatinAreaMm2)) {
        role = 'satin';
        promotedSatinCount++;
        suppressedRunningCount++;
      } else if (resolved.convertOpenStrokesToReview) {
        role = 'review';
        suppressedRunningCount++;
        if (!warnings.some((warning) => warning.includes('Open or ambiguous path'))) {
          warnings.push('Open or ambiguous path requires manual review.');
        }
      }
    }

    if (role === 'fill') {
      const fillSafety = evaluateFillSafety({
        areaMm2: metrics.areaMm2,
        fillSpacingMm: 0.4,
        maxFillStitchLengthMm: 3,
        designAreaMm2,
        colorHex: object.color.hex,
      }, {
        backgroundLikeAreaRatio: 0.98,
        reviewLightBackgroundFills: false,
      });
      if (fillSafety.shouldReview) {
        role = 'review';
        warnings.push(`Large logo region covers ${Math.round((metrics.areaMm2 / Math.max(1, designAreaMm2)) * 100)}% of design area and was left for review as possible background.`);
      }
    }

    return {
      ...object,
      role,
      stitch: role === 'fill' && isCompactSaturatedAccent(object)
        ? { ...object.stitch, density: Math.max(object.stitch.density ?? 0, 0.9) }
        : object.stitch,
      warnings: dedupe(warnings),
    };
  });

  const reviewCount = nextObjects.filter((object) => object.role === 'review').length;
  const warningList: string[] = [];

  if (promotedFillCount > 0) {
    warningList.push(`Promoted ${promotedFillCount} logo region${promotedFillCount === 1 ? '' : 's'} to fill objects.`);
  }
  if (promotedSatinCount > 0) {
    warningList.push(`Converted ${promotedSatinCount} narrow logo region${promotedSatinCount === 1 ? '' : 's'} to satin candidates.`);
  }
  if (suppressedRunningCount > 0) {
    warningList.push(`Moved ${suppressedRunningCount} open logo path${suppressedRunningCount === 1 ? '' : 's'} to review instead of running.`);
  }
  if (promotedFillCount + promotedSatinCount === 0) {
    warningList.push('Logo prep found no closed fill regions; consider color-region tracing fallback.');
  }
  if (wordmarkDetected) {
    warningList.push(
      preservedWordmarkLetterCount > 0
        ? `Preserved ${preservedWordmarkLetterCount} wordmark letterform${preservedWordmarkLetterCount === 1 ? '' : 's'} instead of collapsing them to outline fragments.`
        : 'Detected wordmark-style logo; kept letterforms as filled shapes.',
    );
  }

  return {
    objects: nextObjects,
    summary: {
      inputObjectCount: objects.length,
      outputObjectCount: nextObjects.length,
      promotedFillCount,
      promotedSatinCount,
      suppressedRunningCount,
      reviewCount,
      wordmarkDetected,
      preservedWordmarkLetterCount,
    },
    warnings: warningList,
  };
}

function isExplicitlyClosed(object: EmbroideryObject): boolean {
  return /[zZ]\s*$/.test(object.geometry.pathData?.trim() ?? '');
}

function isTextOverlayObject(object: EmbroideryObject): boolean {
  return object.source.sourceId?.startsWith('text-overlay') ?? false;
}

function isLikelyLogoRegion(object: EmbroideryObject): boolean {
  return object.source.kind === 'svg-path';
}

/**
 * Detect a wordmark-style logo: a horizontal row of at least {@link WORDMARK_MIN_LETTERS}
 * letter-like closed regions that share a common baseline band. Used only to relax the
 * tiny-region floor so solid letterforms are preserved instead of collapsing into
 * ignored outline fragments. Background-sized blocks are excluded by the height cap.
 */
export function detectWordmarkContext(objects: EmbroideryObject[]): boolean {
  const candidates = objects.filter(
    (object) =>
      object.source.kind === 'svg-path'
      && object.role !== 'ignore'
      && object.geometry.bounds.width > 0
      && object.geometry.bounds.height > 0,
  );
  if (candidates.length < WORDMARK_MIN_LETTERS) return false;

  const medianHeight = median(candidates.map((object) => object.geometry.bounds.height));
  if (medianHeight <= 0) return false;

  const centers = candidates.map((object) => object.geometry.bounds.y + object.geometry.bounds.height / 2);
  const medianCenter = median(centers);
  const tolerance = medianHeight * WORDMARK_BASELINE_BAND_RATIO;

  const aligned = candidates.filter(
    (object, index) =>
      Math.abs(centers[index] - medianCenter) <= tolerance
      && object.geometry.bounds.height <= medianHeight * WORDMARK_MAX_LETTER_HEIGHT_RATIO,
  );
  if (aligned.length < WORDMARK_MIN_LETTERS) return false;

  const xs = aligned.map((object) => object.geometry.bounds.x);
  const horizontalSpread = Math.max(...xs) - Math.min(...xs);
  const medianWidth = median(aligned.map((object) => object.geometry.bounds.width));

  // Letters must be distributed across the line, not stacked at one x position.
  return horizontalSpread >= medianWidth;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function isSatinCandidate(
  metrics: ReturnType<typeof computeShapeMetrics>,
  maxSatinWidthMm: number,
  minSatinAreaMm2: number,
): boolean {
  return metrics.areaMm2 >= minSatinAreaMm2
    && Number.isFinite(metrics.aspectRatio)
    && metrics.aspectRatio >= LOGO_SATIN_ASPECT_RATIO
    && metrics.minWidthMm >= SATIN_MIN_WIDTH_MM
    && metrics.maxWidthMm <= maxSatinWidthMm;
}

function resolveDesignAreaMm2(objects: EmbroideryObject[]): number {
  let maxX = 0;
  let maxY = 0;
  for (const object of objects) {
    const bounds = object.geometry.bounds;
    maxX = Math.max(maxX, bounds.x + bounds.width);
    maxY = Math.max(maxY, bounds.y + bounds.height);
  }
  return Math.max(1, maxX * maxY);
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}