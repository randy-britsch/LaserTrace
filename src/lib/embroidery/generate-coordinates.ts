import type { StitchOperation, StitchPlan } from './stitch-plan';
import type {
  NeedleCommand,
  StitchCoordinateOptions,
  StitchCoordinatePlan,
} from './stitch-coordinates';
import { generateFillCommands, generateInteriorFillConnector, type FillCommandsOptions, type Point2D } from './fill-generator';
import { generateSatinStitches } from './satin-generator';
import { estimateFillStitches, evaluateFillSafety } from './fill-safety';
import { EMBROIDERY_SVG_ATTR } from '../embroidery-svg-contract';
import { flattenSvgPathData } from './geometry/path-flatten';

const DEFAULTS: Required<StitchCoordinateOptions> = {
  defaultStitchLengthMm: 2.5,
  defaultFillSpacingMm: 0.4,
  defaultSatinSpacingMm: 0.35,
  defaultRunningStitchLengthMm: 2.5,
  defaultFillAngleDeg: 0,
  fillMethod: 'tatami',
  maxFillStitchLengthMm: 3,
  fillEdgeMarginMm: 0.2,
  fillEdgeInsetMm: 0,
  maxSatinStitchWidthMm: 8,
  minSatinStitchWidthMm: 0.8,
  satinEdgeInsetMm: 0.1,
  pathAwareFill: false,
  maxCoordinateCommands: 100000,
  maxEstimatedFillStitchesPerObject: 25000,
  maxEstimatedFillStitchesTotal: 75000,
  minFillSpacingMm: 0.6,
  allowSafetyReviewFillPreview: false,
  logoFlatFill: false,
};

const LOGO_FLAT_EDGE_MARGIN_MM = 0.03;
const LOGO_FILL_TRIM_JUMP_MM = 8;

function normalizeLogoFlatFillOperations(
  operations: StitchOperation[],
  defaultFillAngleDeg: number,
): StitchOperation[] {
  const colorStyles = new Map<string, { angleDeg: number; density: number }>();
  for (const operation of operations) {
    if ((operation.type !== 'fill' && operation.type !== 'satin') || !operation.colorHex) continue;
    const colorKey = operation.colorHex.toLowerCase();
    if (colorStyles.has(colorKey)) continue;
    const density = operation.stitchSettings.density;
    colorStyles.set(colorKey, {
      angleDeg: operation.stitchSettings.angleDeg ?? defaultFillAngleDeg,
      density: typeof density === 'number' && Number.isFinite(density) && density > 0 ? density : 0.45,
    });
  }

  return operations.map((operation) => {
    if ((operation.type !== 'fill' && operation.type !== 'satin') || !operation.colorHex) return operation;
    const style = colorStyles.get(operation.colorHex.toLowerCase());
    if (!style) return operation;
    return {
      ...operation,
      stitchSettings: {
        ...operation.stitchSettings,
        angleDeg: style.angleDeg,
        density: style.density,
      },
    };
  });
}

function estimateLogoFillAreaMm2(operation: StitchOperation): number {
  const bounds = operation.geometry.bounds;
  const boundsArea = bounds ? Math.max(0, bounds.width * bounds.height) : 0;
  const pathData = operation.geometry.pathData;
  if (!pathData) return boundsArea;

  const rings = flattenSvgPathData(pathData, { curveToleranceMm: 0.1 }).rings;
  const pathArea = rings.reduce((total, ring) => {
    let twiceArea = 0;
    for (let index = 0; index < ring.length; index += 1) {
      const current = ring[index];
      const next = ring[(index + 1) % ring.length];
      twiceArea += current.x * next.y - next.x * current.y;
    }
    return total + Math.abs(twiceArea) / 2;
  }, 0);

  // The sum of flattened contour areas remains conservative for nested rings,
  // while avoiding the much larger empty corners of concave logo regions.
  return pathArea > 0 ? Math.min(boundsArea || pathArea, pathArea) : boundsArea;
}

function resolveLogoFlatFillSpacingByColor(
  operations: StitchOperation[],
  options: Required<StitchCoordinateOptions>,
  designAreaMm2: number,
): Map<string, number> {
  const spacingByColor = new Map<string, number>();
  const fillOperations = operations.filter((operation) => operation.type === 'fill' || operation.type === 'satin');
  for (const operation of fillOperations) {
    if (!operation.colorHex) continue;
    const colorKey = operation.colorHex.toLowerCase();
    const areaMm2 = estimateLogoFillAreaMm2(operation);
    const fillSpacingMm = resolveFillSpacing(operation, options.defaultFillSpacingMm);
    const compactDenseLogoFillKind = operation.geometry.bounds
      && typeof operation.stitchSettings.density === 'number'
      && operation.stitchSettings.density >= 0.85
      ? getCompactDenseLogoFillKind(operation.geometry.bounds, areaMm2, operation.colorHex)
      : null;
    const minFillSpacingMm = compactDenseLogoFillKind
      ? Math.min(
        options.minFillSpacingMm,
        compactDenseLogoFillKind === 'accent' ? 0.22
          : compactDenseLogoFillKind === 'large-dark-wordmark' || compactDenseLogoFillKind === 'large-saturated-wordmark' ? 0.3
            : compactDenseLogoFillKind === 'dark-wordmark' ? 0.38
              : 0.32,
      )
      : options.minFillSpacingMm;
    const safety = evaluateFillSafety({
      areaMm2,
      fillSpacingMm,
      maxFillStitchLengthMm: options.maxFillStitchLengthMm,
      designAreaMm2,
      colorHex: operation.colorHex,
    }, {
      maxEstimatedFillStitchesPerObject: options.maxEstimatedFillStitchesPerObject,
      minFillSpacingMm,
      backgroundLikeAreaRatio: 1.01,
      reviewLightBackgroundFills: false,
    });
    spacingByColor.set(colorKey, Math.max(spacingByColor.get(colorKey) ?? 0, safety.adjustedSpacingMm ?? fillSpacingMm));
  }

  let estimatedTotal = fillOperations.reduce((total, operation) => {
    const colorKey = operation.colorHex?.toLowerCase();
    if (!colorKey) return total;
    const areaMm2 = estimateLogoFillAreaMm2(operation);
    return total + estimateFillStitches(areaMm2, spacingByColor.get(colorKey) ?? options.defaultFillSpacingMm, options.maxFillStitchLengthMm);
  }, 0);
  while (estimatedTotal > options.maxEstimatedFillStitchesTotal) {
    const scale = estimatedTotal / options.maxEstimatedFillStitchesTotal;
    for (const [colorKey, spacingMm] of spacingByColor) {
      spacingByColor.set(colorKey, roundTo(spacingMm * scale, 3));
    }
    const nextEstimatedTotal = fillOperations.reduce((total, operation) => {
      const colorKey = operation.colorHex?.toLowerCase();
      if (!colorKey) return total;
      const areaMm2 = Math.max(0, (operation.geometry.bounds?.width ?? 0) * (operation.geometry.bounds?.height ?? 0));
      return total + estimateFillStitches(areaMm2, spacingByColor.get(colorKey) ?? options.defaultFillSpacingMm, options.maxFillStitchLengthMm);
    }, 0);
    if (nextEstimatedTotal >= estimatedTotal) break;
    estimatedTotal = nextEstimatedTotal;
  }

  return spacingByColor;
}

