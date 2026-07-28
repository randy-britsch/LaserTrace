import {
  applyEvenOddCounterClearance,
  clipPathDataToScanlineSegments,
  fitRingsToBounds,
  isOddDepthCounterRing,
  ringOwnsOddDepthCounter,
  type FillClipOptions,
} from './geometry/fill-clip';
import { flattenSvgPathData } from './geometry/path-flatten';
import { boundsOfPoints, normalizeRings, signedArea, type Point } from './geometry/polygon';
import { generateClippedScanlineSegments, type CompoundFillRule } from './geometry/scanline';
import { rotatePoint as rotateGeometryPoint, rotateRings } from './geometry/transform';
import type { StitchOperation } from './stitch-plan';

export interface Point2D {
  x: number;
  y: number;
  jump?: boolean;
}

export interface FillGenerationInput {
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  spacingMm: number;
  angleDeg: number;
  maxStitchLengthMm: number;
  edgeMarginMm: number;
}

export interface FillGenerationResult {
  points: Point2D[];
  rowCount: number;
}

export interface FillCommandsOptions {
  defaultFillSpacingMm: number;
  defaultFillAngleDeg: number;
  maxFillStitchLengthMm: number;
  fillEdgeMarginMm: number;
  pathAwareFill: boolean;
  /**
   * Logo-flat pipeline safeguard: SVG path coordinates arrive in source
   * viewBox units while operation bounds are in millimeters. When enabled, the
   * flattened rings are fit into the operation bounds before clipping.
   */
  fitPathDataToBounds?: boolean;
  /**
   * Compound fill rule for path-aware fills. Defaults to `independent`
   * (legacy). Logo-flat wordmark fills pass `even-odd` so letter counters/holes
   * are subtracted instead of filled solid.
   */
  compoundFillRule?: CompoundFillRule;
  preserveSmallDetails?: boolean;
  preserveLargeThinStrokes?: boolean;
  preserveExteriorOutline?: boolean;
  outlineOnly?: boolean;
}

export interface FillCommandsResult {
  points: Point2D[];
  rowCount: number;
  warnings: string[];
  strategy: 'bounds' | 'path-aware';
}

