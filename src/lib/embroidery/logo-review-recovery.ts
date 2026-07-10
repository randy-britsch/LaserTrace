import type { EmbroideryObject } from './object-model';
import { SATIN_MAX_WIDTH_MM, SATIN_MIN_WIDTH_MM } from './object-classifier';
import { computeShapeMetrics } from './shape-metrics';
import { estimateFillStitches } from './fill-safety';

export interface LogoReviewRecoveryOptions {
  enabled?: boolean;
  maxRecoveredFillStitchesPerObject?: number;
  maxRecoveredFillAreaRatio?: number;
  backgroundLikeAreaRatio?: number;
  minRecoveredFillAreaMm2?: number;
  maxRecoveredSatinWidthMm?: number;
  allowPathAwareFill?: boolean;
}

export interface LogoReviewRecoveryResult {
  objects: EmbroideryObject[];
  summary: {
    inputReviewCount: number;
    recoveredFillCount: number;
    recoveredSatinCount: number;
    keptReviewCount: number;
    skippedBackgroundLikeCount: number;
  };
  warnings: string[];
}

const DEFAULT_OPTIONS: Required<LogoReviewRecoveryOptions> = {
  enabled: true,
  maxRecoveredFillStitchesPerObject: 25000,
  maxRecoveredFillAreaRatio: 0.65,
  backgroundLikeAreaRatio: 0.85,
  minRecoveredFillAreaMm2: 2.0,
  maxRecoveredSatinWidthMm: SATIN_MAX_WIDTH_MM,
  allowPathAwareFill: true,
};

const BACKGROUND_LIKE_AREA_RATIO = 0.85;
const LOGO_SATIN_ASPECT_RATIO = 2.4;
const DEFAULT_FILL_SPACING_MM = 0.4;
const DEFAULT_MAX_FILL_STITCH_LENGTH_MM = 3;
const UPPER_LOGO_DETAIL_BAND_RATIO = 0.6;
const UPPER_LOGO_MIN_RECOVERED_AREA_MM2 = 40;
const UPPER_LOGO_MIN_RECOVERED_WIDTH_MM = 5;

export function recoverReviewedLogoRegions(
  objects: EmbroideryObject[],
  options: LogoReviewRecoveryOptions = {},
): LogoReviewRecoveryResult {
  const cfg = { ...DEFAULT_OPTIONS, ...options };
  const designAreaMm2 = resolveDesignAreaMm2(objects);
  const inputReviewCount = objects.filter((object) => object.role === 'review').length;

  if (!cfg.enabled || inputReviewCount === 0) {
    return {
      objects,
      summary: {
        inputReviewCount,
        recoveredFillCount: 0,
        recoveredSatinCount: 0,
        keptReviewCount: inputReviewCount,
        skippedBackgroundLikeCount: 0,
      },
      warnings: [],
    };
  }

  let recoveredFillCount = 0;
  let recoveredSatinCount = 0;
  let skippedBackgroundLikeCount = 0;

  const nextObjects: EmbroideryObject[] = objects.flatMap((object) => {
    if (object.role !== 'review') return object;

    const metrics = computeShapeMetrics({
      bounds: object.geometry.bounds,
      areaMm2: object.geometry.areaMm2,
      minWidthMm: object.geometry.minWidthMm,
      maxWidthMm: object.geometry.maxWidthMm,
      isClosed: /[zZ]\s*$/.test(object.geometry.pathData?.trim() ?? ''),
    });
    const areaRatio = metrics.areaMm2 / Math.max(1, designAreaMm2);
    const warnings = [...object.warnings];

    if (areaRatio > cfg.backgroundLikeAreaRatio) {
      skippedBackgroundLikeCount++;
      const recoveredSubpaths = recoverLightBackgroundSubpaths(object, objects, cfg, designAreaMm2);
      recoveredFillCount += recoveredSubpaths.recoveredFillCount;
      recoveredSatinCount += recoveredSubpaths.recoveredSatinCount;
      return [{
        ...object,
        role: 'review',
        warnings: dedupe(warnings),
      }, ...recoveredSubpaths.objects];
    }

    if (isRecoverableSatin(metrics, cfg.maxRecoveredSatinWidthMm)) {
      recoveredSatinCount++;
      return {
        ...object,
        role: 'satin',
        warnings: dedupe(warnings),
      };
    }

    if (object.source.kind !== 'svg-path') {
      return {
        ...object,
        role: 'review',
        warnings: dedupe(warnings),
      };
    }

    if (metrics.areaMm2 >= cfg.minRecoveredFillAreaMm2 && areaRatio <= cfg.maxRecoveredFillAreaRatio) {
      const estimatedStitches = estimateFillStitches(
        metrics.areaMm2,
        DEFAULT_FILL_SPACING_MM,
        DEFAULT_MAX_FILL_STITCH_LENGTH_MM,
      );
      if (estimatedStitches <= cfg.maxRecoveredFillStitchesPerObject) {
        recoveredFillCount++;
        return {
          ...object,
          role: 'fill',
          warnings: dedupe(warnings),
        };
      }

      warnings.push('Kept reviewed logo region in review because estimated fill stitches exceeded safety budget.');
      return {
        ...object,
        role: 'review',
        warnings: dedupe(warnings),
      };
    }

    return {
      ...object,
      role: 'review',
      warnings: dedupe(warnings),
    };
  });

  const keptReviewCount = nextObjects.filter((object) => object.role === 'review').length;
  const warnings: string[] = [];

  if (recoveredFillCount > 0) {
    warnings.push(`Recovered ${recoveredFillCount} reviewed logo region${recoveredFillCount === 1 ? '' : 's'} as safe fill${recoveredFillCount === 1 ? '' : 's'}.`);
  }
  if (recoveredSatinCount > 0) {
    warnings.push(`Recovered ${recoveredSatinCount} reviewed logo region${recoveredSatinCount === 1 ? '' : 's'} as satin.`);
  }
  if (skippedBackgroundLikeCount > 0) {
    warnings.push(`Kept ${skippedBackgroundLikeCount} large logo region${skippedBackgroundLikeCount === 1 ? '' : 's'} in review as likely background.`);
  }

  return {
    objects: nextObjects,
    summary: {
      inputReviewCount,
      recoveredFillCount,
      recoveredSatinCount,
      keptReviewCount,
      skippedBackgroundLikeCount,
    },
    warnings,
  };
}

