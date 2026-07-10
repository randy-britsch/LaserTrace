import { boundsOfPoints, closeRing, signedArea, type Point } from './geometry/polygon';
import { flattenSvgPathData } from './geometry/path-flatten';
import { scorePatchStrokeLikeness } from './patch-stroke-likeness';
import type { EmbroideryObject } from './object-model';

export interface PatchContourRegularizationOptions {
  enabled?: boolean;
  maxEndpointGapMm?: number;
  minClosedAreaMm2?: number;
  maxClosureAreaRatio?: number;
  maxClosedRegionCount?: number;
}

export interface PatchContourRegularizationResult {
  objects: EmbroideryObject[];
  summary: {
    inputReviewCount: number;
    closedRegionCount: number;
    candidateFillCount: number;
    keptReviewCount: number;
    skippedStrokeLikeCount: number;
    skippedTooLargeCount: number;
    skippedTooSmallCount: number;
    skippedAmbiguousCount: number;
  };
  warnings: string[];
}

const DEFAULT_MAX_ENDPOINT_GAP_MM = 2.0;
const DEFAULT_MIN_CLOSED_AREA_MM2 = 4.0;
const DEFAULT_MAX_CLOSURE_AREA_RATIO = 0.7;
const DEFAULT_MAX_CLOSED_REGION_COUNT = 50;

export function regularizePatchContours(
  inputObjects: EmbroideryObject[],
  options: PatchContourRegularizationOptions = {},
): PatchContourRegularizationResult {
  if (options.enabled === false) {
    return {
      objects: inputObjects,
      summary: {
        inputReviewCount: inputObjects.filter((object) => object.role === 'review').length,
        closedRegionCount: 0,
        candidateFillCount: 0,
        keptReviewCount: inputObjects.filter((object) => object.role === 'review').length,
        skippedStrokeLikeCount: 0,
        skippedTooLargeCount: 0,
        skippedTooSmallCount: 0,
        skippedAmbiguousCount: 0,
      },
      warnings: ['Patch contour regularization disabled.'],
    };
  }

  const maxEndpointGapMm = clampNumber(options.maxEndpointGapMm, 0.1, 20, DEFAULT_MAX_ENDPOINT_GAP_MM);
  const minClosedAreaMm2 = clampNumber(options.minClosedAreaMm2, 0.5, 200, DEFAULT_MIN_CLOSED_AREA_MM2);
  const maxClosureAreaRatio = clampNumber(options.maxClosureAreaRatio, 0.05, 0.98, DEFAULT_MAX_CLOSURE_AREA_RATIO);
  const maxClosedRegionCount = clampInt(options.maxClosedRegionCount, 1, 500, DEFAULT_MAX_CLOSED_REGION_COUNT);

  const inputReviewCount = inputObjects.filter((object) => object.role === 'review').length;
  const designAreaMm2 = resolveDesignAreaMm2(inputObjects);

  let closedRegionCount = 0;
  let candidateFillCount = 0;
  let keptReviewCount = 0;
  let skippedStrokeLikeCount = 0;
  let skippedTooLargeCount = 0;
  let skippedTooSmallCount = 0;
  let skippedAmbiguousCount = 0;

  const warnings: string[] = [];
  const objects: EmbroideryObject[] = inputObjects.map((object) => {
    if (object.role !== 'review') {
      return object;
    }

    const candidate = resolveCandidatePoints(object);
    if (!candidate || candidate.points.length < 3) {
      skippedAmbiguousCount += 1;
      keptReviewCount += 1;
      return withWarning(object, 'Contour regularization skipped: still-open-ambiguous-contours.');
    }

    const gapMm = endpointGap(candidate.points);
    if (gapMm > maxEndpointGapMm) {
      skippedAmbiguousCount += 1;
      keptReviewCount += 1;
      return withWarning(object, `Contour regularization skipped: endpoint gap ${gapMm.toFixed(2)} mm exceeded ${maxEndpointGapMm.toFixed(2)} mm.`);
    }

    if (closedRegionCount >= maxClosedRegionCount) {
      skippedAmbiguousCount += 1;
      keptReviewCount += 1;
      return withWarning(object, 'Contour regularization skipped: closed-region budget reached.');
    }

    const closed = closeRing(candidate.points);
    const areaMm2 = Math.abs(signedArea(closed));
    if (areaMm2 < minClosedAreaMm2) {
      skippedTooSmallCount += 1;
      keptReviewCount += 1;
      return withWarning(object, 'Contour regularization skipped: closed-contours-too-small.');
    }

    const areaRatio = areaMm2 / Math.max(1, designAreaMm2);
    const shouldApplyTooLargeGuard = inputReviewCount > 1;
    if (shouldApplyTooLargeGuard && areaRatio > maxClosureAreaRatio) {
      skippedTooLargeCount += 1;
      keptReviewCount += 1;
      return withWarning(object, 'Contour regularization skipped: closure area appears background-like/too large.');
    }

    closedRegionCount += 1;
    candidateFillCount += 1;

    const bounds = boundsOfPoints(closed);
    const minWidthMm = Math.min(bounds.width, bounds.height);
    const maxWidthMm = Math.max(bounds.width, bounds.height);
    const perimeterMm = measurePerimeter(closed);
    const strokeScore = scorePatchStrokeLikeness({
      areaMm2,
      minWidthMm,
      maxWidthMm,
      aspectRatio: maxWidthMm > 0 && minWidthMm > 0 ? maxWidthMm / Math.max(0.001, minWidthMm) : 0,
      pointCount: closed.length,
      perimeterMm,
    });

    if (strokeScore.isStrokeLike) {
      skippedStrokeLikeCount += 1;
      keptReviewCount += 1;
      return withWarning(
        object,
        `Contour regularization skipped: stroke-like closure (${strokeScore.reasons.join(', ') || `score=${strokeScore.score.toFixed(2)}`}).`,
      );
    }

    return {
      ...object,
      role: 'fill',
      geometry: {
        ...object.geometry,
        points: closed.map((point) => ({ x: roundTo(point.x, 3), y: roundTo(point.y, 3) })),
        pathData: pointsToClosedPathData(closed),
        bounds: {
          x: roundTo(bounds.x, 3),
          y: roundTo(bounds.y, 3),
          width: roundTo(bounds.width, 3),
          height: roundTo(bounds.height, 3),
        },
        areaMm2: roundTo(areaMm2, 3),
        minWidthMm: roundTo(minWidthMm, 3),
        maxWidthMm: roundTo(maxWidthMm, 3),
      },
      warnings: dedupe([
        ...object.warnings,
        'Closed nearly complete contour and promoted to fill candidate.',
      ]),
    };
  });

  warnings.push(`Patch contour regularization attempted for ${inputReviewCount} review region(s).`);
  warnings.push(`Closed ${closedRegionCount} nearly complete contour(s); promoted ${candidateFillCount} to fill candidates.`);
  if (skippedTooSmallCount > 0) {
    warnings.push(`Skipped ${skippedTooSmallCount} contour(s): closed area below ${minClosedAreaMm2.toFixed(2)} mm2.`);
  }
  if (skippedTooLargeCount > 0) {
    warnings.push(`Skipped ${skippedTooLargeCount} contour(s): closure area ratio above ${maxClosureAreaRatio.toFixed(2)}.`);
  }
  if (skippedStrokeLikeCount > 0) {
    warnings.push(`Skipped ${skippedStrokeLikeCount} stroke-like patch contour(s) that were geometrically closeable.`);
  }
  if (skippedAmbiguousCount > 0) {
    warnings.push(`Kept ${skippedAmbiguousCount} contour(s) in review: still open/ambiguous.`);
  }

  return {
    objects,
    summary: {
      inputReviewCount,
      closedRegionCount,
      candidateFillCount,
      keptReviewCount,
      skippedStrokeLikeCount,
      skippedTooLargeCount,
      skippedTooSmallCount,
      skippedAmbiguousCount,
    },
    warnings: dedupe(warnings),
  };
}

