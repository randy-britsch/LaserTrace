import type { EmbroideryObject } from './object-model';

export interface PatchColorSimplificationOptions {
  enabled?: boolean;
  maxColors?: number;
  minRegionAreaMm2?: number;
  mergeTinyRegions?: boolean;
  smoothRegions?: boolean;
}

export interface PatchColorSimplificationResult {
  objects: EmbroideryObject[];
  summary: {
    inputObjectCount: number;
    outputObjectCount: number;
    estimatedOriginalColorCount?: number;
    simplifiedColorCount: number;
    removedTinyRegionCount: number;
    mergedRegionCount: number;
    candidateFillCount: number;
    reviewCount: number;
  };
  warnings: string[];
}

const DEFAULT_MAX_COLORS = 6;
const MIN_MAX_COLORS = 5;
const MAX_MAX_COLORS = 8;
const DEFAULT_MIN_REGION_MM2 = 1.6;

export function simplifyPatchColors(
  inputObjects: EmbroideryObject[],
  options: PatchColorSimplificationOptions = {},
): PatchColorSimplificationResult {
  const enabled = options.enabled === true;
  if (!enabled) {
    return buildPassthroughResult(inputObjects);
  }

  const maxColors = clampInt(options.maxColors, MIN_MAX_COLORS, MAX_MAX_COLORS, DEFAULT_MAX_COLORS);
  const minRegionAreaMm2 = clampNumber(options.minRegionAreaMm2, 0.6, 100, DEFAULT_MIN_REGION_MM2);
  const mergeTinyRegions = options.mergeTinyRegions !== false;
  const smoothRegions = options.smoothRegions !== false;

  const palette = buildPalette(inputObjects, maxColors);
  let removedTinyRegionCount = 0;
  let mergedRegionCount = 0;
  let candidateFillCount = 0;

  const objects: EmbroideryObject[] = [];
  for (const object of inputObjects) {
    const areaMm2 = resolveAreaMm2(object);
    const isOpenOrAmbiguous = isOpenPath(object) || hasOpenWarning(object);

    if (mergeTinyRegions && areaMm2 < minRegionAreaMm2) {
      removedTinyRegionCount += 1;
      continue;
    }

    const nextWarnings = [...object.warnings];
    const nextColorHex = nearestPaletteColor(object.color.hex, palette);
    if (nextColorHex !== normalizeHex(object.color.hex)) {
      mergedRegionCount += 1;
    }

    let nextRole = object.role;
    if (isOpenOrAmbiguous) {
      nextRole = 'review';
      if (!nextWarnings.some((warning) => warning.toLowerCase().includes('open') || warning.toLowerCase().includes('ambiguous'))) {
        nextWarnings.push('Open illustration path requires manual review.');
      }
    } else if (areaMm2 >= minRegionAreaMm2 * 2 && object.role !== 'running' && object.role !== 'ignore') {
      if (object.role !== 'fill') {
        candidateFillCount += 1;
      }
      nextRole = 'fill';
    }

    objects.push({
      ...object,
      role: nextRole,
      color: {
        ...object.color,
        hex: nextColorHex,
      },
      warnings: dedupe(nextWarnings),
    });
  }

  const simplifiedColorCount = new Set(objects.map((object) => normalizeHex(object.color.hex))).size;
  const reviewCount = objects.filter((object) => object.role === 'review').length;
  const warnings: string[] = [];

  warnings.push(
    `Patch simplification prototype: reduced color groups to ${simplifiedColorCount} (target <= ${maxColors}).`,
  );
  if (removedTinyRegionCount > 0) {
    warnings.push(`Removed ${removedTinyRegionCount} tiny highlight region(s) below ${minRegionAreaMm2.toFixed(2)} mm2.`);
  }
  if (candidateFillCount > 0) {
    warnings.push(`Promoted ${candidateFillCount} closed simplified region(s) to fill candidates.`);
  }
  if (smoothRegions) {
    warnings.push('Region smoothing is requested; current prototype performs color grouping and conservative role promotion only.');
  }

  return {
    objects,
    summary: {
      inputObjectCount: inputObjects.length,
      outputObjectCount: objects.length,
      estimatedOriginalColorCount: estimateOriginalColorCount(inputObjects),
      simplifiedColorCount,
      removedTinyRegionCount,
      mergedRegionCount,
      candidateFillCount,
      reviewCount,
    },
    warnings: dedupe(warnings),
  };
}

function buildPassthroughResult(inputObjects: EmbroideryObject[]): PatchColorSimplificationResult {
  const reviewCount = inputObjects.filter((object) => object.role === 'review').length;
  const simplifiedColorCount = new Set(inputObjects.map((object) => normalizeHex(object.color.hex))).size;
  return {
    objects: inputObjects,
    summary: {
      inputObjectCount: inputObjects.length,
      outputObjectCount: inputObjects.length,
      estimatedOriginalColorCount: estimateOriginalColorCount(inputObjects),
      simplifiedColorCount,
      removedTinyRegionCount: 0,
      mergedRegionCount: 0,
      candidateFillCount: 0,
      reviewCount,
    },
    warnings: ['Patch simplification disabled.'],
  };
}

function buildPalette(objects: EmbroideryObject[], maxColors: number): string[] {
  const weighted = new Map<string, number>();
  for (const object of objects) {
    const key = normalizeHex(object.color.hex);
    const area = Math.max(0.01, resolveAreaMm2(object));
    weighted.set(key, (weighted.get(key) ?? 0) + area);
  }

  return Array.from(weighted.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxColors)
    .map(([hex]) => hex);
}

function estimateOriginalColorCount(objects: EmbroideryObject[]): number {
  return new Set(objects.map((object) => normalizeHex(object.color.hex))).size;
}

function resolveAreaMm2(object: EmbroideryObject): number {
  if (typeof object.geometry.areaMm2 === 'number' && Number.isFinite(object.geometry.areaMm2)) {
    return Math.max(0, object.geometry.areaMm2);
  }
  const bounds = object.geometry.bounds;
  return Math.max(0, bounds.width * bounds.height);
}

function isOpenPath(object: EmbroideryObject): boolean {
  const pathData = object.geometry.pathData;
  if (typeof pathData !== 'string' || !pathData.trim()) {
    return false;
  }
  return !/[zZ]\s*$/.test(pathData.trim());
}

function hasOpenWarning(object: EmbroideryObject): boolean {
  return object.warnings.some((warning) => {
    const normalized = warning.toLowerCase();
    return normalized.includes('open') || normalized.includes('ambiguous');
  });
}

function normalizeHex(hex: string): string {
  const value = hex.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(value)) {
    return value;
  }
  return '#000000';
}

function nearestPaletteColor(hex: string, palette: string[]): string {
  const source = parseHex(normalizeHex(hex));
  let best = palette[0] ?? '#000000';
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const candidate of palette) {
    const rgb = parseHex(candidate);
    const dr = source.r - rgb.r;
    const dg = source.g - rgb.g;
    const db = source.b - rgb.b;
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }

  return best;
}

function parseHex(hex: string): { r: number; g: number; b: number } {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampNumber(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