function omitSingleStitchFillRuns(points: Point2D[]): Point2D[] {
  const retained: Point2D[] = [];
  let runStart = 0;
  for (let index = 1; index <= points.length; index += 1) {
    if (index < points.length && !points[index].jump) continue;
    const first = points[runStart];
    const hasMachineVisibleSegment = points.slice(runStart + 1, index).some((point) => (
      Math.round(point.x * 10) !== Math.round(first.x * 10)
      || Math.round(point.y * 10) !== Math.round(first.y * 10)
    ));
    if (hasMachineVisibleSegment) retained.push(...points.slice(runStart, index));
    runStart = index;
  }
  return retained;
}

type RunningSamplePoint = { x: number; y: number; jump?: boolean };

function getCompactDenseLogoFillKind(
  bounds: NonNullable<StitchOperation['geometry']['bounds']>,
  areaMm2: number,
  colorHex?: string,
): 'accent' | 'saturated-wordmark' | 'dark-wordmark' | 'large-dark-wordmark' | 'large-saturated-wordmark' | null {
  const maxDim = Math.max(bounds.width, bounds.height);
  const minDim = Math.max(0.01, Math.min(bounds.width, bounds.height));
  const compactAccent = areaMm2 <= 700 && maxDim <= 80 && minDim <= 18;
  if (compactAccent) return 'accent';
  const compactWordmarkRegion = areaMm2 <= 1400
    && maxDim <= 90
    && minDim <= 24
    && maxDim / minDim >= 1.3;

  const hex = colorHex?.match(/^#?([0-9a-f]{6})$/i)?.[1];
  if (!hex) return compactWordmarkRegion ? 'saturated-wordmark' : null;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max > 0 ? (max - min) / max : 0;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  const largeDarkWordmarkRegion = luminance <= 45
    && saturation < 0.2
    && areaMm2 <= 5500
    && maxDim <= 105
    && minDim <= 55
    && maxDim / minDim >= 1.3;
  if (largeDarkWordmarkRegion) return 'large-dark-wordmark';
  const largeSaturatedWordmarkRegion = saturation >= 0.35
    && luminance >= 25
    && luminance <= 190
    && areaMm2 <= 4200
    && maxDim <= 105
    && minDim <= 45
    && maxDim / minDim >= 1.8;
  if (largeSaturatedWordmarkRegion) return 'large-saturated-wordmark';
  if (!compactWordmarkRegion) return null;
  return luminance <= 45 && saturation < 0.2 ? 'dark-wordmark' : 'saturated-wordmark';
}

function isCompactLightLogoDetailFill(
  bounds: NonNullable<StitchOperation['geometry']['bounds']>,
  areaMm2: number,
  colorHex?: string,
): boolean {
  const hex = colorHex?.match(/^#?([0-9a-f]{6})$/i)?.[1];
  if (!hex) return false;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max > 0 ? (max - min) / max : 0;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  const maxDim = Math.max(bounds.width, bounds.height);
  const minDim = Math.max(0.01, Math.min(bounds.width, bounds.height));
  return luminance >= 245
    && saturation <= 0.05
    && areaMm2 <= 140
    && maxDim <= 16
    && minDim <= 9;
}

function hasLaterOverlayFill(
  operation: StitchOperation,
  followingOperations: StitchOperation[],
  designAreaMm2: number,
): boolean {
  const bounds = operation.geometry.bounds;
  const pathCount = operation.geometry.pathData?.match(/\bM\b/gi)?.length ?? 0;
  if (!bounds || pathCount !== 2 || bounds.width * bounds.height < designAreaMm2 * 0.35) {
    return false;
  }

  const toleranceMm = 0.5;
  return followingOperations.some((candidate) => {
    const candidateBounds = candidate.type === 'fill' ? candidate.geometry.bounds : undefined;
    if (!candidateBounds || candidate.colorHex === operation.colorHex) return false;
    return candidateBounds.x >= bounds.x - toleranceMm
      && candidateBounds.y >= bounds.y - toleranceMm
      && candidateBounds.x + candidateBounds.width <= bounds.x + bounds.width + toleranceMm
      && candidateBounds.y + candidateBounds.height <= bounds.y + bounds.height + toleranceMm;
  });
}

export function generateStitchCoordinates(
  plan: StitchPlan,
  options: StitchCoordinateOptions = {},
): StitchCoordinatePlan {
  const fillOperations = plan.operations.filter((operation) => operation.type === 'fill');
  const fillColors = new Set(fillOperations.map((operation) => operation.colorHex?.toLowerCase() ?? ''));
  const monochromeLogoFillInsetMm = options.logoFlatFill && fillOperations.length > 1 && fillColors.size === 1
    ? 0.22
    : 0;
  const cfg = {
    ...DEFAULTS,
    ...options,
    fillEdgeInsetMm: Math.max(options.fillEdgeInsetMm ?? 0, monochromeLogoFillInsetMm),
  };
  const operations = cfg.logoFlatFill
    ? normalizeLogoFlatFillOperations(plan.operations, cfg.defaultFillAngleDeg)
    : plan.operations;
  const designAreaMm2 = Math.max(1, plan.widthMm * plan.heightMm);
  const logoFlatFillSpacingByColor = cfg.logoFlatFill
    ? resolveLogoFlatFillSpacingByColor(operations, cfg, designAreaMm2)
    : new Map<string, number>();
  const logoThreadColorsWithCompoundPaths = new Set<string>();
  if (cfg.logoFlatFill && cfg.fillMethod === 'tatami_underlay') {
    for (const operation of operations) {
      if ((operation.type !== 'fill' && operation.type !== 'satin') || !operation.colorHex || !operation.geometry.pathData) continue;
      if (flattenSvgPathData(operation.geometry.pathData).rings.length > 1) {
        logoThreadColorsWithCompoundPaths.add(operation.colorHex.toLowerCase());
      }
    }
  }
  const commands: NeedleCommand[] = [];
  const warnings: string[] = [];
  for (const [colorKey, spacingMm] of logoFlatFillSpacingByColor) {
    const hasLooserRegion = operations.some((operation) => (
      (operation.type === 'fill' || operation.type === 'satin')
      && operation.colorHex?.toLowerCase() === colorKey
      && resolveFillSpacing(operation, cfg.defaultFillSpacingMm) + 0.001 < spacingMm
    ));
    if (hasLooserRegion) {
      warnings.push(`Thread color ${colorKey}: logo fill spacing unified to ${spacingMm.toFixed(2)} mm for consistent region coverage and stitch safety.`);
    }
  }

  let currentX = 0;
  let currentY = 0;
  let generatedFillStitches = 0;
  for (const [operationIndex, op] of operations.entries()) {
    if (op.type === 'color-change' || op.type === 'trim' || op.type === 'stop' || op.type === 'jump') {
      commands.push({
        type: op.type,
        x: currentX,
        y: currentY,
        colorHex: op.colorHex,
        sourceOperationId: op.id,
        sourceObjectId: op.objectId,
      });
      continue;
    }

    if (op.type === 'running') {
      const sampled = runningPointsFromOperation(op, cfg.defaultRunningStitchLengthMm, warnings);
      for (const p of sampled) {
        if (p.jump) {
          commands.push({
            type: 'jump',
            x: p.x,
            y: p.y,
            colorHex: op.colorHex,
            sourceOperationId: op.id,
            sourceObjectId: op.objectId,
          });
          currentX = p.x;
          currentY = p.y;
        }
        commands.push({
          type: 'stitch',
          x: p.x,
          y: p.y,
          colorHex: op.colorHex,
          sourceOperationId: op.id,
          sourceObjectId: op.objectId,
        });
        currentX = p.x;
        currentY = p.y;
      }
      continue;
    }

    if (op.type === 'fill') {
      const generatedPoints = generateFillPoints(
        op,
        cfg,
        warnings,
        generatedFillStitches,
        designAreaMm2,
        hasLaterOverlayFill(op, operations.slice(operationIndex + 1), designAreaMm2),
        logoThreadColorsWithCompoundPaths,
        logoFlatFillSpacingByColor,
      );
      const pts = cfg.logoFlatFill ? omitSingleStitchFillRuns(generatedPoints) : generatedPoints;
      const needsJump = pts.length > 0 && !pts[0].jump
        && Math.hypot(pts[0].x - currentX, pts[0].y - currentY) > 0.001;
      const extraCommands = pts.reduce((count, point, index) => {
        const previous = pts[index - 1];
        const longInternalJump = cfg.logoFlatFill && index > 0 && point.jump
          && Math.hypot(point.x - previous.x, point.y - previous.y) > LOGO_FILL_TRIM_JUMP_MM;
        return count + Number(Boolean(point.jump)) + Number(Boolean(point.trim || longInternalJump));
      }, 0);
      enforceCoordinateLimit(commands.length + pts.length + extraCommands + (needsJump ? 1 : 0), cfg.maxCoordinateCommands, op.id);
      if (pts.length > 0) {
        const first = pts[0];
        if (needsJump) {
          commands.push({
            type: 'jump',
            x: first.x,
            y: first.y,
            colorHex: op.colorHex,
            sourceOperationId: op.id,
            sourceObjectId: op.objectId,
          });
          currentX = first.x;
          currentY = first.y;
        }
      }
      let hasSewnPointInOperation = false;
      for (const p of pts) {
        const longInternalJump = cfg.logoFlatFill && hasSewnPointInOperation && p.jump
          && Math.hypot(p.x - currentX, p.y - currentY) > LOGO_FILL_TRIM_JUMP_MM;
        if (p.trim || longInternalJump) {
          commands.push({
            type: 'trim',
            x: currentX,
            y: currentY,
            colorHex: op.colorHex,
            sourceOperationId: op.id,
            sourceObjectId: op.objectId,
          });
        }
        if (p.jump) {
          commands.push({
            type: 'jump',
            x: p.x,
            y: p.y,
            colorHex: op.colorHex,
            sourceOperationId: op.id,
            sourceObjectId: op.objectId,
          });
          currentX = p.x;
          currentY = p.y;
        }
        commands.push({
          type: 'stitch',
          x: p.x,
          y: p.y,
          colorHex: op.colorHex,
          sourceOperationId: op.id,
          sourceObjectId: op.objectId,
        });
        currentX = p.x;
        currentY = p.y;
        hasSewnPointInOperation = true;
      }
      generatedFillStitches += pts.length;
      continue;
    }

    if (op.type === 'satin') {
      const usesPathAwareSatinFill = Boolean(op.geometry.pathData) && (cfg.pathAwareFill || cfg.logoFlatFill);
      let pts: Point2D[];
      if (usesPathAwareSatinFill) {
        const warningStart = warnings.length;
        pts = generateFillPoints(
          op,
          { ...cfg, fillMethod: 'tatami', maxFillStitchLengthMm: DEFAULTS.maxFillStitchLengthMm },
          warnings,
          generatedFillStitches,
          designAreaMm2,
          hasLaterOverlayFill(op, operations.slice(operationIndex + 1), designAreaMm2),
          logoThreadColorsWithCompoundPaths,
          logoFlatFillSpacingByColor,
        );
        const usedBoundsFallback = warnings.slice(warningStart).some(warning => (
          warning.includes(`Operation ${op.id}: fill generated from bounds approximation.`)
        ));
        if (usedBoundsFallback) {
          pts = [];
          warnings.push(`Operation ${op.id}: satin path skipped because path-aware fill fell back to bounds.`);
        }
        generatedFillStitches += pts.length;
      } else {
        pts = generateSatinPoints(op, cfg, warnings);
      }
      const needsJump = pts.length > 0
        && !pts[0].jump
        && Math.hypot(pts[0].x - currentX, pts[0].y - currentY) > 0.001;
      enforceCoordinateLimit(
        commands.length + pts.length + (needsJump ? 1 : 0) + pts.filter(point => point.jump).length,
        cfg.maxCoordinateCommands,
        op.id,
      );
      if (pts.length > 0) {
        const first = pts[0];
        if (needsJump) {
          commands.push({
            type: 'jump',
            x: first.x,
            y: first.y,
            colorHex: op.colorHex,
            sourceOperationId: op.id,
            sourceObjectId: op.objectId,
          });
          currentX = first.x;
          currentY = first.y;
        }
      }
      for (const p of pts) {
        if (p.jump) {
          commands.push({
            type: 'jump',
            x: p.x,
            y: p.y,
            colorHex: op.colorHex,
            sourceOperationId: op.id,
            sourceObjectId: op.objectId,
          });
          currentX = p.x;
          currentY = p.y;
        }
        commands.push({
          type: 'stitch',
          x: p.x,
          y: p.y,
          colorHex: op.colorHex,
          sourceOperationId: op.id,
          sourceObjectId: op.objectId,
        });
        currentX = p.x;
        currentY = p.y;
      }
      continue;
    }
  }

  const summary = summarizeCommands(commands, plan.summary.lineArt);

  return {
    id: `${plan.id}-coords`,
    units: 'mm',
    widthMm: plan.widthMm,
    heightMm: plan.heightMm,
    threadPalette: plan.threadPalette,
    commands,
    summary,
    warnings: dedupe([...plan.warnings, ...warnings]),
  };
}

interface CoordinatePreviewRenderOptions {
  includeMachineCommands?: boolean;
  includeJumpCommands?: boolean;
  includeTrimMarkers?: boolean;
  cropToStitches?: boolean;
  fabricColor?: string;
}

export function renderCoordinatePreviewSvg(
  coordinatePlan: StitchCoordinatePlan,
  options: CoordinatePreviewRenderOptions = {},
): string {
  const viewport = options.cropToStitches === false
    ? fullPlanViewport(coordinatePlan)
    : stitchedContentViewport(coordinatePlan) ?? fullPlanViewport(coordinatePlan);
  const runningSegments = buildRunningSegments(coordinatePlan.commands);
  const fabricColor = normalizePreviewColor(options.fabricColor ?? '#ffffff');
  const jumpSegments = options.includeMachineCommands || options.includeJumpCommands
    ? buildJumpSegments(coordinatePlan.commands)
    : [];
  const trimMarkers = options.includeMachineCommands || options.includeTrimMarkers
    ? coordinatePlan.commands
      .filter((c) => c.type === 'trim')
      .map((c, i) => `<circle cx="${c.x}" cy="${c.y}" r="0.8" class="emb-trim" fill="#dc2626" data-marker="trim-${i}"/>`)
    : [];
  const ccMarkers = options.includeMachineCommands
    ? coordinatePlan.commands
      .filter((c) => c.type === 'color-change')
      .map((c, i) => `<rect x="${c.x - 0.8}" y="${c.y - 0.8}" width="1.6" height="1.6" class="emb-color-change" fill="#2563eb" data-marker="cc-${i}"/>`)
    : [];

  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${formatPreviewNumber(viewport.width)}mm" height="${formatPreviewNumber(viewport.height)}mm" viewBox="${formatPreviewNumber(viewport.x)} ${formatPreviewNumber(viewport.y)} ${formatPreviewNumber(viewport.width)} ${formatPreviewNumber(viewport.height)}">\n  <rect x="${formatPreviewNumber(viewport.x)}" y="${formatPreviewNumber(viewport.y)}" width="${formatPreviewNumber(viewport.width)}" height="${formatPreviewNumber(viewport.height)}" fill="${fabricColor}"/>\n  <g id="coordinate-preview">\n    ${runningSegments.join('\n    ')}\n    ${jumpSegments.join('\n    ')}\n    ${trimMarkers.join('\n    ')}\n    ${ccMarkers.join('\n    ')}\n  </g>\n</svg>`;
}

function fullPlanViewport(coordinatePlan: StitchCoordinatePlan): { x: number; y: number; width: number; height: number } {
  return {
    x: 0,
    y: 0,
    width: coordinatePlan.widthMm,
    height: coordinatePlan.heightMm,
  };
}

function stitchedContentViewport(coordinatePlan: StitchCoordinatePlan): { x: number; y: number; width: number; height: number } | null {
  const stitchCommands = coordinatePlan.commands.filter((command) => command.type === 'stitch');
  if (stitchCommands.length === 0) return null;

  const minX = Math.min(...stitchCommands.map((command) => command.x));
  const minY = Math.min(...stitchCommands.map((command) => command.y));
  const maxX = Math.max(...stitchCommands.map((command) => command.x));
  const maxY = Math.max(...stitchCommands.map((command) => command.y));
  const contentWidth = Math.max(0.1, maxX - minX);
  const contentHeight = Math.max(0.1, maxY - minY);
  const padding = Math.max(1, Math.max(contentWidth, contentHeight) * 0.04);
  const x = Math.max(0, minX - padding);
  const y = Math.max(0, minY - padding);
  const right = Math.min(coordinatePlan.widthMm, maxX + padding);
  const bottom = Math.min(coordinatePlan.heightMm, maxY + padding);

  return {
    x,
    y,
    width: Math.max(0.1, right - x),
    height: Math.max(0.1, bottom - y),
  };
}

function formatPreviewNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

function runningPointsFromOperation(
  operation: StitchOperation,
  spacing: number,
  warnings: string[],
): RunningSamplePoint[] {
  if (operation.geometry.points && operation.geometry.points.length >= 2) {
    return samplePolylineWithJumps(operation.geometry.points as RunningSamplePoint[], spacing);
  }

  warnings.push(`Operation ${operation.id}: running path skipped because it has no needle points.`);
  return [];
}

function samplePolylineWithJumps(
  points: RunningSamplePoint[],
  spacing: number,
): RunningSamplePoint[] {
  const out: RunningSamplePoint[] = [];
  let segment: RunningSamplePoint[] = [];

  const flush = () => {
    if (segment.length === 0) return;
    const sampled = samplePolyline(segment, spacing) as RunningSamplePoint[];
    if (sampled.length > 0 && segment[0].jump) {
      sampled[0] = { ...sampled[0], jump: true };
    }
    out.push(...sampled);
    segment = [];
  };

  for (const point of points) {
    if (point.jump && segment.length > 0) {
      flush();
    }
    segment.push(point);
  }
  flush();

  return out;
}

function generateFillPoints(
  operation: StitchOperation,
  options: Required<StitchCoordinateOptions>,
  warnings: string[],
  currentTotalFillStitches: number,
  designAreaMm2: number,
  hasOverlayFill: boolean,
  logoThreadColorsWithCompoundPaths: ReadonlySet<string>,
  logoFlatFillSpacingByColor: ReadonlyMap<string, number>,
): Point2D[] {
  const areaMm2 = Math.max(
    0,
    operation.geometry.bounds
      ? operation.geometry.bounds.width * operation.geometry.bounds.height
      : 0,
  );
  let fillSpacingMm = resolveFillSpacing(operation, options.defaultFillSpacingMm);
  if (options.logoFlatFill && operation.colorHex) {
    fillSpacingMm = Math.max(fillSpacingMm, logoFlatFillSpacingByColor.get(operation.colorHex.toLowerCase()) ?? 0);
  }
  const compactDenseLogoFillKind = options.logoFlatFill
    && operation.geometry.bounds
    && typeof operation.stitchSettings.density === 'number'
    && operation.stitchSettings.density >= 0.85
      ? getCompactDenseLogoFillKind(operation.geometry.bounds, areaMm2, operation.colorHex)
      : null;
  const compactDenseLogoFill = Boolean(compactDenseLogoFillKind);
  const compactLightLogoDetailFill = options.logoFlatFill
    && operation.geometry.bounds
    ? isCompactLightLogoDetailFill(operation.geometry.bounds, areaMm2, operation.colorHex)
    : false;
  const safety = evaluateFillSafety({
    areaMm2,
    fillSpacingMm,
    maxFillStitchLengthMm: options.maxFillStitchLengthMm,
    designAreaMm2,
    colorHex: operation.colorHex,
    currentTotalEstimatedStitches: options.logoFlatFill ? 0 : currentTotalFillStitches,
  }, {
    maxEstimatedFillStitchesPerObject: options.maxEstimatedFillStitchesPerObject,
    maxEstimatedFillStitchesTotal: options.maxEstimatedFillStitchesTotal,
    minFillSpacingMm: compactDenseLogoFill
      ? Math.min(options.minFillSpacingMm, compactDenseLogoFillKind === 'accent' ? 0.22 : compactDenseLogoFillKind === 'large-dark-wordmark' || compactDenseLogoFillKind === 'large-saturated-wordmark' ? 0.3 : compactDenseLogoFillKind === 'dark-wordmark' ? 0.38 : 0.32)
      : options.minFillSpacingMm,
    backgroundLikeAreaRatio: options.logoFlatFill ? 1.01 : undefined,
    reviewLightBackgroundFills: !options.logoFlatFill,
  });

  for (const warning of safety.warnings) {
    warnings.push(`Operation ${operation.id}: ${warning}`);
  }

  if (safety.shouldReview || safety.shouldSkip) {
    if (options.allowSafetyReviewFillPreview) {
      warnings.push(`Operation ${operation.id}: fill safety review triggered; generating bounded preview fill under safety caps.`);
      fillSpacingMm = Math.max(fillSpacingMm, options.minFillSpacingMm);
    } else {
    warnings.push(`Operation ${operation.id}: fill generation skipped by safety review.`);
    return [];
    }
  }

  fillSpacingMm = safety.adjustedSpacingMm ?? fillSpacingMm;
  // A later, differently colored fill owns a compound base's apparent counter.
  // Stitching that base solid avoids a travel jump through the overlay on every row.
  const effectivePathAwareFill = options.logoFlatFill || options.pathAwareFill;
  const compoundFillRule: 'independent' | 'even-odd' | 'outer' = hasOverlayFill
    ? 'outer'
    : options.logoFlatFill
      ? 'even-odd'
      : 'independent';
  const effectiveFillEdgeMarginMm = options.logoFlatFill
    ? Math.min(options.fillEdgeMarginMm, LOGO_FLAT_EDGE_MARGIN_MM)
    : options.fillEdgeMarginMm;
  const preserveCompactLogoDetails = compactDenseLogoFill || compactLightLogoDetailFill;
  const preserveLogoOutline = options.logoFlatFill && (compactDenseLogoFill || compactLightLogoDetailFill);
  let result = generateFillCommands(operation, {
    defaultFillSpacingMm: fillSpacingMm,
    spacingAlreadyResolved: true,
    defaultFillAngleDeg: options.defaultFillAngleDeg,
    maxFillStitchLengthMm: options.maxFillStitchLengthMm,
    fillEdgeMarginMm: effectiveFillEdgeMarginMm,
    fillEdgeInsetMm: options.fillEdgeInsetMm,
    pathAwareFill: effectivePathAwareFill,
    fitPathDataToBounds: options.logoFlatFill,
    compoundFillRule,
    preserveSmallDetails: preserveCompactLogoDetails,
    preserveSmallDetailOutlines: options.logoFlatFill,
    preserveLargeThinStrokes: options.logoFlatFill,
    preserveCounterOutlines: options.logoFlatFill,
    preserveExteriorOutline: false,
  });

  const perObjectCap = options.maxEstimatedFillStitchesPerObject;
  if (result.points.length > perObjectCap) {
    const retrySpacing = roundTo(fillSpacingMm * (result.points.length / perObjectCap), 3);
    warnings.push(`Operation ${operation.id}: fill spacing increased again to ${retrySpacing.toFixed(2)} mm after actual stitch count exceeded safety cap.`);
    result = generateFillCommands(operation, {
      defaultFillSpacingMm: retrySpacing,
      spacingAlreadyResolved: true,
      defaultFillAngleDeg: options.defaultFillAngleDeg,
      maxFillStitchLengthMm: options.maxFillStitchLengthMm,
      fillEdgeMarginMm: effectiveFillEdgeMarginMm,
      fillEdgeInsetMm: options.fillEdgeInsetMm,
      pathAwareFill: effectivePathAwareFill,
      fitPathDataToBounds: options.logoFlatFill,
      compoundFillRule,
      preserveSmallDetails: preserveCompactLogoDetails,
      preserveSmallDetailOutlines: options.logoFlatFill,
      preserveLargeThinStrokes: options.logoFlatFill,
      preserveCounterOutlines: options.logoFlatFill,
      preserveExteriorOutline: false,
    });
    fillSpacingMm = retrySpacing;
  }

  const remainingBudget = Math.max(
    1,
    options.maxEstimatedFillStitchesTotal - (options.logoFlatFill ? 0 : currentTotalFillStitches),
  );
  if (result.points.length > remainingBudget) {
    const retrySpacing = roundTo(fillSpacingMm * (result.points.length / remainingBudget), 3);
    warnings.push(`Operation ${operation.id}: fill spacing increased to ${retrySpacing.toFixed(2)} mm to stay within the total coordinate budget.`);
    result = generateFillCommands(operation, {
      defaultFillSpacingMm: retrySpacing,
      spacingAlreadyResolved: true,
      defaultFillAngleDeg: options.defaultFillAngleDeg,
      maxFillStitchLengthMm: options.maxFillStitchLengthMm,
      fillEdgeMarginMm: effectiveFillEdgeMarginMm,
      fillEdgeInsetMm: options.fillEdgeInsetMm,
      pathAwareFill: effectivePathAwareFill,
      fitPathDataToBounds: options.logoFlatFill,
      compoundFillRule,
      preserveSmallDetails: preserveCompactLogoDetails,
      preserveSmallDetailOutlines: options.logoFlatFill,
      preserveLargeThinStrokes: options.logoFlatFill,
      preserveCounterOutlines: options.logoFlatFill,
      preserveExteriorOutline: false,
    });
  }

  if (options.fillMethod === 'tatami_underlay' && result.points.length > 0) {
    const hasOpenCounter = compoundFillRule === 'even-odd'
      && Boolean(operation.geometry.pathData)
      && flattenSvgPathData(operation.geometry.pathData ?? '').rings.length > 1;
    const skipUnderlayForLogoThreadColor = options.logoFlatFill
      && Boolean(operation.colorHex)
      && logoThreadColorsWithCompoundPaths.has(operation.colorHex?.toLowerCase() ?? '');
    const underlayBudget = Math.min(
      perObjectCap - result.points.length,
      options.maxEstimatedFillStitchesTotal - currentTotalFillStitches - result.points.length,
      options.maxCoordinateCommands - currentTotalFillStitches - result.points.length,
    );
    if (skipUnderlayForLogoThreadColor && !hasOpenCounter) {
      warnings.push(`Operation ${operation.id}: perpendicular underlay skipped for same-color logo regions to match a compound region with open counters.`);
    } else if (hasOpenCounter) {
      warnings.push(`Operation ${operation.id}: perpendicular underlay skipped for a compound fill path to preserve open areas.`);
    } else if (underlayBudget <= 0 || (operation.geometry.pathData && result.strategy !== 'path-aware')) {
      warnings.push(`Operation ${operation.id}: perpendicular underlay skipped because safe shape clipping or stitch budget was unavailable.`);
    } else {
      const underlayOperation: StitchOperation = {
        ...operation,
        stitchSettings: {
          ...operation.stitchSettings,
          angleDeg: (operation.stitchSettings.angleDeg ?? options.defaultFillAngleDeg) + 90,
        },
      };
      let underlaySpacingMm = Math.max(0.75, fillSpacingMm * 3);
      const underlayOptions: FillCommandsOptions = {
        defaultFillSpacingMm: underlaySpacingMm,
        spacingAlreadyResolved: true,
        defaultFillAngleDeg: options.defaultFillAngleDeg + 90,
        maxFillStitchLengthMm: options.maxFillStitchLengthMm,
        fillEdgeMarginMm: Math.max(0.3, effectiveFillEdgeMarginMm),
        fillEdgeInsetMm: options.fillEdgeInsetMm,
        pathAwareFill: effectivePathAwareFill,
        fitPathDataToBounds: options.logoFlatFill,
        compoundFillRule,
        preserveSmallDetails: false,
        preserveSmallDetailOutlines: false,
        preserveLargeThinStrokes: false,
        preserveExteriorOutline: false,
      };
      let underlay = generateFillCommands(underlayOperation, underlayOptions);
      for (let attempt = 0; attempt < 3 && underlay.points.length > underlayBudget; attempt += 1) {
        underlaySpacingMm *= 2;
        underlay = generateFillCommands(underlayOperation, {
          ...underlayOptions,
          defaultFillSpacingMm: underlaySpacingMm,
        });
      }
      if (underlay.points.length > 0
        && underlay.points.length <= underlayBudget
        && (!operation.geometry.pathData || underlay.strategy === 'path-aware')) {
        const underlayEnd = underlay.points[underlay.points.length - 1];
        const topStart = result.points[0];
        const connector = generateInteriorFillConnector(
          operation,
          underlayEnd,
          topStart,
          options.maxFillStitchLengthMm,
          options.logoFlatFill,
        );
        const useConnector = connector !== null
          && underlay.points.length + connector.length <= underlayBudget;
        const travelDistance = Math.hypot(topStart.x - underlayEnd.x, topStart.y - underlayEnd.y);
        result = {
          ...result,
          points: useConnector
            ? [...underlay.points, ...connector, ...result.points.slice(1)]
            : [...underlay.points, { ...topStart, jump: true, trim: travelDistance > 8 }, ...result.points.slice(1)],
          warnings: [...underlay.warnings, ...result.warnings],
        };
      } else {
        warnings.push(`Operation ${operation.id}: perpendicular underlay skipped because safe shape clipping or stitch budget was unavailable.`);
      }
    }
  }

  if (preserveLogoOutline) {
    const outline = generateFillCommands(operation, {
      defaultFillSpacingMm: fillSpacingMm,
      spacingAlreadyResolved: true,
      defaultFillAngleDeg: options.defaultFillAngleDeg,
      maxFillStitchLengthMm: options.maxFillStitchLengthMm,
      fillEdgeMarginMm: effectiveFillEdgeMarginMm,
      pathAwareFill: effectivePathAwareFill,
      fitPathDataToBounds: options.logoFlatFill,
      compoundFillRule,
      preserveSmallDetails: false,
      preserveExteriorOutline: true,
      outlineOnly: true,
    });
    if (outline.points.length > 0) {
      outline.points[0] = { ...outline.points[0], jump: true };
    }
    result = {
      points: [...result.points, ...outline.points],
      rowCount: result.rowCount,
      warnings: [...result.warnings, ...outline.warnings],
      strategy: result.strategy === 'path-aware' && outline.strategy === 'path-aware' ? 'path-aware' : 'bounds',
    };
  }

  for (const warning of result.warnings) {
    warnings.push(`Operation ${operation.id}: ${warning}`);
  }

  if (result.strategy === 'bounds' && operation.geometry.pathData) {
    warnings.push(`Operation ${operation.id}: fill generated from bounds approximation.`);
  }

  return result.points;
}

function generateSatinPoints(
  operation: StitchOperation,
  options: Required<StitchCoordinateOptions>,
  warnings: string[],
): Array<{ x: number; y: number }> {
  const b = operation.geometry.bounds;
  if (!b) return [];

  if (operation.geometry.pathData) {
    warnings.push(`Operation ${operation.id}: satin bounds approximation skipped because path geometry has no satin rails.`);
    return [];
  }

  const minorWidth = Math.min(b.width, b.height);
  if (minorWidth < options.minSatinStitchWidthMm) {
    warnings.push(
      `Operation ${operation.id}: satin is too narrow (${minorWidth.toFixed(2)} mm) and may stitch poorly.`,
    );
  }
  if (minorWidth > options.maxSatinStitchWidthMm) {
    warnings.push(
      `Operation ${operation.id}: satin is too wide (${minorWidth.toFixed(2)} mm) and should be fill.`,
    );
  }

  const spacing = Math.max(0.05, options.defaultSatinSpacingMm);
  return generateSatinStitches({
    bounds: b,
    spacingMm: spacing,
    edgeInsetMm: options.satinEdgeInsetMm,
  }).points;
}

function samplePolyline(
  points: Array<{ x: number; y: number }>,
  spacing: number,
): Array<{ x: number; y: number }> {
  if (points.length === 0) return [];
  const out: Array<{ x: number; y: number }> = [points[0]];
  const step = Math.max(0.05, spacing);

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) continue;

    const segments = Math.max(1, Math.floor(dist / step));
    for (let s = 1; s <= segments; s++) {
      const t = s / segments;
      out.push({
        x: a.x + dx * t,
        y: a.y + dy * t,
      });
    }
  }

  return out;
}

