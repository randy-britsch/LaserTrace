import type { EmbroideryObject } from './object-model';

export interface LineArtFragmentCleanupOptions {
  enabled?: boolean;
  minFragmentLengthMm?: number;
  maxMergeEndpointDistanceMm?: number;
  maxMergeAngleDeltaDeg?: number;
  maxObjects?: number;
}

export interface LineArtFragmentCleanupResult {
  objects: EmbroideryObject[];
  summary: {
    removedShortFragmentCount: number;
    mergedFragmentCount: number;
    inputRunningCount: number;
    outputRunningCount: number;
  };
  warnings: string[];
}

const DEFAULT_OPTIONS: Required<LineArtFragmentCleanupOptions> = {
  enabled: true,
  minFragmentLengthMm: 1.5,
  maxMergeEndpointDistanceMm: 2,
  maxMergeAngleDeltaDeg: 25,
  maxObjects: 500,
};

export function cleanupLineArtFragments(
  objects: EmbroideryObject[],
  options: LineArtFragmentCleanupOptions = {},
): LineArtFragmentCleanupResult {
  const cfg = { ...DEFAULT_OPTIONS, ...options };
  if (!cfg.enabled || objects.length === 0) {
    return {
      objects,
      summary: {
        removedShortFragmentCount: 0,
        mergedFragmentCount: 0,
        inputRunningCount: countRecoveredRunning(objects),
        outputRunningCount: countRecoveredRunning(objects),
      },
      warnings: [],
    };
  }

  const preserved: EmbroideryObject[] = [];
  const candidates: EmbroideryObject[] = [];
  for (const object of objects) {
    if (!isRecoveredRunningCandidate(object) || !object.geometry.points || object.geometry.points.length < 2) {
      preserved.push(object);
      continue;
    }
    candidates.push(cloneObject(object));
  }

  const inputRunningCount = candidates.length;
  const working = candidates
    .slice(0, cfg.maxObjects)
    .sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id));

  let removedShortFragmentCount = 0;
  const filtered: EmbroideryObject[] = [];
  for (const object of working) {
    if (pathLengthMm(object) < cfg.minFragmentLengthMm) {
      removedShortFragmentCount++;
      continue;
    }
    filtered.push(object);
  }

  let mergedFragmentCount = 0;
  const merged: EmbroideryObject[] = [];
  const remaining = filtered.slice();

  while (remaining.length > 0) {
    let current = remaining.shift() as EmbroideryObject;

    let mergedThisRound = true;
    while (mergedThisRound) {
      mergedThisRound = false;
      let bestIndex = -1;
      let bestCandidate: { distance: number; currentReversed: boolean; nextReversed: boolean } | null = null;

      for (let i = 0; i < remaining.length; i++) {
        const candidate = remaining[i];
        const mergeCandidate = evaluateMerge(current, candidate);
        if (!mergeCandidate) continue;
        if (mergeCandidate.distance > cfg.maxMergeEndpointDistanceMm) continue;
        if (mergeCandidate.angleDeltaDeg > cfg.maxMergeAngleDeltaDeg) continue;

        if (
          !bestCandidate
          || mergeCandidate.distance < bestCandidate.distance
          || (mergeCandidate.distance === bestCandidate.distance && compareObjects(candidate, remaining[bestIndex]) < 0)
        ) {
          bestIndex = i;
          bestCandidate = {
            distance: mergeCandidate.distance,
            currentReversed: mergeCandidate.currentReversed,
            nextReversed: mergeCandidate.nextReversed,
          };
        }
      }

      if (bestCandidate && bestIndex >= 0) {
        current = mergeObjects(current, remaining.splice(bestIndex, 1)[0], bestCandidate.currentReversed, bestCandidate.nextReversed);
        mergedFragmentCount++;
        mergedThisRound = true;
      }
    }

    merged.push(current);
  }

  const summary = {
    removedShortFragmentCount,
    mergedFragmentCount,
    inputRunningCount,
    outputRunningCount: merged.length,
  };
  const warnings = buildWarnings(summary);
  const objectsOut = [...merged, ...preserved].sort(compareObjects);

  return {
    objects: objectsOut.map((object) => attachCleanupSummary(object, summary)),
    summary,
    warnings,
  };
}

function isRecoveredRunningCandidate(object: EmbroideryObject): boolean {
  return object.recovery?.recoveredAs === 'line-art-running' && object.source.kind === 'centerline';
}

function countRecoveredRunning(objects: EmbroideryObject[]): number {
  return objects.filter(isRecoveredRunningCandidate).length;
}