export function generateFillCommands(
  operation: StitchOperation,
  options: FillCommandsOptions,
): FillCommandsResult {
  const bounds = operation.geometry.bounds;
  if (!bounds) {
    return {
      points: [],
      rowCount: 0,
      warnings: [],
      strategy: 'bounds',
    };
  }

  const spacingMm = deriveFillSpacing(operation, options.defaultFillSpacingMm);
  const angleDeg = operation.stitchSettings.angleDeg ?? options.defaultFillAngleDeg;

  if (options.pathAwareFill && operation.geometry.pathData) {
    const fillRule: CompoundFillRule = options.compoundFillRule ?? 'independent';
    const counterClearanceMm = fillRule === 'even-odd'
      ? Math.min(0.15, spacingMm * 0.5)
      : 0;
    const targetBounds = options.fitPathDataToBounds ? bounds : undefined;
    const clipped = isZeroDegreeFill(angleDeg)
      ? clipPathDataToScanlineSegments(operation.geometry.pathData, {
          spacingMm,
          marginMm: options.fillEdgeMarginMm,
          targetBounds,
          fillRule,
          counterClearanceMm,
        } satisfies FillClipOptions)
      : clipPathDataToRotatedScanlineSegments(operation.geometry.pathData, {
          spacingMm,
          marginMm: options.fillEdgeMarginMm,
          angleDeg,
          targetBounds,
          fillRule,
          counterClearanceMm,
          center: {
            x: bounds.x + bounds.width / 2,
            y: bounds.y + bounds.height / 2,
          },
        });

    if (clipped.segments.length === 0 || clipped.warnings.some(isPathAwareFatalWarning)) {
      const fallback = generateFillStitches({
        bounds,
        spacingMm,
        angleDeg,
        maxStitchLengthMm: options.maxFillStitchLengthMm,
        edgeMarginMm: options.fillEdgeMarginMm,
      });
      return {
        points: fallback.points,
        rowCount: fallback.rowCount,
        warnings: [
          ...clipped.warnings,
          'Path-aware fill produced no segments; used bounds-based fill fallback.',
        ],
        strategy: 'bounds',
      };
    }

    const outlinePoints = options.preserveExteriorOutline
      ? logoOutlinePoints(operation.geometry.pathData, {
          targetBounds,
          maxStitchLengthMm: Math.min(0.55, options.maxFillStitchLengthMm),
          skipCounterRings: fillRule === 'even-odd',
        })
      : [];
    if (options.outlineOnly) {
      return {
        points: outlinePoints,
        rowCount: 0,
        warnings: dedupeWarnings([
          ...clipped.warnings,
          ...(outlinePoints.length > 0 ? [`Preserved ${countJumpStarts(outlinePoints)} logo outline ring${countJumpStarts(outlinePoints) === 1 ? '' : 's'}.`] : []),
        ]),
        strategy: 'path-aware',
      };
    }

    const pathAware = segmentsToSerpentinePoints(clipped.segments, options.maxFillStitchLengthMm);
    const fillPoints = isZeroDegreeFill(angleDeg)
      ? pathAware.points
      : rotatePoints(pathAware.points, {
          x: bounds.x + bounds.width / 2,
          y: bounds.y + bounds.height / 2,
        }, angleDeg);
    const filledDetailPoints = options.preserveSmallDetails
      && !options.preserveExteriorOutline
      ? smallDetailFillPoints(operation.geometry.pathData, {
          targetBounds,
          maxStitchLengthMm: Math.min(0.45, options.maxFillStitchLengthMm),
          skipCounterRings: fillRule === 'even-odd',
        })
      : [];
    const detailPoints = options.preserveSmallDetails
      && !options.preserveExteriorOutline
      ? smallDetailOutlinePoints(operation.geometry.pathData, {
          targetBounds,
          maxStitchLengthMm: Math.min(0.6, options.maxFillStitchLengthMm),
          skipCounterRings: fillRule === 'even-odd',
        })
      : [];
    const largeStrokePoints = options.preserveLargeThinStrokes
      && !options.preserveExteriorOutline
      ? largeThinLogoStrokeContourPoints(operation.geometry.pathData, {
          targetBounds,
          maxStitchLengthMm: Math.min(0.42, options.maxFillStitchLengthMm),
          skipCounterParentRings: fillRule === 'even-odd',
        })
      : [];
    const points = [...fillPoints, ...outlinePoints, ...filledDetailPoints, ...detailPoints, ...largeStrokePoints];

    if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      const fallback = generateFillStitches({
        bounds,
        spacingMm,
        angleDeg,
        maxStitchLengthMm: options.maxFillStitchLengthMm,
        edgeMarginMm: options.fillEdgeMarginMm,
      });
      return {
        points: fallback.points,
        rowCount: fallback.rowCount,
        warnings: [
          ...clipped.warnings,
          'Path-aware fill produced invalid coordinates; used bounds-based fill fallback.',
        ],
        strategy: 'bounds',
      };
    }

    return {
      points,
      rowCount: pathAware.rowCount,
      warnings: dedupeWarnings([
        ...clipped.warnings,
        ...(outlinePoints.length > 0 ? [`Preserved ${countJumpStarts(outlinePoints)} logo outline ring${countJumpStarts(outlinePoints) === 1 ? '' : 's'}.`] : []),
        ...(filledDetailPoints.length > 0 ? [`Filled ${countJumpStarts(filledDetailPoints)} small logo detail row${countJumpStarts(filledDetailPoints) === 1 ? '' : 's'}.`] : []),
        ...(detailPoints.length > 0 ? [`Preserved ${countJumpStarts(detailPoints)} small logo detail outline${countJumpStarts(detailPoints) === 1 ? '' : 's'}.`] : []),
        ...(largeStrokePoints.length > 0 ? [`Preserved ${countJumpStarts(largeStrokePoints)} large thin logo stroke contour pass${countJumpStarts(largeStrokePoints) === 1 ? '' : 'es'}.`] : []),
      ]),
      strategy: 'path-aware',
    };
  }

  const boundsFill = generateFillStitches({
    bounds,
    spacingMm,
    angleDeg,
    maxStitchLengthMm: options.maxFillStitchLengthMm,
    edgeMarginMm: options.fillEdgeMarginMm,
  });

  return {
    points: boundsFill.points,
    rowCount: boundsFill.rowCount,
    warnings: [],
    strategy: 'bounds',
  };
}

