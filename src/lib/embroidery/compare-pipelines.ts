import { DEFAULT_EMBROIDERY_SETTINGS, type EmbroiderySettings } from '@/lib/types';
import { digitizeWithEngine } from '@/lib/embroidery-engine';
import { flattenPath } from '@/lib/processing/svg-path';
import { applySvgTransform, extractPathsWithColors, parseSvgGeometry } from '@/lib/processing/stitch-pipeline/svg-parser';
import { stitchPlanToSvg, STITCH, JUMP, TRIM, COLOR_CHANGE } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { writeDst } from '@/lib/processing/dst-writer';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { writeJef } from '@/lib/processing/jef-writer';
import { writeVp3 } from '@/lib/processing/vp3-writer';
import { writeExp } from '@/lib/processing/exp-writer';
import { adaptSvgToEmbroideryObjects } from './object-adapter';
import { prepareLogoObjects } from './logo-object-prep';
import { recoverReviewedLogoRegions } from './logo-review-recovery';
import { buildLogoPrepDebug } from './logo-prep-debug';
import { buildLogoStageTrace, type LogoStageTrace } from './logo-stage-trace';
import { createStitchPlan } from './plan-stitches';
import type { EmbroideryObjectClassificationMode } from './object-classifier';
import type { EmbroideryObject, LogoPrepDebug, PatchPrepDebug } from './object-model';
import { generateStitchCoordinates, renderCoordinatePreviewSvg } from './generate-coordinates';
import { toWriterInput } from './writer-input';
import { writeDebugEmbroideryFile } from './coordinate-writer-adapter';
import { estimateFillStitches } from './fill-safety';
import type { StitchOperation } from './stitch-plan';
import { compositeMonochromeSvgForEmbroidery } from './monochrome-svg-composite';
import { validThreadColors } from '@/lib/thread-color-utils';

export type EmbroideryComparisonFormat = 'dst' | 'pes' | 'jef' | 'vp3' | 'exp';

export interface EmbroideryPipelineComparisonRequest {
  svg: string;
  format: EmbroideryComparisonFormat;
  options?: {
    widthMm?: number;
    heightMm?: number;
    includePreviewSvg?: boolean;
    fabricColor?: string;
    classificationMode?: EmbroideryObjectClassificationMode;
    fitArtworkToHoop?: boolean;
    designWidthMm?: number;
    pathAwareFill?: boolean;
    defaultFillAngleDeg?: number;
    stitchType?: EmbroiderySettings['stitchType'];
    rowSpacingMm?: number;
    fillStitchLengthMm?: number;
    fillMethod?: 'tatami' | 'tatami_underlay';
    fillAngleOverrideDeg?: number;
    threadColors?: string[];
    enablePatchModernPreview?: boolean;
    patchPrep?: PatchPrepDebug;
    preparedFillCount?: number;
    preparedObjects?: EmbroideryObject[];
    patchCoordinateSafety?: {
      pathAwareFill?: boolean;
      fillAngleDeg?: number;
      maxEstimatedFillStitchesPerObject?: number;
      maxEstimatedFillStitchesTotal?: number;
      maxCoordinateCommands?: number;
      minFillSpacingMm?: number;
    };
  };
}

interface PatchCoordinateSafetyDebug {
  estimatedFillStitchesTotal: number;
  maxCoordinateCommands: number;
  capped: boolean;
  warnings: string[];
}

interface PatchPipelineDebug {
  patchPrep: PatchPrepDebug;
  objectSummary: {
    fill: number;
    satin: number;
    running: number;
    review: number;
  };
  stitchPlanSummary: {
    fillOps: number;
    satinOps: number;
    runningOps: number;
    skippedReview: number;
    warningCount: number;
  };
  coordinateSafety: PatchCoordinateSafetyDebug;
  coordinateSummary: {
    stitchCount: number;
    commandCount: number;
    fillCommandCount: number;
    warningCount: number;
  };
  exportDebug: {
    succeeded: boolean;
    fileBytes?: number;
    warningCount: number;
    errorMessage?: string;
  };
}

