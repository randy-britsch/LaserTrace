import type { EmbroideryObject } from './object-model';

export interface OrderedRunningObject {
  object: EmbroideryObject;
  reversed: boolean;
}

export interface LineArtOrderingOptions {
  enabled?: boolean;
  maxObjects?: number;
  preferTopToBottom?: boolean;
  nearestNeighborWindow?: number;
}

export interface RunningOrderMetrics {
  objectCount: number;
  estimatedTravelMm: number;
  estimatedLongJumpCount: number;
}

const DEFAULT_OPTIONS: Required<LineArtOrderingOptions> = {
  enabled: true,
  maxObjects: 500,
  preferTopToBottom: true,
  nearestNeighborWindow: 32,
};

const LONG_JUMP_THRESHOLD_MM = 8;

export function orderRunningObjectsForLineArt(
  objects: EmbroideryObject[],
  options: LineArtOrderingOptions = {},
): OrderedRunningObject[] {
  const cfg = { ...DEFAULT_OPTIONS, ...options };
  const running = objects.filter((object) => object.role === 'running');
  if (!cfg.enabled || running.length <= 1) {
    return running.map((object) => ({ object, reversed: false }));
  }

  const capped = running.slice(0, cfg.maxObjects);
  const remaining = capped.map((object) => ({ object, reversed: false }));
  const ordered: OrderedRunningObject[] = [];

  const seed = remaining
    .slice()
    .sort((a, b) => compareAnchorPoints(anchorPoint(a.object, cfg.preferTopToBottom), anchorPoint(b.object, cfg.preferTopToBottom), a.object.id, b.object.id))[0];
  removeExact(remaining, seed);
  ordered.push(seed);

  while (remaining.length > 0) {
    const current = ordered[ordered.length - 1];
    const currentExit = exitPoint(current);

    const ranked = remaining
      .map((candidate) => {
        const start = entryPoint(candidate.object, false);
        const end = entryPoint(candidate.object, true);
        const startDistance = distance(currentExit, start);
        const endDistance = distance(currentExit, end);
        const reversed = endDistance < startDistance;
        const travel = Math.min(startDistance, endDistance);
        return {
          candidate,
          reversed,
          travel,
          tie: anchorPoint(candidate.object, cfg.preferTopToBottom),
        };
      })
      .sort((a, b) => {
        if (a.travel !== b.travel) return a.travel - b.travel;
        return compareAnchorPoints(a.tie, b.tie, a.candidate.object.id, b.candidate.object.id);
      });

    const limited = ranked.slice(0, Math.max(1, cfg.nearestNeighborWindow));
    const next = limited[0];
    removeExact(remaining, next.candidate);
    ordered.push({ object: next.candidate.object, reversed: next.reversed });
  }

  return ordered;
}

export function estimateRunningOrderMetrics(items: OrderedRunningObject[]): RunningOrderMetrics {
  let estimatedTravelMm = 0;
  let estimatedLongJumpCount = 0;

  for (let i = 1; i < items.length; i++) {
    const prev = exitPoint(items[i - 1]);
    const next = entryPoint(items[i].object, items[i].reversed);
    const travel = distance(prev, next);
    estimatedTravelMm += travel;
    if (travel > LONG_JUMP_THRESHOLD_MM) {
      estimatedLongJumpCount++;
    }
  }

  return {
    objectCount: items.length,
    estimatedTravelMm: roundTo(estimatedTravelMm, 3),
    estimatedLongJumpCount,
  };
}

function anchorPoint(object: EmbroideryObject, preferTopToBottom: boolean): { x: number; y: number } {
  const bounds = object.geometry.bounds;
  const point = object.geometry.points?.[0];
  if (point) {
    return { x: point.x, y: point.y };
  }
  return preferTopToBottom
    ? { x: bounds.x, y: bounds.y }
    : { x: bounds.x, y: bounds.y + bounds.height / 2 };
}

function entryPoint(object: EmbroideryObject, reversed: boolean): { x: number; y: number } {
  const points = object.geometry.points;
  if (points && points.length > 0) {
    return reversed ? points[points.length - 1] : points[0];
  }
  const bounds = object.geometry.bounds;
  return {
    x: bounds.x,
    y: bounds.y + bounds.height / 2,
  };
}

function exitPoint(item: OrderedRunningObject): { x: number; y: number } {
  const points = item.object.geometry.points;
  if (points && points.length > 0) {
    return item.reversed ? points[0] : points[points.length - 1];
  }
  const bounds = item.object.geometry.bounds;
  return {
    x: bounds.x + bounds.width,
    y: bounds.y + bounds.height / 2,
  };
}

function compareAnchorPoints(
  a: { x: number; y: number },
  b: { x: number; y: number },
  aId: string,
  bId: string,
): number {
  if (a.y !== b.y) return a.y - b.y;
  if (a.x !== b.x) return a.x - b.x;
  return aId.localeCompare(bId);
}

function removeExact(items: OrderedRunningObject[], target: OrderedRunningObject): void {
  const index = items.indexOf(target);
  if (index >= 0) items.splice(index, 1);
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}