export function generateFillStitches(input: FillGenerationInput): FillGenerationResult {
  const bounds = insetBounds(input.bounds, Math.max(0, input.edgeMarginMm));
  if (bounds.width <= 0 || bounds.height <= 0) {
    return { points: [], rowCount: 0 };
  }

  const spacing = Math.max(0.05, input.spacingMm);
  const maxLen = Math.max(0.1, input.maxStitchLengthMm);
  const angleRad = degreesToRadians(normalizeAngleDeg(input.angleDeg));
  const center = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };

  const fillSpaceBounds = rotatedBounds(bounds, center, -angleRad);
  const rowYValues = buildRowYValues(fillSpaceBounds.minY, fillSpaceBounds.maxY, spacing);
  const points: Point2D[] = [];

  for (let rowIndex = 0; rowIndex < rowYValues.length; rowIndex++) {
    const y = rowYValues[rowIndex];
    const forward = rowIndex % 2 === 0;
    const x0 = forward ? fillSpaceBounds.minX : fillSpaceBounds.maxX;
    const x1 = forward ? fillSpaceBounds.maxX : fillSpaceBounds.minX;
    const rowPoints = sampleSegment(
      { x: x0, y },
      { x: x1, y },
      maxLen,
    ).map((point) => rotatePoint(point, center, angleRad));

    for (const point of rowPoints) {
      points.push(roundPoint(point));
    }
  }

  const isAxisAligned = Math.abs(angleRad) < 1e-8 || Math.abs(Math.abs(angleRad) - Math.PI) < 1e-8;
  const normalizedPoints = isAxisAligned
    ? points.map((point) => ({
        x: clamp(point.x, bounds.x, bounds.x + bounds.width),
        y: clamp(point.y, bounds.y, bounds.y + bounds.height),
      }))
    : points;

  return {
    points: normalizedPoints,
    rowCount: rowYValues.length,
  };
}

