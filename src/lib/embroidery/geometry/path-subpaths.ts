import { flattenPath, type Point } from '@/lib/processing/svg-path';

export interface ExtractedSubpath {
  id: string;
  points: Array<{ x: number; y: number }>;
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  lengthMm: number;
  isClosed: boolean;
  warnings: string[];
}

export interface ExtractOpenSubpathsOptions {
  curveToleranceMm?: number;
  minLengthMm?: number;
  scaleMm?: {
    x: number;
    y: number;
  };
}

const CLOSED_EPSILON_MM = 0.01;

export function extractOpenSubpathsFromPathData(
  pathData: string,
  options: ExtractOpenSubpathsOptions = {},
): ExtractedSubpath[] {
  return extractSubpathsFromPathData(pathData, options)
    .filter((subpath) => !subpath.isClosed && subpath.lengthMm >= (options.minLengthMm ?? 0));
}

export function extractSubpathsFromPathData(
  pathData: string,
  options: ExtractOpenSubpathsOptions = {},
): ExtractedSubpath[] {
  const scaleX = options.scaleMm?.x ?? 1;
  const scaleY = options.scaleMm?.y ?? 1;
  const avgScale = Math.max((Math.abs(scaleX) + Math.abs(scaleY)) / 2, 0.0001);
  const toleranceSourceUnits = typeof options.curveToleranceMm === 'number'
    ? Math.max(0.01, options.curveToleranceMm / avgScale)
    : 0.25;

  const polylines = flattenPath(pathData, toleranceSourceUnits);

  return polylines
    .map((polyline, index) => toExtractedSubpath(polyline, index + 1, scaleX, scaleY));
}

function toExtractedSubpath(
  polyline: Point[],
  index: number,
  scaleX: number,
  scaleY: number,
): ExtractedSubpath {
  const points = polyline.map((point) => ({
    x: roundTo(point.x * scaleX, 3),
    y: roundTo(point.y * scaleY, 3),
  }));

  const bounds = boundsFromPoints(points);
  const lengthMm = roundTo(measurePolylineLength(points), 3);
  const isClosed = points.length >= 3 && arePointsNear(points[0], points[points.length - 1], CLOSED_EPSILON_MM);

  return {
    id: `subpath:${index}`,
    points,
    bounds,
    lengthMm,
    isClosed,
    warnings: [],
  };
}

function boundsFromPoints(points: Array<{ x: number; y: number }>): { x: number; y: number; width: number; height: number } {
  if (points.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }

  return {
    x: roundTo(minX, 3),
    y: roundTo(minY, 3),
    width: roundTo(Math.max(0, maxX - minX), 3),
    height: roundTo(Math.max(0, maxY - minY), 3),
  };
}

function measurePolylineLength(points: Array<{ x: number; y: number }>): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

function arePointsNear(a: { x: number; y: number }, b: { x: number; y: number }, epsilon: number): boolean {
  return Math.abs(a.x - b.x) <= epsilon && Math.abs(a.y - b.y) <= epsilon;
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}
