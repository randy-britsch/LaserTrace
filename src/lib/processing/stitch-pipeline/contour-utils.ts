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

export function classifyContours(polylines: Point[][]): ClassifiedContour[] {
  const classified = polylines.map(points => {
    const area = signedArea(points);
    return {
      points,
      isOuter: area > 0,
      area,
    };
  });

  // Ink/Stitch fallback: sort by absolute area descending, largest is always outer
  classified.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  if (classified.length > 0) {
    classified[0].isOuter = true;
    for (let i = 1; i < classified.length; i++) {
      if (classified[i].area === 0) {
        classified[i].isOuter = false;
      }
    }
  }

  return classified;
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
