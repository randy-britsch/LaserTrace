import type { EmbroideryObject } from './object-model';
import type { EmbroideryObjectClassificationMode } from './object-classifier';
import type {
  StitchOperation,
  StitchPlan,
  StitchPlanThread,
  StitchPlanSummary,
} from './stitch-plan';
import { orderEmbroideryObjects } from './plan-order';
import { decideLineArtTrim } from './line-art-trim-policy';
import { logoOutlinePoints } from './fill-generator';

export interface PlanStitchesOptions {
  widthMm?: number;
  heightMm?: number;
  trimDistanceMm?: number;
  groupByColor?: boolean;
  classificationMode?: EmbroideryObjectClassificationMode;
}

const DEFAULT_TRIM_DISTANCE_MM = 8;

export function createStitchPlan(
  objects: EmbroideryObject[],
  options: PlanStitchesOptions = {},
): StitchPlan {
  const warnings: string[] = [];
  const trimDistanceMm = options.trimDistanceMm ?? DEFAULT_TRIM_DISTANCE_MM;

  const ordered = orderEmbroideryObjects(objects, {
    groupByColor: options.groupByColor,
    mode: options.classificationMode,
  });

  const threadPalette = buildThreadPalette(ordered);
  const operations: StitchOperation[] = [];
  let suppressedLineArtTrimCount = 0;

  let operationIndex = 0;
  let previousSewable: EmbroideryObject | null = null;
  let previousColor: string | null = null;

  for (const object of ordered) {
    if (object.role === 'ignore') {
      continue;
    }

    if (object.role === 'review') {
      warnings.push(`Object ${object.id} is marked review and was skipped.`);
      continue;
    }

    if (object.role === 'applique') {
      warnings.push(`Object ${object.id} is applique and currently produces a stop placeholder.`);
      operations.push(makeOperation(`op-${operationIndex++}`, 'stop', object, 0));
      previousSewable = object;
      previousColor = object.color.hex;
      continue;
    }

    const opType = object.role;
    if (previousColor && previousColor.toLowerCase() !== object.color.hex.toLowerCase()) {
      operations.push({
        id: `op-${operationIndex++}`,
        type: 'color-change',
        colorHex: object.color.hex,
        geometry: {},
        stitchSettings: {},
        estimatedStitches: 0,
        warnings: [],
      });
    }

    if (previousSewable) {
      const lineArtTrimTransition = isLineArtRunningTransition(previousSewable, object, options.classificationMode);
      if (lineArtTrimTransition) {
        const decision = decideLineArtTrim(previousSewable, object);
        if (decision.shouldTrim) {
          operations.push({
            id: `op-${operationIndex++}`,
            type: 'trim',
            objectId: object.id,
            colorHex: object.color.hex,
            geometry: {
              bounds: object.geometry.bounds,
            },
            stitchSettings: {},
            estimatedStitches: 0,
            warnings: [],
          });
        } else if (decision.shouldJump) {
          suppressedLineArtTrimCount++;
          operations.push({
            id: `op-${operationIndex++}`,
            type: 'jump',
            objectId: object.id,
            colorHex: object.color.hex,
            geometry: {
              bounds: object.geometry.bounds,
            },
            stitchSettings: {},
            estimatedStitches: 0,
            warnings: [],
          });
        }
      } else if (
        shouldTrim(previousSewable, object, trimDistanceMm)
        && !isSameColorSourceOutlineTransition(previousSewable, object)
      ) {
        operations.push({
          id: `op-${operationIndex++}`,
          type: 'trim',
          objectId: object.id,
          colorHex: object.color.hex,
          geometry: {
            bounds: object.geometry.bounds,
          },
          stitchSettings: {},
          estimatedStitches: 0,
          warnings: [],
        });
      }
    }

    const estimatedStitches = estimateStitchesForObject(object);
    operations.push(makeOperation(`op-${operationIndex++}`, opType, object, estimatedStitches));

    previousSewable = object;
    previousColor = object.color.hex;
  }

  if (options.classificationMode === 'logo-fill') {
    alternateLogoFillAnglesByColor(operations);
    operationIndex = appendLightLogoContrastOutlines(ordered, operations, operationIndex, previousColor);
  }

  const extent = resolvePlanExtent(objects, options.widthMm, options.heightMm);
  const summary = summarizePlan(operations, objects);
  warnings.push(...collectObjectWarnings(objects));
  if (suppressedLineArtTrimCount > 0) {
    warnings.push(`Suppressed ${suppressedLineArtTrimCount} trims between nearby line-art running paths.`);
  }

  return {
    id: buildPlanId(objects),
    sourceObjectIds: objects.map((object) => object.id),
    widthMm: extent.widthMm,
    heightMm: extent.heightMm,
    units: 'mm',
    threadPalette,
    operations,
    summary,
    warnings: dedupe(warnings),
  };
}

