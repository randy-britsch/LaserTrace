import { flattenPath, type Point } from './processing/svg-path';

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface SubpathSummary {
  area: number;
  aspectRatio: number;
  bounds: Bounds;
  bboxArea: number;
  fillRatio: number;
  maxDim: number;
  perimeter: number;
}

interface PrimaryPathRegion {
  bounds: Bounds;
  depth: number;
  pathData: string;
}

function extractPathD(pathElement: string): string | null {
  return pathElement.match(/\bd\s*=\s*"([^"]*)"/i)?.[1] ?? null;
}

function splitSvgSubpaths(d: string): string[] {
  return d.split(/(?=M)/g).map(part => part.trim()).filter(Boolean);
}

function polygonArea(points: readonly Point[]): number {
  let area = 0;
  for (let index = 0; index < points.length - 1; index++) {
    area += points[index].x * points[index + 1].y - points[index + 1].x * points[index].y;
  }
  return area / 2;
}

function polylinePerimeter(points: readonly Point[]): number {
  let perimeter = 0;
  for (let index = 1; index < points.length; index++) {
    perimeter += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
  }
  return perimeter;
}

function summarizeSubpath(d: string): SubpathSummary | null {
  const points = flattenPath(d, 0.75).flat();
  if (points.length < 4) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }

  const bboxW = maxX - minX;
  const bboxH = maxY - minY;
  const bboxArea = bboxW * bboxH;
  if (bboxW <= 0 || bboxH <= 0 || bboxArea <= 0) return null;

  const area = Math.abs(polygonArea(points));
  const perimeter = polylinePerimeter(points);
  const maxDim = Math.max(bboxW, bboxH);
  const minDim = Math.max(0.001, Math.min(bboxW, bboxH));
  return {
    area,
    aspectRatio: maxDim / minDim,
    bounds: { minX, minY, maxX, maxY },
    bboxArea,
    fillRatio: area / bboxArea,
    maxDim,
    perimeter,
  };
}

function polygonCentroid(points: readonly Point[]): Point {
  const area = polygonArea(points);
  if (Math.abs(area) < 1e-9) {
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
  }

  let x = 0;
  let y = 0;
  for (let index = 0; index < points.length - 1; index++) {
    const current = points[index];
    const next = points[index + 1];
    const cross = current.x * next.y - next.x * current.y;
    x += (current.x + next.x) * cross;
    y += (current.y + next.y) * cross;
  }
  const factor = 1 / (6 * area);
  return { x: x * factor, y: y * factor };
}

function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const current = polygon[index];
    const prior = polygon[previous];
    if ((current.y > point.y) === (prior.y > point.y)) continue;
    const xAtY = ((prior.x - current.x) * (point.y - current.y)) / (prior.y - current.y) + current.x;
    if (point.x < xAtY) inside = !inside;
  }
  return inside;
}

function pointsToClosedPathData(points: readonly Point[]): string {
  return points.length === 0
    ? ''
    : `M ${points.map(point => `${point.x} ${point.y}`).join(' L ')} Z`;
}

function paddedBoundsContainMostOfBounds(bounds: Bounds, container: Bounds, padding: number, minRatio: number): boolean {
  const minX = Math.max(bounds.minX, container.minX - padding);
  const minY = Math.max(bounds.minY, container.minY - padding);
  const maxX = Math.min(bounds.maxX, container.maxX + padding);
  const maxY = Math.min(bounds.maxY, container.maxY + padding);
  const overlapWidth = Math.max(0, maxX - minX);
  const overlapHeight = Math.max(0, maxY - minY);
  const boundsArea = Math.max(1, (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY));
  return (overlapWidth * overlapHeight) / boundsArea >= minRatio;
}

function collectPrimaryPathRegions(pathElements: readonly string[]): PrimaryPathRegion[] {
  const rings = pathElements.flatMap(pathElement => {
    const d = extractPathD(pathElement);
    return d ? splitSvgSubpaths(d) : [];
  }).flatMap(pathData => flattenPath(pathData, 0.75)
    .filter(points => points.length >= 4)
    .map(points => ({ points, pathData, area: Math.abs(polygonArea(points)) })));

  return rings.flatMap(ring => {
    const probe = polygonCentroid(ring.points);
    const depth = rings.filter(candidate => (
      candidate !== ring
      && candidate.area > ring.area
      && pointInPolygon(probe, candidate.points)
    )).length;
    const summary = summarizeSubpath(pointsToClosedPathData(ring.points));
    return summary ? [{ bounds: summary.bounds, depth, pathData: ring.pathData }] : [];
  });
}

export function shouldDiscardBroadSourceInkComponent(
  isBroadComponent: boolean,
  hasProtectedFeatureInk: boolean,
  isFlatOutlinedIllustration: boolean,
): boolean {
  return isBroadComponent && !hasProtectedFeatureInk && !isFlatOutlinedIllustration;
}

export function reconcileRecoveredDetailsWithCounters(
  primaryPathElements: readonly string[],
  recoveredPathElements: readonly string[],
): string[] {
  const primaryRegions = collectPrimaryPathRegions(primaryPathElements);
  const counterRegions = primaryRegions.filter(region => region.depth % 2 === 1);
  const primaryGlyphRegions = primaryRegions.filter(region => region.depth % 2 === 0);
  return recoveredPathElements.flatMap(pathElement => {
    const d = extractPathD(pathElement);
    const summary = d ? summarizeSubpath(d) : null;
    if (!summary) return [pathElement];

    if (counterRegions.some(counter => (
      paddedBoundsContainMostOfBounds(summary.bounds, counter.bounds, 1, 0.9)
    ))) return [];

    const duplicatesPrimaryGlyph = primaryGlyphRegions.some(region => {
      const width = region.bounds.maxX - region.bounds.minX;
      const height = region.bounds.maxY - region.bounds.minY;
      return width <= height * 3
        && paddedBoundsContainMostOfBounds(summary.bounds, region.bounds, 2, 0.8)
        && paddedBoundsContainMostOfBounds(region.bounds, summary.bounds, 2, 0.8);
    });
    return duplicatesPrimaryGlyph ? [] : [pathElement];
  });
}

export function isCompactCartoonSourceOutlinePath(pathElement: string, imageWidth: number, imageHeight: number): boolean {
  const d = extractPathD(pathElement);
  if (!d) return false;

  const summary = summarizeSubpath(d);
  if (!summary) return false;

  const minImageDim = Math.min(imageWidth, imageHeight);
  return summary.maxDim >= minImageDim * 0.14
    && summary.maxDim <= minImageDim * 0.24
    && summary.aspectRatio <= 2.5;
}