function summarizeCommands(
  commands: NeedleCommand[],
  planLineArt?: StitchPlan['summary']['lineArt'],
): StitchCoordinatePlan['summary'] {
  let stitchCount = 0;
  let jumpCount = 0;
  let trimCount = 0;
  let colorChangeCount = 0;
  let stopCount = 0;

  for (const command of commands) {
    if (command.type === 'stitch') stitchCount++;
    if (command.type === 'jump') jumpCount++;
    if (command.type === 'trim') trimCount++;
    if (command.type === 'color-change') colorChangeCount++;
    if (command.type === 'stop') stopCount++;
  }

  return {
    commandCount: commands.length,
    stitchCount,
    jumpCount,
    trimCount,
    colorChangeCount,
    stopCount,
    threadChanges: colorChangeCount,
    ...(buildLineArtSummary(commands, trimCount, planLineArt) ?? {}),
  };
}

function buildRunningSegments(commands: NeedleCommand[]): string[] {
  const segments: string[] = [];
  let current: NeedleCommand[] = [];

  for (const command of commands) {
    if (command.type === 'stitch') {
      current.push(command);
      continue;
    }

    if (current.length > 1) {
      segments.push(renderRunningSegment(current, segments.length + 1));
    }
    current = [];
  }

  if (current.length > 1) {
    segments.push(renderRunningSegment(current, segments.length + 1));
  }

  return segments;
}