function pathLengthMm(object: EmbroideryObject): number {
  const points = object.geometry.points ?? [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

function headingAtStart(points: Array<{ x: number; y: number }>): number {
  return Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x);
}

function headingAtEnd(points: Array<{ x: number; y: number }>): number {
  const last = points.length - 1;
  return Math.atan2(points[last].y - points[last - 1].y, points[last].x - points[last - 1].x);
}

function evaluateMerge(current: EmbroideryObject, next: EmbroideryObject): { distance: number; angleDeltaDeg: number; currentReversed: boolean; nextReversed: boolean } | null {
  const currentPoints = current.geometry.points;
  const nextPoints = next.geometry.points;
  if (!currentPoints || !nextPoints || currentPoints.length < 2 || nextPoints.length < 2) return null;

  const combos = [
    { currentReversed: false, nextReversed: false },
    { currentReversed: false, nextReversed: true },
    { currentReversed: true, nextReversed: false },
    { currentReversed: true, nextReversed: true },
  ];

  let best: { distance: number; angleDeltaDeg: number; currentReversed: boolean; nextReversed: boolean } | null = null;
  for (const combo of combos) {
    const a = combo.currentReversed ? currentPoints.slice().reverse() : currentPoints;
    const b = combo.nextReversed ? nextPoints.slice().reverse() : nextPoints;
    const distance = pointDistance(a[a.length - 1], b[0]);
    const angleDeltaDeg = angleDeltaDegrees(headingAtEnd(a), headingAtStart(b));
    if (
      !best
      || distance < best.distance
      || (distance === best.distance && angleDeltaDeg < best.angleDeltaDeg)
    ) {
      best = { distance, angleDeltaDeg, ...combo };
    }
  }

  return best;
}

function mergeObjects(
  current: EmbroideryObject,
  next: EmbroideryObject,
  currentReversed: boolean,
  nextReversed: boolean,
): EmbroideryObject {
  const currentPoints = currentReversed ? current.geometry.points!.slice().reverse() : current.geometry.points!.slice();
  const nextPoints = nextReversed ? next.geometry.points!.slice().reverse() : next.geometry.points!.slice();
  const mergedPoints = currentPoints.concat(nextPoints);
  const bounds = boundsFromPoints(mergedPoints);

  return {
    ...current,
    geometry: {
      ...current.geometry,
      points: mergedPoints,
      bounds,
      areaMm2: 0,
      minWidthMm: Math.min(bounds.width, bounds.height),
      maxWidthMm: Math.max(bounds.width, bounds.height),
    },
    warnings: dedupe([...current.warnings, ...next.warnings]),
  };
}

function attachCleanupSummary(
  object: EmbroideryObject,
  summary: LineArtFragmentCleanupResult['summary'],
): EmbroideryObject {
  if (!isRecoveredRunningCandidate(object)) return object;
  return {
    ...object,
    recovery: {
      ...object.recovery,
      cleanup: summary,
    },
  };
}

function buildWarnings(summary: LineArtFragmentCleanupResult['summary']): string[] {
  const warnings: string[] = [];
  if (summary.removedShortFragmentCount > 0) {
    warnings.push(`Removed ${summary.removedShortFragmentCount} very short recovered line-art fragments.`);
  }
  if (summary.mergedFragmentCount > 0) {
    warnings.push(`Merged ${summary.mergedFragmentCount} recovered line-art fragments.`);
  }
  if (summary.inputRunningCount !== summary.outputRunningCount) {
    warnings.push(`Running paths after cleanup: ${summary.outputRunningCount}`);
  }
  return warnings;
}

function boundsFromPoints(points: Array<{ x: number; y: number }>): { x: number; y: number; width: number; height: number } {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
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

function angleDeltaDegrees(a: number, b: number): number {
  const delta = Math.abs(((b - a + Math.PI) % (2 * Math.PI)) - Math.PI);
  return (delta * 180) / Math.PI;
}

function pointDistance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function compareObjects(a: EmbroideryObject, b: EmbroideryObject): number {
  const orderDelta = (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER);
  if (orderDelta !== 0) return orderDelta;
  return a.id.localeCompare(b.id);
}

function cloneObject(object: EmbroideryObject): EmbroideryObject {
  return {
    ...object,
    source: { ...object.source },
    color: { ...object.color },
    geometry: {
      ...object.geometry,
      points: object.geometry.points?.map((point) => ({ ...point })),
      bounds: { ...object.geometry.bounds },
    },
    recovery: object.recovery ? { ...object.recovery } : undefined,
    stitch: { ...object.stitch },
    warnings: object.warnings.slice(),
  };
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}