export function rotatePoint(point: Point2D, center: Point2D, angleRad: number): Point2D {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function inverseRotatePoint(point: Point2D, center: Point2D, angleRad: number): Point2D {
  return rotatePoint(point, center, -angleRad);
}

function rotatedBounds(
  bounds: { x: number; y: number; width: number; height: number },
  center: Point2D,
  angleRad: number,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const corners = [
    { x: bounds.x, y: bounds.y },
    { x: bounds.x + bounds.width, y: bounds.y },
    { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
    { x: bounds.x, y: bounds.y + bounds.height },
  ].map((point) => rotatePoint(point, center, angleRad));

  return {
    minX: Math.min(...corners.map((point) => point.x)),
    minY: Math.min(...corners.map((point) => point.y)),
    maxX: Math.max(...corners.map((point) => point.x)),
    maxY: Math.max(...corners.map((point) => point.y)),
  };
}

function buildRowYValues(minY: number, maxY: number, spacing: number): number[] {
  const rows: number[] = [];
  let y = minY;
  const epsilon = spacing * 0.25;
  while (y <= maxY + epsilon) {
    rows.push(Math.min(y, maxY));
    y += spacing;
  }
  if (rows.length === 0) {
    rows.push(minY);
  }
  return rows;
}

function sampleSegment(start: Point2D, end: Point2D, maxLength: number): Point2D[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return [start];

  const segments = Math.max(1, Math.ceil(distance / maxLength));
  const points: Point2D[] = [];
  for (let index = 0; index <= segments; index++) {
    const t = index / segments;
    points.push({
      x: start.x + dx * t,
      y: start.y + dy * t,
    });
  }
  return points;
}

function insetBounds(
  bounds: { x: number; y: number; width: number; height: number },
  margin: number,
): { x: number; y: number; width: number; height: number } {
  return {
    x: bounds.x + margin,
    y: bounds.y + margin,
    width: Math.max(0, bounds.width - margin * 2),
    height: Math.max(0, bounds.height - margin * 2),
  };
}

function normalizeAngleDeg(angleDeg: number): number {
  const normalized = angleDeg % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

function degreesToRadians(value: number): number {
  return (value * Math.PI) / 180;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundPoint(point: Point2D): Point2D {
  return {
    x: roundTo(point.x, 4),
    y: roundTo(point.y, 4),
  };
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function deriveFillSpacing(operation: StitchOperation, defaultSpacing: number): number {
  const density = operation.stitchSettings.density;
  if (typeof density !== 'number' || !Number.isFinite(density) || density <= 0) {
    return Math.max(0.05, defaultSpacing);
  }

  const normalized = 0.45 / density;
  return Math.max(0.15, Math.min(1.2, defaultSpacing * normalized));
}

function isZeroDegreeFill(angleDeg: number): boolean {
  const normalized = normalizeAngleDeg(angleDeg);
  return Math.abs(normalized) < 1e-8 || Math.abs(normalized - 360) < 1e-8;
}

function isPathAwareFatalWarning(warning: string): boolean {
  return warning.includes('Unsupported path command') || warning.includes('Unknown path command');
}

function clipPathDataToRotatedScanlineSegments(
  pathData: string,
  options: {
    spacingMm: number;
    marginMm: number;
    angleDeg: number;
    center: Point2D;
    fillRule?: CompoundFillRule;
    counterClearanceMm?: number;
    targetBounds?: {
      x: number;
      y: number;
      width: number;
      height: number;
    };
  },
): {
  segments: Array<{ y: number; x1: number; x2: number }>;
  warnings: string[];
} {
  const flatten = flattenSvgPathData(pathData);
  const normalized = normalizeRings(flatten.rings);
  const sourceRings = options.targetBounds
    ? fitRingsToBounds(normalized.rings, options.targetBounds)
    : normalized.rings;
  const fillRule: CompoundFillRule = options.fillRule ?? 'independent';
  const clippedRings = fillRule === 'even-odd' && (options.counterClearanceMm ?? 0) > 0
    ? applyEvenOddCounterClearance(sourceRings, options.counterClearanceMm ?? 0)
    : sourceRings;
  const rotatedRings = rotateRings(clippedRings, options.center, -options.angleDeg);
  const segments = generateClippedScanlineSegments(rotatedRings, {
    spacingMm: options.spacingMm,
    marginMm: options.marginMm,
    fillRule,
  });

  const normalizedWarnings = fillRule === 'even-odd'
    ? normalized.warnings.filter(
        (warning) => warning !== 'Compound paths are approximated as independent filled rings.',
      )
    : normalized.warnings;

  return {
    segments,
    warnings: dedupeWarnings([...flatten.warnings, ...normalizedWarnings]),
  };
}

function rotatePoints(points: Point2D[], center: Point2D, angleDeg: number): Point2D[] {
  return points.map((point) => {
    const rotated = rotateGeometryPoint(point, center, angleDeg);
    return {
      ...roundPoint(rotated),
      ...(point.jump ? { jump: true } : {}),
    };
  });
}

function smallDetailOutlinePoints(
  pathData: string,
  options: {
    targetBounds?: { x: number; y: number; width: number; height: number };
    maxStitchLengthMm: number;
    skipCounterRings?: boolean;
  },
): Point2D[] {
  const flatten = flattenSvgPathData(pathData);
  const normalized = normalizeRings(flatten.rings);
  const rings = options.targetBounds
    ? fitRingsToBounds(normalized.rings, options.targetBounds)
    : normalized.rings;
  const detailRings = rings
    .filter((ring) => isSmallDetailRing(ring) && !(options.skipCounterRings && isOddDepthCounterRing(ring, rings)))
    .sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))
    .slice(0, 24);
  return detailRings.flatMap((ring) => sampleRingOutline(ring, options.maxStitchLengthMm));
}

function smallDetailFillPoints(
  pathData: string,
  options: {
    targetBounds?: { x: number; y: number; width: number; height: number };
    maxStitchLengthMm: number;
    skipCounterRings?: boolean;
  },
): Point2D[] {
  const flatten = flattenSvgPathData(pathData);
  const normalized = normalizeRings(flatten.rings);
  const rings = options.targetBounds
    ? fitRingsToBounds(normalized.rings, options.targetBounds)
    : normalized.rings;
  const detailRings = rings
    .filter((ring) => isSmallDetailRing(ring)
      && !(options.skipCounterRings && (isOddDepthCounterRing(ring, rings) || ringOwnsOddDepthCounter(ring, rings))))
    .sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))
    .slice(0, 24);

  return detailRings.flatMap((ring) => {
    const segments = generateClippedScanlineSegments([ring], {
      spacingMm: 0.18,
      marginMm: 0,
      fillRule: 'independent',
    });
    const result = segmentsToSerpentinePoints(segments, options.maxStitchLengthMm);
    if (result.points.length > 0) {
      result.points[0].jump = true;
    }
    return result.points;
  });
}

export function logoOutlinePoints(
  pathData: string,
  options: {
    targetBounds?: { x: number; y: number; width: number; height: number };
    maxStitchLengthMm: number;
    skipCounterRings?: boolean;
  },
): Point2D[] {
  const flatten = flattenSvgPathData(pathData);
  const normalized = normalizeRings(flatten.rings);
  const rings = options.targetBounds
    ? fitRingsToBounds(normalized.rings, options.targetBounds)
    : normalized.rings;
  const outlineRings = rings
    .filter((ring) => Math.abs(signedArea(ring)) >= 0.12
      && !(options.skipCounterRings && isOddDepthCounterRing(ring, rings)))
    .sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))
    .slice(0, 48);
  return outlineRings.flatMap((ring) => sampleRingOutline(ring, options.maxStitchLengthMm));
}