function recoverLightBackgroundSubpaths(
  object: EmbroideryObject,
  allObjects: EmbroideryObject[],
  cfg: Required<LogoReviewRecoveryOptions>,
  designAreaMm2: number,
): { objects: EmbroideryObject[]; recoveredFillCount: number; recoveredSatinCount: number } {
  const pathData = object.geometry.pathData;
  if (!pathData || object.source.kind !== 'svg-path' || !isLightLogoColor(object.color.hex)) {
    return { objects: [], recoveredFillCount: 0, recoveredSatinCount: 0 };
  }

  const sourceBounds = estimatePathBounds(pathData);
  if (sourceBounds.width <= 0 || sourceBounds.height <= 0) {
    return { objects: [], recoveredFillCount: 0, recoveredSatinCount: 0 };
  }

  const scaleX = object.geometry.bounds.width / sourceBounds.width;
  const scaleY = object.geometry.bounds.height / sourceBounds.height;
  const offsetX = object.geometry.bounds.x - sourceBounds.x * scaleX;
  const offsetY = object.geometry.bounds.y - sourceBounds.y * scaleY;
  const subpaths = splitSvgSubpaths(pathData);
  const recovered: EmbroideryObject[] = [];

  for (const [index, subpath] of subpaths.entries()) {
    const subSourceBounds = estimatePathBounds(subpath);
    if (subSourceBounds.width <= 0 || subSourceBounds.height <= 0) continue;

    const bounds = {
      x: roundTo(offsetX + subSourceBounds.x * scaleX, 3),
      y: roundTo(offsetY + subSourceBounds.y * scaleY, 3),
      width: roundTo(subSourceBounds.width * scaleX, 3),
      height: roundTo(subSourceBounds.height * scaleY, 3),
    };
    const metrics = computeShapeMetrics({
      bounds,
      isClosed: /[zZ]\s*$/.test(subpath.trim()),
    });
    const subAreaRatio = metrics.areaMm2 / Math.max(1, designAreaMm2);
    if (subAreaRatio > cfg.maxRecoveredFillAreaRatio || metrics.areaMm2 < cfg.minRecoveredFillAreaMm2) continue;
    if (shouldSkipUpperLogoDetail(metrics, object)) continue;

    let role: EmbroideryObject['role'] = 'fill';
    if (isRecoverableSatin(metrics, cfg.maxRecoveredSatinWidthMm)) {
      role = 'satin';
    } else {
      const estimatedStitches = estimateFillStitches(
        metrics.areaMm2,
        DEFAULT_FILL_SPACING_MM,
        DEFAULT_MAX_FILL_STITCH_LENGTH_MM,
      );
      if (estimatedStitches > cfg.maxRecoveredFillStitchesPerObject) continue;
    }

    recovered.push({
      ...object,
      id: `${object.id}-subpath-${index + 1}`,
      source: {
        ...object.source,
        sourceId: `${object.source.sourceId ?? object.id}:subpath:${index + 1}`,
      },
      role,
      geometry: {
        pathData: subpath,
        bounds: metrics.bounds,
        areaMm2: roundTo(metrics.areaMm2, 3),
        minWidthMm: roundTo(metrics.minWidthMm, 3),
        maxWidthMm: roundTo(metrics.maxWidthMm, 3),
      },
      order: (object.order ?? allObjects.indexOf(object)) + (index + 1) / 1000,
      warnings: [],
    });
  }

  const objects = mergeContainedFillCounters(recovered);
  const recoveredFillCount = objects.filter((recoveredObject) => recoveredObject.role === 'fill').length;
  const recoveredSatinCount = objects.filter((recoveredObject) => recoveredObject.role === 'satin').length;

  return { objects, recoveredFillCount, recoveredSatinCount };
}