function renderRunningSegment(commands: NeedleCommand[], index: number): string {
  const [first, ...rest] = commands;
  const pathData = `M ${first.x} ${first.y} ${rest.map((point) => `L ${point.x} ${point.y}`).join(' ')}`;
  const threadColor = normalizePreviewColor(first.colorHex);
  return `<path d="${pathData}" class="emb-running" fill="none" stroke="${threadColor}" stroke-width="0.45" stroke-linecap="round" stroke-linejoin="round" data-segment="running-${index}" ${EMBROIDERY_SVG_ATTR.threadColor}="${threadColor}"/>`;
}

function normalizePreviewColor(colorHex?: string): string {
  return /^#[0-9a-f]{6}$/i.test(colorHex ?? '') ? (colorHex as string).toLowerCase() : '#111827';
}

function buildJumpSegments(commands: NeedleCommand[]): string[] {
  const segments: string[] = [];
  let lastStitch: NeedleCommand | null = null;

  for (const command of commands) {
    if (command.type === 'stitch') {
      lastStitch = command;
      continue;
    }
    if (command.type !== 'jump' || !lastStitch) continue;

    const lineArtClass = command.sourceObjectId?.includes(':subpath:') ? ' emb-jump-line-art' : '';
    segments.push(`<line x1="${lastStitch.x}" y1="${lastStitch.y}" x2="${command.x}" y2="${command.y}" class="emb-jump${lineArtClass}" stroke="#9ca3af" stroke-width="0.2" stroke-dasharray="0.8 0.6" data-jump="jump-${segments.length}"/>`);
  }

  return segments;
}