function largeThinLogoStrokeContourPoints(
  pathData: string,
  options: {
    targetBounds?: { x: number; y: number; width: number; height: number };
    maxStitchLengthMm: number;
    skipCounterParentRings?: boolean;
  },
): Point2D[] {
  const flatten = flattenSvgPathData(pathData);
  const normalized = normalizeRings(flatten.rings);
  const rings = options.targetBounds
    ? fitRingsToBounds(normalized.rings, options.targetBounds)
    : normalized.rings;

  return rings
    .filter((ring) => isLargeThinLogoStrokeRing(ring)
      && !(options.skipCounterParentRings && ringOwnsOddDepthCounter(ring, rings)))
    .sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))
    .slice(0, 8)
    .flatMap((ring) => sampleStrokeContourPasses(ring, options.maxStitchLengthMm));
}

function isSmallDetailRing(ring: Point[]): boolean {
  const bounds = boundsOfPoints(ring);
  const areaMm2 = Math.abs(signedArea(ring));
  const maxDimension = Math.max(bounds.width, bounds.height);
  return areaMm2 >= 0.08 && areaMm2 <= 18 && maxDimension <= 8;
}

function isLargeThinLogoStrokeRing(ring: Point[]): boolean {
  const bounds = boundsOfPoints(ring);
  const areaMm2 = Math.abs(signedArea(ring));
  const boundsAreaMm2 = Math.max(0.01, bounds.width * bounds.height);
  const maxDimension = Math.max(bounds.width, bounds.height);
  const minDimension = Math.min(bounds.width, bounds.height);
  const perimeterMm = ringPerimeter(ring);

  return areaMm2 >= 8
    && perimeterMm >= 24
    && maxDimension >= 18
    && minDimension >= 6
    && areaMm2 / boundsAreaMm2 <= 0.14;
}

function sampleRingOutline(ring: Point[], maxStitchLengthMm: number): Point2D[] {
  const points: Point2D[] = [];
  const spacing = Math.max(0.2, maxStitchLengthMm);
  let distanceSinceLastPoint = 0;

  if (ring.length > 0) {
    points.push(roundPoint(ring[0]));
  }

  for (let index = 0; index < ring.length - 1; index++) {
    const start = ring[index];
    const end = ring[index + 1];
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length < 0.001) continue;

    let nextDistance = spacing - distanceSinceLastPoint;
    while (nextDistance <= length) {
      const t = nextDistance / length;
      points.push(roundPoint({
        x: start.x + (end.x - start.x) * t,
        y: start.y + (end.y - start.y) * t,
      }));
      nextDistance += spacing;
    }
    distanceSinceLastPoint = (distanceSinceLastPoint + length) % spacing;
  }

  const last = ring[ring.length - 1];
  const previous = points[points.length - 1];
  if (last && previous && Math.hypot(last.x - previous.x, last.y - previous.y) > spacing * 0.5) {
    points.push(roundPoint(last));
  }

  if (points.length > 0) {
    points[0].jump = true;
  }
  return points;
}

