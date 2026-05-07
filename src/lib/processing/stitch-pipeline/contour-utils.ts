import type { Point, ClassifiedContour } from './types';

export function signedArea(points: Point[]): number {
  if (points.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < points.length - 1; i++) {
    area += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
  }
  area += points[points.length - 1].x * points[0].y - points[0].x * points[points.length - 1].y;
  return area / 2;
}

export function isOuterContour(points: Point[]): boolean {
  return signedArea(points) > 0;
}

function contourCentroid(points: Point[]): Point {
  let cx = 0, cy = 0;
  for (const p of points) { cx += p.x; cy += p.y; }
  const n = points.length || 1;
  return { x: cx / n, y: cy / n };
}

function pointInPolygon(pt: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    if ((polygon[i].y > pt.y) !== (polygon[j].y > pt.y) &&
        pt.x < (polygon[j].x - polygon[i].x) * (pt.y - polygon[i].y) / (polygon[j].y - polygon[i].y) + polygon[i].x) {
      inside = !inside;
    }
  }
  return inside;
}

export function classifyContours(polylines: Point[][]): ClassifiedContour[] {
  const withArea = polylines.map(points => ({
    points,
    absArea: Math.abs(signedArea(points)),
    area: signedArea(points),
  }));

  withArea.sort((a, b) => b.absArea - a.absArea);

  return withArea.map((entry, i) => {
    const center = contourCentroid(entry.points);
    let depth = 0;
    for (let j = 0; j < i; j++) {
      if (pointInPolygon(center, withArea[j].points)) {
        depth++;
      }
    }
    return {
      points: entry.points,
      isOuter: depth % 2 === 0,
      area: entry.area,
    };
  });
}

export function getOuterContours(polylines: Point[][]): Point[][] {
  return classifyContours(polylines)
    .filter(c => c.isOuter)
    .map(c => c.points);
}

export function getHoles(polylines: Point[][]): Point[][] {
  return classifyContours(polylines)
    .filter(c => !c.isOuter)
    .map(c => c.points);
}
