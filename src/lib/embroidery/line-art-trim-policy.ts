import type { EmbroideryObject } from './object-model';

export interface LineArtTrimPolicyOptions {
  enabled?: boolean;
  maxJumpWithoutTrimMm?: number;
  maxRunningTravelWithoutTrimMm?: number;
  useTravelStitches?: boolean;
}

export interface LineArtTrimDecision {
  shouldTrim: boolean;
  shouldJump: boolean;
  shouldTravelStitch: boolean;
  distanceMm: number;
  reason: string;
}

const DEFAULT_LINE_ART_TRIM_POLICY: Required<LineArtTrimPolicyOptions> = {
  enabled: true,
  maxJumpWithoutTrimMm: 10,
  maxRunningTravelWithoutTrimMm: 2,
  useTravelStitches: false,
};

export function decideLineArtTrim(
  previous: EmbroideryObject,
  next: EmbroideryObject,
  options: LineArtTrimPolicyOptions = {},
): LineArtTrimDecision {
  const cfg = { ...DEFAULT_LINE_ART_TRIM_POLICY, ...options };
  const distanceMm = roundTo(distance(exitPoint(previous), entryPoint(next)), 3);

  if (!cfg.enabled) {
    return {
      shouldTrim: true,
      shouldJump: false,
      shouldTravelStitch: false,
      distanceMm,
      reason: 'policy-disabled',
    };
  }

  if (cfg.useTravelStitches && distanceMm <= cfg.maxRunningTravelWithoutTrimMm) {
    return {
      shouldTrim: false,
      shouldJump: false,
      shouldTravelStitch: true,
      distanceMm,
      reason: 'short-travel-stitch',
    };
  }

  if (distanceMm <= cfg.maxJumpWithoutTrimMm) {
    return {
      shouldTrim: false,
      shouldJump: true,
      shouldTravelStitch: false,
      distanceMm,
      reason: 'short-jump-without-trim',
    };
  }

  return {
    shouldTrim: true,
    shouldJump: false,
    shouldTravelStitch: false,
    distanceMm,
    reason: 'distance-exceeds-line-art-jump-threshold',
  };
}

function entryPoint(object: EmbroideryObject): { x: number; y: number } {
  const points = object.geometry.points;
  if (points && points.length > 0) return points[0];
  const bounds = object.geometry.bounds;
  return { x: bounds.x, y: bounds.y + bounds.height / 2 };
}

function exitPoint(object: EmbroideryObject): { x: number; y: number } {
  const points = object.geometry.points;
  if (points && points.length > 0) return points[points.length - 1];
  const bounds = object.geometry.bounds;
  return { x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 };
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}