function alternateLogoFillAnglesByColor(operations: StitchOperation[]): void {
  const colorStyles = new Map<string, { angle: number; density: number }>();
  let colorIndex = 0;

  // Use fill operations as the angle source, then apply that same angle and
  // density to satin columns that the logo pipeline renders as path-aware fill.
  // Otherwise adjacent regions in a one-color silhouette can change direction
  // and apparent coverage solely because one was classified as satin.
  for (const operation of operations) {
    if (operation.type !== 'fill') continue;
    if (!operation.colorHex) continue;
    const colorKey = operation.colorHex.toLowerCase();
    if (colorStyles.has(colorKey)) continue;

    const baseAngle = normalizeFillAngle(operation.stitchSettings.angleDeg ?? 45);
    const angle = colorIndex % 2 === 0 ? baseAngle : normalizeFillAngle(baseAngle + 90);
    const density = Number.isFinite(operation.stitchSettings.density) && (operation.stitchSettings.density ?? 0) > 0
      ? operation.stitchSettings.density as number
      : 0.45;
    colorStyles.set(colorKey, { angle, density });
    colorIndex++;
  }

  // Satin-only thread colors still get a stable logo fill style, but cannot
  // rotate or change the density of a color that already has filled regions.
  for (const operation of operations) {
    if (operation.type !== 'satin' || !operation.colorHex) continue;
    const colorKey = operation.colorHex.toLowerCase();
    if (colorStyles.has(colorKey)) continue;
    const angle = colorIndex % 2 === 0 ? 45 : 135;
    const density = Number.isFinite(operation.stitchSettings.density) && (operation.stitchSettings.density ?? 0) > 0
      ? operation.stitchSettings.density as number
      : 0.45;
    colorStyles.set(colorKey, { angle, density });
    colorIndex++;
  }

  for (const operation of operations) {
    if ((operation.type !== 'fill' && operation.type !== 'satin') || !operation.colorHex) continue;
    const style = colorStyles.get(operation.colorHex.toLowerCase());
    if (!style) continue;
    operation.stitchSettings = {
      ...operation.stitchSettings,
      angleDeg: style.angle,
      density: style.density,
    };
  }
}

function normalizeFillAngle(angle: number): number {
  const normalized = angle % 180;
  return normalized < 0 ? normalized + 180 : normalized;
}

function appendLightLogoContrastOutlines(
  ordered: EmbroideryObject[],
  operations: StitchOperation[],
  operationIndex: number,
  previousColor: string | null,
): number {
  const outlineColor = chooseLogoContrastThread(ordered);
  if (!outlineColor) return operationIndex;

  let currentColor = previousColor;
  for (const object of ordered) {
    const outlineReason = getLightLogoOutlineReason(object, ordered);
    if (!outlineReason || !object.geometry.pathData) continue;
    const points = logoOutlinePoints(object.geometry.pathData, {
      targetBounds: object.geometry.bounds,
      maxStitchLengthMm: outlineReason === 'large-foreground' ? 1.8 : 1.2,
    });
    if (points.length < 2) continue;

    if (!currentColor || currentColor.toLowerCase() !== outlineColor.toLowerCase()) {
      operations.push({
        id: `op-${operationIndex++}`,
        type: 'color-change',
        colorHex: outlineColor,
        geometry: {},
        stitchSettings: {},
        estimatedStitches: 0,
        warnings: [],
      });
      currentColor = outlineColor;
    }

    operations.push({
      id: `op-${operationIndex++}`,
      type: 'running',
      objectId: object.id,
      colorHex: outlineColor,
      geometry: {
        points,
        bounds: object.geometry.bounds,
      },
      stitchSettings: {
        stitchLengthMm: outlineReason === 'large-foreground' ? 1.8 : 1.2,
      },
      estimatedStitches: points.length,
      warnings: [
        outlineReason === 'large-foreground'
          ? 'Added contrast outline for light logo foreground.'
          : 'Added contrast outline for compact light logo detail.',
      ],
    });
  }

  return operationIndex;
}

function chooseLogoContrastThread(objects: EmbroideryObject[]): string | null {
  const candidates = objects
    .filter((object) => object.role === 'fill' || object.role === 'satin')
    .map((object) => ({ object, stats: colorStats(object.color.hex) }))
    .filter(({ stats }) => stats && stats.luminance <= 95 && stats.saturation >= 0.2)
    .sort((a, b) => (b.object.geometry.areaMm2 ?? 0) - (a.object.geometry.areaMm2 ?? 0));
  return candidates[0]?.object.color.hex ?? null;
}

