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
  return ordered;
}

export function sortEmbroideryObjectsForPlanning(
  objects: EmbroideryObject[],
  groupByColor = true,
  options: Omit<PlanOrderOptions, 'groupByColor'> = {},
): EmbroideryObject[] {
  return orderEmbroideryObjects(objects, { groupByColor, ...options });
}

function sortWithinGroup(objects: EmbroideryObject[], options: PlanOrderOptions): EmbroideryObject[] {
  const generic = objects.slice().sort((a, b) => {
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

function normalizeColor(hex: string): string {
  return hex.trim().toLowerCase();
}
