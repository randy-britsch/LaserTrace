import type { EmbroideryObject } from './object-model';
import { computeShapeMetrics } from './shape-metrics';

export type EmbroideryObjectClassificationMode =
  | 'generic'
  | 'logo-fill'
  | 'line-running'
  | 'patch-simplified';

export interface EmbroideryObjectClassificationOptions {
  mode?: EmbroideryObjectClassificationMode;
  scaleMm?: {
    x: number;
    y: number;
  };
}

export const MIN_AREA_MM2 = 1.5;
export const RUNNING_MAX_WIDTH_MM = 0.8;
export const SATIN_MIN_WIDTH_MM = 0.8;
export const SATIN_MAX_WIDTH_MM = 8;
const LONG_NARROW_ASPECT_RATIO = 2.4;
const LINE_RUNNING_MAX_WIDTH_MM = 1.2;
const LINE_TINY_AREA_MM2 = 1.0;
const LINE_LARGE_FILLED_REGION_MM2 = 25;
const PATCH_TINY_AREA_MM2 = 1.5;
const PATCH_DETAIL_REVIEW_AREA_MM2 = 4.0;
const PATCH_RUNNING_MAX_WIDTH_MM = 1.0;

export function classifyEmbroideryObject(
  object: EmbroideryObject,
  options: EmbroideryObjectClassificationOptions = {},
): EmbroideryObject {
  const mode = options.mode ?? 'generic';
  const isClosed = object.geometry.pathData ? /[zZ]\s*$/.test(object.geometry.pathData.trim()) : false;
  const metrics = computeShapeMetrics({
    bounds: object.geometry.bounds,
    areaMm2: object.geometry.areaMm2,
    minWidthMm: object.geometry.minWidthMm,
    maxWidthMm: object.geometry.maxWidthMm,
    isClosed,
  });
  const isLongNarrow = Number.isFinite(metrics.aspectRatio) && metrics.aspectRatio >= LONG_NARROW_ASPECT_RATIO;
  const isCenterline = object.source.kind === 'centerline';
  const isTextOverlay = object.source.sourceId?.startsWith('text-overlay') ?? false;
  const isLineArtFillOverlay = object.source.sourceId?.startsWith('line-art-fill-overlay-') ?? false;
  const isLineArtSourceInk = object.source.sourceId === 'line-art-source-ink';

  let role = object.role;
  const warnings = [...object.warnings];

  if (isTextOverlay) {
    role = metrics.isClosed ? 'fill' : 'running';
  } else if (object.source.sourceRegionRole === 'outline') {
    // A traced outline can be a filled compound shape rather than a centerline.
    // Sending that shape to the running generator leaves it without needle
    // points, which previously made a straight stitch across its bounds.
    role = mode === 'logo-fill' && !isCenterline
      ? (metrics.isClosed ? 'fill' : 'review')
      : 'running';
  } else if (mode === 'logo-fill') {
    if (metrics.isTiny) {
      role = 'ignore';
      warnings.push(`Tiny region (${metrics.areaMm2.toFixed(2)} mm2) ignored.`);
    } else if (!metrics.isClosed) {
      role = isCenterline ? 'running' : 'review';
      if (role === 'review') {
        warnings.push('Open or ambiguous path requires manual review.');
      }
    } else if (
      isLongNarrow
      && metrics.minWidthMm >= SATIN_MIN_WIDTH_MM
      && metrics.maxWidthMm <= SATIN_MAX_WIDTH_MM
    ) {
      role = 'satin';
    } else {
      role = 'fill';
    }
  } else if (mode === 'line-running') {
    if (metrics.isClosed && metrics.areaMm2 < LINE_TINY_AREA_MM2) {
      role = 'ignore';
      warnings.push(`Tiny region (${metrics.areaMm2.toFixed(2)} mm2) ignored.`);
    } else if (isLineArtFillOverlay || isLineArtSourceInk) {
      role = 'fill';
    } else if (isCenterline) {
      role = 'running';
    } else if (!metrics.isClosed) {
      if (metrics.minWidthMm <= LINE_RUNNING_MAX_WIDTH_MM) {
        role = 'running';
      } else {
        role = 'review';
        warnings.push('Open or ambiguous path requires manual review.');
      }
    } else if (
      isLongNarrow
      && metrics.minWidthMm >= SATIN_MIN_WIDTH_MM
      && metrics.maxWidthMm <= SATIN_MAX_WIDTH_MM
    ) {
      role = 'satin';
    } else if (metrics.areaMm2 >= LINE_LARGE_FILLED_REGION_MM2) {
      role = 'review';
      warnings.push('Large filled region requires manual review.');
    } else if (metrics.minWidthMm > LINE_RUNNING_MAX_WIDTH_MM) {
      role = 'fill';
    } else {
      role = 'running';
    }
  } else if (mode === 'patch-simplified') {
    if (metrics.areaMm2 < PATCH_TINY_AREA_MM2) {
      role = 'ignore';
      warnings.push(`Tiny region (${metrics.areaMm2.toFixed(2)} mm2) ignored.`);
    } else if (!metrics.isClosed) {
      if (isCenterline && metrics.minWidthMm <= PATCH_RUNNING_MAX_WIDTH_MM) {
        role = 'running';
      } else {
        role = 'review';
        warnings.push('Open illustration path requires manual review.');
      }
    } else if (
      isLongNarrow
      && metrics.minWidthMm >= SATIN_MIN_WIDTH_MM
      && metrics.maxWidthMm <= SATIN_MAX_WIDTH_MM
    ) {
      role = 'satin';
    } else if (metrics.areaMm2 < PATCH_DETAIL_REVIEW_AREA_MM2) {
      role = 'review';
      warnings.push('Small illustration detail requires manual review.');
    } else {
      role = 'fill';
    }
  } else if (isCenterline || object.recovery?.recoveredAs === 'line-art-running' || metrics.maxWidthMm < RUNNING_MAX_WIDTH_MM) {
    role = 'running';
  } else if (metrics.areaMm2 < MIN_AREA_MM2) {
    role = 'ignore';
    warnings.push(`Tiny region (${metrics.areaMm2.toFixed(2)} mm2) ignored.`);
  } else if (metrics.isClosed && isLongNarrow && metrics.minWidthMm >= SATIN_MIN_WIDTH_MM && metrics.maxWidthMm <= SATIN_MAX_WIDTH_MM) {
    role = 'satin';
  } else if (metrics.isClosed) {
    role = 'fill';
  } else {
    role = 'review';
    warnings.push('Open or ambiguous path requires manual review.');
  }

  if (role === 'satin' && metrics.minWidthMm < SATIN_MIN_WIDTH_MM) {
    role = 'review';
    warnings.push('Candidate satin is too thin for reliable stitching.');
  }

  if (role === 'fill' && object.source.openFillInLineArt && !object.recovery) {
    role = 'review';
    warnings.push('Open or ambiguous path requires manual review.');
  }

  if (role === 'fill' && metrics.maxWidthMm > 120) {
    warnings.push('Large fill area may need segmentation for stitch quality.');
  }

  const stitch = isTextOverlay
    ? defaultTextOverlayStitch(role)
    : defaultStitchForRole(role, metrics.minWidthMm, metrics.maxWidthMm);

  return {
    ...object,
    role,
    warnings: dedupe(warnings),
    geometry: {
      ...object.geometry,
      bounds: {
        x: roundTo(metrics.bounds.x, 3),
        y: roundTo(metrics.bounds.y, 3),
        width: roundTo(metrics.bounds.width, 3),
        height: roundTo(metrics.bounds.height, 3),
      },
      areaMm2: roundTo(metrics.areaMm2, 3),
      minWidthMm: roundTo(metrics.minWidthMm, 3),
      maxWidthMm: roundTo(metrics.maxWidthMm, 3),
    },
    stitch,
  };
}

function defaultTextOverlayStitch(role: EmbroideryObject['role']): EmbroideryObject['stitch'] {
  if (role === 'fill') {
    return {
      stitchAngle: 0,
      density: 0.95,
      underlay: false,
      pullCompensationMm: 0.05,
    };
  }

  if (role === 'running') {
    return {
      density: 1.4,
      underlay: false,
    };
  }

  return defaultStitchForRole(role, 0, 0);
}

function defaultStitchForRole(role: EmbroideryObject['role'], minWidthMm: number, maxWidthMm: number): EmbroideryObject['stitch'] {
  switch (role) {
    case 'running':
      return {
        density: 1,
        underlay: false,
      };
    case 'satin':
      return {
        stitchAngle: 90,
        density: 0.45,
        underlay: true,
        pullCompensationMm: minWidthMm < 1.4 ? 0.15 : 0.25,
      };
    case 'fill':
      return {
        stitchAngle: 45,
        density: maxWidthMm > 40 ? 0.48 : 0.42,
        underlay: true,
        pullCompensationMm: 0.2,
      };
    case 'review':
      return {
        underlay: false,
      };
    default:
      return {};
  }
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}