function isCompactLightLogoDetail(object: EmbroideryObject): boolean {
  if (object.role !== 'fill') return false;
  const stats = colorStats(object.color.hex);
  if (!stats) return false;
  const bounds = object.geometry.bounds;
  const area = object.geometry.areaMm2 ?? bounds.width * bounds.height;
  const maxDim = Math.max(bounds.width, bounds.height);
  const minDim = Math.max(0.01, Math.min(bounds.width, bounds.height));
  return stats.luminance >= 245
    && stats.saturation <= 0.05
    && area <= 140
    && maxDim <= 16
    && minDim <= 9;
}

function getLightLogoOutlineReason(
  object: EmbroideryObject,
  objects: EmbroideryObject[],
): 'compact-detail' | 'large-foreground' | null {
  if (isCompactLightLogoDetail(object)) return 'compact-detail';
  if (isLargeLightLogoForeground(object, objects)) return 'large-foreground';
  return null;
}

function isLargeLightLogoForeground(object: EmbroideryObject, objects: EmbroideryObject[]): boolean {
  if (object.role !== 'fill') return false;
  const stats = colorStats(object.color.hex);
  if (!stats || stats.luminance < 245 || stats.saturation > 0.05) return false;
  const bounds = object.geometry.bounds;
  const area = object.geometry.areaMm2 ?? bounds.width * bounds.height;
  if (area <= 140) return false;

  const boundsArea = Math.max(0.01, bounds.width * bounds.height);
  if (area / boundsArea > 0.85) return false;

  const maxDim = Math.max(bounds.width, bounds.height);
  if (maxDim > 85) return false;

  return objects.some((candidate) => {
    if (candidate.id === object.id) return false;
    if (candidate.role !== 'fill' && candidate.role !== 'satin') return false;
    const candidateStats = colorStats(candidate.color.hex);
    if (!candidateStats || candidateStats.luminance > 95 || candidateStats.saturation < 0.2) return false;
    const candidateBounds = candidate.geometry.bounds;
    const candidateArea = candidate.geometry.areaMm2 ?? candidateBounds.width * candidateBounds.height;
    return candidateArea >= area * 0.75 && boundsOverlap(bounds, candidateBounds);
  });
}

function boundsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