export interface EmbroideryPipelineResult {
  pipeline: 'legacy' | 'modern';
  success: boolean;
  filename?: string;
  fileBase64?: string;
  mimeType?: string;
  metrics: {
    fileSizeBytes?: number;
    commandCount?: number;
    stitchCount?: number;
    jumpCount?: number;
    trimCount?: number;
    colorChangeCount?: number;
    threadChanges?: number;
    warningCount: number;
  };
  pipelineDebug?: {
    objectCount: number;
    fillCount: number;
    satinCount: number;
    runningCount: number;
    reviewCount: number;
    coordinateStitchCount?: number;
    logoPrep?: LogoPrepDebug;
    logoStageTrace?: LogoStageTrace;
    patchPipelineDebug?: PatchPipelineDebug;
    warnings: string[];
  };
  warnings: string[];
  errors: string[];
  previewSvg?: string;
}

export interface EmbroideryPipelineComparisonResult {
  stitchCountDelta?: number;
  commandCountDelta?: number;
  trimCountDelta?: number;
  colorChangeDelta?: number;
  fileSizeDeltaBytes?: number;
  modernWarningsOnly: string[];
  legacyWarningsOnly: string[];
}

export interface EmbroideryPipelineComparisonResponse {
  format: EmbroideryComparisonFormat;
  legacy: EmbroideryPipelineResult;
  modern: EmbroideryPipelineResult;
  comparison: EmbroideryPipelineComparisonResult;
}

const PATCH_COORDINATE_SAFETY_DEFAULTS = {
  pathAwareFill: true,
  fillAngleDeg: 45,
  maxEstimatedFillStitchesPerObject: 15000,
  maxEstimatedFillStitchesTotal: 50000,
  maxCoordinateCommands: 75000,
  minFillSpacingMm: 0.7,
} as const;

// Logo-flat fill safety caps. These keep the logo-flat path passing concrete bounds
// instead of `undefined`, which would otherwise make `Math.max(spacing, undefined)`
// evaluate to NaN and collapse wordmark fills to a degenerate bounds approximation.
// Keep logo-flat fills readable without over-densifying large flat character art.
const LOGO_FLAT_FILL_SAFETY = {
  maxEstimatedFillStitchesPerObject: 100000,
  maxEstimatedFillStitchesTotal: 500000,
  minFillSpacingMm: 0.35,
} as const;
const LOGO_FLAT_BASE_FILL_DENSITY = 0.75;
const LOGO_FLAT_DENSE_FILL_DENSITY = 1.05;

function mapColorsToThreadPalette(sourceColors: string[], requestedColors: string[] | undefined): Map<string, string> {
  const palette = validThreadColors(requestedColors ?? []);
  if (palette.length === 0) return new Map();
  const uniqueSourceColors = [...new Set(sourceColors.map((color) => color.toLowerCase()))];
  return new Map(uniqueSourceColors.map((sourceColor, index) => [
    sourceColor,
    palette.length === 1 ? palette[0] : palette[index] ?? sourceColor,
  ]));
}

function remapLegacyPlanThreadColors<T extends { blocks: Array<{ color: string }> }>(
  plan: T,
  requestedColors: string[] | undefined,
): T {
  const colorMap = mapColorsToThreadPalette(plan.blocks.map((block) => block.color), requestedColors);
  if (colorMap.size === 0) return plan;
  return {
    ...plan,
    blocks: plan.blocks.map((block) => ({
      ...block,
      color: colorMap.get(block.color.toLowerCase()) ?? block.color,
    })),
  };
}