function sampleStrokeContourPasses(ring: Point[], maxStitchLengthMm: number): Point2D[] {
  const areaMm2 = Math.abs(signedArea(ring));
  const perimeterMm = Math.max(0.01, ringPerimeter(ring));
  const strokeWidthMm = clamp((2 * areaMm2) / perimeterMm, 0.55, 2.4);
  const passSpacingMm = 0.22;
  const passCount = Math.max(3, Math.min(9, Math.ceil(strokeWidthMm / passSpacingMm)));
  const center = ringCenter(ring);
  const midpoint = (passCount - 1) / 2;

  const points: Point2D[] = [];
  for (let pass = 0; pass < passCount; pass++) {
    const offsetMm = (pass - midpoint) * passSpacingMm;
    const offsetRing = offsetRingRadially(ring, center, offsetMm);
    points.push(...sampleRingOutline(offsetRing, maxStitchLengthMm));
  }
  return points;
}

function ringPerimeter(ring: Point[]): number {
  let perimeter = 0;
  for (let index = 0; index < ring.length - 1; index++) {
    perimeter += Math.hypot(ring[index + 1].x - ring[index].x, ring[index + 1].y - ring[index].y);
  }
  return perimeter;
}

function ringCenter(ring: Point[]): Point {
  const bounds = boundsOfPoints(ring);
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
}

function offsetRingRadially(ring: Point[], center: Point, offsetMm: number): Point[] {
  return ring.map((point) => {
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.001) return point;
    return {
      x: point.x + (dx / length) * offsetMm,
      y: point.y + (dy / length) * offsetMm,
    };
  });
}

function countJumpStarts(points: Point2D[]): number {
  return points.filter((point) => point.jump).length;
}

function segmentsToSerpentinePoints(
  segments: Array<{ y: number; x1: number; x2: number }>,
  maxStitchLengthMm: number,
): FillGenerationResult {
  const points: Point2D[] = [];
  const rows = groupSegmentsByRow(segments);

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    const forward = rowIndex % 2 === 0;
    const rowSegments = forward ? row : [...row].reverse();

    for (const segment of rowSegments) {
      const start = forward
        ? { x: segment.x1, y: segment.y }
        : { x: segment.x2, y: segment.y };
      const end = forward
        ? { x: segment.x2, y: segment.y }
        : { x: segment.x1, y: segment.y };

      const sampled = sampleSegment(start, end, Math.max(0.1, maxStitchLengthMm));
      for (const [pointIndex, point] of sampled.entries()) {
        const rounded = roundPoint(point);
        if (pointIndex === 0 && points.length > 0) {
          rounded.jump = true;
        }
        const previous = points[points.length - 1];
        if (!previous || Math.abs(previous.x - rounded.x) > 1e-9 || Math.abs(previous.y - rounded.y) > 1e-9) {
          points.push(rounded);
        }
      }
    }
  }

  return {
    points,
    rowCount: rows.length,
  };
}

function groupSegmentsByRow(
  segments: Array<{ y: number; x1: number; x2: number }>,
): Array<Array<{ y: number; x1: number; x2: number }>> {
  const rows = new Map<number, Array<{ y: number; x1: number; x2: number }>>();

  for (const segment of segments) {
    const key = roundTo(segment.y, 6);
    const row = rows.get(key) ?? [];
    row.push(segment);
    rows.set(key, row);
  }

  return [...rows.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, row]) => row.sort((a, b) => a.x1 - b.x1));
}

function dedupeWarnings(warnings: string[]): string[] {
  return [...new Set(warnings.map((warning) => warning.trim()).filter(Boolean))];
}