function resolveCandidatePoints(object: EmbroideryObject): { points: Point[]; source: 'points' | 'path' } | null {
  if (Array.isArray(object.geometry.points) && object.geometry.points.length >= 3) {
    return {
      points: object.geometry.points
        .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
        .map((point) => ({ x: point.x, y: point.y })),
      source: 'points',
    };
  }

  const pathData = object.geometry.pathData;
  if (typeof pathData !== 'string' || !pathData.trim()) {
    return null;
  }

  const flattened = flattenSvgPathData(pathData, { curveToleranceMm: 0.5, maxCurveSegments: 64 });
  const best = flattened.rings
    .filter((ring) => ring.length >= 3)
    .sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))[0];

  if (!best) {
    return null;
  }

  return { points: best, source: 'path' };
}

function endpointGap(points: Point[]): number {
  if (points.length < 2) return Number.POSITIVE_INFINITY;
  const first = points[0];
  const last = points[points.length - 1];
  return Math.hypot(first.x - last.x, first.y - last.y);
}

function pointsToClosedPathData(points: Point[]): string {
  const closed = closeRing(points);
  if (closed.length === 0) return '';
  const commands = closed.map((point, index) => `${index === 0 ? 'M' : 'L'} ${roundTo(point.x, 3)} ${roundTo(point.y, 3)}`);
  return `${commands.join(' ')} Z`;
}

function measurePerimeter(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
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

function withWarning(object: EmbroideryObject, warning: string): EmbroideryObject {
  return {
    ...object,
    warnings: dedupe([...object.warnings, warning]),
  };
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampNumber(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
