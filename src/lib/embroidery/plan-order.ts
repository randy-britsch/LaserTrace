import type { EmbroideryObject } from './object-model';
import type { EmbroideryObjectClassificationMode } from './object-classifier';
import { orderRunningObjectsForLineArt } from './line-art-ordering';

export interface PlanOrderOptions {
  groupByColor?: boolean;
  mode?: EmbroideryObjectClassificationMode;
}

const ROLE_PRIORITY: Record<EmbroideryObject['role'], number> = {
  fill: 0,
  satin: 1,
  running: 2,
  applique: 3,
  review: 4,
  ignore: 5,
};
const SOURCE_OUTLINE_MAX_ROUTE_SEEDS = 64;
const SOURCE_OUTLINE_TRIM_DISTANCE_MM = 3;
const SOURCE_OUTLINE_MAX_JUMP_SEGMENT_MM = 12.1;

export function orderEmbroideryObjects(
  objects: EmbroideryObject[],
  options: PlanOrderOptions = {},
): EmbroideryObject[] {
  if (objects.length <= 1) return objects.slice();

  const groupByColor = options.groupByColor !== false;
  if (!groupByColor) {
    return sortWithinGroup(objects, options);
  }

  const colorOrder: string[] = [];
  const byColor = new Map<string, EmbroideryObject[]>();
  for (const object of objects) {
    const color = normalizeColor(object.color.hex);
    if (!byColor.has(color)) {
      byColor.set(color, []);
      colorOrder.push(color);
    }
    byColor.get(color)?.push(object);
  }

  const ordered: EmbroideryObject[] = [];
  for (const color of colorOrder) {
    const bucket = byColor.get(color) ?? [];
    ordered.push(...sortWithinGroup(bucket, options));
  }
  return options.mode === 'logo-fill'
    ? moveCompactLightLogoDetailsLast(ordered)
    : ordered;
}

export function sortEmbroideryObjectsForPlanning(
  objects: EmbroideryObject[],
  groupByColor = true,
  options: Omit<PlanOrderOptions, 'groupByColor'> = {},
): EmbroideryObject[] {
  return orderEmbroideryObjects(objects, { groupByColor, ...options });
}

function sortWithinGroup(objects: EmbroideryObject[], options: PlanOrderOptions): EmbroideryObject[] {
  const sorted = objects.slice().sort((a, b) => {
    const roleDelta = ROLE_PRIORITY[a.role] - ROLE_PRIORITY[b.role];
    if (roleDelta !== 0) return roleDelta;

    const areaA = objectArea(a);
    const areaB = objectArea(b);
    if (areaA !== areaB) return areaB - areaA;

    const orderA = a.order ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.order ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;

    return a.id.localeCompare(b.id);
  });
  const generic = options.mode === 'logo-fill'
    ? orderSourceOutlineObjectsByTravel(sorted)
    : sorted;

  if (!shouldUseLineArtOrdering(generic, options.mode)) {
    return generic;
  }

  const runningIndexes: number[] = [];
  const runningObjects: EmbroideryObject[] = [];
  generic.forEach((object, index) => {
    if (object.role !== 'running') return;
    runningIndexes.push(index);
    runningObjects.push(object);
  });

  if (runningObjects.length <= 1) return generic;

  const orderedRunning = orderRunningObjectsForLineArt(runningObjects).map((item) =>
    item.reversed ? reverseRunningObject(item.object) : item.object,
  );

  const merged = generic.slice();
  runningIndexes.forEach((index, runningIndex) => {
    merged[index] = orderedRunning[runningIndex];
  });

  return merged;
}

function orderSourceOutlineObjectsByTravel(objects: EmbroideryObject[]): EmbroideryObject[] {
  const ordered = objects.slice();
  const indexesByColor = new Map<string, number[]>();

  objects.forEach((object, index) => {
    if (object.role !== 'running' || object.source.sourceRegionRole !== 'outline') return;
    const color = object.color.hex.toLowerCase();
    const indexes = indexesByColor.get(color) ?? [];
    indexes.push(index);
    indexesByColor.set(color, indexes);
  });

  for (const indexes of indexesByColor.values()) {
    if (indexes.length < 2) continue;
    const sourceOutlines = indexes.map(index => ordered[index]);
    const seedStride = Math.max(1, Math.ceil(sourceOutlines.length / SOURCE_OUTLINE_MAX_ROUTE_SEEDS));
    let routed = sourceOutlines;
    let bestScore: [number, number, number] | null = null;

    for (let seedIndex = 0; seedIndex < sourceOutlines.length; seedIndex += seedStride) {
      const candidate = routeSourceOutlinesFromSeed(sourceOutlines, seedIndex);
      const score = scoreSourceOutlineRoute(candidate);
      if (!bestScore || compareSourceOutlineScores(score, bestScore) < 0) {
        routed = candidate;
        bestScore = score;
      }
    }

    indexes.forEach((index, routedIndex) => {
      ordered[index] = routed[routedIndex];
    });
  }

  return ordered;
}