function mergeContainedFillCounters(objects: EmbroideryObject[]): EmbroideryObject[] {
  const parentByChildId = new Map<string, string>();
  for (const child of objects) {
    const parent = objects
      .filter((candidate) => candidate.id !== child.id && candidate.role === 'fill')
      .filter((candidate) => containsBounds(candidate.geometry.bounds, child.geometry.bounds))
      .sort((a, b) => objectAreaMm2(a) - objectAreaMm2(b))[0];

    if (parent) {
      parentByChildId.set(child.id, parent.id);
    }
  }

  return objects
    .filter((object) => !parentByChildId.has(object.id))
    .map((object) => {
      if (object.role !== 'fill' || !object.geometry.pathData) return object;

      const counterPathData = objects
        .filter((candidate) => parentByChildId.get(candidate.id) === object.id)
        .map((candidate) => candidate.geometry.pathData)
        .filter((candidate): candidate is string => Boolean(candidate));
      if (counterPathData.length === 0) return object;

      return {
        ...object,
        geometry: {
          ...object.geometry,
          pathData: [object.geometry.pathData, ...counterPathData].join(' '),
        },
      };
    });
}

function shouldSkipUpperLogoDetail(
  metrics: ReturnType<typeof computeShapeMetrics>,
  backgroundObject: EmbroideryObject,
): boolean {
  const upperBandBottom = backgroundObject.geometry.bounds.y
    + backgroundObject.geometry.bounds.height * UPPER_LOGO_DETAIL_BAND_RATIO;
  const centerY = metrics.bounds.y + metrics.bounds.height / 2;
  if (centerY >= upperBandBottom) return false;

  return (
    metrics.areaMm2 < UPPER_LOGO_MIN_RECOVERED_AREA_MM2
    || metrics.minWidthMm < UPPER_LOGO_MIN_RECOVERED_WIDTH_MM
  );
}

function isRecoverableSatin(
  metrics: ReturnType<typeof computeShapeMetrics>,
  maxRecoveredSatinWidthMm: number,
): boolean {
  return (
    Number.isFinite(metrics.aspectRatio)
    && metrics.aspectRatio >= LOGO_SATIN_ASPECT_RATIO
    && metrics.minWidthMm >= SATIN_MIN_WIDTH_MM
    && metrics.minWidthMm <= maxRecoveredSatinWidthMm
    && metrics.areaMm2 >= 2
  );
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

function splitSvgSubpaths(pathData: string): string[] {
  return pathData.split(/(?=[Mm]\s*[-+]?\d)/g).map((part) => part.trim()).filter(Boolean);
}

function estimatePathBounds(pathData: string): { x: number; y: number; width: number; height: number } {
  const nums = pathData.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length < 2) return { x: 0, y: 0, width: 0, height: 0 };

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < nums.length - 1; i += 2) {
    const x = nums[i];
    const y = nums[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return { x: minX, y: minY, width: Math.max(0, maxX - minX), height: Math.max(0, maxY - minY) };
}

function objectAreaMm2(object: EmbroideryObject): number {
  return object.geometry.areaMm2
    ?? Math.max(0, object.geometry.bounds.width) * Math.max(0, object.geometry.bounds.height);
}

function containsBounds(
  outer: { x: number; y: number; width: number; height: number },
  inner: { x: number; y: number; width: number; height: number },
): boolean {
  const epsilon = 0.01;
  return (
    inner.x > outer.x + epsilon
    && inner.y > outer.y + epsilon
    && inner.x + inner.width < outer.x + outer.width - epsilon
    && inner.y + inner.height < outer.y + outer.height - epsilon
  );
}

function isLightLogoColor(colorHex?: string): boolean {
  if (!colorHex || !/^#[0-9a-f]{6}$/i.test(colorHex)) return false;
  const r = Number.parseInt(colorHex.slice(1, 3), 16);
  const g = Number.parseInt(colorHex.slice(3, 5), 16);
  const b = Number.parseInt(colorHex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b >= 210;
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