function buildLineArtSummary(
  commands: NeedleCommand[],
  trimCount: number,
  planLineArt?: StitchPlan['summary']['lineArt'],
): Pick<StitchCoordinatePlan['summary'], 'lineArt'> | null {
  const recoveredRunningObjectIds = new Set(
    commands
      .filter((command) => command.type === 'stitch' && command.sourceObjectId?.includes(':subpath:'))
      .map((command) => command.sourceObjectId as string),
  );
  const jumpWithoutTrimCount = commands.filter(
    (command) => command.type === 'jump' && command.sourceObjectId?.includes(':subpath:'),
  ).length;

  if (recoveredRunningObjectIds.size === 0 && jumpWithoutTrimCount === 0) {
    return null;
  }

  return {
    lineArt: {
      recoveredRunningObjectCount: planLineArt?.recoveredRunningObjectCount ?? recoveredRunningObjectIds.size,
      removedShortFragmentCount: planLineArt?.removedShortFragmentCount ?? 0,
      mergedFragmentCount: planLineArt?.mergedFragmentCount ?? 0,
      runningObjectCountAfterCleanup: planLineArt?.runningObjectCountAfterCleanup ?? recoveredRunningObjectIds.size,
      suppressedTrimCount: planLineArt?.suppressedTrimCount ?? jumpWithoutTrimCount,
      jumpWithoutTrimCount: planLineArt?.jumpWithoutTrimCount ?? jumpWithoutTrimCount,
      actualTrimCount: trimCount,
    },
  };
}

function resolveFillSpacing(operation: StitchOperation, defaultSpacing: number): number {
  const density = operation.stitchSettings.density;
  if (typeof density !== 'number' || !Number.isFinite(density) || density <= 0) {
    return Math.max(0.05, defaultSpacing);
  }

  const normalized = 0.45 / density;
  return Math.max(0.15, Math.min(1.2, defaultSpacing * normalized));
}

function enforceCoordinateLimit(nextCommandCount: number, maxCoordinateCommands: number, operationId: string): void {
  if (nextCommandCount > maxCoordinateCommands) {
    throw new Error(`Coordinate command limit exceeded while generating ${operationId}.`);
  }
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))];
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