function routeSourceOutlinesFromSeed(objects: EmbroideryObject[], seedIndex: number): EmbroideryObject[] {
  const remaining = objects.slice();
  const first = remaining.splice(seedIndex, 1)[0];
  if (!first) return objects.slice();
  const routed = [first];

  while (remaining.length > 0) {
    const currentPoints = routed[routed.length - 1].geometry.points;
    const currentEnd = currentPoints?.[currentPoints.length - 1];
    if (!currentEnd) return objects.slice();

    let closestIndex = -1;
    let closestDistance = Number.POSITIVE_INFINITY;
    let reverseClosest = false;
    remaining.forEach((candidate, candidateIndex) => {
      const points = candidate.geometry.points;
      if (!points || points.length < 2) return;
      const start = points[0];
      const end = points[points.length - 1];
      const startTravel = Math.hypot(start.x - currentEnd.x, start.y - currentEnd.y);
      const canReverse = points.filter(point => point.jump).length <= 1;
      const endTravel = canReverse
        ? Math.hypot(end.x - currentEnd.x, end.y - currentEnd.y)
        : Number.POSITIVE_INFINITY;
      const travel = Math.min(startTravel, endTravel);
      if (travel < closestDistance) {
        closestDistance = travel;
        closestIndex = candidateIndex;
        reverseClosest = endTravel < startTravel;
      }
    });
    if (closestIndex < 0) return objects.slice();

    const next = remaining.splice(closestIndex, 1)[0];
    routed.push(reverseClosest ? reverseSourceOutline(next) : next);
  }

  return routed;
}

function scoreSourceOutlineRoute(objects: EmbroideryObject[]): [number, number, number] {
  let trimTransitions = 0;
  let jumpSegments = 0;
  let travelDistance = 0;

  for (let index = 1; index < objects.length; index++) {
    const previousPoints = objects[index - 1].geometry.points;
    const nextPoints = objects[index].geometry.points;
    const previousEnd = previousPoints?.[previousPoints.length - 1];
    const nextStart = nextPoints?.[0];
    if (!previousEnd || !nextStart) continue;

    const travel = Math.hypot(nextStart.x - previousEnd.x, nextStart.y - previousEnd.y);
    if (travel >= SOURCE_OUTLINE_TRIM_DISTANCE_MM) trimTransitions++;
    jumpSegments += Math.max(1, Math.ceil(travel / SOURCE_OUTLINE_MAX_JUMP_SEGMENT_MM));
    travelDistance += travel;
  }

  return [trimTransitions, jumpSegments, travelDistance];
}

function compareSourceOutlineScores(
  left: [number, number, number],
  right: [number, number, number],
): number {
  for (let index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function reverseSourceOutline(object: EmbroideryObject): EmbroideryObject {
  const points = object.geometry.points;
  if (!points || points.length < 2) return object;
  const reversed: NonNullable<EmbroideryObject['geometry']['points']> = points.slice().reverse().map(({ x, y }) => ({ x, y }));
  if (points.some(point => point.jump)) reversed[0] = { ...reversed[0], jump: true };
  return {
    ...object,
    geometry: {
      ...object.geometry,
      points: reversed,
    },
  };
}

function shouldUseLineArtOrdering(
  objects: EmbroideryObject[],
  mode?: EmbroideryObjectClassificationMode,
): boolean {
  if (mode === 'line-running') return true;
  return objects.some((object) => object.role === 'running' && object.recovery?.recoveredAs === 'line-art-running');
}

function reverseRunningObject(object: EmbroideryObject): EmbroideryObject {
  const points = object.geometry.points;
  if (!points || points.length <= 1) return object;
  return {
    ...object,
    geometry: {
      ...object.geometry,
      points: points.slice().reverse(),
    },
  };
}

function objectArea(object: EmbroideryObject): number {
  const bounds = object.geometry.bounds;
  if (typeof object.geometry.areaMm2 === 'number' && Number.isFinite(object.geometry.areaMm2)) {
    return object.geometry.areaMm2;
  }
  return Math.max(0, bounds.width) * Math.max(0, bounds.height);
}

function moveCompactLightLogoDetailsLast(objects: EmbroideryObject[]): EmbroideryObject[] {
  const base: EmbroideryObject[] = [];
  const details: EmbroideryObject[] = [];

  for (const object of objects) {
    if (isCompactLightLogoDetail(object)) {
      details.push(object);
    } else {
      base.push(object);
    }
  }

  return [...base, ...details];
}

function isCompactLightLogoDetail(object: EmbroideryObject): boolean {
  if (object.role !== 'fill' && object.role !== 'satin') return false;
  const bounds = object.geometry.bounds;
  const area = objectArea(object);
  const maxDimension = Math.max(bounds.width, bounds.height);
  return area <= 40
    && maxDimension <= 12
    && colorLuminance(object.color.hex) >= 0.82
    && colorSaturation(object.color.hex) <= 0.18;
}

function colorLuminance(hex: string): number {
  const [r, g, b] = parseHexColor(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function colorSaturation(hex: string): number {
  const [r, g, b] = parseHexColor(hex).map((channel) => channel / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max <= 0) return 0;
  return (max - min) / max;
}

function parseHexColor(hex: string): [number, number, number] {
  const normalized = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return [0, 0, 0];
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

function normalizeColor(hex: string): string {
  return hex.trim().toLowerCase();
}