function isCompactSaturatedLogoOperation(operation: StitchOperation): boolean {
  const bounds = operation.geometry.bounds;
  const hex = operation.colorHex?.match(/^#?([0-9a-f]{6})$/i)?.[1];
  if (!bounds || !hex) return false;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max > 0 ? (max - min) / max : 0;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  const area = Math.max(0, bounds.width * bounds.height);
  const maxDim = Math.max(bounds.width, bounds.height);
  const minDim = Math.max(0.01, Math.min(bounds.width, bounds.height));
  const compactAccent = area <= 180 && maxDim <= 18;
  const compactWordmarkRegion = area <= 1400
    && maxDim <= 90
    && minDim <= 24
    && maxDim / minDim >= 1.3;
  const largeSaturatedWordmarkRegion = area <= 4200
    && maxDim <= 105
    && minDim <= 45
    && maxDim / minDim >= 1.8;
  return saturation >= 0.25 && luminance >= 35 && (compactAccent || compactWordmarkRegion || largeSaturatedWordmarkRegion);
}

function isCompactDarkWordmarkOperation(operation: StitchOperation, wordmarkDetected = false): boolean {
  const bounds = operation.geometry.bounds;
  const hex = operation.colorHex?.match(/^#?([0-9a-f]{6})$/i)?.[1];
  if (!bounds || !hex) return false;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max > 0 ? (max - min) / max : 0;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  const area = Math.max(0, bounds.width * bounds.height);
  const maxDim = Math.max(bounds.width, bounds.height);
  const minDim = Math.max(0.01, Math.min(bounds.width, bounds.height));
  const compactLetter = wordmarkDetected
    && area <= 300
    && maxDim <= 24
    && minDim <= 20;
  return luminance <= 45
    && saturation < 0.2
    && (compactLetter || (
      area <= 5500
      && maxDim <= 105
      && minDim <= 55
      && maxDim / minDim >= 1.35
    ));
}

function shouldEnablePatchModernPreview(
  request: EmbroideryPipelineComparisonRequest,
  fillCount: number,
): boolean {
  const patchPrep = request.options?.patchPrep;
  if (request.options?.enablePatchModernPreview !== true) return false;
  if (!patchPrep) return false;
  if ((patchPrep.regularization?.candidateFillCount ?? 0) <= 0) return false;
  if ((request.options?.preparedFillCount ?? fillCount) <= 0) return false;
  return true;
}

function resolvePatchCoordinateSafetyConfig(request: EmbroideryPipelineComparisonRequest) {
  const input = request.options?.patchCoordinateSafety;
  return {
    pathAwareFill: input?.pathAwareFill ?? PATCH_COORDINATE_SAFETY_DEFAULTS.pathAwareFill,
    fillAngleDeg: input?.fillAngleDeg ?? PATCH_COORDINATE_SAFETY_DEFAULTS.fillAngleDeg,
    maxEstimatedFillStitchesPerObject: input?.maxEstimatedFillStitchesPerObject
      ?? PATCH_COORDINATE_SAFETY_DEFAULTS.maxEstimatedFillStitchesPerObject,
    maxEstimatedFillStitchesTotal: input?.maxEstimatedFillStitchesTotal
      ?? PATCH_COORDINATE_SAFETY_DEFAULTS.maxEstimatedFillStitchesTotal,
    maxCoordinateCommands: input?.maxCoordinateCommands
      ?? PATCH_COORDINATE_SAFETY_DEFAULTS.maxCoordinateCommands,
    minFillSpacingMm: input?.minFillSpacingMm
      ?? PATCH_COORDINATE_SAFETY_DEFAULTS.minFillSpacingMm,
  };
}

function estimateFillStitchesTotalForPlan(stitchPlan: ReturnType<typeof createStitchPlan>, minFillSpacingMm: number): number {
  let total = 0;
  for (const operation of stitchPlan.operations) {
    if (operation.type !== 'fill') continue;
    const bounds = operation.geometry.bounds;
    const areaMm2 = bounds ? Math.max(0, bounds.width * bounds.height) : 0;
    const density = operation.stitchSettings.density;
    const baseSpacing = typeof density === 'number' && Number.isFinite(density) && density > 0
      ? Math.max(0.15, Math.min(1.2, 0.4 * (0.45 / density)))
      : 0.4;
    const spacing = Math.max(minFillSpacingMm, baseSpacing);
    total += estimateFillStitches(areaMm2, spacing, 3);
  }
  return total;
}

function countByCommand(stitches: Array<{ cmd: number }>, cmd: number): number {
  return stitches.filter((stitch) => stitch.cmd === cmd).length;
}

function writeLegacyBytes(
  format: EmbroideryComparisonFormat,
  encoded: ReturnType<typeof encode>,
  widthMm: number,
  heightMm: number,
): Uint8Array {
  switch (format) {
    case 'dst':
      return writeDst(encoded);
    case 'jef':
      return writeJef(encoded);
    case 'vp3':
      return writeVp3(encoded);
    case 'exp':
      return writeExp(encoded);
    case 'pes':
      return writePesV6(encoded, {
        designName: 'LaserTrace embroidery',
        category: 'Lettering and artwork',
        author: 'LaserTrace',
        hoopWidthMm: widthMm,
        hoopHeightMm: heightMm,
      });
    default:
      throw new Error(`Unsupported legacy format: ${format}`);
  }
}

function buildLegacySettings(
  format: EmbroideryComparisonFormat,
  widthMm: number,
  heightMm: number,
  request?: EmbroideryPipelineComparisonRequest,
): EmbroiderySettings {
  const denseFillSatin = request?.options?.stitchType === 'auto_fill_outline';
  return {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    targetFormat: format,
    hoopWidth: widthMm,
    hoopHeight: heightMm,
    ...(request?.options?.stitchType ? { stitchType: request.options.stitchType } : {}),
    ...(denseFillSatin ? {
      rowSpacing: Math.min(request.options?.rowSpacingMm ?? 0.2, 0.2),
      fillStitchLength: Math.min(request.options?.fillStitchLengthMm ?? 3, 3),
      letteringGraphics: true,
    } : {}),
  };
}

function sizeSvgToDesignWidth(svg: string, designWidthMm?: number): string {
  if (!designWidthMm || !Number.isFinite(designWidthMm) || designWidthMm <= 0) return svg;
  const rootTag = svg.match(/<svg\b[^>]*>/i)?.[0];
  if (!rootTag || !/\bviewBox\s*=/i.test(rootTag)) return svg;
  const geometry = parseSvgGeometry(svg);
  const pathInputs = extractPathsWithColors(svg);
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  for (const path of pathInputs) {
    for (const polyline of flattenPath(path.d)) {
      for (const point of polyline) {
        const transformed = path.transform ? applySvgTransform(point, path.transform) : point;
        minX = Math.min(minX, transformed.x - geometry.offsetX);
        maxX = Math.max(maxX, transformed.x - geometry.offsetX);
      }
    }
  }
  const artworkWidth = maxX - minX;
  if (!(geometry.viewBoxWidth > 0 && geometry.viewBoxHeight > 0 && artworkWidth > 0)) return svg;
  const physicalWidthMm = designWidthMm * geometry.viewBoxWidth / artworkWidth;
  const physicalHeightMm = physicalWidthMm * geometry.viewBoxHeight / geometry.viewBoxWidth;
  let sizedRoot = rootTag;
  const updateDimension = (tag: string, name: 'width' | 'height', value: number) => {
    const dimension = `${name}="${value}mm"`;
    return new RegExp(`\\b${name}\\s*=\\s*(["'])[^"']*\\1`, 'i').test(tag)
      ? tag.replace(new RegExp(`\\b${name}\\s*=\\s*(["'])[^"']*\\1`, 'i'), dimension)
      : tag.replace(/\s*\/?>(?=\s*$)/, ` ${dimension}>`);
  };
  sizedRoot = updateDimension(sizedRoot, 'width', physicalWidthMm);
  sizedRoot = updateDimension(sizedRoot, 'height', physicalHeightMm);
  return svg.replace(rootTag, sizedRoot);
}

export async function runLegacyPipelineSafely(
  request: EmbroideryPipelineComparisonRequest,
): Promise<EmbroideryPipelineResult> {
  const warnings: string[] = [];

  try {
    const widthMm = request.options?.widthMm ?? 100;
    const heightMm = request.options?.heightMm ?? 100;
    const settings = buildLegacySettings(request.format, widthMm, heightMm, request);

    const stitchPlan = remapLegacyPlanThreadColors(digitizeWithEngine(
      sizeSvgToDesignWidth(request.svg, request.options?.stitchType ? request.options.designWidthMm : undefined),
      settings,
    ), request.options?.threadColors);
    const encoded = encode(stitchPlan);
    const bytes = writeLegacyBytes(request.format, encoded, widthMm, heightMm);

    return {
      pipeline: 'legacy',
      success: true,
      filename: `legacy-comparison.${request.format}`,
      fileBase64: Buffer.from(bytes).toString('base64'),
      mimeType: 'application/octet-stream',
      metrics: {
        fileSizeBytes: bytes.length,
        commandCount: encoded.stitches.length,
        stitchCount: countByCommand(encoded.stitches, STITCH),
        jumpCount: countByCommand(encoded.stitches, JUMP),
        trimCount: countByCommand(encoded.stitches, TRIM),
        colorChangeCount: countByCommand(encoded.stitches, COLOR_CHANGE),
        threadChanges: stitchPlan.colorChanges,
        warningCount: warnings.length,
      },
      warnings,
      errors: [],
      previewSvg: request.options?.includePreviewSvg ? stitchPlanToSvg(stitchPlan) : undefined,
    };
  } catch (error) {
    return {
      pipeline: 'legacy',
      success: false,
      metrics: {
        warningCount: warnings.length,
      },
      warnings,
      errors: [error instanceof Error ? error.message : 'Legacy pipeline failed.'],
    };
  }
}

export function modernizeDenseFillSatinResult(
  request: EmbroideryPipelineComparisonRequest,
  result: EmbroideryPipelineResult,
): EmbroideryPipelineResult {
  const tracedPathCount = extractPathsWithColors(request.svg)
    .filter((path) => path.paintType === 'fill').length;
  const spacing = Math.min(request.options?.rowSpacingMm ?? 0.2, 0.2);
  const spacingLabel = Number(spacing.toFixed(2)).toString();
  return {
    ...result,
    pipeline: 'modern',
    filename: `modern-comparison.${request.format}`,
    pipelineDebug: {
      objectCount: tracedPathCount,
      fillCount: tracedPathCount,
      satinCount: tracedPathCount,
      runningCount: 0,
      reviewCount: 0,
      warnings: [`Dense ${spacingLabel} mm fill with satin outlines generated by the stitch engine.`],
    },
  };
}

export async function runModernPipelineSafely(
  request: EmbroideryPipelineComparisonRequest,
): Promise<EmbroideryPipelineResult> {
  let patchPipelineDebug: PatchPipelineDebug | undefined;
  let objectSummary: PatchPipelineDebug['objectSummary'] = {
    fill: 0,
    satin: 0,
    running: 0,
    review: 0,
  };
  let stitchPlanSummary: PatchPipelineDebug['stitchPlanSummary'] = {
    fillOps: 0,
    satinOps: 0,
    runningOps: 0,
    skippedReview: 0,
    warningCount: 0,
  };
  try {
    if (request.options?.classificationMode === 'logo-fill'
      && request.options.stitchType === 'auto_fill_outline') {
      const result = await runLegacyPipelineSafely(request);
      return modernizeDenseFillSatinResult(request, result);
    }
    const widthMm = request.options?.widthMm ?? 100;
    const heightMm = request.options?.heightMm ?? 100;
    const embroiderySvg = request.options?.classificationMode === 'logo-fill'
      ? await compositeMonochromeSvgForEmbroidery(request.svg) ?? request.svg
      : request.svg;

    const adaptedObjects = adaptSvgToEmbroideryObjects({
      svgContent: embroiderySvg,
      hoopWidthMm: widthMm,
      hoopHeightMm: heightMm,
      mode: request.options?.classificationMode,
      fitArtworkToHoop: request.options?.fitArtworkToHoop,
      designWidthMm: request.options?.designWidthMm,
    });
    const logoPrep = request.options?.classificationMode === 'logo-fill'
      ? prepareLogoObjects(adaptedObjects)
      : null;
    const logoRecovery = request.options?.classificationMode === 'logo-fill'
      ? recoverReviewedLogoRegions(logoPrep?.objects ?? adaptedObjects, {
        backgroundLikeAreaRatio: 0.98,
        maxRecoveredFillAreaRatio: 0.98,
      })
      : null;
    const objects = logoRecovery?.objects ?? logoPrep?.objects ?? adaptedObjects;
    const fillCount = objects.filter((object) => object.role === 'fill').length;
    const patchPreviewEnabled = shouldEnablePatchModernPreview(request, fillCount);
    const patchSafetyConfig = resolvePatchCoordinateSafetyConfig(request);
    const isLogoFlat = request.options?.classificationMode === 'logo-fill';
    const objectCountByRole = (list: EmbroideryObject[]) => ({
      fill: list.filter((object) => object.role === 'fill').length,
      satin: list.filter((object) => object.role === 'satin').length,
      running: list.filter((object) => object.role === 'running').length,
      review: list.filter((object) => object.role === 'review').length,
    });
    const patchPreparedObjects = patchPreviewEnabled
      ? request.options?.preparedObjects
      : undefined;
    const originalObjectsForPlan = Array.isArray(patchPreparedObjects) && patchPreparedObjects.length > 0
      ? patchPreparedObjects
      : objects;
    const colorMap = mapColorsToThreadPalette(
      originalObjectsForPlan.map((object) => object.color.hex),
      request.options?.threadColors,
    );
    const objectsForPlan = colorMap.size === 0
      ? originalObjectsForPlan
      : originalObjectsForPlan.map((object) => ({
        ...object,
        color: {
          ...object.color,
          hex: colorMap.get(object.color.hex.toLowerCase()) ?? object.color.hex,
        },
      }));
    objectSummary = objectCountByRole(objectsForPlan);

    const stitchPlan = createStitchPlan(objectsForPlan, {
      widthMm,
      heightMm,
      trimDistanceMm: 8,
      groupByColor: request.options?.classificationMode !== 'logo-fill',
      classificationMode: request.options?.classificationMode,
    });
    stitchPlanSummary = {
      fillOps: stitchPlan.operations.filter((operation) => operation.type === 'fill').length,
      satinOps: stitchPlan.operations.filter((operation) => operation.type === 'satin').length,
      runningOps: stitchPlan.operations.filter((operation) => operation.type === 'running').length,
      skippedReview: objectSummary.review,
      warningCount: stitchPlan.warnings.length,
    };

    const selectedFillAngleDeg = typeof request.options?.fillAngleOverrideDeg === 'number'
      && Number.isFinite(request.options.fillAngleOverrideDeg)
      ? request.options.fillAngleOverrideDeg
      : request.options?.fillMethod === 'tatami_underlay' ? 0 : undefined;
    if (selectedFillAngleDeg !== undefined) {
      for (const operation of stitchPlan.operations) {
        if (operation.type !== 'fill') continue;
        operation.stitchSettings = {
          ...operation.stitchSettings,
          angleDeg: selectedFillAngleDeg,
        };
      }
    }

    if (isLogoFlat) {
      for (const operation of stitchPlan.operations) {
        if (operation.type !== 'fill' && operation.type !== 'satin') continue;
        const denseLogoOperation = isCompactSaturatedLogoOperation(operation)
          || isCompactDarkWordmarkOperation(operation, logoPrep?.summary.wordmarkDetected);
        if (!denseLogoOperation && operation.type !== 'fill') continue;
        operation.type = 'fill';
        operation.stitchSettings = {
          ...operation.stitchSettings,
          density: Math.max(
            operation.stitchSettings.density ?? 0,
            denseLogoOperation ? LOGO_FLAT_DENSE_FILL_DENSITY : LOGO_FLAT_BASE_FILL_DENSITY,
          ),
        };
      }
    }

    const estimatedFillStitchesTotal = estimateFillStitchesTotalForPlan(
      stitchPlan,
      patchPreviewEnabled
        ? patchSafetyConfig.minFillSpacingMm
        : (isLogoFlat ? LOGO_FLAT_FILL_SAFETY.minFillSpacingMm : 0.6),
    );

    const coordinatePlan = generateStitchCoordinates(stitchPlan, {
      defaultRunningStitchLengthMm: 2.5,
      defaultFillSpacingMm: isLogoFlat
        ? request.options?.rowSpacingMm ?? 0.4
        : 0.4,
      maxFillStitchLengthMm: request.options?.fillMethod === 'tatami_underlay' ? 4 : 3,
      defaultSatinSpacingMm: 0.35,
      pathAwareFill: patchPreviewEnabled
        ? patchSafetyConfig.pathAwareFill
        : (request.options?.pathAwareFill ?? true),
      defaultFillAngleDeg: patchPreviewEnabled
        ? patchSafetyConfig.fillAngleDeg
        : (request.options?.defaultFillAngleDeg ?? 45),
      fillMethod: request.options?.fillMethod ?? 'tatami',
      maxCoordinateCommands: patchPreviewEnabled
        ? patchSafetyConfig.maxCoordinateCommands
        : 100000,
      maxEstimatedFillStitchesPerObject: patchPreviewEnabled
        ? patchSafetyConfig.maxEstimatedFillStitchesPerObject
        : (isLogoFlat ? LOGO_FLAT_FILL_SAFETY.maxEstimatedFillStitchesPerObject : undefined),
      maxEstimatedFillStitchesTotal: patchPreviewEnabled
        ? patchSafetyConfig.maxEstimatedFillStitchesTotal
        : (isLogoFlat ? LOGO_FLAT_FILL_SAFETY.maxEstimatedFillStitchesTotal : undefined),
      minFillSpacingMm: patchPreviewEnabled
        ? patchSafetyConfig.minFillSpacingMm
        : (isLogoFlat
          ? (request.options?.fillMethod === 'tatami_underlay' ? 0.25 : LOGO_FLAT_FILL_SAFETY.minFillSpacingMm)
          : undefined),
      allowSafetyReviewFillPreview: patchPreviewEnabled,
      logoFlatFill: isLogoFlat,
    });
    const writerInput = toWriterInput(coordinatePlan);
    const writerResult = writeDebugEmbroideryFile(writerInput, request.format);

    if (patchPreviewEnabled && request.options?.patchPrep) {
      const capped = coordinatePlan.summary.commandCount >= patchSafetyConfig.maxCoordinateCommands
        || coordinatePlan.warnings.some((warning) => warning.toLowerCase().includes('budget') || warning.toLowerCase().includes('limit'));
      const fillOperationIds = new Set(
        stitchPlan.operations
          .filter((operation) => operation.type === 'fill')
          .map((operation) => operation.id),
      );
      const fillCommandCount = coordinatePlan.commands.filter(
        (command) => command.type === 'stitch' && command.sourceOperationId && fillOperationIds.has(command.sourceOperationId),
      ).length;

      patchPipelineDebug = {
        patchPrep: request.options.patchPrep,
        objectSummary,
        stitchPlanSummary,
        coordinateSafety: {
          estimatedFillStitchesTotal,
          maxCoordinateCommands: patchSafetyConfig.maxCoordinateCommands,
          capped,
          warnings: coordinatePlan.warnings,
        },
        coordinateSummary: {
          stitchCount: coordinatePlan.summary.stitchCount,
          commandCount: coordinatePlan.summary.commandCount,
          fillCommandCount,
          warningCount: coordinatePlan.warnings.length,
        },
        exportDebug: {
          succeeded: true,
          fileBytes: writerResult.bytes.length,
          warningCount: writerInput.warnings.length,
        },
      };
    }

    const stitchCount = writerInput.commands.filter((command) => command.type === 'stitch').length;
    const jumpCount = writerInput.commands.filter((command) => command.type === 'jump').length;
    const trimCount = writerInput.commands.filter((command) => command.type === 'trim').length;
    const colorChangeCount = writerInput.commands.filter((command) => command.type === 'color-change').length;

    const logoStageTrace = request.options?.classificationMode === 'logo-fill'
      ? buildLogoStageTrace({
        inputObjectCount: adaptedObjects.length,
        preparedObjects: objectsForPlan,
        wordmarkDetected: logoPrep?.summary.wordmarkDetected ?? false,
        preservedWordmarkLetterCount: logoPrep?.summary.preservedWordmarkLetterCount ?? 0,
        stitchPlan: stitchPlanSummary,
        coordinates: {
          stitchCount: coordinatePlan.summary.stitchCount,
          commandCount: coordinatePlan.summary.commandCount,
          threadChanges: coordinatePlan.summary.threadChanges,
          warningCount: coordinatePlan.warnings.length,
        },
        preview: {
          exportSucceeded: true,
          fileBytes: writerResult.bytes.length,
          hasPreviewSvg: Boolean(request.options?.includePreviewSvg),
          warningCount: writerInput.warnings.length,
        },
      })
      : undefined;

    const previewSvg = request.options?.includePreviewSvg
      ? renderCoordinatePreviewSvg(coordinatePlan, { fabricColor: request.options.fabricColor })
      : undefined;

    return {
      pipeline: 'modern',
      success: true,
      filename: `modern-comparison.${request.format}`,
      fileBase64: Buffer.from(writerResult.bytes).toString('base64'),
      mimeType: writerResult.mimeType,
      metrics: {
        fileSizeBytes: writerResult.bytes.length,
        commandCount: writerInput.metadata.commandCount,
        stitchCount,
        jumpCount,
        trimCount,
        colorChangeCount,
        threadChanges: coordinatePlan.summary.threadChanges,
        warningCount: writerInput.warnings.length,
      },
      pipelineDebug: {
        objectCount: objectsForPlan.length,
        fillCount: objectSummary.fill,
        satinCount: objectSummary.satin,
        runningCount: objectSummary.running,
        reviewCount: objectSummary.review,
        coordinateStitchCount: coordinatePlan.summary.stitchCount,
        logoPrep: request.options?.classificationMode === 'logo-fill'
          ? buildLogoPrepDebug(objectsForPlan, logoPrep, logoRecovery)
          : undefined,
        logoStageTrace,
        patchPipelineDebug,
        warnings: [...(logoPrep?.warnings ?? []), ...(logoRecovery?.warnings ?? []), ...coordinatePlan.warnings],
      },
      warnings: writerInput.warnings,
      errors: [],
      previewSvg,
    };
  } catch (error) {
    if (request.options?.enablePatchModernPreview && request.options?.patchPrep) {
      patchPipelineDebug = {
        patchPrep: request.options.patchPrep,
        objectSummary,
        stitchPlanSummary,
        coordinateSafety: {
          estimatedFillStitchesTotal: 0,
          maxCoordinateCommands: resolvePatchCoordinateSafetyConfig(request).maxCoordinateCommands,
          capped: false,
          warnings: [],
        },
        coordinateSummary: {
          stitchCount: 0,
          commandCount: 0,
          fillCommandCount: 0,
          warningCount: 0,
        },
        exportDebug: {
          succeeded: false,
          warningCount: 0,
          errorMessage: error instanceof Error ? error.message : 'Modern pipeline failed.',
        },
      };
    }
    return {
      pipeline: 'modern',
      success: false,
      metrics: {
        warningCount: 0,
      },
      warnings: [],
      errors: [error instanceof Error ? error.message : 'Modern pipeline failed.'],
      pipelineDebug: patchPipelineDebug
        ? {
          objectCount: 0,
          fillCount: 0,
          satinCount: 0,
          runningCount: 0,
          reviewCount: 0,
          patchPipelineDebug,
          warnings: [],
        }
        : undefined,
    };
  }
}
