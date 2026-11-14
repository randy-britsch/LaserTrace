import type { Point } from './svg-path';

const MAX_DISTANCE_CHECKS = 5_000_000;

export interface SampledPolylineCoverage {
  sampleCount: number;
  samplesBeyondTolerance: number;
  maxSampleDistanceMm: number;
}

/**
 * Compare source centerlines with retained centerlines at evenly spaced samples.
 * This checks geometry only, not whether stitches cover or secure it.
 */
export function auditPolylineCoverage(
  source: Point[][],
  retained: Point[][],
  toleranceMm: number,
  sampleSpacingMm: number,
): SampledPolylineCoverage[] {
  if (!Number.isFinite(toleranceMm) || toleranceMm < 0
    || !Number.isFinite(sampleSpacingMm) || sampleSpacingMm <= 0) {
    throw new Error('Polyline coverage requires a nonnegative tolerance and positive sample spacing.');
  }
  for (const polyline of [...source, ...retained]) {
    if (polyline.length < 2 || polyline.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      throw new Error('Polyline coverage requires finite paths with at least two points.');
    }
  }
  const segments = retained.flatMap(polyline => polyline.slice(1).map((end, index) => ({
    start: polyline[index],
    end,
  })));
  if (segments.length === 0) {
    throw new Error('Polyline coverage requires at least one retained segment.');
  }
  if (segments.some(({ start, end }) => !Number.isFinite(
    (end.x - start.x) ** 2 + (end.y - start.y) ** 2,
  ))) {
    throw new Error('Polyline coverage cannot measure a retained segment of this magnitude.');
  }

  let checks = 0;
  return source.map(polyline => {
    const result: SampledPolylineCoverage = { sampleCount: 0, samplesBeyondTolerance: 0, maxSampleDistanceMm: 0 };
    for (let index = 1; index < polyline.length; index++) {
      const start = polyline[index - 1];
      const end = polyline[index];
      const sampleCount = Math.max(1, Math.ceil(Math.hypot(end.x - start.x, end.y - start.y) / sampleSpacingMm));
      checks += (sampleCount + 1) * segments.length;
      if (!Number.isSafeInteger(checks) || checks > MAX_DISTANCE_CHECKS) {
        throw new Error('Polyline coverage exceeds the research comparison limit.');
      }
      for (let sample = 0; sample <= sampleCount; sample++) {
        const ratio = sample / sampleCount;
        const point = {
          x: start.x + (end.x - start.x) * ratio,
          y: start.y + (end.y - start.y) * ratio,
        };
        let nearest = Infinity;
        for (const segment of segments) {
          const dx = segment.end.x - segment.start.x;
          const dy = segment.end.y - segment.start.y;
          const lengthSquared = dx * dx + dy * dy;
          const projectionValue = lengthSquared === 0 ? 0
            : ((point.x - segment.start.x) * dx + (point.y - segment.start.y) * dy) / lengthSquared;
          if (!Number.isFinite(projectionValue)) {
            throw new Error('Polyline coverage cannot measure coordinates of this magnitude.');
          }
          const projection = Math.max(0, Math.min(1, projectionValue));
          const distance = Math.hypot(
            point.x - segment.start.x - projection * dx,
            point.y - segment.start.y - projection * dy,
          );
          if (!Number.isFinite(distance)) {
            throw new Error('Polyline coverage cannot measure coordinates of this magnitude.');
          }
          nearest = Math.min(nearest, distance);
        }
        result.sampleCount++;
        if (nearest > toleranceMm) result.samplesBeyondTolerance++;
        result.maxSampleDistanceMm = Math.max(result.maxSampleDistanceMm, nearest);
      }
    }
    return result;
  });
}