function colorStats(hexColor: string): { luminance: number; saturation: number } | null {
  const hex = hexColor.match(/^#?([0-9a-f]{6})$/i)?.[1];
  if (!hex) return null;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return {
    luminance: 0.299 * r + 0.587 * g + 0.114 * b,
    saturation: max > 0 ? (max - min) / max : 0,
  };
}

export function shouldTrim(prev: EmbroideryObject, next: EmbroideryObject, trimDistanceMm: number): boolean {
  return distanceBetweenBounds(prev.geometry.bounds, next.geometry.bounds) > trimDistanceMm;
}

function isLineArtRunningTransition(
  previous: EmbroideryObject,
  next: EmbroideryObject,
  classificationMode?: EmbroideryObjectClassificationMode,
): boolean {
  if (previous.role !== 'running' || next.role !== 'running') return false;
  if (classificationMode === 'line-running') return true;
  return previous.recovery?.recoveredAs === 'line-art-running' && next.recovery?.recoveredAs === 'line-art-running';
}

function isSameColorSourceOutlineTransition(
  previous: EmbroideryObject,
  next: EmbroideryObject,
): boolean {
  return previous.role === 'running'
    && next.role === 'running'
    && previous.source.sourceRegionRole === 'outline'
    && next.source.sourceRegionRole === 'outline'
    && previous.color.hex.toLowerCase() === next.color.hex.toLowerCase();
}

export function distanceBetweenBounds(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): number {
  const acx = a.x + a.width / 2;
  const acy = a.y + a.height / 2;
  const bcx = b.x + b.width / 2;
  const bcy = b.y + b.height / 2;
  return Math.hypot(bcx - acx, bcy - acy);
}

function makeOperation(
  id: string,
  type: 'fill' | 'satin' | 'running' | 'stop',
  object: EmbroideryObject,
  estimatedStitches: number,
): StitchOperation {
  return {
    id,
    type,
    objectId: object.id,
    colorHex: object.color.hex,
    geometry: {
      pathData: object.geometry.pathData,
      points: object.geometry.points,
      bounds: object.geometry.bounds,
    },
    stitchSettings: {
      density: object.stitch.density,
      stitchLengthMm: type === 'running' ? 2.4 : undefined,
      angleDeg: object.stitch.stitchAngle,
      underlay: object.stitch.underlay,
      pullCompensationMm: object.stitch.pullCompensationMm,
    },
    estimatedStitches,
    warnings: object.warnings.slice(),
  };
}

function estimateStitchesForObject(object: EmbroideryObject): number {
  const area = object.geometry.areaMm2
    ?? Math.max(0, object.geometry.bounds.width) * Math.max(0, object.geometry.bounds.height);
  const minWidth = object.geometry.minWidthMm ?? Math.min(object.geometry.bounds.width, object.geometry.bounds.height);
  const maxWidth = object.geometry.maxWidthMm ?? Math.max(object.geometry.bounds.width, object.geometry.bounds.height);

  if (object.role === 'fill') {
    const density = object.stitch.density ?? 0.45;
    return Math.max(1, Math.round(area * (18 + density * 16)));
  }

  if (object.role === 'satin') {
    const perimeter = 2 * (Math.max(0, minWidth) + Math.max(0, maxWidth));
    return Math.max(1, Math.round(perimeter * 7));
  }

  if (object.role === 'running') {
    const strokeLength = maxWidth + minWidth;
    return Math.max(1, Math.round(strokeLength * 4));
  }

  return 0;
}

function resolvePlanExtent(objects: EmbroideryObject[], widthOverride?: number, heightOverride?: number): { widthMm: number; heightMm: number } {
  if (typeof widthOverride === 'number' && Number.isFinite(widthOverride) && typeof heightOverride === 'number' && Number.isFinite(heightOverride)) {
    return {
      widthMm: Math.max(1, widthOverride),
      heightMm: Math.max(1, heightOverride),
    };
  }

  let maxX = 0;
  let maxY = 0;
  for (const object of objects) {
    const b = object.geometry.bounds;
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }

  return {
    widthMm: Math.max(1, widthOverride ?? maxX),
    heightMm: Math.max(1, heightOverride ?? maxY),
  };
}

function summarizePlan(operations: StitchOperation[], objects: EmbroideryObject[]): StitchPlanSummary {
  let fillCount = 0;
  let satinCount = 0;
  let runningCount = 0;
  let colorChangeCount = 0;
  let trimCount = 0;
  let estimatedStitchCount = 0;

  for (const operation of operations) {
    if (operation.type === 'fill') fillCount++;
    if (operation.type === 'satin') satinCount++;
    if (operation.type === 'running') runningCount++;
    if (operation.type === 'color-change') colorChangeCount++;
    if (operation.type === 'trim') trimCount++;
    estimatedStitchCount += operation.estimatedStitches;
  }

  const recoveredRunningObjectCount = operations.filter(
    (operation) => operation.type === 'running' && operation.objectId?.includes(':subpath:'),
  ).length;
  const jumpWithoutTrimCount = operations.filter(
    (operation) => operation.type === 'jump' && operation.objectId?.includes(':subpath:'),
  ).length;
  const cleanupStats = objects.find((object) => object.recovery?.cleanup)?.recovery?.cleanup;

  return {
    operationCount: operations.length,
    fillCount,
    satinCount,
    runningCount,
    colorChangeCount,
    trimCount,
    estimatedStitchCount,
    estimatedThreadChanges: colorChangeCount,
    ...(recoveredRunningObjectCount > 0 || jumpWithoutTrimCount > 0
      ? {
          lineArt: {
            recoveredRunningObjectCount,
            removedShortFragmentCount: cleanupStats?.removedShortFragmentCount ?? 0,
            mergedFragmentCount: cleanupStats?.mergedFragmentCount ?? 0,
            runningObjectCountAfterCleanup: cleanupStats?.outputRunningCount ?? recoveredRunningObjectCount,
            suppressedTrimCount: jumpWithoutTrimCount,
            jumpWithoutTrimCount,
            actualTrimCount: trimCount,
          },
        }
      : {}),
  };
}

function buildThreadPalette(objects: EmbroideryObject[]): StitchPlanThread[] {
  const seen = new Set<string>();
  const result: StitchPlanThread[] = [];

  for (const object of objects) {
    if (object.role === 'ignore' || object.role === 'review') continue;
    const color = object.color.hex.trim().toLowerCase();
    if (seen.has(color)) continue;
    seen.add(color);
    result.push({
      id: `thread-${result.length + 1}`,
      colorHex: color,
      threadName: object.color.threadName,
      threadCode: object.color.threadCode,
    });
  }

  return result;
}

function buildPlanId(objects: EmbroideryObject[]): string {
  if (objects.length === 0) return 'stitch-plan-empty';
  return `stitch-plan-${objects.map((object) => object.id).join('-')}`;
}

function collectObjectWarnings(objects: EmbroideryObject[]): string[] {
  const warnings: string[] = [];
  for (const object of objects) {
    if (!object.warnings.length) continue;
    for (const warning of object.warnings) {
      warnings.push(`${object.id}: ${warning}`);
    }
  }
  return warnings;
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
