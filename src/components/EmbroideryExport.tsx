'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { prepareEmbroiderySvg } from '@/lib/embroidery';
import { EMBROIDERY_STITCH_ROLE, EMBROIDERY_SVG_ATTR, EMBROIDERY_TRACE_PROFILE } from '@/lib/embroidery-svg-contract';
import { JUMP, STITCH, stitchPlanToSvg, TRIM, type StitchPlan } from '@/lib/processing/stitch';
import { digitizeWithEngine } from '@/lib/embroidery-engine';
import { resolveEngine } from '@/lib/embroidery-v2/feature-flag';
import { addNarrowLineZigzag, connectShortLineArtJumps, insetStitchPlan } from '@/lib/embroidery/narrow-line-zigzag';
import { embroideryArtworkAspectRatio } from '@/lib/embroidery/object-adapter';
import { digitizeSatinTracedLines } from '@/lib/embroidery/traced-line-satin';
import { assessSmallSatinQuality } from '@/lib/embroidery/small-satin-quality';
import { removeCoveredTinyRuns } from '@/lib/embroidery/covered-tiny-runs';
import {
  readConversionResponse,
  type EmbroideryTraceProgress,
} from '@/lib/embroidery/trace-progress';
import { encode } from '@/lib/processing/stitch-encoder';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { writeDst } from '@/lib/processing/dst-writer';
import { writeJef } from '@/lib/processing/jef-writer';
import { writeVp3 } from '@/lib/processing/vp3-writer';
import { writeExp } from '@/lib/processing/exp-writer';
import { readPes, readDst } from '@/lib/processing/embroidery-reader';
import AnimatedStitchPreview from './AnimatedStitchPreview';
import ThreadPaletteSelector from './ThreadPaletteSelector';
import NumberField from './embroidery/NumberField';
import TextEditor, { type EditableTextRegion } from './TextEditor';
import { detectText } from '@/lib/text-detection';
import { renderTextToSvgPaths, defaultFontForText, getFontOption, getTextSizeOption, type TextSizeMode } from '@/lib/text-renderer';
import { measureEmbroideryText } from '@/lib/embroidery-font-renderer';
import { mergeSvgWithTextPaths } from '@/lib/svg-merge';
import { extractPathsWithColors } from '@/lib/processing/stitch-pipeline/svg-parser';
import { flattenPath } from '@/lib/processing/svg-path';
import { fitBelowImageCaptionBox, getTextRegionEffectiveHeight } from '@/lib/text-overlay-geometry';
import type {
  EmbroideryAnalysis,
  EmbroideryPipelineRecommendation,
} from '@/lib/embroidery/types';
import type {
  EmbroideryObject,
  LogoPrepDebug,
  EmbroideryObjectSummary,
} from '@/lib/embroidery/object-model';
import type { StitchPlan as EmbroideryIntentStitchPlan } from '@/lib/embroidery/stitch-plan';
import type { StitchCoordinatePlan } from '@/lib/embroidery/stitch-coordinates';
import {
  familyFromAnalysis,
  diagnoseLogoFlatPreview,
  type BetaHarnessVerdict,
} from '@/lib/embroidery/beta-harness-gate';
import { renderCoordinatePreviewSvg } from '@/lib/embroidery/generate-coordinates';
import type { EmbroideryModernPreview, EmbroideryPreviewSource, PreviewDiagnostics } from './PreviewPanel';
import type { ThreadColor } from '@/lib/processing/thread-palettes';
import {
  DEFAULT_SETTINGS,
  DEFAULT_EMBROIDERY_SETTINGS,
  EMBROIDERY_FORMAT_OPTIONS,
} from '@/lib/types';
import type {
  ConversionSettings,
  EmbroideryFormat,
  EmbroiderySettings,
} from '@/lib/types';
import { hexToThreadName } from '@/lib/thread-color-names';
import { validThreadColors, singleThreadColor, hasMultipleThreadColors, safeFileName } from '@/lib/thread-color-utils';
import { STITCH_TYPE_OPTIONS, LETTERING_STYLE_OPTIONS, EMBROIDERY_PRESETS, applyEmbroideryPresetSettings } from '@/lib/embroidery-presets';
import type { EmbroideryPreset } from '@/lib/embroidery-presets';

const PES_NATIVE_LIKE_MAX_JUMP_MM = 120;
const CARTOON_RENDER_TRIM_JUMP_DISTANCE_MM = 10;
const OUTLINED_ILLUSTRATION_TRIM_JUMP_DISTANCE_MM = 10;
const PES_RUNNING_RETRACE_TRIM_GAP_MM = 0.6;

export function usesLimitedRetracePesRouting(settings: EmbroiderySettings): boolean {
  return settings.targetFormat === 'pes'
    && settings.artworkStyle === 'line_art'
    && settings.stitchType === 'running_stitch'
    && !settings.outlineOnly
    && !settings.automaticSatinConversion
    && resolveEngine(settings.engine) === 'v1';
}

function digitizeWithNormalPesRouting(svg: string, settings: EmbroiderySettings): StitchPlan {
  if (!usesLimitedRetracePesRouting(settings)) return digitizeWithEngine(svg, settings);
  return digitizeWithEngine(svg, {
    ...settings,
    trimJumpDistanceMm: PES_RUNNING_RETRACE_TRIM_GAP_MM,
  }, { experimentalRunningStitch: {
    experimentalLimitedRetrace: true,
    experimentalPreferCorners: true,
    minimumCornerAngleDegrees: 25,
  } });
}

interface EmbroideryExportProps {
  svgContent: string | null;
  imageData?: string | null;
  fileName?: string;
  sampleArtworkHint?: 'logo' | 'lettering-graphics' | null;
  defaultOpen?: boolean;
  startWithText?: boolean;
  initialPlan?: StitchPlan | null;
  onColorSvgChange?: (svg: string | null) => void;
  onStitchPlanChange?: (plan: import('@/lib/processing/stitch').StitchPlan | null) => void;
  onProcessingChange?: (processing: boolean) => void;
  onTraceProgressChange?: (progress: EmbroideryTraceProgress | null) => void;
  onTraceErrorChange?: (error: string | null) => void;
  onFabricColorChange?: (color: string) => void;
  /**
   * Receives the modern logo-flat preview payload (SVG + stitch/color counts) when
   * the canonical beta gate routes the logo-flat preview to the modern output, and
   * `null` otherwise. The parent uses this to render the modern preview instead of
   * the legacy stitch-plan preview. The legacy export path is unaffected.
   */
  onModernPreviewChange?: (preview: EmbroideryModernPreview | null) => void;
  /**
   * Receives the operator-facing preview-routing diagnosis (status, reason, action,
   * and the routing inputs) so the preview panel can show a visible source indicator
   * and a debug panel. Display metadata only — never changes export behavior.
   */
  onPreviewDiagnosticsChange?: (diagnostics: PreviewDiagnostics | null) => void;
  /**
   * Canonical logo-flat beta verdict sourced from the family-readiness decision
   * matrix. Drives whether the logo-flat preview may route to the modern output.
   * Defaults to `'unknown'`, which keeps the legacy preview.
   */
  logoFlatBetaVerdict?: BetaHarnessVerdict;
}

type DebugExportFormat = 'dst' | 'pes' | 'jef' | 'vp3' | 'exp';
type ManualArtworkClassification = 'logo' | 'lettering_graphics' | 'cartoon' | 'line_art' | 'photo';


const CUSTOM_HOOP_VALUE = 'custom';
const MIN_HOOP_SIZE_MM = 10;
const MAX_HOOP_SIZE_MM = 400;

function shouldAutoFillDirectSvg(paths: ReturnType<typeof extractPathsWithColors>): boolean {
  const fillPaths = directSvgClosedFillPaths(paths);
  if (fillPaths.length < 2) return false;

  const colors = new Set(fillPaths.map((path) => path.color.toLowerCase()));
  if (colors.size < 2) return false;

  const substantialBounds = substantialDirectSvgFillBounds(fillPaths);

  const substantialFillCount = substantialBounds.length;

  if (substantialFillCount >= 2 && hasNestedSvgPathBounds(substantialBounds)) return true;

  return substantialFillCount >= 3;
}

function isNestedDirectSvgLogo(paths: ReturnType<typeof extractPathsWithColors>): boolean {
  const fillPaths = directSvgClosedFillPaths(paths);
  const colors = new Set(fillPaths.map((path) => path.color.toLowerCase()));
  if (colors.size < 2 || colors.size > 4) return false;
  const substantialBounds = substantialDirectSvgFillBounds(fillPaths);
  return substantialBounds.length >= 2 && hasNestedSvgPathBounds(substantialBounds);
}

function directSvgClosedFillPaths(paths: ReturnType<typeof extractPathsWithColors>) {
  return paths.filter((path) => path.paintType === 'fill' && /[zZ]\s*$/.test(path.d.trim()));
}

function substantialDirectSvgFillBounds(paths: ReturnType<typeof directSvgClosedFillPaths>) {
  return paths
    .map((path) => estimateSvgPathBounds(path.d))
    .filter((bounds): bounds is NonNullable<typeof bounds> => (
      bounds !== null
      && bounds.width >= 8
      && bounds.height >= 8
      && bounds.width * bounds.height >= 160
    ));
}

function hasNestedSvgPathBounds(bounds: Array<NonNullable<ReturnType<typeof estimateSvgPathBounds>>>): boolean {
  for (let outerIndex = 0; outerIndex < bounds.length; outerIndex++) {
    const outer = bounds[outerIndex];
    for (let innerIndex = 0; innerIndex < bounds.length; innerIndex++) {
      if (outerIndex === innerIndex) continue;
      const inner = bounds[innerIndex];
      const outerArea = outer.width * outer.height;
      const innerArea = inner.width * inner.height;
      if (innerArea >= outerArea) continue;
      if (
        inner.minX >= outer.minX
        && inner.maxX <= outer.maxX
        && inner.minY >= outer.minY
        && inner.maxY <= outer.maxY
      ) {
        return true;
      }
    }
  }
  return false;
}

function estimateSvgPathBounds(pathData: string): { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const ring of flattenPath(pathData, 0.25)) {
    for (const point of ring) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return null;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

const HOOP_SIZE_PRESETS = [
  { width: 50, height: 70, label: 'Small — 50 × 70 mm (bernette b70 DECO)' },
  { width: 120, height: 180, label: 'Medium — 120 × 180 mm (bernette b70 DECO)' },
  { width: 160, height: 260, label: 'Large — 160 × 260 mm (bernette b70 DECO)' },
] as const;

function getSvgAspectRatio(svg: string | null | undefined): number | null {
  if (!svg) return null;
  const root = svg.match(/<svg\b[^>]*>/i)?.[0];
  if (!root) return null;

  const viewBox = root.match(/\bviewBox=["']\s*([\d.e+-]+)[\s,]+([\d.e+-]+)[\s,]+([\d.e+-]+)[\s,]+([\d.e+-]+)\s*["']/i);
  if (viewBox) {
    const width = Number(viewBox[3]);
    const height = Number(viewBox[4]);
    if (width > 0 && height > 0) return width / height;
  }

  const widthAttr = root.match(/\bwidth=["']\s*([\d.]+)/i);
  const heightAttr = root.match(/\bheight=["']\s*([\d.]+)/i);
  const width = Number(widthAttr?.[1]);
  const height = Number(heightAttr?.[1]);
  return width > 0 && height > 0 ? width / height : null;
}

function getMinimumHoopForDesign(widthMm: number, heightMm: number) {
  return [...HOOP_SIZE_PRESETS]
    .filter(({ width, height }) => width >= widthMm && height >= heightMm)
    .sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null;
}

type ColorTraceResponse = {
  success: boolean;
  svg?: string;
  detectedColors?: string[];
  error?: string;
};

interface ComparisonMetrics {
  fileSizeBytes?: number;
  commandCount?: number;
  stitchCount?: number;
  jumpCount?: number;
  trimCount?: number;
  colorChangeCount?: number;
  threadChanges?: number;
  warningCount: number;
}

interface ComparisonPipelineResult {
  pipeline: 'legacy' | 'modern';
  success: boolean;
  filename?: string;
  fileBase64?: string;
  mimeType?: string;
  metrics: ComparisonMetrics;
  warnings: string[];
  errors: string[];
  previewSvg?: string;
}

interface ModernPreviewExportArtifact {
  fingerprint: string;
  format: DebugExportFormat;
  fileBase64: string;
  mimeType: string;
  warnings: string[];
}

function machineExportFormat(targetFormat: string): DebugExportFormat {
  return ['pes', 'dst', 'jef', 'vp3', 'exp'].includes(targetFormat)
    ? targetFormat as DebugExportFormat
    : 'pes';
}

interface ComparisonResponse {
  format: DebugExportFormat;
  legacy: ComparisonPipelineResult;
  modern: ComparisonPipelineResult;
  comparison: {
    stitchCountDelta?: number;
    commandCountDelta?: number;
    trimCountDelta?: number;
    colorChangeDelta?: number;
    fileSizeDeltaBytes?: number;
    modernWarningsOnly: string[];
    legacyWarningsOnly: string[];
  };
}

export interface ModernExportAuditRecord {
  timestamp: string;
  pipeline: 'modern';
  recommendedPipeline: 'logo-fill';
  format: string;
  comparisonFingerprint: string;
  exportFingerprint: string;
  coordinateOptions: {
    pathAwareFill: boolean;
    defaultFillAngleDeg?: number;
    fillMethod?: EmbroiderySettings['fillMethod'];
  };
  coordinateSummary: {
    stitchCount: number;
    commandCount: number;
    trimCount: number;
    colorChangeCount: number;
  };
  comparison: {
    legacySuccess: boolean;
    modernSuccess: boolean;
    stitchCountDelta?: number;
    trimCountDelta?: number;
    fileSizeDeltaBytes?: number;
    modernWarningsOnlyCount: number;
    legacyWarningsOnlyCount: number;
  };
  export: {
    filename: string;
    fileSizeBytes?: number;
    warningCount: number;
  };
}

function defaultCoordinateFillSpacingMm(
  analysis: EmbroideryAnalysis | null,
  context: { isDirectSvgUpload: boolean; artworkStyle?: EmbroiderySettings['artworkStyle']; stitchType?: EmbroiderySettings['stitchType'] },
): number {
  if (context.isDirectSvgUpload && (context.artworkStyle === 'cartoon_render' || context.stitchType === 'auto_fill')) return 0.55;
  if (analysis?.recommendedPipeline === 'patch-simplified') return 1.0;
  return 0.4;
}

function effectiveDirectSvgEmbroiderySettings(
  settings: EmbroiderySettings,
  isDirectSvgUpload: boolean,
): EmbroiderySettings {
  if (!isDirectSvgUpload || settings.stitchType !== 'auto_fill') return settings;
  if (settings.artworkStyle === 'logo') {
    return {
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, 0.3),
      fillStitchLength: Math.min(settings.fillStitchLength, 3.0),
      directSvgSparseFill: true,
    };
  }
  return {
    ...settings,
    rowSpacing: Math.min(settings.rowSpacing, 0.55),
    fillStitchLength: Math.max(settings.fillStitchLength, 4.0),
    directSvgSparseFill: true,
  };
}

function formatBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return 'n/a';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function canContinueWithLogoPath(analysis: EmbroideryAnalysis | null): boolean {
  if (!analysis || analysis.detectedType !== 'illustration') return false;
  return analysis.classificationReason === 'over-detailed-transparent-render';
}

function isFlatPatchAnalysis(analysis: EmbroideryAnalysis | null): boolean {
  return analysis?.classificationReason === 'flat-transparent-character'
    || analysis?.classificationReason === 'flat-opaque-character'
    || analysis?.classificationReason === 'flat-opaque-illustration';
}

function isModernLogoExportEligible(analysis: EmbroideryAnalysis | null): boolean {
  return !isFlatPatchAnalysis(analysis)
    || analysis?.classificationReason === 'flat-opaque-illustration';
}

function isFlatOpaqueIllustrationAnalysis(analysis: EmbroideryAnalysis | null): boolean {
  return analysis?.classificationReason === 'flat-opaque-illustration';
}

function isLogoAutoFillSettings(settings: EmbroiderySettings): boolean {
  return settings.artworkStyle === 'logo' && settings.stitchType === 'auto_fill';
}

export function shouldUseModernLogoPathPreview(
  analysis: EmbroideryAnalysis | null,
  settings: EmbroiderySettings,
  showTextOverlay: boolean,
  previewSvg: string | null | undefined,
): boolean {
  const requestsLogoFill = isLogoAutoFillSettings(settings)
    || (isFlatOpaqueIllustrationAnalysis(analysis) && settings.stitchType === 'auto_fill_outline');
  const explicitlySelectedFlatIllustrationFill = isFlatOpaqueIllustrationAnalysis(analysis) && requestsLogoFill;
  return !showTextOverlay
    && (canContinueWithLogoPath(analysis) || requestsLogoFill)
    && (!isFlatPatchAnalysis(analysis) || explicitlySelectedFlatIllustrationFill)
    && !hasMeasuredSourceOutlineWidths(previewSvg);
}

/**
 * Illustration exports need the color-trace stitch plan. The modern logo
 * classifier is intentionally optimized for compact logos, but authored text
 * used to force every image-backed export through that path. For outlined
 * illustrations this promoted detail and outline regions to dense fills,
 * producing a much darker PES and an unnecessarily large stitch file.
 */
export function shouldUseSourceFaithfulIllustrationExport(
  analysis: EmbroideryAnalysis | null,
  settings: EmbroiderySettings,
): boolean {
  return (analysis?.classificationReason === 'flat-opaque-illustration'
    && !isLogoAutoFillSettings(settings)
    && settings.stitchType !== 'auto_fill_outline')
    || (!analysis && settings.artworkStyle === 'cartoon_render' && settings.stitchType !== 'auto_fill_outline');
}

export function hasMeasuredSourceOutlineWidths(svg: string | null | undefined): boolean {
  if (!svg) return false;
  return [...svg.matchAll(/<path\b[^>]*>/g)].some(([path]) => (
    path.includes(`${EMBROIDERY_SVG_ATTR.stitchRole}="${EMBROIDERY_STITCH_ROLE.sourceOutline}"`)
    && new RegExp(`${EMBROIDERY_SVG_ATTR.sourceOutlineWidth}="[0-9.]+"`).test(path)
  ));
}

function legacyStitchPlanToCoordinatePlan(plan: StitchPlan): StitchCoordinatePlan {
  const commands: StitchCoordinatePlan['commands'] = [];
  const threadPalette = [...new Set(plan.blocks.map((block) => block.color.toLowerCase()))]
    .map((colorHex, index) => ({ id: `legacy-thread-${index + 1}`, colorHex }));
  const stitchCommands = plan.blocks.flatMap((block) => block.stitches.filter((stitch) => stitch.cmd === STITCH));
  const minX = stitchCommands.length > 0 ? Math.min(...stitchCommands.map((stitch) => stitch.x)) : 0;
  const minY = stitchCommands.length > 0 ? Math.min(...stitchCommands.map((stitch) => stitch.y)) : 0;
  const maxX = stitchCommands.length > 0 ? Math.max(...stitchCommands.map((stitch) => stitch.x)) : plan.width;
  const maxY = stitchCommands.length > 0 ? Math.max(...stitchCommands.map((stitch) => stitch.y)) : plan.height;
  const padding = 2;
  const offsetX = minX - padding;
  const offsetY = minY - padding;
  const widthMm = Math.max(0.1, maxX - minX + padding * 2);
  const heightMm = Math.max(0.1, maxY - minY + padding * 2);

  let colorChangeCount = 0;
  let jumpCount = 0;
  let stitchCount = 0;
  let trimCount = 0;
  const stopCount = 0;

  plan.blocks.forEach((block, blockIndex) => {
    const first = block.stitches.find((stitch) => stitch.cmd === STITCH || stitch.cmd === JUMP) ?? block.stitches[0];
    if (blockIndex > 0 && first) {
      commands.push({
        type: 'color-change',
        x: first.x - offsetX,
        y: first.y - offsetY,
        colorHex: block.color,
        sourceOperationId: `legacy-color-change-${blockIndex}`,
        sourceObjectId: `legacy-block-${blockIndex + 1}`,
      });
      colorChangeCount++;
    }

    block.stitches.forEach((stitch, stitchIndex) => {
      if (stitch.cmd === STITCH) {
        commands.push({
          type: 'stitch',
          x: stitch.x - offsetX,
          y: stitch.y - offsetY,
          colorHex: block.color,
          sourceOperationId: `legacy-block-${blockIndex + 1}`,
          sourceObjectId: `legacy-block-${blockIndex + 1}`,
        });
        stitchCount++;
        return;
      }

      if (stitch.cmd === JUMP) {
        commands.push({
          type: 'jump',
          x: stitch.x - offsetX,
          y: stitch.y - offsetY,
          colorHex: block.color,
          sourceOperationId: `legacy-jump-${blockIndex + 1}-${stitchIndex + 1}`,
          sourceObjectId: `legacy-block-${blockIndex + 1}`,
        });
        jumpCount++;
        return;
      }

      if (stitch.cmd === TRIM) {
        commands.push({
          type: 'trim',
          x: stitch.x - offsetX,
          y: stitch.y - offsetY,
          colorHex: block.color,
          sourceOperationId: `legacy-trim-${blockIndex + 1}-${stitchIndex + 1}`,
          sourceObjectId: `legacy-block-${blockIndex + 1}`,
        });
        trimCount++;
      }
    });
  });

  return {
    id: 'legacy-source-faithful-preview-coordinates',
    units: 'mm',
    widthMm,
    heightMm,
    threadPalette,
    commands,
    summary: {
      commandCount: commands.length,
      stitchCount,
      jumpCount,
      trimCount,
      colorChangeCount,
      stopCount,
      threadChanges: colorChangeCount,
    },
    warnings: [],
  };
}

function remapStitchPlanThreadColors(
  plan: StitchPlan,
  threadColors: string[],
): StitchPlan {
  const sc = singleThreadColor(threadColors);
  if (sc) {
    if (plan.blocks.every((block) => block.color.toLowerCase() === sc.toLowerCase())) {
      return plan;
    }
    return {
      ...plan,
      blocks: plan.blocks.map(block => ({
        ...block,
        color: sc,
      })),
    };
  }

  const validColors = validThreadColors(threadColors);
  const uniqueColors = [...new Set(plan.blocks.map(b => b.color))];
  const colorMap = new Map<string, string>();
  uniqueColors.forEach((c, i) => {
    if (i < validColors.length) {
      colorMap.set(c, validColors[i]);
    }
  });
  if (uniqueColors.every((c, i) => i >= validColors.length || c.toLowerCase() === validColors[i].toLowerCase())) {
    return plan;
  }
  return {
    ...plan,
    blocks: plan.blocks.map(block => ({
      ...block,
      color: colorMap.get(block.color) ?? block.color,
    })),
  };
}

export function remapModernPreviewThreadColors(
  preview: EmbroideryModernPreview,
  threadColors: string[],
): EmbroideryModernPreview {
  const targetColors = validThreadColors(threadColors);
  if (targetColors.length === 0) return preview;

  const threadColorAttribute = EMBROIDERY_SVG_ATTR.threadColor;
  const threadColorPattern = new RegExp(`${threadColorAttribute}="(#[0-9a-f]{6})"`, 'gi');
  const sourceColors = [...new Set(
    [...preview.svg.matchAll(threadColorPattern)].map((match) => match[1].toLowerCase()),
  )];
  if (sourceColors.length === 0) {
    const strokePattern = /stroke="(#[0-9a-f]{6})"/gi;
    sourceColors.push(...new Set([...preview.svg.matchAll(strokePattern)].map((match) => match[1].toLowerCase())));
  }
  if (sourceColors.length === 0) return preview;

  const colorMap = new Map(sourceColors.map((color, index) => [
    color,
    targetColors.length === 1 ? targetColors[0] : targetColors[index] ?? color,
  ]));
  let svg = preview.svg;
  for (const [sourceColor, targetColor] of colorMap) {
    if (sourceColor === targetColor.toLowerCase()) continue;
    const escapedColor = sourceColor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    svg = svg
      .replace(new RegExp(`(${threadColorAttribute}=")${escapedColor}(\")`, 'gi'), `$1${targetColor}$2`)
      .replace(new RegExp(`(stroke=")${escapedColor}(\")`, 'gi'), `$1${targetColor}$2`);
  }

  return {
    ...preview,
    svg,
    colorCount: new Set(colorMap.values()).size,
  };
}

const CENTERLINE_TRACE_SETTINGS: ConversionSettings = {
  ...DEFAULT_SETTINGS,
  threshold: 210,
  thresholdMode: 'binary',
  edgeDetection: false,
  smoothing: 1.8,
  traceType: 'brightness',
  mode: 'line',
  centerLine: true,
  detailLevel: 2,
  pathSimplification: 9,
  minFeatureSize: 12,
  despeckle: 5,
  engine: 'potrace',
};

const MONOCHROME_LINE_ART_TRACE_SETTINGS: ConversionSettings = {
  ...CENTERLINE_TRACE_SETTINGS,
  mode: 'line',
  centerLine: true,
  smoothing: 0,
  pathSimplification: 3,
  minFeatureSize: 6,
  despeckle: 2,
  lineArtFillOverlays: false,
  lineArtStrictOutline: false,
};

const MAX_API_DIMENSION = 1400;
const EMBROIDERY_CENTERLINE_TRACE_MAX_DIMENSION = 350;
const SATIN_TRACED_LINE_TRACE_MAX_DIMENSION = 500;
const THIN_CHROMATIC_LINE_TRACE_MAX_DIMENSION = 700;
const EMBROIDERY_PREVIEW_TRACE_MAX_DIMENSION = 220;

export function resizeImageForApi(base64: string, maxDimension = MAX_API_DIMENSION): Promise<string> {
  return new Promise((resolve) => {
    try {
      const probe = document.createElement('canvas');
      if (!probe.getContext('2d')) { resolve(base64); return; }
    } catch { resolve(base64); return; }

    const fallback = setTimeout(() => resolve(base64), 3000);
    const img = new Image();
    img.onload = () => {
      clearTimeout(fallback);
      try {
        if (img.width <= maxDimension && img.height <= maxDimension) {
          resolve(base64);
          return;
        }
        const scale = maxDimension / Math.max(img.width, img.height);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(base64); return; }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(base64);
      }
    };
    img.onerror = () => { clearTimeout(fallback); resolve(base64); };
    img.src = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
  });
}

export function rotateImageDataForEmbroidery(base64: string, degrees: 90 | -90): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const sourceWidth = image.naturalWidth || image.width;
        const sourceHeight = image.naturalHeight || image.height;
        const canvas = document.createElement('canvas');
        canvas.width = sourceHeight;
        canvas.height = sourceWidth;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas is unavailable.');
        if (degrees === 90) {
          context.translate(sourceHeight, 0);
          context.rotate(Math.PI / 2);
        } else {
          context.translate(0, sourceWidth);
          context.rotate(-Math.PI / 2);
        }
        context.drawImage(image, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => reject(new Error('Could not load the image for rotation.'));
    image.src = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
  });
}

export function designSizeInHoop(originalWidthMm: number, originalAspectRatio: number, rotationDegrees: 0 | 90 | -90) {
  const originalHeightMm = originalWidthMm / originalAspectRatio;
  return rotationDegrees === 0
    ? { width: originalWidthMm, height: originalHeightMm }
    : { width: originalHeightMm, height: originalWidthMm };
}

const ALWAYS_CENTERLINE_TYPES = new Set(['whitework']);
const FILL_ONLY_TYPES = new Set(['auto_fill', 'auto_fill_outline', 'contour_fill', 'circular_fill', 'meander_fill', 'zigzag']);
const CENTERLINE_IF_MONOCHROME_TYPES = new Set(['outline_light_fill', 'running_stitch', 'bean_stitch']);
const LINE_ART_SOURCE_FAITHFUL_RUNNING_STITCH_LENGTH = 2.2;
const LINE_ART_SOURCE_FAITHFUL_TRIM_JUMP_DISTANCE_MM = 0.6;
const TEXT_MERGE_VERSION = 6;

export function fitPlanToHoopCanvas(plan: StitchPlan, hoopWidth: number, hoopHeight: number, designWidthMm?: number | null): StitchPlan {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  if (designWidthMm != null) {
    for (const block of plan.blocks) {
      for (const stitch of block.stitches) {
        if (stitch.cmd !== STITCH) continue;
        minX = Math.min(minX, stitch.x);
        minY = Math.min(minY, stitch.y);
        maxX = Math.max(maxX, stitch.x);
        maxY = Math.max(maxY, stitch.y);
      }
    }
  }
  const useStitchBounds = Number.isFinite(minX) && maxX > minX && maxY > minY;
  const sourceX = useStitchBounds ? minX : 0;
  const sourceY = useStitchBounds ? minY : 0;
  const sourceWidth = Math.max(0.001, useStitchBounds ? maxX - minX : plan.width);
  const sourceHeight = Math.max(0.001, useStitchBounds ? maxY - minY : plan.height);
  const scale = Math.min(
    hoopWidth / sourceWidth,
    hoopHeight / sourceHeight,
    designWidthMm != null ? designWidthMm / sourceWidth : 1,
  );
  const offsetX = (hoopWidth - sourceWidth * scale) / 2 - sourceX * scale;
  const offsetY = (hoopHeight - sourceHeight * scale) / 2 - sourceY * scale;

  return {
    ...plan,
    blocks: plan.blocks.map(block => ({
      ...block,
      stitches: block.stitches.map(stitch => ({
        ...stitch,
        x: stitch.x * scale + offsetX,
        y: stitch.y * scale + offsetY,
      })),
    })),
    width: sourceWidth * scale,
    height: sourceHeight * scale,
  };
}

function digitizeLetteringGraphics(
  svg: string,
  settings: EmbroiderySettings,
  designWidthMm: number | null,
  omitWhite: boolean,
  transparentSource: boolean,
): StitchPlan {
  const plan = digitizeWithEngine(svg, {
    ...settings,
    engine: 'v1',
    letteringGraphicsOmitWhite: omitWhite,
    letteringGraphicsTransparentSource: transparentSource,
    hoopWidth: designWidthMm == null
      ? settings.hoopWidth
      : Math.min(settings.hoopWidth, Math.max(10, designWidthMm)),
  });
  return fitPlanToHoopCanvas(plan, settings.hoopWidth, settings.hoopHeight, designWidthMm);
}

/**
 * Authored embroidery fonts carry their machine-ready geometry in these
 * attributes. The modern illustration pipeline intentionally classifies
 * ordinary text overlays as artwork, but it must not reinterpret authored
 * satin/running lettering as filled logo geometry.
 */
export function hasAuthoredEmbroideryLettering(svg: string | null | undefined): boolean {
  return /data-embroidery-text-element\s*=\s*["'](?:running|satin)["']/i.test(svg ?? '');
}

export function splitAuthoredEmbroideryLetteringSvg(svg: string): {
  artworkSvg: string;
  letteringSvg: string | null;
  hasUnmarkedText: boolean;
} {
  const authoredPaths: string[] = [];
  let hasUnmarkedText = false;
  const artworkSvg = svg.replace(/<path\b[^>]*?(?:\/\s*>|><\/path\s*>)/gi, (tag) => {
    const hasMachineReadyMarker = /data-embroidery-text-element\s*=\s*["'](?:running|satin)["']/i.test(tag);
    const isTextOverlay = /data-text\s*=\s*["']true["']/i.test(tag);
    if (!hasMachineReadyMarker && !isTextOverlay) return tag;

    // A stale editor render can briefly contain ordinary font-outline paths
    // without the embroidery marker. Keep those paths out of the modern fill
    // pipeline. The caller re-renders the text from the selected embroidery
    // font asset before exporting, so routing an ordinary outline as running
    // lettering here would only create a second, potentially huge copy.
    if (hasMachineReadyMarker) authoredPaths.push(tag);
    else hasUnmarkedText = true;
    return '';
  });
  if (authoredPaths.length === 0) return { artworkSvg, letteringSvg: null, hasUnmarkedText };

  const root = svg.match(/<svg\b[^>]*>/i)?.[0] ?? '<svg xmlns="http://www.w3.org/2000/svg">';
  const closingIndex = svg.toLowerCase().lastIndexOf('</svg>');
  const closing = closingIndex >= 0 ? '</svg>' : '';
  return {
    artworkSvg,
    letteringSvg: `${root}<g data-authored-embroidery-lettering="true">${authoredPaths.join('\n')}</g>${closing}`,
    hasUnmarkedText,
  };
}
const BELOW_CAPTION_MIN_FONT_SIZE_MM = 12;
// Leave room for the 180-second server trace plus upload and download time.
const EMBROIDERY_PREVIEW_TRACE_TIMEOUT_MS = 200000;

function shouldUseCenterlineTrace(settings: EmbroiderySettings): boolean {
  if (settings.stitchType === 'satin_traced_lines') return true;
  if (settings.artworkStyle === 'line_art') {
    return !FILL_ONLY_TYPES.has(settings.stitchType);
  }
  if (
    settings.artworkStyle === 'logo'
    || settings.artworkStyle === 'cartoon_render'
    || settings.artworkStyle === 'shaded'
  ) {
    return false;
  }
  return ALWAYS_CENTERLINE_TYPES.has(settings.stitchType);
}

function shouldSkipLineArtPreviewEnhancement(analysis: EmbroideryAnalysis | null): boolean {
  if (!analysis || analysis.recommendedPipeline !== 'line-running') return false;
  const score = analysis.stitchability?.score ?? 100;
  const warnings = analysis.stitchability?.warnings ?? [];
  return score < 60 || warnings.some(warning =>
    /tiny regions|dense edge detail|high color count|low stitchability/i.test(warning),
  );
}

function isAntialiasedMonochromeLineArtAnalysis(analysis: EmbroideryAnalysis | null): boolean {
  return analysis?.classificationReason === 'antialiased-monochrome-line-art';
}

export function usesTracedSatinLines(
  settings: EmbroiderySettings,
  analysis: EmbroideryAnalysis | null,
  hasRasterImage: boolean,
): boolean {
  if (settings.stitchType === 'satin_traced_lines') return true;
  return settings.stitchType === 'satin_column'
    && hasRasterImage
    && (
      settings.artworkStyle === 'line_art'
      || analysis?.detectedType === 'line-art'
      || analysis?.recommendedPipeline === 'line-running'
    );
}

export function detectMonochromeLineArt(base64: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const probe = document.createElement('canvas');
      if (!probe.getContext('2d')) { resolve(false); return; }
    } catch { resolve(false); return; }

    const fallback = setTimeout(() => resolve(false), 1000);
    const img = new Image();
    img.onload = () => {
      clearTimeout(fallback);
      try {
        const canvas = document.createElement('canvas');
        const size = 100;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(false); return; }
        ctx.drawImage(img, 0, 0, size, size);
        const px = ctx.getImageData(0, 0, size, size).data;
        let chromatic = 0;
        let total = 0;
        for (let i = 0; i < px.length; i += 16) {
          const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
          if (a < 128) continue;
          total++;
          const mx = Math.max(r, g, b);
          const mn = Math.min(r, g, b);
          if (mx > 0 && (mx - mn) / mx > 0.2) chromatic++;
        }
        resolve(total > 0 && chromatic / total < 0.05);
      } catch {
        resolve(false);
      }
    };
    img.onerror = () => { clearTimeout(fallback); resolve(false); };
    img.src = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
  });
}

export function renderRasterLineArtPreviewSvg(
  base64: string,
  settings: Pick<EmbroiderySettings, 'hoopWidth' | 'hoopHeight' | 'threadColors'>,
  maxDimension = EMBROIDERY_PREVIEW_TRACE_MAX_DIMENSION,
): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const probe = document.createElement('canvas');
      if (!probe.getContext('2d')) { resolve(null); return; }
    } catch { resolve(null); return; }

    const fallback = window.setTimeout(() => resolve(null), 2500);
    const img = new Image();
    img.onload = () => {
      window.clearTimeout(fallback);
      try {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) { resolve(null); return; }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const pixels = ctx.getImageData(0, 0, width, height).data;
        const paths: string[] = [];
        const rowStep = Math.max(1, Math.round(height / 350));
        const minRun = Math.max(2, Math.round(width / 300));
        const strokeColor = settings.threadColors[0] ?? '#111827';

        for (let y = 0; y < height; y += rowStep) {
          let runStart: number | null = null;
          for (let x = 0; x <= width; x++) {
            const index = (y * width + x) * 4;
            const alpha = x < width ? pixels[index + 3] : 0;
            const r = x < width ? pixels[index] : 255;
            const g = x < width ? pixels[index + 1] : 255;
            const b = x < width ? pixels[index + 2] : 255;
            const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            const isInk = alpha > 32 && luminance < 210;
            if (isInk && runStart === null) {
              runStart = x;
            } else if ((!isInk || x === width) && runStart !== null) {
              const runEnd = x - 1;
              if (runEnd - runStart + 1 >= minRun) {
                paths.push(`<path d="M ${runStart} ${y} L ${runEnd} ${y}" fill="none" stroke="${strokeColor}" stroke-width="${rowStep}" stroke-linecap="round"/>`);
              }
              runStart = null;
            }
          }
        }

        if (paths.length === 0) {
          resolve(null);
          return;
        }

        const imageAspect = width / height;
        let outputWidth = Math.max(1, settings.hoopWidth);
        let outputHeight = outputWidth / imageAspect;
        if (outputHeight > settings.hoopHeight) {
          outputHeight = Math.max(1, settings.hoopHeight);
          outputWidth = outputHeight * imageAspect;
        }

        resolve(`<svg xmlns="http://www.w3.org/2000/svg" width="${outputWidth.toFixed(2)}mm" height="${outputHeight.toFixed(2)}mm" viewBox="0 0 ${width} ${height}" data-lasertrace-raster-line-art-preview="true">${paths.join('')}</svg>`);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => { window.clearTimeout(fallback); resolve(null); };
    img.src = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
  });
}

function DesignWidthInput({ widthMm, onCommit }: {
  widthMm: number | null;
  onCommit: (widthMm: number | null) => void;
}) {
  const displayedWidth = widthMm == null ? '' : String(Math.round(widthMm * 10) / 10);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const initialDraft = useRef('');
  const cancelEdit = useRef(false);

  return (
    <input
      id="embroidery-design-width"
      type="number"
      min={1}
      step={1}
      value={editing ? draft : displayedWidth}
      placeholder="Auto-fit to hoop"
      onFocus={(event) => {
        initialDraft.current = displayedWidth;
        cancelEdit.current = false;
        setDraft(displayedWidth);
        setEditing(true);
        event.currentTarget.select();
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => {
        const value = event.currentTarget.value.trim();
        if (!cancelEdit.current && value !== initialDraft.current) {
          if (value === '') onCommit(null);
          else if (Number.isFinite(Number(value))) onCommit(Math.max(1, Number(value)));
        }
        setEditing(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          cancelEdit.current = true;
          event.currentTarget.blur();
        }
      }}
      className="w-full px-3 py-2 bg-background border border-border-subtle rounded-lg text-sm text-foreground"
    />
  );
}

export default function EmbroideryExport({ svgContent, imageData: sourceImageData, fileName = 'design', sampleArtworkHint = null, defaultOpen = false, startWithText = false, initialPlan, onColorSvgChange, onStitchPlanChange, onProcessingChange, onTraceProgressChange, onTraceErrorChange, onFabricColorChange, onModernPreviewChange, onPreviewDiagnosticsChange, logoFlatBetaVerdict = 'unknown' }: EmbroideryExportProps) {
  const [settings, setSettings] = useState<EmbroiderySettings>(DEFAULT_EMBROIDERY_SETTINGS);
  const [autoSelectHoop, setAutoSelectHoop] = useState(true);
  const [rotatedImage, setRotatedImage] = useState<{ source: string; degrees: 90 | -90; data: string } | null>(null);
  const [rotationFailure, setRotationFailure] = useState<{ source: string; degrees: 90 | -90; message: string } | null>(null);
  const rotationDegrees = settings.imageRotationDeg ?? 0;
  const rotationRequested = Boolean(sourceImageData && !/^data:image\/svg\+xml/i.test(sourceImageData) && rotationDegrees !== 0);
  const rotatedImageReady = rotationRequested && rotatedImage !== null && rotatedImage.source === sourceImageData && rotatedImage.degrees === rotationDegrees;
  const imageData = rotationRequested ? (rotatedImageReady ? rotatedImage?.data ?? null : null) : sourceImageData;
  const rotationError = rotationRequested && rotationFailure !== null && rotationFailure.source === sourceImageData && rotationFailure.degrees === rotationDegrees
    ? rotationFailure.message
    : null;
  const isRotatingImage = rotationRequested && !rotatedImageReady && !rotationError;
  useEffect(() => {
    if (!rotationRequested || !sourceImageData || rotationDegrees === 0) return;
    let cancelled = false;
    rotateImageDataForEmbroidery(sourceImageData, rotationDegrees).then(data => {
      if (cancelled) return;
      setRotatedImage({ source: sourceImageData, degrees: rotationDegrees, data });
      setRotationFailure(null);
    }).catch(error => {
      if (!cancelled) setRotationFailure({
        source: sourceImageData,
        degrees: rotationDegrees,
        message: error instanceof Error ? error.message : 'Could not rotate the image.',
      });
    });
    return () => { cancelled = true; };
  }, [rotationRequested, rotationDegrees, sourceImageData]);
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [lastResult, setLastResult] = useState<ReturnType<typeof prepareEmbroiderySvg> | null>(null);
  const [prevDefaultOpen, setPrevDefaultOpen] = useState(defaultOpen);
  const [exportMode, setExportMode] = useState<'direct' | 'handoff'>('direct');
  const [mergedSvg, setMergedSvg] = useState<{ for: string; textKey: string; version: number; svg: string } | null>(null);
  const [isColorTracing, _setIsColorTracing] = useState(false);
  const colorTraceRunId = useRef(0);
  const userEditedRowSpacing = useRef(false);
  useEffect(() => {
    userEditedRowSpacing.current = false;
  }, [imageData]);
  const [traceError, setTraceError] = useState<string | null>(null);
  useEffect(() => {
    onTraceErrorChange?.(traceError);
  }, [traceError, onTraceErrorChange]);
  const [showPaletteSelector, setShowPaletteSelector] = useState(false);
  const [showAnimated, setShowAnimated] = useState(false);
  const [importedPlan, setImportedPlan] = useState<StitchPlan | null>(initialPlan ?? null);
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [textRegions, setTextRegions] = useState<EditableTextRegion[]>([]);
  const [textReplaceEnabled, setTextReplaceEnabled] = useState(false);
  const [textDetectionStatus, setTextDetectionStatus] = useState<'idle' | 'detecting' | 'no-text' | 'error'>('idle');
  const [textDetectionRequestId, setTextDetectionRequestId] = useState(0);
  const [textOnlySvg, setTextOnlySvg] = useState<string | null>(null);
  const [ocrImageDims, setOcrImageDims] = useState<{ w: number; h: number } | null>(null);
  const [sourceImageDims, setSourceImageDims] = useState<{ source: string; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!sourceImageData) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setSourceImageDims({ source: sourceImageData, w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = sourceImageData.startsWith('data:') ? sourceImageData : `data:image/png;base64,${sourceImageData}`;
    return () => { cancelled = true; };
  }, [sourceImageData]);
  const [tracedBaseSvg, setTracedBaseSvg] = useState<string | null>(null);
  const [reviewedSmallSatin, setReviewedSmallSatin] = useState<{
    sourceSvg: string;
    widthMm: number;
    detail: EmbroiderySettings['satinSmallDesignDetail'];
    scope: EmbroiderySettings['satinLineScope'];
  } | null>(null);
  // M-perc-7b step 4: surface the perception verdict from /api/color-trace.
  // Both fields are populated only when the route ran the perception
  // classifier (env flag on, caller did not pin a style). Null otherwise.
  const [perceptionVerdict, setPerceptionVerdict] = useState<{
    category: string;
    confidence: number | null;
  } | null>(null);
  const [analysis, setAnalysis] = useState<EmbroideryAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisChoice, setAnalysisChoice] = useState<'none' | 'recommended' | 'manual' | 'continue' | 'override'>('none');
  // Diagnostic: which preview output is currently driving the visible UI preview.
  const [previewSource, setPreviewSource] = useState<EmbroideryPreviewSource>('legacy');
  const [preparedObjects, setPreparedObjects] = useState<EmbroideryObject[] | null>(null);
  const [preparedSummary, setPreparedSummary] = useState<EmbroideryObjectSummary | null>(null);
  const [logoPrepDebug, setLogoPrepDebug] = useState<LogoPrepDebug | null>(null);
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const [isPreparingObjects, setIsPreparingObjects] = useState(false);
  const [plannedStitchPlan, setPlannedStitchPlan] = useState<EmbroideryIntentStitchPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [isPlanningStitches, setIsPlanningStitches] = useState(false);
  const [coordinatePlan, setCoordinatePlan] = useState<StitchCoordinatePlan | null>(null);
  const [coordinateError, setCoordinateError] = useState<string | null>(null);
  const [isGeneratingCoordinates, setIsGeneratingCoordinates] = useState(false);
  const [debugExportFormat, setDebugExportFormat] = useState<DebugExportFormat>('dst');
  const [isGeneratingDebugFile, setIsGeneratingDebugFile] = useState(false);
  const [debugExportError, setDebugExportError] = useState<string | null>(null);
  const [debugExportWarnings, setDebugExportWarnings] = useState<string[]>([]);
  const [debugExportFilename, setDebugExportFilename] = useState<string | null>(null);
  const [modernExportAuditRecord, setModernExportAuditRecord] = useState<ModernExportAuditRecord | null>(null);
  const [copyModernExportSummaryStatus, setCopyModernExportSummaryStatus] = useState<string | null>(null);
  const [modernExportEnabled, setModernExportEnabled] = useState(false);
  const [modernPathAwareFill, setModernPathAwareFill] = useState(false);
  const [modernFillAngleDeg, setModernFillAngleDeg] = useState<string>('');
  const [generatedCoordinateOptionsFingerprint, setGeneratedCoordinateOptionsFingerprint] = useState<string | null>(null);
  const [isComparingPipelines, setIsComparingPipelines] = useState(false);
  const [comparisonError, setComparisonError] = useState<string | null>(null);
  const [comparisonResult, setComparisonResult] = useState<ComparisonResponse | null>(null);
  const [latestComparisonFingerprint, setLatestComparisonFingerprint] = useState<string | null>(null);
  const [autoModernPreview, setAutoModernPreview] = useState<EmbroideryModernPreview | null>(null);
  const [autoModernPreviewExport, setAutoModernPreviewExport] = useState<ModernPreviewExportArtifact | null>(null);
  const [autoModernPreviewFingerprint, setAutoModernPreviewFingerprint] = useState<string | null>(null);
  const [autoModernPreviewError, setAutoModernPreviewError] = useState<string | null>(null);
  const [isGeneratingAutoModernPreview, setIsGeneratingAutoModernPreview] = useState(false);
  const [lineArtExportPlan, setLineArtExportPlan] = useState<StitchPlan | null>(null);
  const [lineArtExportPreview, setLineArtExportPreview] = useState<EmbroideryModernPreview | null>(null);
  const [lineArtExportFingerprint, setLineArtExportFingerprint] = useState<string | null>(null);
  const [userEditedColors, setUserEditedColors] = useState(false);
  const [trackedImportedPlan, setTrackedImportedPlan] = useState(importedPlan);
  const [trackedImageData, setTrackedImageData] = useState(imageData);
  const [trackedIsOpen, setTrackedIsOpen] = useState(isOpen);

  // Sync thread colors from a newly imported plan — derive during render so we
  // don't pay the cascading-render cost of doing it in an effect.
  if (importedPlan !== trackedImportedPlan) {
    setTrackedImportedPlan(importedPlan);
    if (importedPlan) {
      const uniqueColors = [...new Set(importedPlan.blocks.map(b => b.color))];
      if (uniqueColors.length > 0) {
        setSettings(current => ({ ...current, threadColors: uniqueColors }));
      }
    }
  }

  // Clear traced SVG when the image disappears or the panel collapses — derive
  // on change so the trace effect doesn't need a setState reset path.
  if (imageData !== trackedImageData || isOpen !== trackedIsOpen) {
    const imageChanged = imageData !== trackedImageData;
    setTrackedImageData(imageData);
    setTrackedIsOpen(isOpen);
    if (imageChanged) {
      setTextRegions([]);
      setTextReplaceEnabled(false);
      setTextDetectionStatus('idle');
      setTextDetectionRequestId(0);
      setMergedSvg(null);
      setTextOnlySvg(null);
      setOcrImageDims(null);
      setTracedBaseSvg(null);
    }
    if (!imageData || !isOpen) {
      setTracedBaseSvg(null);
      setMergedSvg(null);
      setPerceptionVerdict(null);
    }
  }

  // The visible color-traced SVG: the merged-with-text variant when it matches
  // the current trace, otherwise the traced SVG directly. Deriving instead of
  // storing avoids cascading-render and the bug where a re-trace returning the
  // same string would wipe a previously-merged text overlay.
  const showTextOverlay = textReplaceEnabled && textRegions.length > 0;
  const textRegionsKey = `${settings.hoopWidth}x${settings.hoopHeight}|${textRegions.map(r => `${r.id}:${r.text}:${r.fontId}:${r.sizeMode}:${r.textColor}:${r.fontSizeMm ?? ''}:${r.placement ?? 'image'}:${r.bbox.x}:${r.bbox.y}:${r.bbox.width}:${r.bbox.height}`).join('|')}`;
  const textOverlayBaseSvg = tracedBaseSvg ?? (rotationRequested ? null : svgContent);
  const mergedTextOverlayIsCurrent = showTextOverlay
    && mergedSvg?.for === textOverlayBaseSvg
    && mergedSvg.textKey === textRegionsKey
    && mergedSvg.version === TEXT_MERGE_VERSION;
  const colorSvg = mergedTextOverlayIsCurrent
    ? mergedSvg.svg
    : tracedBaseSvg ?? (showTextOverlay && !rotationRequested ? svgContent : null);
  const textOnlyEditorMode = !sourceImageData && !svgContent && !importedPlan;
  const textOnlyDesignActive = textOnlyEditorMode && showTextOverlay;
  const isDirectSvgUpload = Boolean(svgContent) && !sourceImageData && !importedPlan && !textOnlyDesignActive;
  const activeTextOnlySvg = textOnlyDesignActive ? textOnlySvg : null;
  const embroideryInputSvg = activeTextOnlySvg ?? colorSvg ?? (rotationRequested ? null : svgContent);
  const textArtworkReady = textOnlyDesignActive
    ? Boolean(textOnlySvg)
    : !showTextOverlay || mergedTextOverlayIsCurrent;
  const effectiveExportMode = exportMode;

  // Wrap setIsColorTracing to notify parent
  const setIsColorTracing = (v: boolean) => {
    _setIsColorTracing(v);
    onProcessingChange?.(v);
  };

  useEffect(() => {
    onProcessingChange?.(
      isRotatingImage || isAnalyzing || isPreparingObjects || isColorTracing
      || ((showTextOverlay || textOnlyDesignActive) && !textArtworkReady),
    );
  }, [isRotatingImage, isAnalyzing, isPreparingObjects, isColorTracing, showTextOverlay, textOnlyDesignActive, textArtworkReady, onProcessingChange]);

  const pipelineLabel = (pipeline: EmbroideryPipelineRecommendation): string => {
    switch (pipeline) {
      case 'logo-fill':
        return 'Logo Fill';
      case 'lettering-graphics':
        return 'Lettering & graphics';
      case 'line-running':
        return 'Line Running';
      case 'patch-simplified':
        return 'Patch Simplified';
      default:
        return 'Manual Review';
    }
  };

  const parsedModernFillAngle = useMemo(() => {
    const trimmed = modernFillAngleDeg.trim();
    if (!trimmed) return undefined;
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) return undefined;
    return numeric;
  }, [modernFillAngleDeg]);

  const coordinateOptionsFingerprint = useMemo(() => JSON.stringify({
    pathAwareFill: modernPathAwareFill,
    defaultFillAngleDeg: parsedModernFillAngle,
    fillMethod: settings.fillMethod ?? 'tatami',
    defaultFillSpacingMm: defaultCoordinateFillSpacingMm(analysis, { isDirectSvgUpload, artworkStyle: settings.artworkStyle, stitchType: settings.stitchType }),
  }), [analysis, isDirectSvgUpload, modernPathAwareFill, parsedModernFillAngle, settings.artworkStyle, settings.fillMethod, settings.stitchType]);

  const coordinateOptionsStale = useMemo(() => {
    if (!coordinatePlan) return false;
    if (!generatedCoordinateOptionsFingerprint) return true;
    return generatedCoordinateOptionsFingerprint !== coordinateOptionsFingerprint;
  }, [coordinatePlan, generatedCoordinateOptionsFingerprint, coordinateOptionsFingerprint]);

  const modernExportFingerprint = useMemo(() => JSON.stringify({
    pipeline: analysis?.recommendedPipeline,
    format: debugExportFormat,
    coordinateOptionsFingerprint,
    coordinatePlanId: coordinatePlan?.id,
    stitchCount: coordinatePlan?.summary.stitchCount,
  }), [analysis?.recommendedPipeline, debugExportFormat, coordinateOptionsFingerprint, coordinatePlan?.id, coordinatePlan?.summary]);

  const latestComparisonIsFresh = useMemo(() => {
    if (!comparisonResult || !latestComparisonFingerprint) return false;
    return latestComparisonFingerprint === modernExportFingerprint;
  }, [comparisonResult, latestComparisonFingerprint, modernExportFingerprint]);

  const comparisonStatusMessage = useMemo(() => {
    if (!comparisonResult || !latestComparisonIsFresh) return null;
    if (!comparisonResult.modern.success) {
      return 'Modern comparison failed. Modern export is disabled.';
    }
    if (!comparisonResult.legacy.success && comparisonResult.modern.success) {
      return 'Legacy comparison failed, but modern pipeline produced a file. Review carefully before exporting.';
    }
    return null;
  }, [comparisonResult, latestComparisonIsFresh]);

  const manualReviewExportReason = useMemo(() => {
    if (analysisChoice === 'continue') return null;
    if (analysisChoice === 'override') return null;
    if (canContinueWithLogoPath(analysis)) return null;
    if (analysis?.recommendedPipeline !== 'manual-review') return null;
    return analysis.stitchability.warnings[0]
      ?? 'This source needs cleanup or manual digitizing before machine-file export.';
  }, [analysis, analysisChoice]);

  const comparisonConclusion = useMemo(() => {
    if (!comparisonResult || !latestComparisonIsFresh) return null;

    const legacyTrims = comparisonResult.legacy.metrics.trimCount;
    const modernTrims = comparisonResult.modern.metrics.trimCount;
    const legacyWarnings = comparisonResult.legacy.metrics.warningCount;
    const modernWarnings = comparisonResult.modern.metrics.warningCount;

    if (
      typeof legacyTrims !== 'number'
      || typeof modernTrims !== 'number'
      || !Number.isFinite(legacyTrims)
      || !Number.isFinite(modernTrims)
    ) {
      return null;
    }

    const trimPhrase = modernTrims === legacyTrims
      ? 'the same trims'
      : modernTrims < legacyTrims
        ? 'fewer trims'
        : 'more trims';

    const warningPhrase = modernWarnings === legacyWarnings
      ? 'the same warnings'
      : modernWarnings < legacyWarnings
        ? 'fewer warnings'
        : 'more warnings';

    return `Modern pipeline has ${trimPhrase} but ${warningPhrase}.`;
  }, [comparisonResult, latestComparisonIsFresh]);

  const modernExportSummaryText = useMemo(() => {
    if (!modernExportAuditRecord) return null;

    const stitchDeltaText = typeof modernExportAuditRecord.comparison.stitchCountDelta === 'number'
      ? modernExportAuditRecord.comparison.stitchCountDelta.toLocaleString(undefined, { signDisplay: 'always' })
      : 'n/a';

    return [
      'Modern export completed',
      `File: ${modernExportAuditRecord.export.filename}`,
      'Comparison reviewed: yes',
      `Modern warnings: ${modernExportAuditRecord.export.warningCount.toLocaleString()}`,
      `Stitch delta vs legacy: ${stitchDeltaText}`,
    ].join('\n');
  }, [modernExportAuditRecord]);

  const modernExportEligibility = useMemo(() => {
    if (!analysis) {
      return {
        enabled: false,
        reason: 'Modern export is currently available only for logo-fill designs after generating stitch coordinates.',
      };
    }

    if (analysis.recommendedPipeline !== 'logo-fill') {
      return {
        enabled: false,
        reason: 'Modern export is currently available only for logo-fill designs after generating stitch coordinates.',
      };
    }

    if (!coordinatePlan) {
      return {
        enabled: false,
        reason: 'Modern export is currently available only for logo-fill designs after generating stitch coordinates.',
      };
    }

    if (!coordinatePlan.summary || coordinatePlan.summary.stitchCount <= 0) {
      return {
        enabled: false,
        reason: 'Modern export requires a non-empty stitch coordinate plan.',
      };
    }

    if (coordinateOptionsStale) {
      return {
        enabled: false,
        reason: 'Coordinate options changed. Regenerate stitch coordinates before exporting with the modern pipeline.',
      };
    }

    if (!comparisonResult || !latestComparisonIsFresh) {
      return {
        enabled: false,
        reason: 'Run a fresh comparison before exporting with the modern pipeline.',
      };
    }

    if (!comparisonResult.modern.success) {
      return {
        enabled: false,
        reason: 'Modern comparison failed. Modern export is disabled.',
      };
    }

    return { enabled: true, reason: null as string | null };
  }, [analysis, coordinatePlan, coordinateOptionsStale, comparisonResult, latestComparisonIsFresh]);

  useEffect(() => {
    if (!modernExportAuditRecord) return;
    if (modernExportAuditRecord.exportFingerprint === modernExportFingerprint) return;
    setModernExportAuditRecord(null);
    setCopyModernExportSummaryStatus(null);
  }, [modernExportAuditRecord, modernExportFingerprint]);

  const clearActivePreset = () => {
    setActivePreset(null);
    settingsBeforePreset.current = null;
    userEditedColorsBeforePreset.current = false;
  };

  const applyPipelineRecommendation = (
    pipeline: EmbroideryPipelineRecommendation,
    letteringGraphics = false,
    transparentBackground = analysis?.image?.hasTransparentBackground ?? false,
  ) => {
    userSelectedTreatmentForImage.current = null;
    setAnalysisChoice('recommended');
    clearActivePreset();
    setSettings(current => ({ ...current, letteringGraphics: false }));
    if (pipeline === 'manual-review') {
      setAnalysisChoice('manual');
      return;
    }
    if (pipeline === 'line-running') {
      setSettings((current) => ({
        ...current,
        artworkStyle: 'line_art',
        stitchType: 'running_stitch',
        perceptionCategoryHint: 'auto',
      }));
      return;
    }

    if (pipeline === 'logo-fill' || pipeline === 'lettering-graphics') {
      const useLetteringTreatment = pipeline === 'lettering-graphics' || letteringGraphics;
      if (useLetteringTreatment) userEditedRowSpacing.current = false;
      setSettings((current) => ({
        ...current,
        artworkStyle: 'logo',
        stitchType: useLetteringTreatment ? 'auto_fill_outline' : 'auto_fill',
        perceptionCategoryHint: 'logo',
        letteringGraphics: useLetteringTreatment,
        fillMethod: useLetteringTreatment && !transparentBackground ? 'tatami' : 'tatami_underlay',
        ...(useLetteringTreatment ? {
          rowSpacing: 0.2,
          fillStitchLength: 3,
          outlineOnly: false,
          automaticSatinConversion: false,
        } : {}),
      }));
      return;
    }

    if (pipeline === 'patch-simplified') {
      setSettings((current) => ({
        ...current,
        artworkStyle: 'cartoon_render',
        stitchType: 'auto_fill',
        perceptionCategoryHint: 'auto',
      }));
      return;
    }

    setSettings((current) => ({
      ...current,
      artworkStyle: 'shaded',
      perceptionCategoryHint: 'other',
    }));
  };

  const handleContinueWithCurrentFlow = () => {
    setAnalysisChoice('continue');
    if (!canContinueWithLogoPath(analysis)) return;
    setSettings((current) => ({
      ...current,
      artworkStyle: 'logo',
      stitchType: 'auto_fill',
      perceptionCategoryHint: 'logo',
    }));
  };

  const applyManualArtworkClassification = (classification: ManualArtworkClassification) => {
    userSelectedTreatmentForImage.current = imageData ?? null;
    clearActivePreset();
    setAnalysisChoice('override');
    setLastResult(null);
    setSettings(current => ({ ...current, letteringGraphics: classification === 'lettering_graphics' }));
    if (classification === 'lettering_graphics') {
      userEditedRowSpacing.current = false;
      setSettings(current => ({
        ...current,
        artworkStyle: 'logo',
        stitchType: 'auto_fill_outline',
        perceptionCategoryHint: 'logo',
        rowSpacing: 0.2,
        fillStitchLength: 3,
        fillMethod: analysis?.image?.hasTransparentBackground ? 'tatami_underlay' : 'tatami',
        outlineOnly: false,
        automaticSatinConversion: false,
      }));
      return;
    }
    if (classification === 'logo') {
      setSettings((current) => ({
        ...current,
        artworkStyle: 'logo',
        stitchType: 'auto_fill',
        perceptionCategoryHint: 'logo',
        fillMethod: 'tatami_underlay',
      }));
      return;
    }
    if (classification === 'cartoon') {
      setSettings((current) => ({
        ...current,
        artworkStyle: 'cartoon_render',
        stitchType: 'auto_fill',
        perceptionCategoryHint: 'cartoon',
      }));
      return;
    }
    if (classification === 'line_art') {
      setSettings((current) => ({
        ...current,
        artworkStyle: 'line_art',
        stitchType: 'running_stitch',
        perceptionCategoryHint: 'auto',
      }));
      return;
    }
    setSettings((current) => ({
      ...current,
      artworkStyle: 'shaded',
      stitchType: 'outline_light_fill',
      perceptionCategoryHint: 'other',
    }));
  };

  const handleAnalyzeForEmbroidery = async () => {
    if (!imageData || isAnalyzing) return;

    userSelectedTreatmentForImage.current = null;
    setAnalysisError(null);
    setIsAnalyzing(true);
    setAnalysisChoice('none');

    try {
      const resized = await resizeImageForApi(imageData);
      const res = await fetch('/api/embroidery/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageData: resized }),
      });
      const data = await res.json() as {
        success: boolean;
        analysis?: EmbroideryAnalysis;
        error?: string;
      };

      if (!res.ok || !data.success || !data.analysis) {
        throw new Error(data.error || `Analyze failed (${res.status})`);
      }

      setAnalysis(data.analysis);
      setAnalysisError(null);
      if (
        (data.analysis.recommendedPipeline === 'logo-fill'
          || data.analysis.recommendedPipeline === 'lettering-graphics'
          || data.analysis.recommendedPipeline === 'patch-simplified'
          || data.analysis.recommendedPipeline === 'line-running')
        && !userEditedStitchType.current
        && userSelectedTreatmentForImage.current !== imageData
      ) {
        applyPipelineRecommendation(data.analysis.recommendedPipeline, data.analysis.recommendedLetteringGraphics,
          data.analysis.image?.hasTransparentBackground ?? false);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not analyze image for embroidery.';
      setAnalysisError(message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const applyAutomaticArtworkClassification = () => {
    setLastResult(null);
    if (!analysis) {
      setSettings(current => ({ ...current, letteringGraphics: false }));
      void handleAnalyzeForEmbroidery();
      return;
    }
    applyPipelineRecommendation(analysis.recommendedPipeline, analysis.recommendedLetteringGraphics);
  };

  useEffect(() => {
    if (!imageData || !isOpen || analysis || isAnalyzing || autoAnalysisInFlight.current) return;
    if (autoAnalyzedForImage.current === imageData) return;

    let cancelled = false;
    autoAnalysisInFlight.current = true;
    autoAnalyzedForImage.current = imageData;
    setAnalysisError(null);
    setIsAnalyzing(true);
    setAnalysisChoice('none');

    (async () => {
      try {
        const resized = await resizeImageForApi(imageData);
        if (cancelled) return;
        const res = await fetch('/api/embroidery/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageData: resized }),
        });
        const data = await res.json() as {
          success: boolean;
          analysis?: EmbroideryAnalysis;
          error?: string;
        };

        if (!res.ok || !data.success || !data.analysis) {
          throw new Error(data.error || `Analyze failed (${res.status})`);
        }

        if (cancelled) return;
        const resolvedAnalysis = sampleArtworkHint === 'lettering-graphics'
          ? {
              ...data.analysis,
              detectedType: 'logo' as const,
              recommendedPipeline: 'lettering-graphics' as const,
              recommendedLetteringGraphics: true,
              classificationReason: 'built-in-sample-lettering-graphics-hint',
            }
          : sampleArtworkHint === 'logo'
          ? {
              ...data.analysis,
              detectedType: 'logo' as const,
              recommendedPipeline: 'logo-fill' as const,
              classificationReason: 'built-in-sample-logo-hint',
            }
          : data.analysis;
        setAnalysis(resolvedAnalysis);
        setAnalysisError(null);

        if (
          (resolvedAnalysis.recommendedPipeline === 'logo-fill'
            || resolvedAnalysis.recommendedPipeline === 'lettering-graphics'
            || resolvedAnalysis.recommendedPipeline === 'patch-simplified'
            || resolvedAnalysis.recommendedPipeline === 'line-running')
          && !userEditedStitchType.current
          && userSelectedTreatmentForImage.current !== imageData
        ) {
          applyPipelineRecommendation(resolvedAnalysis.recommendedPipeline, resolvedAnalysis.recommendedLetteringGraphics,
            resolvedAnalysis.image?.hasTransparentBackground ?? false);
        }
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : 'Could not analyze image for embroidery.';
          setAnalysisError(message);
        }
      } finally {
        autoAnalysisInFlight.current = false;
        if (!cancelled) setIsAnalyzing(false);
      }
    })();

    return () => {
      cancelled = true;
      if (autoAnalyzedForImage.current === imageData) {
        autoAnalyzedForImage.current = null;
      }
      autoAnalysisInFlight.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageData, isOpen, analysis]);

  const handlePrepareEmbroideryObjects = async () => {
    if (!imageData || !analysis || isPreparingObjects) return;

    const svgForPrepare = colorSvg ?? svgContent;
    if (!svgForPrepare) {
      setPrepareError('No SVG is available to prepare embroidery objects.');
      return;
    }

    setPrepareError(null);
    setLogoPrepDebug(null);
    setIsPreparingObjects(true);

    try {
      const resized = await resizeImageForApi(imageData);
      const res = await fetch('/api/embroidery/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageData: resized,
          svgContent: svgForPrepare,
          hoopWidthMm: settings.hoopWidth,
          hoopHeightMm: settings.hoopHeight,
          includePreviewSvg: false,
        }),
      });

      const data = await res.json() as {
        success: boolean;
        objects?: EmbroideryObject[];
        summary?: EmbroideryObjectSummary;
        logoPrep?: LogoPrepDebug;
        error?: string;
      };

      if (!res.ok || !data.success || !data.objects || !data.summary) {
        throw new Error(data.error || `Prepare failed (${res.status})`);
      }

      setPreparedObjects(data.objects);
      setPreparedSummary(data.summary);
      setLogoPrepDebug(data.logoPrep ?? null);
      setPlannedStitchPlan(null);
      setCoordinatePlan(null);
      setGeneratedCoordinateOptionsFingerprint(null);
      setCoordinateError(null);
      setDebugExportError(null);
      setDebugExportWarnings([]);
      setDebugExportFilename(null);
      setComparisonError(null);
      setComparisonResult(null);
      setLatestComparisonFingerprint(null);
      setPrepareError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not prepare embroidery objects.';
      setPrepareError(message);
      setLogoPrepDebug(null);
    } finally {
      setIsPreparingObjects(false);
    }
  };

  const handleCreateStitchPlan = async () => {
    if (!preparedObjects || preparedObjects.length === 0 || isPlanningStitches) return;

    setPlanError(null);
    setIsPlanningStitches(true);

    try {
      const res = await fetch('/api/embroidery/digitize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objects: preparedObjects,
          options: {
            widthMm: settings.hoopWidth,
            heightMm: settings.hoopHeight,
            trimDistanceMm: 8,
            groupByColor: true,
          },
        }),
      });

      const data = await res.json() as {
        success: boolean;
        plan?: EmbroideryIntentStitchPlan;
        error?: string;
      };

      if (!res.ok || !data.success || !data.plan) {
        throw new Error(data.error || `Digitize failed (${res.status})`);
      }

      setPlannedStitchPlan(data.plan);
      setCoordinatePlan(null);
      setGeneratedCoordinateOptionsFingerprint(null);
      setCoordinateError(null);
      setDebugExportError(null);
      setDebugExportWarnings([]);
      setDebugExportFilename(null);
      setComparisonError(null);
      setComparisonResult(null);
      setLatestComparisonFingerprint(null);
      setPlanError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create stitch plan.';
      setPlanError(message);
    } finally {
      setIsPlanningStitches(false);
    }
  };

  const handleGenerateCoordinates = async () => {
    if (!plannedStitchPlan || isGeneratingCoordinates) return;

    setCoordinateError(null);
    setIsGeneratingCoordinates(true);

    // Logo-flat wordmarks need path-aware even-odd compound fill so letter
    // counters stay open; other families keep the operator's pathAware toggle.
    const detectedFamily = analysis
      ? familyFromAnalysis({
          recommendedPipeline: analysis.recommendedPipeline,
          detectedType: analysis.detectedType,
        })
      : null;
    const isLogoFlatFamily = detectedFamily === 'logo-flat';
    const inkLikeFill = settings.fillMethod === 'tatami_underlay';
    const defaultFillSpacingMm = isLogoFlatFamily
      ? Math.min(0.4, settings.rowSpacing)
      : defaultCoordinateFillSpacingMm(analysis, {
          isDirectSvgUpload,
          artworkStyle: settings.artworkStyle,
          stitchType: settings.stitchType,
      });
    const coordinateInputPlan = inkLikeFill
      ? {
          ...plannedStitchPlan,
          operations: plannedStitchPlan.operations.map((operation) => operation.type === 'fill'
            ? { ...operation, stitchSettings: { ...operation.stitchSettings, angleDeg: parsedModernFillAngle ?? 0 } }
            : operation),
        }
      : plannedStitchPlan;

    try {
      const res = await fetch('/api/embroidery/coordinates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: coordinateInputPlan,
          options: {
            defaultRunningStitchLengthMm: 2.5,
            defaultFillSpacingMm,
            maxFillStitchLengthMm: inkLikeFill ? 4 : 3,
            minFillSpacingMm: inkLikeFill && isLogoFlatFamily ? 0.25 : undefined,
            defaultSatinSpacingMm: 0.35,
            pathAwareFill: modernPathAwareFill,
            defaultFillAngleDeg: parsedModernFillAngle,
            fillMethod: settings.fillMethod ?? 'tatami',
            threadColors: userEditedColors ? settings.threadColors : undefined,
            logoFlatFill: isLogoFlatFamily,
          },
        }),
      });

      const data = await res.json() as {
        success: boolean;
        coordinatePlan?: StitchCoordinatePlan;
        error?: string;
      };

      if (!res.ok || !data.success || !data.coordinatePlan) {
        throw new Error(data.error || `Coordinate generation failed (${res.status})`);
      }

      setCoordinatePlan(data.coordinatePlan);
      setGeneratedCoordinateOptionsFingerprint(coordinateOptionsFingerprint);
      setCoordinateError(null);
      setDebugExportError(null);
      setDebugExportWarnings([]);
      setDebugExportFilename(null);
      setComparisonError(null);
      setComparisonResult(null);
      setLatestComparisonFingerprint(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not generate stitch coordinates.';
      setCoordinateError(message);
    } finally {
      setIsGeneratingCoordinates(false);
    }
  };

  const handleGenerateExperimentalDebugFile = async () => {
    if (!coordinatePlan || isGeneratingDebugFile) return;

    if (!modernExportEnabled) {
      setDebugExportError('Enable the modern export toggle to use the experimental modern pipeline export.');
      return;
    }

    if (!modernExportEligibility.enabled) {
      setDebugExportError(modernExportEligibility.reason ?? 'Modern export is not available for this design.');
      return;
    }

    if (!coordinatePlan.summary || coordinatePlan.summary.stitchCount <= 0) {
      setDebugExportError('Modern export requires generated coordinates with at least one stitch.');
      return;
    }

    setDebugExportError(null);
    setIsGeneratingDebugFile(true);

    try {
      const res = await fetch('/api/embroidery/export-debug', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coordinatePlan,
          format: debugExportFormat,
        }),
      });

      const data = await res.json() as {
        success: boolean;
        fileBase64?: string;
        filename?: string;
        mimeType?: string;
        warnings?: string[];
        error?: string;
      };

      if (!res.ok || !data.success || !data.fileBase64 || !data.filename || !data.mimeType) {
        throw new Error(data.error || `Debug export failed (${res.status})`);
      }

      const bytes = Uint8Array.from(atob(data.fileBase64), (char) => char.charCodeAt(0));
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: data.mimeType });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = data.filename;
      anchor.click();
      URL.revokeObjectURL(url);

      setDebugExportFilename(data.filename);
      setDebugExportWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setDebugExportError(null);

      const warningCount = Array.isArray(data.warnings) ? data.warnings.length : 0;
      if (comparisonResult && latestComparisonFingerprint) {
        setModernExportAuditRecord({
          timestamp: new Date().toISOString(),
          pipeline: 'modern',
          recommendedPipeline: 'logo-fill',
          format: debugExportFormat,
          comparisonFingerprint: latestComparisonFingerprint,
          exportFingerprint: modernExportFingerprint,
          coordinateOptions: {
            pathAwareFill: modernPathAwareFill,
            defaultFillAngleDeg: parsedModernFillAngle,
            fillMethod: settings.fillMethod ?? 'tatami',
          },
          coordinateSummary: {
            stitchCount: coordinatePlan.summary.stitchCount,
            commandCount: coordinatePlan.summary.commandCount,
            trimCount: coordinatePlan.summary.trimCount,
            colorChangeCount: coordinatePlan.summary.colorChangeCount,
          },
          comparison: {
            legacySuccess: comparisonResult.legacy.success,
            modernSuccess: comparisonResult.modern.success,
            stitchCountDelta: comparisonResult.comparison.stitchCountDelta,
            trimCountDelta: comparisonResult.comparison.trimCountDelta,
            fileSizeDeltaBytes: comparisonResult.comparison.fileSizeDeltaBytes,
            modernWarningsOnlyCount: comparisonResult.comparison.modernWarningsOnly.length,
            legacyWarningsOnlyCount: comparisonResult.comparison.legacyWarningsOnly.length,
          },
          export: {
            filename: data.filename,
            fileSizeBytes: bytes.length,
            warningCount,
          },
        });
        setCopyModernExportSummaryStatus(null);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not generate experimental debug file.';
      setDebugExportError(message);
    } finally {
      setIsGeneratingDebugFile(false);
    }
  };

  const handleRunPipelineComparison = async () => {
    if (!coordinatePlan || isComparingPipelines) return;

    if (analysis?.recommendedPipeline !== 'logo-fill') {
      setComparisonError('Comparison for modern export is available only for logo-fill designs.');
      return;
    }

    const svgForComparison = colorSvg ?? svgContent;
    if (!svgForComparison) {
      setComparisonError('No SVG is available for pipeline comparison.');
      return;
    }

    setComparisonError(null);
    setComparisonResult(null);
    setLatestComparisonFingerprint(null);
    setIsComparingPipelines(true);

    try {
      const res = await fetch('/api/embroidery/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          svg: svgForComparison,
          format: debugExportFormat,
          options: {
            widthMm: settings.hoopWidth,
            heightMm: settings.hoopHeight,
            includePreviewSvg: false,
            classificationMode: analysis?.recommendedPipeline === 'logo-fill' ? 'logo-fill' : undefined,
            pathAwareFill: modernPathAwareFill,
            defaultFillAngleDeg: parsedModernFillAngle,
            fillAngleOverrideDeg: parsedModernFillAngle,
            fillMethod: settings.fillMethod ?? 'tatami',
          },
        }),
      });

      const data = await res.json() as {
        success: boolean;
        format?: DebugExportFormat;
        legacy?: ComparisonPipelineResult;
        modern?: ComparisonPipelineResult;
        comparison?: ComparisonResponse['comparison'];
        error?: string;
      };

      if (!res.ok || !data.success || !data.format || !data.legacy || !data.modern || !data.comparison) {
        throw new Error(data.error || `Pipeline comparison failed (${res.status})`);
      }

      setComparisonResult({
        format: data.format,
        legacy: data.legacy,
        modern: data.modern,
        comparison: data.comparison,
      });
      setLatestComparisonFingerprint(modernExportFingerprint);
      setComparisonError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not run pipeline comparison.';
      setComparisonError(message);
      setLatestComparisonFingerprint(null);
    } finally {
      setIsComparingPipelines(false);
    }
  };

  const handleCopyModernExportSummary = async () => {
    if (!modernExportSummaryText) return;

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(modernExportSummaryText);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = modernExportSummaryText;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'absolute';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopyModernExportSummaryStatus('Copied export summary.');
    } catch {
      setCopyModernExportSummaryStatus('Could not copy export summary.');
    }
  };

  const userEditedStitchType = useRef(false);
  const autoDetectedForImage = useRef<string | null>(null);
  const userSelectedTreatmentForImage = useRef<string | null>(null);
  const settingsBeforePreset = useRef<EmbroiderySettings | null>(null);
  const userEditedColorsBeforePreset = useRef(false);
  // Latest-value ref synced from state, so async effects see the user's
  // current edit status without depending on userEditedColors and re-running.
  // The render-time assignment is the React-recommended "latest ref" pattern.
  const userEditedColorsRef = useRef(userEditedColors);
  // eslint-disable-next-line react-hooks/refs
  userEditedColorsRef.current = userEditedColors;
  const autoAnalyzedForImage = useRef<string | null>(null);
  const autoAnalysisInFlight = useRef(false);
  const directSvgDefaultsApplied = useRef<string | null>(null);
  // Serialize threadColors for stable dependency
  const threadColorsKey = settings.threadColors.join(',');
  const isBelowImageTextRegion = (region: EditableTextRegion): boolean => (
    region.placement === 'below'
    || (ocrImageDims ? region.bbox.y >= ocrImageDims.h : false)
    || (ocrImageDims
      ? region.id.startsWith('manual-text-')
        && region.bbox.width >= ocrImageDims.w * 0.8
        && region.bbox.y >= ocrImageDims.h * 0.85
      : false)
  );
  const requestedTextSizeMm = (region: EditableTextRegion, isBelowImage: boolean): number | undefined => {
    if (typeof region.fontSizeMm === 'number' && Number.isFinite(region.fontSizeMm)) {
      return region.fontSizeMm;
    }
    // Embroidery lettering uses a physical height in millimeters whether it
    // overlays detected text or sits below the source artwork. Keeping this
    // value for OCR replacements prevents the stitch font from being scaled
    // only by the raster OCR box height.
    if (getFontOption(region.fontId).embroideryAssetPath && region.sizeMode && region.sizeMode !== 'auto') {
      return getTextSizeOption(region.sizeMode).textOnlyFontSizeMm;
    }
    if (!isBelowImage || !region.sizeMode || region.sizeMode === 'auto') return undefined;
    return getTextSizeOption(region.sizeMode).textOnlyFontSizeMm;
  };
  // Mask key only changes when bbox positions change (not font/text edits) to avoid re-tracing
  const textMaskKey = textReplaceEnabled
    ? textRegions.filter(r => !isBelowImageTextRegion(r)).map(r => `${r.id}:${r.bbox.x}:${r.bbox.y}:${r.bbox.width}:${r.bbox.height}`).join('|')
    : '';

  useEffect(() => {
    if (!isDirectSvgUpload || !svgContent) {
      directSvgDefaultsApplied.current = null;
      return;
    }
    if (directSvgDefaultsApplied.current === svgContent || userEditedStitchType.current) return;

    directSvgDefaultsApplied.current = svgContent;
    const svgPaths = extractPathsWithColors(svgContent);
    const svgThreadColors = [...new Set(svgPaths.map((path) => path.color))]
      .filter((color) => /^#[0-9a-f]{6}$/i.test(color));
    const useAutoFill = shouldAutoFillDirectSvg(svgPaths);
    const useDenseLogoFill = useAutoFill && isNestedDirectSvgLogo(svgPaths);
    setSettings((current) => ({
      ...current,
      stitchType: useAutoFill && current.stitchType === 'outline_light_fill'
        ? 'auto_fill'
        : current.stitchType,
      artworkStyle: useDenseLogoFill && current.artworkStyle === 'auto'
        ? 'logo'
        : current.artworkStyle,
      threadColors: svgThreadColors.length >= 2 ? svgThreadColors : current.threadColors,
    }));
  }, [svgContent, imageData, importedPlan, isDirectSvgUpload, textOnlyDesignActive]);

  const renderTextOverlaySvg = async (baseSvg: string): Promise<string> => {
    const vbMatch = baseSvg.match(/viewBox="([^"]*)"/);
    let scaleX = 1, scaleY = 1, vbW = settings.hoopWidth, vbH = 0;
    if (vbMatch && ocrImageDims) {
      const parts = vbMatch[1].split(/\s+/).map(Number);
      vbW = parts[2];
      vbH = parts[3];
      scaleX = vbW / ocrImageDims.w;
      scaleY = vbH / ocrImageDims.h;
    }
    const fontUnitsPerMm = vbW / Math.max(MIN_HOOP_SIZE_MM, settings.hoopWidth);

    const renderedRegions = await Promise.all(textRegions.map(async r => {
      const isBelowImage = isBelowImageTextRegion(r);
      const requestedFontSizeMm = requestedTextSizeMm(r, isBelowImage);
      const fontOption = getFontOption(r.fontId);
      const authoredCaption = isBelowImage && Boolean(fontOption.embroideryAssetPath);
      const preferredHeightMm = requestedFontSizeMm ?? (authoredCaption ? BELOW_CAPTION_MIN_FONT_SIZE_MM : undefined);
      const effectiveHeightMm = preferredHeightMm !== undefined
        ? Math.max(authoredCaption ? fontOption.minSizeMm : 0, preferredHeightMm)
        : undefined;
      const fontSize = effectiveHeightMm !== undefined ? effectiveHeightMm * fontUnitsPerMm : undefined;
      const bboxHeight = getTextRegionEffectiveHeight(
        { bbox: { ...r.bbox, height: r.bbox.height * scaleY }, fontSizeMm: effectiveHeightMm },
        fontUnitsPerMm,
      );
      const baselineY = fontSize ? r.bbox.y * scaleY + fontSize : r.baseline.y0 * scaleY;
      const projectedBox = {
        x: r.bbox.x * scaleX,
        y: r.bbox.y * scaleY,
        width: r.bbox.width * scaleX,
        height: bboxHeight,
      };
      const glyphBounds = authoredCaption && fontOption.embroideryAssetPath
        ? await measureEmbroideryText(r.text, fontOption.embroideryAssetPath)
        : null;
      const box = glyphBounds && fontSize
        ? fitBelowImageCaptionBox(projectedBox, glyphBounds, fontSize, vbW, fontUnitsPerMm * 3)
        : projectedBox;
      const path = await renderTextToSvgPaths({
        text: r.text,
        fontId: r.fontId ?? 'inkstitch-medium-satin',
        color: r.textColor ?? settings.threadColors[0] ?? '#000000',
        bbox: box,
        baseline: {
          x0: r.baseline.x0 * scaleX,
          y0: baselineY,
          x1: r.baseline.x1 * scaleX,
          y1: baselineY,
        },
        sizeMode: (r.sizeMode ?? 'auto') as TextSizeMode,
        fontSize,
        imageWidth: 0,
        imageHeight: 0,
      });
      return { path, bottom: box.y + box.height };
    }));

    const maxBottom = Math.max(...renderedRegions.map(region => region.bottom));
    const expandHeight = maxBottom > vbH ? Math.round(maxBottom - vbH + vbH * 0.03) : 0;

    return mergeSvgWithTextPaths(baseSvg, renderedRegions.map(region => region.path).join('\n'), expandHeight);
  };

  const renderTextOnlyDesignSvg = async (): Promise<string> => {
    const width = Math.max(MIN_HOOP_SIZE_MM, settings.hoopWidth);
    const height = Math.max(MIN_HOOP_SIZE_MM, settings.hoopHeight);
    const textPathPromises = textRegions.map(r => renderTextToSvgPaths({
      text: r.text,
      fontId: r.fontId ?? 'inkstitch-medium-satin',
      color: r.textColor ?? settings.threadColors[0] ?? '#000000',
      bbox: r.bbox,
      baseline: r.baseline,
      sizeMode: (r.sizeMode ?? 'auto') as TextSizeMode,
      fontSize: r.fontSizeMm,
      imageWidth: width,
      imageHeight: height,
    }));
    const textPaths = await Promise.all(textPathPromises);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}"><g data-text-only-embroidery="true">${textPaths.join('\n')}</g></svg>`;
  };

  const resolveTextAwareExportSvg = async (): Promise<string | null> => {
    if (textOnlyDesignActive) return textOnlySvg ?? renderTextOnlyDesignSvg();
    if (!showTextOverlay) return embroideryInputSvg;
    if (mergedTextOverlayIsCurrent) return mergedSvg.svg;
    if (textOverlayBaseSvg) return renderTextOverlaySvg(textOverlayBaseSvg);
    return embroideryInputSvg;
  };

  const preserveSmallSatinCenterlineBranches = usesTracedSatinLines(settings, analysis, Boolean(imageData))
    && settings.satinSmallDesignDetail !== 'keep'
    && (settings.designWidthMm ?? Math.min(settings.hoopWidth, settings.hoopHeight)) <= 50;

  // Routes line art through centerline tracing for clean shapes, color art through color-trace.
  // (Reset-on-missing-input is handled by the derive-on-change block above.)
  useEffect(() => {
    if (!imageData || !isOpen) return;
    if (settings.artworkStyle === 'auto' && !analysis && !analysisError) return;
    const abortController = new AbortController();
    const signal = abortController.signal;
    const traceRunId = ++colorTraceRunId.current;
    const satinTrace = usesTracedSatinLines(settings, analysis, Boolean(imageData));
    const traceStartedAt = Date.now();
    onTraceProgressChange?.(satinTrace ? { startedAt: traceStartedAt, stage: 'prepare', completed: 0, total: 1, detail: 'Waiting for conversion server', overallCompleted: 0, overallTotal: 11 } : null);
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      if (traceRunId !== colorTraceRunId.current) return;
      timedOut = true;
      abortController.abort();
      setTraceError('Embroidery preview trace timed out. Try again or reduce the image size.');
      setIsColorTracing(false);
    }, EMBROIDERY_PREVIEW_TRACE_TIMEOUT_MS);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsColorTracing(true);
    setTraceError(null);

    (async () => {
      try {
      const useTracedSatin = usesTracedSatinLines(settings, analysis, Boolean(imageData));
      let useCenterline: boolean;
      if (settings.artworkStyle === 'auto') {
        useCenterline = useTracedSatin || shouldUseCenterlineTrace(settings);
        if (!useCenterline && CENTERLINE_IF_MONOCHROME_TYPES.has(settings.stitchType)) {
          useCenterline = await detectMonochromeLineArt(imageData);
        }
      } else {
        useCenterline = useTracedSatin || shouldUseCenterlineTrace(settings);
      }
      if (isAntialiasedMonochromeLineArtAnalysis(analysis) && settings.stitchType === 'outline_light_fill') {
        useCenterline = false;
      }
      if (signal.aborted) return;

      const resizedImage = await resizeImageForApi(
        imageData,
        useCenterline
          ? useTracedSatin
            ? SATIN_TRACED_LINE_TRACE_MAX_DIMENSION
            : analysis?.classificationReason === 'thin-chromatic-line-art'
            ? THIN_CHROMATIC_LINE_TRACE_MAX_DIMENSION
            : EMBROIDERY_CENTERLINE_TRACE_MAX_DIMENSION
          : MAX_API_DIMENSION,
      );
      if (signal.aborted) return;

      if (autoDetectedForImage.current !== imageData) {
        autoDetectedForImage.current = imageData;
        userEditedStitchType.current = false;
      }

      if (!useCenterline) {
        const useLogoPathFallback = canContinueWithLogoPath(analysis)
          || isLogoAutoFillSettings(settings);
        const traceArtworkStyle = useLogoPathFallback
          ? 'logo'
          : settings.artworkStyle === 'auto' && analysis?.recommendedPipeline === 'logo-fill'
          ? 'logo'
          : settings.artworkStyle;
        // Scale OCR coords to the resized image sent to the server
	        const colorResizeScale = ocrImageDims
	          ? Math.min(1, MAX_API_DIMENSION / Math.max(ocrImageDims.w, ocrImageDims.h))
          : 1;
        const colorOnImageRegions = textRegions.filter(r => !isBelowImageTextRegion(r));
        const colorTextMasks = textReplaceEnabled && colorOnImageRegions.length > 0
          ? colorOnImageRegions.map(r => ({
              x: r.bbox.x * colorResizeScale,
              y: r.bbox.y * colorResizeScale,
              width: r.bbox.width * colorResizeScale,
              height: r.bbox.height * colorResizeScale,
              padding: 5,
            }))
          : undefined;

        const body: Record<string, unknown> = {
          imageData: resizedImage,
          hoopWidth: settings.hoopWidth,
          hoopHeight: settings.hoopHeight,
          artworkStyle: traceArtworkStyle,
          perceptionCategoryHint: useLogoPathFallback ? 'logo' : (settings.perceptionCategoryHint ?? 'auto'),
        };
        if (analysis?.classificationReason === 'flat-opaque-illustration' && !useLogoPathFallback) {
          body.traceProfile = 'flat-outlined-illustration';
        }
        if (analysis?.classificationReason === 'opaque-bold-lettering' && settings.letteringGraphics) {
          body.traceProfile = 'opaque-bold-lettering';
        }
        if (userEditedColorsRef.current && hasMultipleThreadColors(settings.threadColors)) {
          body.threadColors = settings.threadColors;
        }
        if (colorTextMasks) {
          body.textMasks = colorTextMasks;
        }
        try {
          const res = await fetch('/api/color-trace', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal,
          });
          if (!res.ok) {
            if (!signal.aborted) setTraceError(res.status === 504
              ? 'The embroidery trace took too long on the server. Try again or reduce the image size.'
              : `Tracing failed (${res.status}).`);
            return;
          }
          const data = await res.json();
          if (signal.aborted) return;
          if (data.success && data.svg) {
            setTracedBaseSvg(data.svg);
            // Record the perception verdict when the route ran the
            // classifier. `perceptionCategory` is undefined when the
            // env flag is off or the caller pinned a style.
            if (data.perceptionCategory && data.perceptionSource !== 'requested') {
              setPerceptionVerdict({
                category: data.perceptionCategory,
                confidence: typeof data.perceptionConfidence === 'number'
                  ? data.perceptionConfidence
                  : null,
              });
            } else {
              setPerceptionVerdict(null);
            }
            if (
              settings.artworkStyle === 'auto'
              && !userEditedStitchType.current
              && (data.recommendedStitchType === 'auto_fill' || data.recommendedStitchType === 'outline_light_fill')
            ) {
              setSettings(current =>
                current.stitchType === data.recommendedStitchType
                  ? current
                  : { ...current, stitchType: data.recommendedStitchType },
              );
            }
            if (data.detectedColors?.length > 0 && !userEditedColorsRef.current) {
              setSettings(current => ({ ...current, threadColors: data.detectedColors }));
            }
            if (!userEditedRowSpacing.current && traceArtworkStyle === 'logo') {
              // Dense, compact satin-like coverage helps preserve small logo
              // features at common embroidery sizes. Respect a tighter value
              // already chosen by the user.
              setSettings(current => ({ ...current, rowSpacing: Math.min(current.rowSpacing, 0.35) }));
            } else if (data.sourceColorRampTrace && settings.letteringGraphics && !userEditedRowSpacing.current) {
              setSettings(current => ({ ...current, rowSpacing: Math.min(current.rowSpacing, 0.2) }));
            }
          } else if (data.error) {
            if (!signal.aborted) setTraceError(data.error);
          }
	        } catch (error) {
	          if (!signal.aborted) {
	            setTraceError('Failed to process image. Check your connection and try again.');
	          } else if (timedOut && error instanceof DOMException && error.name === 'AbortError') {
	            setTraceError('Embroidery preview trace timed out. Try again or reduce the image size.');
	          }
	        }
	      } else {
        try {
          // Scale OCR coords to match the resized image sent to server
	          const resizeScale = ocrImageDims
	            ? Math.min(1, MAX_API_DIMENSION / Math.max(ocrImageDims.w, ocrImageDims.h))
            : 1;
          const onImageRegions = textRegions.filter(r => !isBelowImageTextRegion(r));
          const textMasks = textReplaceEnabled && onImageRegions.length > 0
            ? onImageRegions.map(r => ({
                x: r.bbox.x * resizeScale,
                y: r.bbox.y * resizeScale,
                width: r.bbox.width * resizeScale,
                height: r.bbox.height * resizeScale,
                padding: 5,
              }))
            : undefined;

          const res = await fetch('/api/convert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(satinTrace ? { Accept: 'application/x-ndjson' } : {}) },
            body: JSON.stringify({
              imageData: resizedImage,
              settings: {
                ...(isAntialiasedMonochromeLineArtAnalysis(analysis)
                  || analysis?.classificationReason === 'thin-chromatic-line-art'
                  ? MONOCHROME_LINE_ART_TRACE_SETTINGS
                  : CENTERLINE_TRACE_SETTINGS),
                outputWidth: settings.hoopWidth,
                outputHeight: settings.hoopHeight,
                textMasks,
                lineArtFillOverlays: false,
                preserveCenterlineBranches: preserveSmallSatinCenterlineBranches,
              },
            }),
            signal,
          });
          if (!res.ok) {
            if (!signal.aborted) setTraceError(`Tracing failed (${res.status}).`);
            return;
          }
          const result = satinTrace
            ? await readConversionResponse(res, progress => {
                if (!signal.aborted && traceRunId === colorTraceRunId.current) {
                  onTraceProgressChange?.({ ...progress, startedAt: traceStartedAt });
                }
              })
            : (await res.json()).result;
          if (signal.aborted) return;
          if (result?.svg) {
            setTracedBaseSvg(result.svg);
          }
	        } catch (error) {
	          if (!signal.aborted) {
	            setTraceError('Failed to process image. Check your connection and try again.');
	          } else if (timedOut && error instanceof DOMException && error.name === 'AbortError') {
	            setTraceError('Embroidery preview trace timed out. Try again or reduce the image size.');
	          }
	        }
	      }

	      } finally {
	        window.clearTimeout(timeoutId);
               if (traceRunId === colorTraceRunId.current) {
                 setIsColorTracing(false);
                 onTraceProgressChange?.(null);
               }
	      }
	    })();

	    return () => {
	      window.clearTimeout(timeoutId);
	      abortController.abort();
	      // Ensure processing flag is cleared when the effect is cleaned up
	      // (e.g. React StrictMode double-mount, dep changes, or unmount).
         setIsColorTracing(false);
         onTraceProgressChange?.(null);
	    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageData, threadColorsKey, settings.hoopWidth, settings.hoopHeight, preserveSmallSatinCenterlineBranches, settings.stitchType, settings.artworkStyle, settings.perceptionCategoryHint, settings.letteringGraphics, analysis?.recommendedPipeline, analysis?.detectedType, analysis?.classificationReason, analysisChoice, analysisError, isOpen, textMaskKey]);


  // Read image dimensions up front for overlay coordinate scaling. OCR itself is
  // intentionally lazy so embroidery preview generation does not wait on
  // Tesseract downloads unless the user opens text replacement.
  useEffect(() => {
    if (!imageData || !isOpen) return;
    let cancelled = false;

    const img = new Image();
    img.onload = () => {
      if (!cancelled) setOcrImageDims({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = imageData.startsWith('data:') ? imageData : `data:image/png;base64,${imageData}`;

    return () => { cancelled = true; };
  }, [imageData, isOpen]);

  // Detect wording as soon as an image is available so the editor can show
  // Replace Text only when there are editable regions.
  useEffect(() => {
    if (!imageData) return;
    let cancelled = false;
    setTextDetectionStatus('detecting');

    detectText(imageData)
      .then(result => {
        if (cancelled) return;
        if (result.regions.length > 0) {
          const regions = result.regions.map(r => ({
            ...r,
            origin: 'detected' as const,
            fontId: defaultFontForText(r.text),
            sizeMode: 'auto' as const,
            textColor: settings.threadColors[0] ?? '#000000',
            placement: 'image' as const,
          }));
          setTextRegions(current => [
            ...regions,
            ...current.filter(region => region.origin === 'manual'),
          ]);
          setTextDetectionStatus('idle');
        } else {
          setTextDetectionStatus('no-text');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[text detection] OCR failed:', err);
        setTextDetectionStatus('error');
      });

    return () => { cancelled = true; };
  }, [imageData, textDetectionRequestId]);

  useEffect(() => {
    if (!isOpen) return;
    setAnalysis(null);
    setAnalysisError(null);
    setAnalysisChoice('none');
    setPreparedObjects(null);
    setPreparedSummary(null);
    setLogoPrepDebug(null);
    setPrepareError(null);
    setPlannedStitchPlan(null);
    setPlanError(null);
    setCoordinatePlan(null);
    setGeneratedCoordinateOptionsFingerprint(null);
    setCoordinateError(null);
    setDebugExportError(null);
    setDebugExportWarnings([]);
    setDebugExportFilename(null);
    setComparisonError(null);
    setComparisonResult(null);
    setLatestComparisonFingerprint(null);
    setAutoModernPreview(null);
    setAutoModernPreviewExport(null);
    setAutoModernPreviewFingerprint(null);
    setAutoModernPreviewError(null);
    setIsGeneratingAutoModernPreview(false);
  }, [imageData, isOpen]);

  // Async-render the text overlay into mergedSvg. The displayed colorSvg is
  // derived above and falls back to tracedBaseSvg when no merged version exists
  // for the current trace, so the no-overlay case needs no effect work here.
  useEffect(() => {
    if (!textOverlayBaseSvg) return;
    if (!textReplaceEnabled || textRegions.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const svg = await renderTextOverlaySvg(textOverlayBaseSvg);
        if (cancelled) return;

        setMergedSvg({
          for: textOverlayBaseSvg,
          textKey: textRegionsKey,
          version: TEXT_MERGE_VERSION,
          svg,
        });
      } catch (err) {
        console.warn('[text render] failed, using traced SVG as-is:', err);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textOverlayBaseSvg, textReplaceEnabled, textRegionsKey, ocrImageDims, threadColorsKey, settings.hoopWidth, settings.hoopHeight, TEXT_MERGE_VERSION]);

  useEffect(() => {
    if (!textOnlyDesignActive) return;

    let cancelled = false;
    (async () => {
      try {
        const svg = await renderTextOnlyDesignSvg();
        if (!cancelled) setTextOnlySvg(svg);
      } catch (err) {
        console.warn('[text render] text-only design failed:', err);
        if (!cancelled) setTextOnlySvg(null);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textOnlyDesignActive, textRegionsKey, settings.hoopWidth, settings.hoopHeight, threadColorsKey]);

  if (defaultOpen && !prevDefaultOpen) {
    setIsOpen(true);
    setPrevDefaultOpen(defaultOpen);
  }

  const selectedFormat = EMBROIDERY_FORMAT_OPTIONS.find((option) => option.value === settings.targetFormat)
    ?? EMBROIDERY_FORMAT_OPTIONS[0];
  const selectedStitchType = STITCH_TYPE_OPTIONS.find((option) => option.value === settings.stitchType)
    ?? STITCH_TYPE_OPTIONS[0];
  const useTracedSatin = usesTracedSatinLines(settings, analysis, Boolean(imageData));
  const selectedHoopValue = HOOP_SIZE_PRESETS.some((preset) => (
    preset.width === settings.hoopWidth && preset.height === settings.hoopHeight
  ))
    ? `${settings.hoopWidth}x${settings.hoopHeight}`
    : CUSTOM_HOOP_VALUE;
  const artworkSvgForSizing = sourceImageData ? tracedBaseSvg : svgContent ?? colorSvg;
  const tracedArtworkAspectRatio = useMemo(
    () => artworkSvgForSizing ? embroideryArtworkAspectRatio(artworkSvgForSizing) : null,
    [artworkSvgForSizing],
  );
  const originalArtworkAspectRatio = tracedArtworkAspectRatio
    ? rotationDegrees === 0 ? tracedArtworkAspectRatio : 1 / tracedArtworkAspectRatio
    : sourceImageData
      ? sourceImageDims?.source === sourceImageData
        ? sourceImageDims.w / Math.max(1, sourceImageDims.h)
        : null
      : getSvgAspectRatio(svgContent) ?? getSvgAspectRatio(colorSvg);
  const requestedSizeInHoop = useMemo(() => settings.designWidthMm != null && originalArtworkAspectRatio
    ? designSizeInHoop(settings.designWidthMm, originalArtworkAspectRatio, rotationDegrees)
    : null, [settings.designWidthMm, originalArtworkAspectRatio, rotationDegrees]);
  const requestedDesignWidthMm = requestedSizeInHoop?.width ?? null;
  const requestedDesignHeightMm = requestedSizeInHoop?.height ?? null;
  const orientedArtworkAspectRatio = originalArtworkAspectRatio
    ? rotationDegrees === 0 ? originalArtworkAspectRatio : 1 / originalArtworkAspectRatio
    : null;
  const fittedArtworkWidthMm = orientedArtworkAspectRatio
    ? Math.min(settings.hoopWidth, settings.hoopHeight * orientedArtworkAspectRatio, requestedDesignWidthMm ?? Number.POSITIVE_INFINITY)
    : null;
  const fittedArtworkHeightMm = fittedArtworkWidthMm != null && orientedArtworkAspectRatio
    ? fittedArtworkWidthMm / orientedArtworkAspectRatio
    : null;
  const fittedOriginalWidthMm = rotationDegrees === 0 ? fittedArtworkWidthMm : fittedArtworkHeightMm;
  const largestListedHoop = HOOP_SIZE_PRESETS[HOOP_SIZE_PRESETS.length - 1];
  const largestHoopOriginalWidthMm = originalArtworkAspectRatio
    ? Math.floor(rotationDegrees === 0
      ? Math.min(largestListedHoop.width, largestListedHoop.height * originalArtworkAspectRatio)
      : Math.min(largestListedHoop.height, largestListedHoop.width * originalArtworkAspectRatio))
    : null;
  const belowRecommendedArtworkWidth = analysis && fittedOriginalWidthMm != null
    && fittedOriginalWidthMm < analysis.stitchability.recommendedMinWidthMm * 0.95;
  const satinDesignWidthMm = useTracedSatin && requestedDesignWidthMm == null && originalArtworkAspectRatio
    ? Math.min(settings.hoopWidth, settings.hoopHeight * originalArtworkAspectRatio)
    : requestedDesignWidthMm;
  const detailWarningWidthMm = useTracedSatin ? satinDesignWidthMm : requestedDesignWidthMm;
  const smallSatinQualityWarning = useMemo(() => (
    useTracedSatin && sourceImageData && !isDirectSvgUpload
      ? assessSmallSatinQuality(tracedBaseSvg, detailWarningWidthMm)
      : null
  ), [useTracedSatin, sourceImageData, isDirectSvgUpload, tracedBaseSvg, detailWarningWidthMm]);
  const smallSatinReviewComplete = !smallSatinQualityWarning || Boolean(reviewedSmallSatin
    && reviewedSmallSatin.sourceSvg === tracedBaseSvg
    && reviewedSmallSatin.widthMm === detailWarningWidthMm
    && reviewedSmallSatin.detail === settings.satinSmallDesignDetail
    && reviewedSmallSatin.scope === settings.satinLineScope);
  const minimumDesignHoop = requestedDesignWidthMm != null && requestedDesignHeightMm != null
    ? getMinimumHoopForDesign(requestedDesignWidthMm, requestedDesignHeightMm)
    : null;
  const letteringWhiteBackground = Boolean(settings.letteringGraphics
    && analysis
    && !analysis.image.hasTransparentBackground
    && /^#(?:f[5-9a-f]){3}$/i.test(analysis.color.dominantColors[0] ?? ''));
  const automaticHoopChoice = minimumDesignHoop ?? (requestedSizeInHoop ? HOOP_SIZE_PRESETS[HOOP_SIZE_PRESETS.length - 1] : null);
  const automaticHoopWidth = automaticHoopChoice?.width ?? null;
  const automaticHoopHeight = automaticHoopChoice?.height ?? null;
  useEffect(() => {
    if (!autoSelectHoop || automaticHoopWidth == null || automaticHoopHeight == null) return;
    setSettings(current => current.hoopWidth === automaticHoopWidth && current.hoopHeight === automaticHoopHeight
      ? current
      : { ...current, hoopWidth: automaticHoopWidth, hoopHeight: automaticHoopHeight });
  }, [autoSelectHoop, automaticHoopWidth, automaticHoopHeight]);
  const fitsSelectedHoopAtRequestedSize = requestedDesignWidthMm != null && requestedDesignHeightMm != null && (
    settings.hoopWidth >= requestedDesignWidthMm && settings.hoopHeight >= requestedDesignHeightMm
  );

  const handleTextRegionsChange = (regions: EditableTextRegion[]) => {
    setMergedSvg(null);
    setTextOnlySvg(null);
    setLineArtExportPlan(null);
    setLineArtExportPreview(null);
    setLineArtExportFingerprint(null);
    setTextRegions(regions.map(region => ({ ...region, origin: 'manual' as const })));
  };

  const previewResult = useMemo(() => {
    const svg = embroideryInputSvg;
    if (!svg) return null;
    return prepareEmbroiderySvg(svg, effectiveDirectSvgEmbroiderySettings(settings, isDirectSvgUpload), fileName);
  }, [fileName, settings, embroideryInputSvg, isDirectSvgUpload]);

  const basePlan: StitchPlan | null = useMemo(() => {
    if (importedPlan && !showTextOverlay) return importedPlan;
    // Prefer color-traced SVG for multi-color stitch preview
    const svgForDigitize = embroideryInputSvg;
    if (!svgForDigitize) return null;
    const digitizeSettings = effectiveDirectSvgEmbroiderySettings(settings, isDirectSvgUpload);
    if (settings.letteringGraphics) {
      return digitizeLetteringGraphics(svgForDigitize, digitizeSettings, requestedDesignWidthMm,
        letteringWhiteBackground, analysis?.image?.hasTransparentBackground ?? false);
    }
    if (useTracedSatin) {
      return digitizeSatinTracedLines(svgForDigitize, digitizeSettings, analysis, satinDesignWidthMm);
    }
    const narrowLineArt = analysis?.classificationReason === 'thin-chromatic-line-art'
      && settings.artworkStyle === 'line_art'
      && settings.stitchType === 'running_stitch'
      && !showTextOverlay;
    // The narrow zigzag needs the traced curve, not the ordinary sparse
    // running-stitch sample; otherwise small lettering turns into chords.
    const plan = narrowLineArt
      ? digitizeWithEngine(svgForDigitize, {
          ...digitizeSettings,
          runningStitchLength: Math.min(digitizeSettings.runningStitchLength, 1),
          trimJumpDistanceMm: 7,
        })
      : digitizeWithNormalPesRouting(svgForDigitize, digitizeSettings);
    return narrowLineArt ? connectShortLineArtJumps(addNarrowLineZigzag(insetStitchPlan(plan))) : plan;
  }, [embroideryInputSvg, settings, importedPlan, isDirectSvgUpload, showTextOverlay, analysis, useTracedSatin, satinDesignWidthMm, requestedDesignWidthMm, letteringWhiteBackground]);

  // Apply user-edited thread colors to the plan's blocks.
  // When the user hasn't edited colors, skip remapping — the plan blocks already
  // have correct colors from the color-traced SVG. The old index-based mapping
  // broke when block colors (sorted by luminance) were in a different order than
  // the API-detected threadColors.
  const stitchPlan: StitchPlan | null = useMemo(() => {
    if (!basePlan) return null;
    const sizedPlan = useTracedSatin && satinDesignWidthMm != null
      ? fitPlanToHoopCanvas(basePlan, settings.hoopWidth, settings.hoopHeight, satinDesignWidthMm)
      : basePlan;
    const visiblePlan = imageData && !isDirectSvgUpload && !importedPlan
      ? removeCoveredTinyRuns(sizedPlan, settings.trimJumpDistanceMm)
      : sizedPlan;
    if (!userEditedColors) return visiblePlan;
    return remapStitchPlanThreadColors(visiblePlan, settings.threadColors);
  }, [basePlan, imageData, importedPlan, isDirectSvgUpload, userEditedColors, settings.threadColors, settings.trimJumpDistanceMm, settings.hoopWidth, settings.hoopHeight, satinDesignWidthMm, useTracedSatin]);

  const lineArtExportInputFingerprint = useMemo(() => JSON.stringify({
    imageHead: imageData?.slice(0, 96) ?? null,
    imageLength: imageData?.length ?? 0,
    sourceSvg: colorSvg ?? svgContent ?? null,
    centerlineTrace: isAntialiasedMonochromeLineArtAnalysis(analysis),
    automaticSatinConversion: settings.automaticSatinConversion,
    hoopWidth: settings.hoopWidth,
    hoopHeight: settings.hoopHeight,
    rowSpacing: settings.rowSpacing,
    fillStitchLength: settings.fillStitchLength,
    runningStitchLength: settings.runningStitchLength,
    pullCompensation: settings.pullCompensation,
    threadColors: validThreadColors(settings.threadColors),
    fabricColor: settings.fabricColor,
    textOverlay: showTextOverlay ? textRegionsKey : null,
    textOnly: textOnlyDesignActive,
  }), [analysis, colorSvg, svgContent, imageData, settings.automaticSatinConversion, settings.hoopWidth, settings.hoopHeight, settings.rowSpacing, settings.fillStitchLength, settings.runningStitchLength, settings.pullCompensation, settings.threadColors, settings.fabricColor, showTextOverlay, textRegionsKey, textOnlyDesignActive]);

  useEffect(() => {
    if (useTracedSatin || !isAntialiasedMonochromeLineArtAnalysis(analysis) || !imageData || !colorSvg) {
      if (lineArtExportPlan || lineArtExportPreview || lineArtExportFingerprint) {
        setLineArtExportPlan(null);
        setLineArtExportPreview(null);
        setLineArtExportFingerprint(null);
      }
      return;
    }
    if (lineArtExportFingerprint === lineArtExportInputFingerprint && lineArtExportPlan && lineArtExportPreview) return;

    let cancelled = false;
    (async () => {
      try {
        if (cancelled) return;
        const sourceSvg = await resolveTextAwareExportSvg();
        if (cancelled || !sourceSvg) return;
        const exportPlan = digitizeWithEngine(sourceSvg, {
          ...settings,
          stitchType: 'outline_light_fill',
          runningStitchLength: Math.min(2.5, Math.max(settings.runningStitchLength, LINE_ART_SOURCE_FAITHFUL_RUNNING_STITCH_LENGTH)),
          trimJumpDistanceMm: LINE_ART_SOURCE_FAITHFUL_TRIM_JUMP_DISTANCE_MM,
          outlineOnly: true,
        });
        const machineSafePlan = exportPlan;
        const exportDisplayPlan = userEditedColorsRef.current
          ? remapStitchPlanThreadColors(machineSafePlan, settings.threadColors)
          : machineSafePlan;
        const uniqueColors = new Set(exportDisplayPlan.blocks.map((block) => block.color.toLowerCase()));
        const previewCoordinatePlan = legacyStitchPlanToCoordinatePlan(exportDisplayPlan);
        setLineArtExportPlan(exportDisplayPlan);
        setLineArtExportPreview({
          source: 'source-faithful-line-art',
          svg: renderCoordinatePreviewSvg(previewCoordinatePlan, {
            cropToStitches: false,
            includeJumpCommands: true,
            fabricColor: settings.fabricColor,
          }).replace(/^<\?xml[^>]*\?>\s*/, ''),
          stitchCount: machineSafePlan.stitchCount,
          colorCount: Math.max(1, uniqueColors.size),
        });
        setLineArtExportFingerprint(lineArtExportInputFingerprint);
      } catch {
        if (!cancelled) {
          setLineArtExportPlan(null);
          setLineArtExportPreview(null);
          setLineArtExportFingerprint(null);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [analysis, colorSvg, imageData, lineArtExportFingerprint, lineArtExportInputFingerprint, lineArtExportPlan, lineArtExportPreview, resolveTextAwareExportSvg, settings, useTracedSatin]);

  // Notify parent when stitch plan changes
  useEffect(() => {
    onStitchPlanChange?.(!textArtworkReady ? null : stitchPlan);
  }, [stitchPlan, textOnlyDesignActive, textArtworkReady, onStitchPlanChange]);

  const autoModernPreviewInput = colorSvg ?? (rotationRequested ? null : svgContent);
  const fitRasterArtworkToHoop = Boolean(imageData && !/^data:image\/svg\+xml/i.test(imageData));
  const useModernLogoPathPreview = !settings.letteringGraphics
    && shouldUseModernLogoPathPreview(analysis, settings, showTextOverlay, autoModernPreviewInput);
  const autoModernPreviewFormat = machineExportFormat(settings.targetFormat);
  const imageDataFingerprint = imageData ? `${imageData.length}:${imageData.slice(0, 96)}` : null;
  const autoModernPreviewFingerprintInput = useMemo(() => JSON.stringify({
    svg: autoModernPreviewInput,
    imageDataFingerprint,
    pipeline: analysis?.recommendedPipeline ?? null,
    verdict: logoFlatBetaVerdict,
    useModernLogoPathPreview,
    widthMm: settings.hoopWidth,
    heightMm: settings.hoopHeight,
    fabricColor: settings.fabricColor,
    fitArtworkToHoop: fitRasterArtworkToHoop,
    designWidthMm: requestedDesignWidthMm,
    fillAngleDeg: parsedModernFillAngle ?? 45,
    fillMethod: settings.fillMethod ?? 'tatami',
    stitchType: settings.stitchType,
    rowSpacing: settings.rowSpacing,
    fillStitchLength: settings.fillStitchLength,
    threadColors: userEditedColors ? settings.threadColors : null,
    format: autoModernPreviewFormat,
  }), [
    autoModernPreviewInput,
    imageDataFingerprint,
    analysis?.recommendedPipeline,
    logoFlatBetaVerdict,
    useModernLogoPathPreview,
    settings.hoopWidth,
    settings.hoopHeight,
    settings.fabricColor,
    fitRasterArtworkToHoop,
    requestedDesignWidthMm,
    parsedModernFillAngle,
    settings.fillMethod,
    settings.stitchType,
    settings.rowSpacing,
    settings.fillStitchLength,
    settings.threadColors,
    userEditedColors,
    autoModernPreviewFormat,
  ]);

  useEffect(() => {
    const detectedFamily = useModernLogoPathPreview
      ? 'logo-flat'
      : analysis
      ? familyFromAnalysis({
          recommendedPipeline: analysis.recommendedPipeline,
          detectedType: analysis.detectedType,
        })
      : null;
    const allowAutomaticLogoFlatPreview = logoFlatBetaVerdict === 'beta-ready' || logoFlatBetaVerdict === 'unknown';
    const canBuildPreviewFromImage = useModernLogoPathPreview && Boolean(imageData);

    if (
      !isOpen
      || (!autoModernPreviewInput && !canBuildPreviewFromImage)
      || showTextOverlay
      || detectedFamily !== 'logo-flat'
      || !allowAutomaticLogoFlatPreview
    ) {
      setAutoModernPreview(null);
      setAutoModernPreviewExport(null);
      setAutoModernPreviewFingerprint(null);
      setAutoModernPreviewError(null);
      setIsGeneratingAutoModernPreview(false);
      return;
    }

    if (
      autoModernPreview
      && autoModernPreviewFingerprint === autoModernPreviewFingerprintInput
    ) {
      return;
    }

    let cancelled = false;
    setIsGeneratingAutoModernPreview(true);
    setAutoModernPreviewError(null);

    (async () => {
      try {
        let previewInputSvg = autoModernPreviewInput ?? '';
        if (!previewInputSvg && imageData && useModernLogoPathPreview) {
          const resizedImage = await resizeImageForApi(imageData);
          if (cancelled) return;
          const traceBody: Record<string, unknown> = {
            imageData: resizedImage,
            hoopWidth: settings.hoopWidth,
            hoopHeight: settings.hoopHeight,
            artworkStyle: 'logo',
            perceptionCategoryHint: 'logo',
          };
          if (userEditedColorsRef.current && hasMultipleThreadColors(settings.threadColors)) {
            traceBody.threadColors = settings.threadColors;
          }
          const traceRes = await fetch('/api/color-trace', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(traceBody),
          });
          const traceData = await traceRes.json() as ColorTraceResponse;
          if (!traceRes.ok || !traceData.success || !traceData.svg) {
            throw new Error(traceData.error || `Logo trace failed (${traceRes.status})`);
          }
          previewInputSvg = traceData.svg;
        }

        const res = await fetch('/api/embroidery/compare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            svg: previewInputSvg,
            format: autoModernPreviewFormat,
            options: {
              widthMm: settings.hoopWidth,
              heightMm: settings.hoopHeight,
              includePreviewSvg: true,
              fabricColor: settings.fabricColor,
              classificationMode: 'logo-fill',
              fitArtworkToHoop: fitRasterArtworkToHoop || requestedDesignWidthMm != null,
              designWidthMm: requestedDesignWidthMm ?? undefined,
              pathAwareFill: true,
              defaultFillAngleDeg: parsedModernFillAngle ?? 45,
              fillAngleOverrideDeg: parsedModernFillAngle,
              fillMethod: settings.fillMethod ?? 'tatami',
              stitchType: settings.stitchType,
              rowSpacingMm: settings.rowSpacing,
              fillStitchLengthMm: settings.fillStitchLength,
              threadColors: userEditedColorsRef.current ? settings.threadColors : undefined,
            },
          }),
        });
        const data = await res.json() as {
          success: boolean;
          modern?: ComparisonPipelineResult;
          error?: string;
        };

        if (!res.ok || !data.success || !data.modern?.success || !data.modern.previewSvg) {
          throw new Error(data.error || data.modern?.errors?.[0] || `Preview comparison failed (${res.status})`);
        }

        if (cancelled) return;
        const threadChanges = data.modern.metrics.threadChanges;
        const colorChangeCount = data.modern.metrics.colorChangeCount;
        const previewThreadColors = new Set(
          [...data.modern.previewSvg.matchAll(new RegExp(`${EMBROIDERY_SVG_ATTR.threadColor}="(#[0-9a-f]{6})"`, 'gi'))]
            .map((match) => match[1].toLowerCase()),
        );
        const colorCount = previewThreadColors.size || (typeof threadChanges === 'number'
          ? Math.max(1, threadChanges + 1)
          : typeof colorChangeCount === 'number'
            ? Math.max(1, colorChangeCount + 1)
            : 1);
        setAutoModernPreview({
          svg: data.modern.previewSvg.replace(/^<\?xml[^>]*\?>\s*/, ''),
          stitchCount: data.modern.metrics.stitchCount ?? 0,
          colorCount,
        });
        setAutoModernPreviewExport(
          data.modern.fileBase64 && data.modern.mimeType
            ? {
                fingerprint: autoModernPreviewFingerprintInput,
                format: autoModernPreviewFormat,
                fileBase64: data.modern.fileBase64,
                mimeType: data.modern.mimeType,
                warnings: data.modern.warnings ?? [],
              }
            : null,
        );
        setAutoModernPreviewFingerprint(autoModernPreviewFingerprintInput);
        setAutoModernPreviewError(null);
      } catch (error) {
        if (!cancelled) {
          setAutoModernPreview(null);
          setAutoModernPreviewExport(null);
          setAutoModernPreviewFingerprint(null);
          setAutoModernPreviewError(error instanceof Error ? error.message : 'Could not generate automatic logo-flat preview.');
        }
      } finally {
        if (!cancelled) setIsGeneratingAutoModernPreview(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    analysis,
    analysisChoice,
    autoModernPreview,
    autoModernPreviewFingerprint,
    autoModernPreviewFingerprintInput,
    autoModernPreviewInput,
    autoModernPreviewFormat,
    imageData,
    fitRasterArtworkToHoop,
    isOpen,
    logoFlatBetaVerdict,
    showTextOverlay,
    parsedModernFillAngle,
    settings.fillMethod,
    settings.threadColors,
    useModernLogoPathPreview,
    settings.hoopHeight,
    settings.hoopWidth,
    requestedDesignWidthMm,
    settings.fabricColor,
    settings.fillStitchLength,
    settings.rowSpacing,
    settings.stitchType,
  ]);

  // The modern logo-flat preview output, rendered from the modern coordinate plan.
  // Only used when the canonical beta gate routes the logo-flat preview to modern.
  const coordinateModernLogoFlatPreview = useMemo<EmbroideryModernPreview | null>(() => {
    if (settings.letteringGraphics) return null;
    if (!coordinatePlan) return null;
    if (!coordinatePlan.summary || coordinatePlan.summary.stitchCount <= 0) return null;
    // Strip the XML declaration so the SVG injects cleanly as HTML in the preview panel.
    const svg = renderCoordinatePreviewSvg(coordinatePlan, { fabricColor: settings.fabricColor }).replace(/^<\?xml[^>]*\?>\s*/, '');
    const colorCount = coordinatePlan.threadPalette?.length ?? 1;
    return { svg, stitchCount: coordinatePlan.summary.stitchCount, colorCount };
  }, [coordinatePlan, settings.letteringGraphics, settings.fabricColor]);
  const modernLogoFlatPreview = settings.letteringGraphics
    ? null
    : settings.stitchType === 'auto_fill_outline'
      ? autoModernPreview
      : coordinateModernLogoFlatPreview ?? autoModernPreview;

  const modernPatchPreview = useMemo<EmbroideryModernPreview | null>(() => {
    if (settings.letteringGraphics) return null;
    if (showTextOverlay) return null;
    if (analysis?.recommendedPipeline !== 'patch-simplified') return null;
    if (isFlatPatchAnalysis(analysis)) return null;
    if (canContinueWithLogoPath(analysis)) return null;
    if (!colorSvg) return null;
    const uniqueColors = new Set(stitchPlan?.blocks.map((block) => block.color.toLowerCase()) ?? []);
    return {
      source: 'modern-patch',
      svg: colorSvg.replace(/^<\?xml[^>]*\?>\s*/, ''),
      stitchCount: stitchPlan?.stitchCount ?? 0,
      colorCount: Math.max(1, uniqueColors.size || validThreadColors(settings.threadColors).length),
    };
  }, [analysis, colorSvg, showTextOverlay, stitchPlan, settings.threadColors, settings.letteringGraphics]);

  const sourceFaithfulLineArtPreview = useMemo<EmbroideryModernPreview | null>(() => {
    if (settings.letteringGraphics) return null;
    if (useTracedSatin) return null;
    if (!isAntialiasedMonochromeLineArtAnalysis(analysis)) return null;
    if (!colorSvg) return null;
    return lineArtExportPreview;
  }, [analysis, colorSvg, lineArtExportPreview, useTracedSatin, settings.letteringGraphics]);

  // Canonical routing diagnosis: should the visible preview use the modern logo-flat
  // output or stay on the legacy preview, and — when legacy/blocked/unknown — exactly
  // why and what action unlocks modern. Reuses the canonical beta gate / decision
  // matrix as the single source of truth. The legacy/default export path is never
  // affected by this — only which SVG is pushed to the parent preview.
  const previewDiagnosis = useMemo(() => {
    const detectedFamily = useModernLogoPathPreview
      ? 'logo-flat'
      : analysis
      ? familyFromAnalysis({
          recommendedPipeline: analysis.recommendedPipeline,
          detectedType: analysis.detectedType,
        })
      : null;
    const diagnosis = diagnoseLogoFlatPreview({
      hasAnalysis: analysis !== null || useModernLogoPathPreview,
      // The experimental modern toggle is the operator's opt-in in the main UI.
      optedIn: true,
      // Placeholder family when there is no analysis yet; diagnose returns early in
      // that case so the value is never inspected.
      detectedFamily: detectedFamily ?? 'logo-flat',
      logoFlatVerdict: logoFlatBetaVerdict,
      modernPreviewAvailable: !showTextOverlay && modernLogoFlatPreview !== null,
    });
    return { diagnosis, detectedFamily };
  }, [analysis, analysisChoice, logoFlatBetaVerdict, modernLogoFlatPreview, showTextOverlay, useModernLogoPathPreview]);

  // The full operator-facing diagnostics payload pushed to the preview panel so it can
  // render a visible source indicator and a debug panel (inputs + reason + action).
  const previewDiagnostics = useMemo<PreviewDiagnostics>(() => {
    const { diagnosis, detectedFamily } = previewDiagnosis;
    const letteringTreatment = settings.letteringGraphics === true;
    const isLogoFlat = detectedFamily === 'logo-flat';
    const isPatchPreview = modernPatchPreview !== null;
    const isSourceFaithfulLineArtPreview = sourceFaithfulLineArtPreview !== null;
    const isManualReview = analysis?.recommendedPipeline === 'manual-review'
      && !canContinueWithLogoPath(analysis)
      && analysisChoice !== 'continue'
      && analysisChoice !== 'override';
    const status: PreviewDiagnostics['status'] = letteringTreatment ? 'legacy' : isManualReview ? 'blocked' : isPatchPreview ? 'modern-patch' : isSourceFaithfulLineArtPreview ? 'source-faithful-line-art' : diagnosis.status;
    const reason = letteringTreatment
      ? 'Lettering & graphics uses the lettering-safe stitch plan for preview and machine export.'
      : isPatchPreview
      ? 'Patch illustration uses the cartoon color-trace preview instead of the legacy stitch renderer.'
      : isSourceFaithfulLineArtPreview
        ? 'Line-art architecture preview renders the same trim-safe source-ink stitch plan used for machine export.'
      : isManualReview
        ? manualReviewExportReason ?? 'This source needs cleanup or manual digitizing before automatic embroidery preview or export.'
      : isLogoFlat && isGeneratingAutoModernPreview && diagnosis.status === 'legacy'
      ? 'Generating automatic logo-flat preview from the modern filled pipeline.'
      : isLogoFlat && autoModernPreviewError && diagnosis.status === 'legacy'
        ? `Automatic logo-flat preview failed: ${autoModernPreviewError}`
        : diagnosis.reason;
    const actionNeeded = letteringTreatment
      ? null
      : isManualReview
      ? null
      : isPatchPreview
      ? null
      : isSourceFaithfulLineArtPreview
      ? null
      : isLogoFlat && isGeneratingAutoModernPreview && diagnosis.status === 'legacy'
      ? 'Generating automatic logo-flat preview...'
      : isLogoFlat && autoModernPreviewError && diagnosis.status === 'legacy'
        ? 'Adjust the tracing mode in Advanced tracing options or run the manual Prepare → Create Stitch Plan → Generate Stitch Coordinates flow.'
        : diagnosis.actionNeeded;
    return {
      status,
      reason,
      actionNeeded,
      recommendedPipeline: letteringTreatment ? 'lettering-graphics' : analysis?.recommendedPipeline ?? 'unknown',
      detectedFamily: letteringTreatment ? 'lettering-graphics' : detectedFamily ?? 'unknown',
      betaVerdict: logoFlatBetaVerdict,
      modernOptIn: modernExportEnabled,
      modernPreviewAvailable: sourceFaithfulLineArtPreview !== null || (!showTextOverlay && (modernLogoFlatPreview !== null || modernPatchPreview !== null)),
      isUpdating: isGeneratingAutoModernPreview,
      legacyStitchCount: stitchPlan?.stitchCount ?? null,
      modernStitchCount: sourceFaithfulLineArtPreview?.stitchCount
        ?? (showTextOverlay ? null : modernPatchPreview?.stitchCount ?? modernLogoFlatPreview?.stitchCount ?? null),
    };
  }, [
    previewDiagnosis,
    analysis,
    settings.letteringGraphics,
    analysisChoice,
    logoFlatBetaVerdict,
    modernExportEnabled,
    modernLogoFlatPreview,
    modernPatchPreview,
    sourceFaithfulLineArtPreview,
    stitchPlan,
    isGeneratingAutoModernPreview,
    autoModernPreviewError,
    showTextOverlay,
    manualReviewExportReason,
  ]);

  // Send the routing diagnostics to the parent preview panel.
  useEffect(() => {
    onPreviewDiagnosticsChange?.(previewDiagnostics);
  }, [previewDiagnostics, onPreviewDiagnosticsChange]);

  // Send color SVG to parent preview
  useEffect(() => {
    if (textOnlyDesignActive) {
      setPreviewSource('none');
      onModernPreviewChange?.(null);
      onColorSvgChange?.(embroideryInputSvg ?? null);
      return;
    }
    if (showTextOverlay && !textArtworkReady) {
      setPreviewSource('legacy');
      onModernPreviewChange?.(null);
      onColorSvgChange?.(null);
      return;
    }
    if (importedPlan && !showTextOverlay) {
      setPreviewSource('legacy');
      onModernPreviewChange?.(null);
      onColorSvgChange?.(stitchPlanToSvg(importedPlan));
      return;
    }
    if (useTracedSatin || (settings.automaticSatinConversion && !sourceFaithfulLineArtPreview)) {
      setPreviewSource('legacy');
      onModernPreviewChange?.(null);
      onColorSvgChange?.(stitchPlan ? stitchPlanToSvg(stitchPlan) : embroideryInputSvg ?? null);
      return;
    }
    if (modernPatchPreview) {
      setPreviewSource('modern-patch');
      const displayPreview = userEditedColors
        ? remapModernPreviewThreadColors(modernPatchPreview, settings.threadColors)
        : modernPatchPreview;
      onModernPreviewChange?.(displayPreview);
      onColorSvgChange?.(displayPreview.svg);
      return;
    }
    if (sourceFaithfulLineArtPreview) {
      setPreviewSource('source-faithful-line-art');
      const displayPreview = userEditedColors
        ? remapModernPreviewThreadColors(sourceFaithfulLineArtPreview, settings.threadColors)
        : sourceFaithfulLineArtPreview;
      onModernPreviewChange?.(displayPreview);
      onColorSvgChange?.(displayPreview.svg);
      return;
    }
    if (previewDiagnostics.status === 'blocked' && previewDiagnostics.recommendedPipeline === 'manual-review') {
      setPreviewSource('blocked');
      onModernPreviewChange?.(null);
      onColorSvgChange?.(embroideryInputSvg ?? null);
      return;
    }
    if (!showTextOverlay && previewDiagnosis.diagnosis.status === 'modern-logo-flat' && modernLogoFlatPreview) {
      setPreviewSource('modern-logo-flat');
      // Route the visible preview to the modern logo-flat output (SVG + counts).
      const displayPreview = userEditedColors
        ? remapModernPreviewThreadColors(modernLogoFlatPreview, settings.threadColors)
        : modernLogoFlatPreview;
      onModernPreviewChange?.(displayPreview);
      onColorSvgChange?.(displayPreview.svg);
      return;
    }
    setPreviewSource('legacy');
    // Clear any modern preview so the parent falls back to the legacy stitch-plan preview.
    onModernPreviewChange?.(null);
    if (stitchPlan) {
      onColorSvgChange?.(stitchPlanToSvg(stitchPlan));
    } else {
      onColorSvgChange?.(embroideryInputSvg ?? null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textOnlyDesignActive, showTextOverlay, textArtworkReady, embroideryInputSvg, stitchPlan, importedPlan, settings.automaticSatinConversion, settings.threadColors, userEditedColors, useTracedSatin, previewDiagnosis.diagnosis.status, previewDiagnostics.status, modernLogoFlatPreview, modernPatchPreview, sourceFaithfulLineArtPreview]);

  // Notify parent when fabric color changes
  useEffect(() => {
    onFabricColorChange?.(settings.fabricColor);
  }, [settings.fabricColor, onFabricColorChange]);

  const update = <K extends keyof EmbroiderySettings>(
    key: K,
    value: EmbroiderySettings[K],
  ) => {
    clearActivePreset();
    if (key === 'rowSpacing') userEditedRowSpacing.current = true;
    setSettings((current) => ({ ...current, [key]: value }));
    setLastResult(null);
  };

  const updateHoopSize = (nextSize: Partial<Pick<EmbroiderySettings, 'hoopWidth' | 'hoopHeight'>>) => {
    clearActivePreset();
    setAutoSelectHoop(false);
    setSettings((current) => ({ ...current, ...nextSize }));
    setLastResult(null);
  };

  const updateThreadColor = (index: number, color: string) => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map((threadColor, i) => (i === index ? color : threadColor)),
    }));
    setLastResult(null);
  };

  const addThreadColor = () => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: [...current.threadColors, '#6b7280'],
    }));
    setLastResult(null);
  };

  const removeThreadColor = (index: number) => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.filter((_, i) => i !== index),
    }));
    setLastResult(null);
  };

  const handlePaletteColorSelect = (index: number, hex: string, _thread: ThreadColor) => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map((c, i) => (i === index ? hex : c)),
    }));
    setLastResult(null);
  };

  const setAllThreadColors = (color: string) => {
    setUserEditedColors(true);
    clearActivePreset();
    setTextRegions((current) => current.map((region) => ({ ...region, textColor: color })));
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map(() => color),
    }));
    setLastResult(null);
  };

  const applyPreset = (preset: EmbroideryPreset) => {
    if (activePreset === preset.label) {
      const previousSettings = settingsBeforePreset.current;
      const previousUserEditedColors = userEditedColorsBeforePreset.current;
      settingsBeforePreset.current = null;
      userEditedColorsBeforePreset.current = false;
      setUserEditedColors(previousUserEditedColors);
      setActivePreset(null);
      if (previousSettings) {
        setSettings(previousSettings);
      }
      setLastResult(null);
      return;
    }

    if (!activePreset) {
      settingsBeforePreset.current = settings;
      userEditedColorsBeforePreset.current = userEditedColors;
    }

    const preserveSelectedStitchPlan = userEditedStitchType.current;
    setUserEditedColors(true);
    userEditedStitchType.current = true;
    setActivePreset(preset.label);
    setTextRegions((current) => current.map((region) => {
      const nextFontSizeMm = preset.minCaptionSizeMm
        ? Math.max(preset.minCaptionSizeMm, region.fontSizeMm ?? 0)
        : region.fontSizeMm;
      return {
        ...region,
        textColor: preset.threadColor,
        fontId: preset.textFontId ?? region.fontId,
        fontSizeMm: nextFontSizeMm || region.fontSizeMm,
        sizeMode: nextFontSizeMm ? 'small' : region.sizeMode,
      };
    }));
    setSettings((current) => applyEmbroideryPresetSettings(current, preset, preserveSelectedStitchPlan));
    setLastResult(null);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    clearActivePreset();
    setImportStatus(null);
    const ext = file.name.split('.').pop()?.toLowerCase();

    try {
      const buffer = await file.arrayBuffer();
      const data = new Uint8Array(buffer);
      let imported: StitchPlan | null = null;
      if (ext === 'pes') {
        imported = readPes(data);
      } else if (ext === 'dst') {
        imported = readDst(data);
      }
      if (imported) {
        setImportedPlan(imported);
        setImportedFileName(file.name);
        setAutoModernPreview(null);
        setAutoModernPreviewExport(null);
        setAutoModernPreviewFingerprint(null);
        setAutoModernPreviewError(null);
        setLineArtExportPlan(null);
        setLineArtExportPreview(null);
        setLineArtExportFingerprint(null);
        setComparisonResult(null);
        setLatestComparisonFingerprint(null);
        setImportStatus(`Imported ${file.name}: ${imported.stitchCount.toLocaleString()} stitches, ${imported.blocks.length} color(s)`);
        // Generate SVG from stitch data for the embroidery preview canvas
        onModernPreviewChange?.(null);
        onColorSvgChange?.(stitchPlanToSvg(imported));
      } else {
        setImportStatus('Unsupported file format.');
      }
    } catch {
      setImportStatus('Failed to read file — it may be corrupted or in an unsupported format.');
    }
    // Reset so re-uploading the same file works
    e.target.value = '';
  };

  const downloadInkstitchSvg = () => {
    if (importedPlan && !showTextOverlay) {
      const svg = stitchPlanToSvg(importedPlan);
      const importedBaseName = importedFileName
        ? importedFileName.replace(/\.[^.]+$/, '')
        : fileName;
      const blob = new Blob([svg], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${safeFileName(importedBaseName)}-stitch-preview.svg`;
      anchor.click();
      URL.revokeObjectURL(url);
      return;
    }

    const svg = embroideryInputSvg;
    if (!svg) return;

    const result = prepareEmbroiderySvg(svg, settings, fileName);
    const blob = new Blob([result.svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeFileName(fileName)}-inkstitch.svg`;
    anchor.click();
    URL.revokeObjectURL(url);
    setLastResult(result);
  };

  const downloadMachineFile = async () => {
    if (!smallSatinReviewComplete) return;
    if ((showTextOverlay || textOnlyDesignActive) && !textArtworkReady) return;
    if (!stitchPlan && !imageData) return;
    if (manualReviewExportReason) return;
    if (stitchPlan && stitchPlan.stitchCount <= 0 && !imageData) {
      setDebugExportError('Export blocked because this design produced no stitches. Simplify or flatten the source artwork and try again.');
      return;
    }

    setDebugExportError(null);
    setDebugExportWarnings([]);
    setDebugExportFilename(null);

    const directFormat = machineExportFormat(settings.targetFormat);

    let exportAnalysis = analysis;
    if (!exportAnalysis && imageData) {
      try {
        const resizedImage = await resizeImageForApi(imageData);
        const analyzeRes = await fetch('/api/embroidery/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageData: resizedImage }),
        });
        const analyzeData = await analyzeRes.json() as {
          success: boolean;
          analysis?: EmbroideryAnalysis;
          error?: string;
        };
        if (analyzeRes.ok && analyzeData.success && analyzeData.analysis) {
          exportAnalysis = analyzeData.analysis;
          setAnalysis(analyzeData.analysis);
          setAnalysisError(null);
        }
      } catch {
        // Fall back to the current settings-based export route.
      }
    }
    // Export the same satin decision used to build the visible stitch plan.
    // Analysis can finish during this click, after the preview was digitized.
    const exportUsesTracedSatin = useTracedSatin;

    const exportFamily = exportAnalysis
      ? familyFromAnalysis({
          recommendedPipeline: exportAnalysis.recommendedPipeline,
          detectedType: exportAnalysis.detectedType,
        })
      : null;
    const authoredEmbroideryLettering = hasAuthoredEmbroideryLettering(embroideryInputSvg)
      || (showTextOverlay && textRegions.some(region => Boolean(getFontOption(region.fontId).embroideryAssetPath)));
    const shouldUseModernImageTraceExport = settings.artworkStyle !== 'line_art'
      && Boolean(imageData)
      && (analysisChoice === 'override' || exportAnalysis?.recommendedPipeline !== 'manual-review')
      && !isAntialiasedMonochromeLineArtAnalysis(exportAnalysis)
      && isModernLogoExportEligible(exportAnalysis);
    const shouldUseModernLogoExport = !settings.letteringGraphics && !exportUsesTracedSatin && !settings.automaticSatinConversion && !showTextOverlay && (Boolean(imageData && authoredEmbroideryLettering)
      || (
      modernLogoFlatPreview !== null
      || previewSource === 'modern-logo-flat'
      || isFlatOpaqueIllustrationAnalysis(exportAnalysis)
      || (isModernLogoExportEligible(exportAnalysis) && (
        previewDiagnosis.detectedFamily === 'logo-flat'
        || previewDiagnostics.detectedFamily === 'logo-flat'
        || exportFamily === 'logo-flat'
        || canContinueWithLogoPath(exportAnalysis)
        || isLogoAutoFillSettings(settings)
        || shouldUseModernImageTraceExport
      ))
      ));

    const downloadBytes = (bytes: Uint8Array, mimeType: string, filename: string) => {
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const uniqueMachineFilename = (extension: string): string => {
      const timestamp = new Date().toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, '')
        .replace('T', '-');
      return `${safeFileName(fileName)}-${timestamp}.${extension}`;
    };

    const exportModernLogoFile = async (): Promise<boolean> => {
      if (
        !authoredEmbroideryLettering
        && autoModernPreviewExport
        && autoModernPreviewFingerprint === autoModernPreviewFingerprintInput
        && autoModernPreviewExport.format === directFormat
      ) {
        const bytes = Uint8Array.from(atob(autoModernPreviewExport.fileBase64), (char) => char.charCodeAt(0));
        const exportFilename = uniqueMachineFilename(directFormat);
        downloadBytes(bytes, autoModernPreviewExport.mimeType, exportFilename);
        setDebugExportError(null);
        setDebugExportWarnings(autoModernPreviewExport.warnings);
        setDebugExportFilename(exportFilename);
        return true;
      }

      let exportSvg = await resolveTextAwareExportSvg();
      const useSourceFaithfulIllustrationExport = shouldUseSourceFaithfulIllustrationExport(exportAnalysis, settings);
      // Inspect the rendered SVG itself as the source of truth. The selected
      // font metadata can be temporarily stale while the editor is updating,
      // but authored font paths carry their machine-ready marker directly.
      let authoredLetteringSplit = exportSvg
        ? splitAuthoredEmbroideryLetteringSvg(exportSvg)
        : null;

      // The text editor can briefly hand us an older outline-only render while
      // the selected embroidery font is loading. Rebuild that text from the
      // current font asset before the modern artwork request; otherwise the
      // ordinary outline is classified as a filled logo region and can expand
      // into a very large black stitch block.
      if (authoredLetteringSplit?.hasUnmarkedText && textRegions.length > 0) {
        const refreshedSvg = await renderTextOverlaySvg(authoredLetteringSplit.artworkSvg);
        authoredLetteringSplit = splitAuthoredEmbroideryLetteringSvg(refreshedSvg);
      }
      let modernArtworkSvg = authoredLetteringSplit?.artworkSvg ?? exportSvg;

      if (imageData && (useSourceFaithfulIllustrationExport || !showTextOverlay)) {
        const resizedImage = await resizeImageForApi(imageData);
        const traceBody: Record<string, unknown> = {
          imageData: resizedImage,
          hoopWidth: settings.hoopWidth,
          hoopHeight: settings.hoopHeight,
          artworkStyle: useSourceFaithfulIllustrationExport ? 'cartoon_render' : 'logo',
          perceptionCategoryHint: useSourceFaithfulIllustrationExport ? 'cartoon' : 'logo',
        };
        if (useSourceFaithfulIllustrationExport && exportAnalysis?.classificationReason === 'flat-opaque-illustration') {
          traceBody.traceProfile = 'flat-outlined-illustration';
        }
        if (exportAnalysis?.classificationReason === 'opaque-bold-lettering' && settings.letteringGraphics) {
          traceBody.traceProfile = 'opaque-bold-lettering';
        }
        const traceRes = await fetch('/api/color-trace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(traceBody),
        });
        const traceData = await traceRes.json() as ColorTraceResponse;
        if (!traceRes.ok || !traceData.success || !traceData.svg) {
          throw new Error(traceData.error || `Artwork trace failed (${traceRes.status})`);
        }
        exportSvg = traceData.svg;
        modernArtworkSvg = showTextOverlay
          ? await renderTextOverlaySvg(exportSvg)
          : exportSvg;
        authoredLetteringSplit = splitAuthoredEmbroideryLetteringSvg(modernArtworkSvg);
        modernArtworkSvg = authoredLetteringSplit.artworkSvg;
      }

      if (!modernArtworkSvg) return false;

      const useMeasuredSourceOutlinePlan = directFormat === 'pes'
        && hasMeasuredSourceOutlineWidths(modernArtworkSvg);

      // Cartoon/illustration artwork is already color-traced into embroidery
      // regions. Keep those source colors and outline semantics when writing
      // PES instead of sending them through the logo classifier, which can
      // turn fine dark details into a very large solid block.
      if (useSourceFaithfulIllustrationExport && directFormat === 'pes' || useMeasuredSourceOutlinePlan) {
        const artworkPlan = fitPlanToHoopCanvas(
          digitizeWithEngine(
            modernArtworkSvg,
            {
              ...settings,
              artworkStyle: 'cartoon_render',
              stitchType: 'auto_fill',
            },
            { fitToHoop: false },
          ),
          settings.hoopWidth,
          settings.hoopHeight,
          requestedDesignWidthMm,
        );
        const letteringPlan = authoredLetteringSplit?.letteringSvg
          ? fitPlanToHoopCanvas(
            digitizeWithEngine(authoredLetteringSplit.letteringSvg, settings, { fitToHoop: false }),
            settings.hoopWidth,
            settings.hoopHeight,
          )
          : null;
        const combinedPlan: StitchPlan = letteringPlan
          ? {
              width: Math.max(artworkPlan.width, letteringPlan.width),
              height: Math.max(artworkPlan.height, letteringPlan.height),
              stitchCount: artworkPlan.stitchCount + letteringPlan.stitchCount,
              colorChanges: artworkPlan.colorChanges + letteringPlan.colorChanges + 1,
              blocks: [...artworkPlan.blocks, ...letteringPlan.blocks],
            }
          : artworkPlan;
        const colorCorrectedPlan = userEditedColorsRef.current
          ? remapStitchPlanThreadColors(combinedPlan, settings.threadColors)
          : combinedPlan;
        const bytes = writePesV6(encode(colorCorrectedPlan, {
          maxJumpLength: PES_NATIVE_LIKE_MAX_JUMP_MM,
          lockTrimmedRuns: Boolean(letteringPlan),
          trimJumpDistance: modernArtworkSvg.includes(`${EMBROIDERY_SVG_ATTR.traceProfile}="${EMBROIDERY_TRACE_PROFILE.flatOutlinedIllustration}"`)
            ? OUTLINED_ILLUSTRATION_TRIM_JUMP_DISTANCE_MM
            : CARTOON_RENDER_TRIM_JUMP_DISTANCE_MM,
        }), {
          designName: 'LaserTrace embroidery',
          category: 'Illustration and lettering',
          author: 'LaserTrace',
          hoopWidthMm: settings.hoopWidth,
          hoopHeightMm: settings.hoopHeight,
        });
        const exportFilename = uniqueMachineFilename(directFormat);
        downloadBytes(bytes, 'application/octet-stream', exportFilename);
        setDebugExportError(null);
        setDebugExportWarnings([
          'Exported the illustration from the source-faithful color-trace stitch plan to preserve its original color regions and avoid dense logo-detail fills.',
        ]);
        setDebugExportFilename(exportFilename);
        return true;
      }

      const res = await fetch('/api/embroidery/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          svg: modernArtworkSvg,
          format: directFormat,
          options: {
            widthMm: settings.hoopWidth,
            heightMm: settings.hoopHeight,
            includePreviewSvg: false,
            classificationMode: 'logo-fill',
            fitArtworkToHoop: fitRasterArtworkToHoop || requestedDesignWidthMm != null,
            designWidthMm: requestedDesignWidthMm ?? undefined,
            pathAwareFill: true,
            defaultFillAngleDeg: parsedModernFillAngle ?? 45,
            fillAngleOverrideDeg: parsedModernFillAngle,
            fillMethod: settings.fillMethod ?? 'tatami',
            stitchType: settings.stitchType,
            rowSpacingMm: settings.rowSpacing,
            fillStitchLengthMm: settings.fillStitchLength,
            threadColors: userEditedColorsRef.current ? settings.threadColors : undefined,
          },
        }),
      });
      const data = await res.json() as {
        success: boolean;
        modern?: ComparisonPipelineResult;
        error?: string;
      };

      if (!res.ok || !data.success || !data.modern?.success || !data.modern.fileBase64 || !data.modern.mimeType) {
        throw new Error(data.error || data.modern?.errors?.[0] || `Modern export failed (${res.status})`);
      }

      let bytes: Uint8Array<ArrayBufferLike> = Uint8Array.from(
        atob(data.modern.fileBase64),
        (char) => char.charCodeAt(0),
      );
      if (directFormat === 'pes' && authoredLetteringSplit?.letteringSvg) {
        const artworkPlan = readPes(bytes);
        const letteringPlan = fitPlanToHoopCanvas(
          digitizeWithEngine(authoredLetteringSplit.letteringSvg, settings, { fitToHoop: false }),
          settings.hoopWidth,
          settings.hoopHeight,
        );
        const combinedPlan: StitchPlan = {
          width: Math.max(artworkPlan.width, letteringPlan.width),
          height: Math.max(artworkPlan.height, letteringPlan.height),
          stitchCount: artworkPlan.stitchCount + letteringPlan.stitchCount,
          colorChanges: artworkPlan.colorChanges + letteringPlan.colorChanges + 1,
          blocks: [...artworkPlan.blocks, ...letteringPlan.blocks],
        };
        bytes = writePesV6(encode(combinedPlan, {
          maxJumpLength: PES_NATIVE_LIKE_MAX_JUMP_MM,
          lockTrimmedRuns: true,
        }), {
          designName: 'LaserTrace embroidery',
          category: 'Lettering and artwork',
          author: 'LaserTrace',
          hoopWidthMm: settings.hoopWidth,
          hoopHeightMm: settings.hoopHeight,
        });
      }
      const exportFilename = uniqueMachineFilename(directFormat);
      downloadBytes(bytes, data.modern.mimeType, exportFilename);
      setDebugExportError(null);
      setDebugExportWarnings(data.modern.warnings ?? []);
      setDebugExportFilename(exportFilename);
      return true;
    };

    if (shouldUseModernLogoExport) {
      try {
        if (await exportModernLogoFile()) return;
      } catch (error) {
        setDebugExportError(error instanceof Error ? error.message : 'Could not export the modern embroidery file.');
        return;
      }
    }

    if (!stitchPlan) return;

    const encodeForMachine = (plan: StitchPlan, lockLimitedRetraceRuns = false) => encode(
      plan,
      settings.targetFormat === 'pes'
        ? {
            maxJumpLength: PES_NATIVE_LIKE_MAX_JUMP_MM,
            ...(lockLimitedRetraceRuns || authoredEmbroideryLettering ? { lockTrimmedRuns: true } : {}),
            ...(exportUsesTracedSatin ? { lockTrimmedRunsWhenPossible: true } : {}),
            ...(settings.letteringGraphics ? { lockTrimmedRunsWhenPossible: true, followTrimLockPath: true } : {}),
            ...(exportUsesTracedSatin && satinDesignWidthMm != null && satinDesignWidthMm <= 50
              ? { trimJumpDistance: 0.1 }
              : {}),
            ...(settings.artworkStyle === 'cartoon_render'
              ? { trimJumpDistance: CARTOON_RENDER_TRIM_JUMP_DISTANCE_MM }
              : {}),
          }
        : {},
    );

    const writeMachineFile = (encoded: ReturnType<typeof encode>) => {
      let data: Uint8Array;
      let ext: string;
      let mimeType: string;

      switch (settings.targetFormat) {
        case 'dst':
          data = writeDst(encoded);
          ext = 'dst';
          mimeType = 'application/octet-stream';
          break;
        case 'jef':
          data = writeJef(encoded);
          ext = 'jef';
          mimeType = 'application/octet-stream';
          break;
        case 'vp3':
          data = writeVp3(encoded);
          ext = 'vp3';
          mimeType = 'application/octet-stream';
          break;
        case 'exp':
          data = writeExp(encoded);
          ext = 'exp';
          mimeType = 'application/octet-stream';
          break;
        default: {
          // Keep source-derived RGB values in the PES thread chart. Ink/Stitch
          // uses these entries when it renders or simulates the design, while
          // the embedded PEC data remains available to readers that only use
          // the legacy stitch block.
          data = writePesV6(encoded, {
            designName: 'LaserTrace embroidery',
            category: 'Lettering and artwork',
            author: 'LaserTrace',
            hoopWidthMm: settings.hoopWidth,
            hoopHeightMm: settings.hoopHeight,
          });
          ext = 'pes';
          mimeType = 'application/octet-stream';
          break;
        }
      }

      const exportFilename = uniqueMachineFilename(ext);
      downloadBytes(data, mimeType, exportFilename);
      return exportFilename;
    };

    if (!exportUsesTracedSatin && previewSource === 'source-faithful-line-art' && colorSvg) {
      try {
        if (lineArtExportPlan && lineArtExportFingerprint === lineArtExportInputFingerprint) {
          const exportFilename = writeMachineFile(encodeForMachine(lineArtExportPlan));
          setDebugExportError(null);
          setDebugExportWarnings(['Exported line art from the same centerline stitch plan shown in the preview. Review the design and test-sew before use.']);
          setDebugExportFilename(exportFilename);
          return;
        }

        const sourceSvg = await resolveTextAwareExportSvg();
        if (!sourceSvg) return;
        const exportPlan = digitizeWithEngine(sourceSvg, {
          ...settings,
          stitchType: 'outline_light_fill',
          runningStitchLength: Math.min(2.5, Math.max(settings.runningStitchLength, LINE_ART_SOURCE_FAITHFUL_RUNNING_STITCH_LENGTH)),
          trimJumpDistanceMm: LINE_ART_SOURCE_FAITHFUL_TRIM_JUMP_DISTANCE_MM,
          outlineOnly: true,
        });
        const exportFilename = writeMachineFile(encodeForMachine(exportPlan));
        setDebugExportError(null);
        setDebugExportWarnings(['Exported line art from a centerline stitch plan; preview updates to the same plan when generation completes. Review the design and test-sew before use.']);
        setDebugExportFilename(exportFilename);
        return;
      } catch (error) {
        setDebugExportError(error instanceof Error ? error.message : 'Could not export the source-faithful line-art machine file.');
        return;
      }
    }

    const fallbackExportSvg = await resolveTextAwareExportSvg();
    const useVisibleTextPlan = showTextOverlay
      && textArtworkReady
      && fallbackExportSvg === embroideryInputSvg
      && stitchPlan !== null;
    const fallbackPlan = exportUsesTracedSatin
      ? showTextOverlay && fallbackExportSvg
        ? (() => {
            const plan = digitizeSatinTracedLines(fallbackExportSvg, effectiveDirectSvgEmbroiderySettings(settings, isDirectSvgUpload), exportAnalysis, satinDesignWidthMm);
            return satinDesignWidthMm != null
              ? fitPlanToHoopCanvas(plan, settings.hoopWidth, settings.hoopHeight, satinDesignWidthMm)
              : plan;
          })()
        : stitchPlan
      : useVisibleTextPlan
        ? stitchPlan
        : showTextOverlay && fallbackExportSvg
          ? settings.letteringGraphics
            ? digitizeLetteringGraphics(fallbackExportSvg, settings, requestedDesignWidthMm,
                letteringWhiteBackground, analysis?.image?.hasTransparentBackground ?? false)
            : digitizeWithNormalPesRouting(fallbackExportSvg, effectiveDirectSvgEmbroiderySettings(settings, isDirectSvgUpload))
          : stitchPlan;
    if (!fallbackPlan) return;
    const planForEncoding = showTextOverlay && userEditedColors && !useVisibleTextPlan
      ? remapStitchPlanThreadColors(fallbackPlan, settings.threadColors)
      : fallbackPlan;
    if (planForEncoding.stitchCount <= 0) {
      setDebugExportError('Export blocked because this design produced no stitches. Simplify or flatten the source artwork and try again.');
      return;
    }
    try {
      const narrowLineArt = analysis?.classificationReason === 'thin-chromatic-line-art'
        && settings.artworkStyle === 'line_art'
        && settings.stitchType === 'running_stitch'
        && !showTextOverlay;
      const lockLimitedRetraceRuns = !exportUsesTracedSatin
        && (!importedPlan || showTextOverlay)
        && !narrowLineArt
        && usesLimitedRetracePesRouting(effectiveDirectSvgEmbroiderySettings(settings, isDirectSvgUpload));
      const encoded = encodeForMachine(planForEncoding, lockLimitedRetraceRuns);
      const exportFilename = writeMachineFile(encoded);
      setDebugExportError(null);
      if (lockLimitedRetraceRuns) {
        setDebugExportWarnings(['Reduced retracing and secured trim runs are enabled for PES line art. Review the stitch sequence and test-sew before use.']);
      } else if (settings.letteringGraphics) {
        setDebugExportWarnings(['Review the lettering, travel and trims, then test-sew at the intended size. Very short runs may not have room for locking stitches.']);
      }
      setDebugExportFilename(exportFilename);
    } catch (error) {
      setDebugExportError(error instanceof Error ? error.message : 'Could not export the machine file.');
    }
  };

  const textEditorPanel = (
    <TextEditor
      regions={textRegions}
      enabled={textReplaceEnabled}
      onRegionsChange={handleTextRegionsChange}
      onEnabledChange={setTextReplaceEnabled}
      onTextEdited={() => setTextReplaceEnabled(true)}
      onDetectText={() => {
        setTextDetectionStatus('idle');
        setTextDetectionRequestId(current => current + 1);
      }}
      textDetectionStatus={textDetectionStatus}
      imageDims={textOnlyEditorMode ? { w: settings.hoopWidth, h: settings.hoopHeight } : ocrImageDims}
      imageData={imageData}
      defaultTextColor={settings.threadColors[0] ?? '#000000'}
      hoopWidthMm={settings.hoopWidth}
      hoopHeightMm={settings.hoopHeight}
      textOnlyMode={textOnlyEditorMode}
      panelId={textOnlyEditorMode ? 'text-only-embroidery-editor' : undefined}
      autoAdd={startWithText && textOnlyEditorMode}
    />
  );

  return (
    <div className="border border-border-subtle rounded-xl overflow-hidden">
      <span hidden data-testid="embroidery-preview-source" data-preview-source={previewSource}>
        {previewSource}
      </span>
      <button
        id="embroidery-export-toggle"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3 bg-background flex items-center justify-between hover:bg-accent-soft/30 transition-colors"
      >
        <h3 className="text-xs font-bold text-text-muted uppercase tracking-[0.12em]" style={{ fontFamily: 'var(--font-display)' }}>
          Embroidery Export (Ink/Stitch)
        </h3>
        <svg
          className={`w-4 h-4 text-text-muted transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="p-4 space-y-4 animate-slide-down">
          <div className="rounded-lg border border-accent/40 bg-accent-soft/10 p-3" id="embroidery-image-size">
            <h4 className="text-sm font-semibold text-foreground mb-2">Design size and orientation</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-semibold text-foreground block mb-1" htmlFor="embroidery-design-width">
                  Original design width (mm)
                </label>
                <DesignWidthInput
                  widthMm={settings.designWidthMm ?? fittedOriginalWidthMm}
                  onCommit={(widthMm) => {
                    clearActivePreset();
                    setSettings(current => ({ ...current, designWidthMm: widthMm }));
                    setLastResult(null);
                  }}
                />
              </div>
              {sourceImageData && !/^data:image\/svg\+xml/i.test(sourceImageData) && (
                <div>
                  <label className="text-sm font-semibold text-foreground block mb-1" htmlFor="embroidery-image-rotation">
                    Rotation in hoop
                  </label>
                  <select
                    id="embroidery-image-rotation"
                    value={rotationDegrees}
                    onChange={(event) => {
                      const degrees = Number(event.target.value) as 0 | 90 | -90;
                      clearActivePreset();
                      setRotationFailure(null);
                      setSettings(current => ({ ...current, imageRotationDeg: degrees }));
                      setLastResult(null);
                      setTracedBaseSvg(null);
                      setAutoModernPreview(null);
                      setAutoModernPreviewExport(null);
                      onModernPreviewChange?.(null);
                      onColorSvgChange?.(null);
                    }}
                    className="w-full px-3 py-2 bg-background border border-border-subtle rounded-lg text-sm text-foreground"
                  >
                    <option value={0}>Original orientation</option>
                    <option value={90}>90° clockwise</option>
                    <option value={-90}>90° counterclockwise</option>
                  </select>
                  {isRotatingImage && <p className="text-xs text-text-secondary mt-1" aria-live="polite">Rotating image…</p>}
                  {rotationError && <p className="text-xs text-red-600 mt-1" role="alert">{rotationError}</p>}
                </div>
              )}
            </div>
            <p className="text-xs text-text-muted mt-2">
              The field shows the current auto-fit width until you change it. Press Enter or leave the field to apply a new width. Blank image margins are excluded; rotation swaps its direction in the hoop.
            </p>
            {belowRecommendedArtworkWidth && analysis && fittedArtworkWidthMm != null && fittedArtworkHeightMm != null && (
              <div className="mt-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300" role="status">
                <p className="font-semibold">Small text may stitch poorly at this size.</p>
                <p className="mt-1">
                  The design currently fits at about {Math.round(fittedArtworkWidthMm)} × {Math.round(fittedArtworkHeightMm)} mm.
                  Image analysis recommends at least {analysis.stitchability.recommendedMinWidthMm} mm of original artwork width for its fine details.
                </p>
                {largestHoopOriginalWidthMm != null && largestHoopOriginalWidthMm < analysis.stitchability.recommendedMinWidthMm && (
                  <p className="mt-1">The largest listed hoop can fit about {largestHoopOriginalWidthMm} mm of original artwork width. Fine lettering may still need to be enlarged or simplified.</p>
                )}
                {largestHoopOriginalWidthMm != null && fittedOriginalWidthMm != null
                  && largestHoopOriginalWidthMm > fittedOriginalWidthMm + 5 && (
                  <button
                    type="button"
                    className="mt-2 rounded border border-amber-600 px-2 py-1 font-semibold hover:bg-amber-500/15"
                    onClick={() => {
                      clearActivePreset();
                      setAutoSelectHoop(true);
                      setSettings(current => ({
                        ...current,
                        designWidthMm: largestHoopOriginalWidthMm,
                        hoopWidth: largestListedHoop.width,
                        hoopHeight: largestListedHoop.height,
                      }));
                      setLastResult(null);
                    }}
                  >
                    Try {largestListedHoop.width} × {largestListedHoop.height} mm hoop at {largestHoopOriginalWidthMm} mm design width
                  </button>
                )}
              </div>
            )}
            {detailWarningWidthMm != null && detailWarningWidthMm <= 75 && !smallSatinQualityWarning && (
              <p className="text-xs text-amber-700 dark:text-amber-400 mt-2" data-testid="small-design-detail-warning" aria-live="polite">
                {useTracedSatin && sourceImageData && !isDirectSvgUpload && detailWarningWidthMm <= 50
                  && settings.satinSmallDesignDetail !== 'keep'
                  ? `At ${detailWarningWidthMm.toFixed(0)} mm wide, LaserTrace automatically removes some small traced details. Fine windows, lettering, and narrow gaps will be lost or merged. Larger outlines and structural lines are prioritized; review their connections in the stitch preview before exporting.`
                  : `At ${detailWarningWidthMm.toFixed(0)} mm wide, fine details will be lost or merged as the design gets smaller. Review windows, lettering, and narrow gaps in the stitch preview before exporting.`}
              </p>
            )}
            {smallSatinQualityWarning && (
              <div id="small-satin-quality-warning" className="mt-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300" data-testid="small-satin-quality-warning" role="alert">
                <p className="font-semibold">LaserTrace found many traced lines for a {smallSatinQualityWarning.widthMm.toFixed(0)} mm satin design.</p>
                <p className="mt-1">Fine windows and closely spaced lines may merge or disappear. Try a simpler outline image or increase the design width, then check the stitch preview.</p>
                <label className="mt-2 flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={smallSatinReviewComplete}
                    onChange={(event) => setReviewedSmallSatin(event.target.checked && tracedBaseSvg && detailWarningWidthMm != null
                      ? { sourceSvg: tracedBaseSvg, widthMm: detailWarningWidthMm,
                        detail: settings.satinSmallDesignDetail, scope: settings.satinLineScope }
                      : null)}
                    aria-label="I reviewed the small satin stitch preview"
                  />
                  <span>I reviewed the stitch preview and want to export this result.</span>
                </label>
              </div>
            )}
            {requestedDesignWidthMm != null && requestedDesignHeightMm != null && (
              <div className="mt-2 space-y-1" aria-live="polite">
                <p className="text-xs text-text-secondary">
                  Size in hoop: {requestedDesignWidthMm.toFixed(1)} × {requestedDesignHeightMm.toFixed(1)} mm
                  {rotationDegrees !== 0 ? ` after ${rotationDegrees === 90 ? 'clockwise' : 'counterclockwise'} rotation.` : '.'}
                  {minimumDesignHoop
                    ? ` ${autoSelectHoop ? 'Hoop selected automatically' : 'Smallest fitting preset hoop'}: ${minimumDesignHoop.width} × ${minimumDesignHoop.height} mm.`
                    : ` No listed preset fits; allow at least ${Math.ceil(requestedDesignWidthMm)} × ${Math.ceil(requestedDesignHeightMm)} mm.`}
                </p>
                {!fitsSelectedHoopAtRequestedSize && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    The selected {settings.hoopWidth} × {settings.hoopHeight} mm hoop is too small for that size, so the design will be scaled down to fit.
                  </p>
                )}
              </div>
            )}
          </div>
          {/* Quick Presets */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">Presets</span>
            {EMBROIDERY_PRESETS.map((preset) => {
              const isActive = activePreset === preset.label;
              return (
                <button
                  key={preset.label}
                  onClick={() => applyPreset(preset)}
                  aria-pressed={isActive}
                  className={`px-2.5 py-1 text-[10px] font-semibold rounded-full border transition-all ${
                    isActive
                      ? 'border-accent bg-accent text-white shadow-inner'
                      : 'border-border-subtle hover:border-accent/50 hover:bg-accent-soft/20 text-text-secondary'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {textOnlyEditorMode && textEditorPanel}

          <div className="rounded-lg border border-border-subtle bg-background p-3">
            {analysisError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/30">
                <p className="text-xs text-red-700 dark:text-red-300">{analysisError}</p>
                <button
                  onClick={handleAnalyzeForEmbroidery}
                  disabled={!imageData || isAnalyzing}
                  className="text-xs font-semibold text-red-800 underline underline-offset-2 hover:text-red-950 disabled:opacity-60 dark:text-red-200 dark:hover:text-white"
                >
                  {isAnalyzing ? 'Analyzing...' : 'Retry analysis'}
                </button>
              </div>
            )}

            {imageData && (
              <div className="mt-3 rounded-lg border border-border-subtle bg-surface/60 p-2">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <p className="text-[11px] font-semibold text-foreground">Embroidery treatment</p>
                  <p className="text-[10px] text-text-muted">
                    {isAnalyzing
                      ? 'Detecting automatically...'
                      : analysis?.recommendedPipeline === 'manual-review'
                        ? 'Choose a treatment to continue'
                        : analysis
                          ? `Automatic: ${analysis.recommendedLetteringGraphics ? 'lettering & graphics' : analysis.detectedType} (${Math.round(analysis.confidence * 100)}% confidence)`
                          : 'Automatic detection'}
                  </p>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={applyAutomaticArtworkClassification}
                    aria-pressed={analysisChoice === 'recommended'}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                      analysisChoice === 'recommended'
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : 'border-border-subtle text-text-secondary hover:text-foreground hover:bg-background'
                    }`}
                  >
                    Automatic
                  </button>
                  <button
                    type="button"
                    onClick={() => applyManualArtworkClassification('logo')}
                    aria-pressed={analysisChoice === 'override' && !settings.letteringGraphics && settings.artworkStyle === 'logo' && settings.perceptionCategoryHint === 'logo'}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                      analysisChoice === 'override' && !settings.letteringGraphics && settings.artworkStyle === 'logo' && settings.perceptionCategoryHint === 'logo'
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : 'border-border-subtle text-text-secondary hover:text-foreground hover:bg-background'
                    }`}
                  >
                    Logo / brand
                  </button>
                  <button
                    type="button"
                    onClick={() => applyManualArtworkClassification('lettering_graphics')}
                    aria-pressed={analysisChoice === 'override' && settings.letteringGraphics === true}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                      analysisChoice === 'override' && settings.letteringGraphics
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : 'border-border-subtle text-text-secondary hover:text-foreground hover:bg-background'
                    }`}
                  >
                    Lettering &amp; graphics
                  </button>
                  <button
                    type="button"
                    onClick={() => applyManualArtworkClassification('cartoon')}
                    aria-pressed={analysisChoice === 'override' && settings.artworkStyle === 'cartoon_render' && settings.perceptionCategoryHint === 'cartoon'}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                      analysisChoice === 'override' && settings.artworkStyle === 'cartoon_render' && settings.perceptionCategoryHint === 'cartoon'
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : 'border-border-subtle text-text-secondary hover:text-foreground hover:bg-background'
                    }`}
                  >
                    Cartoon
                  </button>
                  <button
                    type="button"
                    onClick={() => applyManualArtworkClassification('line_art')}
                    aria-pressed={analysisChoice === 'override' && settings.artworkStyle === 'line_art'}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                      analysisChoice === 'override' && settings.artworkStyle === 'line_art'
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : 'border-border-subtle text-text-secondary hover:text-foreground hover:bg-background'
                    }`}
                  >
                    Line art
                  </button>
                  <button
                    type="button"
                    onClick={() => applyManualArtworkClassification('photo')}
                    aria-pressed={analysisChoice === 'override' && settings.artworkStyle === 'shaded' && settings.perceptionCategoryHint === 'other'}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                      analysisChoice === 'override' && settings.artworkStyle === 'shaded' && settings.perceptionCategoryHint === 'other'
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : 'border-border-subtle text-text-secondary hover:text-foreground hover:bg-background'
                    }`}
                  >
                    Photo
                  </button>
                </div>
                <p className="mt-2 text-[10px] text-text-muted">
                  This choice sets the recommended tracing approach and stitch plan. Use advanced tracing options only to override how the image is traced.
                </p>
                {analysisChoice === 'override' && (
                  <p className="mt-2 text-[11px] text-emerald-600 dark:text-emerald-400">Manual classification applied. The next trace/export will use these settings.</p>
                )}
                {letteringWhiteBackground && (
                  <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">White regions are treated as background and left unstitched. Use a transparent source if white areas need thread.</p>
                )}
                {settings.letteringGraphics && (
                  <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">Dense fill can be too heavy for some fabrics and thread. Short jumps between shapes may leave visible connecting threads. Very small details may not have trim locks. Review the stitching and test-sew; adjust row spacing if needed.</p>
                )}
              </div>
            )}

            {analysis && (
              <div className="mt-3 space-y-2 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <p className="text-text-secondary">Detected type: <span className="font-semibold text-foreground">{analysis.recommendedLetteringGraphics ? 'lettering & graphics' : analysis.detectedType}</span></p>
                  <p className="text-text-secondary">Recommended pipeline: <span className="font-semibold text-foreground">{analysis.recommendedLetteringGraphics ? 'Lettering & graphics' : pipelineLabel(analysis.recommendedPipeline)}</span></p>
                  <p className="text-text-secondary">Stitchability score: <span className="font-semibold text-foreground">{analysis.stitchability.score}/100</span></p>
                  <p className="text-text-secondary">Recommended minimum width: <span className="font-semibold text-foreground">{analysis.stitchability.recommendedMinWidthMm} mm</span></p>
                </div>

                {analysis.stitchability.warnings.length > 0 && (
                  <div className="rounded border border-amber-300/60 bg-amber-50 dark:bg-amber-950/40 px-2 py-1.5">
                    <p className="font-medium text-amber-700 dark:text-amber-300">Warnings</p>
                    <ul className="mt-1 space-y-0.5 text-amber-700 dark:text-amber-300">
                      {analysis.stitchability.warnings.map((warning) => (
                        <li key={warning}>&bull; {warning}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => applyPipelineRecommendation(analysis.recommendedPipeline, analysis.recommendedLetteringGraphics)}
                    disabled={analysis.recommendedPipeline === 'manual-review'}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 disabled:cursor-not-allowed dark:border-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300"
                  >
                    Use recommended pipeline
                  </button>
                  <button
                    onClick={handlePrepareEmbroideryObjects}
                    disabled={isPreparingObjects}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded border border-teal-300 bg-teal-50 text-teal-700 hover:bg-teal-100 disabled:opacity-60 disabled:cursor-not-allowed dark:border-teal-700 dark:bg-teal-900/40 dark:text-teal-300"
                  >
                    {isPreparingObjects ? 'Preparing Objects...' : 'Prepare Embroidery Objects'}
                  </button>
                  <button
                    onClick={() => setAnalysisChoice('manual')}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded border border-border-subtle text-text-secondary hover:text-foreground hover:bg-surface"
                  >
                    Choose another pipeline
                  </button>
                  <button
                    onClick={handleContinueWithCurrentFlow}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded border border-border-subtle text-text-secondary hover:text-foreground hover:bg-surface"
                  >
                    Continue with current flow
                  </button>
                </div>

                {analysisChoice === 'recommended' && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">Applied recommended treatment. You can still change the Stitch Plan below or override tracing in Advanced tracing options.</p>
                )}
                {analysisChoice === 'manual' && (
                  <p className="text-[11px] text-text-muted">Choose a treatment above, then adjust the Stitch Plan or tracing options if needed.</p>
                )}
                {analysisChoice === 'continue' && (
                  <p className="text-[11px] text-text-muted">
                    {canContinueWithLogoPath(analysis)
                      ? 'Using the cleaner logo-style path for this detailed transparent illustration. Analysis is shown as guidance only.'
                      : 'Keeping current settings. Analysis is shown as guidance only.'}
                  </p>
                )}
                {analysisChoice === 'override' && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">Using your manual classification instead of the automatic recommendation.</p>
                )}

                {prepareError && (
                  <p className="text-[11px] text-red-600 dark:text-red-400">{prepareError}</p>
                )}

                {preparedSummary && (
                  <div className="rounded border border-teal-300/60 bg-teal-50 dark:bg-teal-950/40 px-2 py-1.5 space-y-1">
                    <p className="font-medium text-teal-700 dark:text-teal-300">Object summary</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 text-[11px] text-teal-700 dark:text-teal-300">
                      <p>Fill: {preparedSummary.fillCount}</p>
                      <p>Satin: {preparedSummary.satinCount}</p>
                      <p>Running: {preparedSummary.runningCount}</p>
                      <p>Ignored: {preparedSummary.ignoredCount}</p>
                      <p>Needs review: {preparedSummary.reviewCount}</p>
                      <p>Total: {preparedSummary.objectCount}</p>
                    </div>
                    {preparedSummary.warnings.length > 0 && (
                      <ul className="space-y-0.5 text-[10px] text-teal-700 dark:text-teal-300">
                        {preparedSummary.warnings.slice(0, 5).map((warning) => (
                          <li key={warning}>&bull; {warning}</li>
                        ))}
                      </ul>
                    )}
                    {preparedObjects && (
                      <p className="text-[10px] text-teal-700 dark:text-teal-300">Prepared {preparedObjects.length} embroidery object(s) from current trace/SVG data.</p>
                    )}

                    {analysis?.recommendedPipeline === 'logo-fill' && logoPrepDebug && (
                      <div className="rounded border border-teal-400/60 bg-white/70 dark:bg-teal-900/20 px-2 py-1.5 space-y-1">
                        <p className="font-medium text-teal-700 dark:text-teal-300">Logo cleanup</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-teal-700 dark:text-teal-300">
                          <p>Promoted fills: {logoPrepDebug.promotedFillCount}</p>
                          <p>Promoted satins: {logoPrepDebug.promotedSatinCount}</p>
                          <p>Recovered fills: {logoPrepDebug.recoveredFillCount}</p>
                          <p>Recovered satins: {logoPrepDebug.recoveredSatinCount}</p>
                          <p>Remaining review: {logoPrepDebug.keptReviewCount}</p>
                          <p>Over-budget review: {logoPrepDebug.overBudgetReviewCount}</p>
                        </div>
                        {logoPrepDebug.keptBackgroundLikeCount > 0 && (
                          <p className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                            Safety note: {logoPrepDebug.keptBackgroundLikeCount} large background-like region(s) were left unsewn for review.
                          </p>
                        )}
                        {logoPrepDebug.remainingReviewObjects.length > 0 && (
                          <ul className="space-y-0.5 text-[10px] text-teal-700 dark:text-teal-300">
                            {logoPrepDebug.remainingReviewObjects.slice(0, 4).map((reviewObject) => (
                              <li key={reviewObject.id}>
                                &bull; {reviewObject.id}: {reviewObject.reason}
                                {typeof reviewObject.areaRatio === 'number' ? ` (${Math.round(reviewObject.areaRatio * 100)}% of design area)` : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <div className="pt-1">
                      <button
                        onClick={handleCreateStitchPlan}
                        disabled={!preparedObjects || preparedObjects.length === 0 || isPlanningStitches}
                        className="px-2.5 py-1 text-[11px] font-semibold rounded border border-cyan-300 bg-cyan-50 text-cyan-700 hover:bg-cyan-100 disabled:opacity-60 disabled:cursor-not-allowed dark:border-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300"
                      >
                        {isPlanningStitches ? 'Creating Stitch Plan...' : 'Create Stitch Plan'}
                      </button>
                    </div>

                    {planError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">{planError}</p>
                    )}

                    {plannedStitchPlan && (
                      <div className="rounded border border-cyan-300/60 bg-cyan-50 dark:bg-cyan-950/40 px-2 py-1.5 space-y-1">
                        <p className="font-medium text-cyan-700 dark:text-cyan-300">Stitch Plan Summary</p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 text-[11px] text-cyan-700 dark:text-cyan-300">
                          <p>Operations: {plannedStitchPlan.summary.operationCount}</p>
                          <p>Fills: {plannedStitchPlan.summary.fillCount}</p>
                          <p>Satins: {plannedStitchPlan.summary.satinCount}</p>
                          <p>Running: {plannedStitchPlan.summary.runningCount}</p>
                          <p>Color changes: {plannedStitchPlan.summary.colorChangeCount}</p>
                          <p>Trims: {plannedStitchPlan.summary.trimCount}</p>
                          <p>Estimated stitches: {plannedStitchPlan.summary.estimatedStitchCount.toLocaleString()}</p>
                        </div>

                        <div className="rounded border border-sky-300/60 bg-sky-50 dark:bg-sky-950/40 px-2 py-1.5 space-y-1">
                          <p className="font-medium text-sky-700 dark:text-sky-300">Coordinate Generation Options</p>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-2 text-[11px] text-sky-800 dark:text-sky-200">
                              <input
                                type="checkbox"
                                checked={modernPathAwareFill}
                                onChange={(event) => setModernPathAwareFill(event.target.checked)}
                                className="w-3.5 h-3.5 rounded border-sky-300 text-sky-600 focus:ring-sky-400/40"
                                aria-label="Modern export path-aware fill"
                              />
                              Path-aware fill
                            </label>
                            <label className="flex items-center gap-1 text-[11px] text-sky-800 dark:text-sky-200">
                              Fill angle
                              <input
                                type="number"
                                step="1"
                                value={modernFillAngleDeg}
                                onChange={(event) => setModernFillAngleDeg(event.target.value)}
                                placeholder="optional"
                                className="w-20 text-[11px] border border-sky-300 rounded px-2 py-1 bg-white text-sky-800 dark:border-sky-700 dark:bg-sky-900/50 dark:text-sky-200"
                                aria-label="Modern export fill angle"
                              />
                            </label>
                          </div>
                          {coordinateOptionsStale && (
                            <p className="text-[10px] text-sky-700 dark:text-sky-300">Coordinate options changed. Regenerate stitch coordinates before exporting with the modern pipeline.</p>
                          )}
                        </div>

                        <div className="pt-1">
                          <button
                            onClick={handleGenerateCoordinates}
                            disabled={!plannedStitchPlan || isGeneratingCoordinates}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded border border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100 disabled:opacity-60 disabled:cursor-not-allowed dark:border-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                          >
                            {isGeneratingCoordinates ? 'Generating Stitch Coordinates...' : 'Generate Stitch Coordinates'}
                          </button>
                        </div>

                        {coordinateError && (
                          <p className="text-[11px] text-red-600 dark:text-red-400">{coordinateError}</p>
                        )}

                        {coordinatePlan && (
                          <div className="rounded border border-sky-300/60 bg-sky-50 dark:bg-sky-950/40 px-2 py-1.5 space-y-1">
                            <p className="font-medium text-sky-700 dark:text-sky-300">Coordinate Summary</p>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                              <p>Commands: {coordinatePlan.summary.commandCount.toLocaleString()}</p>
                              <p>Stitches: {coordinatePlan.summary.stitchCount.toLocaleString()}</p>
                              <p>Jumps: {coordinatePlan.summary.jumpCount.toLocaleString()}</p>
                              <p>Trims: {coordinatePlan.summary.trimCount.toLocaleString()}</p>
                              <p>Color changes: {coordinatePlan.summary.colorChangeCount.toLocaleString()}</p>
                              <p>Stops: {coordinatePlan.summary.stopCount.toLocaleString()}</p>
                            </div>

                            {coordinatePlan.summary.lineArt && (
                              <div className="rounded border border-sky-400/60 bg-white/70 dark:bg-sky-900/20 px-2 py-1.5 space-y-1">
                                <p className="font-medium text-sky-700 dark:text-sky-300">Line-art cleanup</p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                                  <p>Recovered paths: {coordinatePlan.summary.lineArt.recoveredRunningObjectCount.toLocaleString()}</p>
                                  <p>Removed short fragments: {coordinatePlan.summary.lineArt.removedShortFragmentCount.toLocaleString()}</p>
                                  <p>Merged fragments: {coordinatePlan.summary.lineArt.mergedFragmentCount.toLocaleString()}</p>
                                  <p>Running paths after cleanup: {coordinatePlan.summary.lineArt.runningObjectCountAfterCleanup.toLocaleString()}</p>
                                  <p>Nearby transitions kept as jumps: {coordinatePlan.summary.lineArt.jumpWithoutTrimCount.toLocaleString()}</p>
                                  <p>Remaining trims: {coordinatePlan.summary.lineArt.actualTrimCount.toLocaleString()}</p>
                                </div>
                              </div>
                            )}

                            <div className="rounded border border-amber-300/60 bg-amber-50 dark:bg-amber-950/40 px-2 py-1.5 space-y-1">
                              <p className="font-medium text-amber-700 dark:text-amber-300">Modern Pipeline Export</p>
                              <p className="text-[10px] text-amber-700 dark:text-amber-300">
                                Experimental - logo-fill previews download through the modern export pipeline.
                              </p>
                              <label className="flex items-center gap-2 text-[11px] text-amber-800 dark:text-amber-200">
                                <input
                                  type="checkbox"
                                  checked={modernExportEnabled}
                                  onChange={(event) => setModernExportEnabled(event.target.checked)}
                                  className="w-3.5 h-3.5 rounded border-amber-300 text-amber-600 focus:ring-amber-400/40"
                                  aria-label="Enable modern pipeline export"
                                  disabled={analysis?.recommendedPipeline !== 'logo-fill'}
                                />
                                Enable modern pipeline export (experimental)
                              </label>

                              {analysis?.recommendedPipeline === 'logo-fill' ? (
                                <>
                                  <div className="space-y-1">
                                    <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-200">Step 1: Run comparison</p>
                                    <button
                                      onClick={handleRunPipelineComparison}
                                      disabled={!modernExportEnabled || !coordinatePlan || isComparingPipelines}
                                      className="px-2.5 py-1 text-[11px] font-semibold rounded border border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200 disabled:opacity-60 disabled:cursor-not-allowed dark:border-amber-700 dark:bg-amber-900/50 dark:text-amber-200"
                                    >
                                      {isComparingPipelines ? 'Running Comparison...' : 'Run Comparison'}
                                    </button>
                                  </div>

                                  <div className="space-y-1">
                                    <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-200">Step 2: Export with modern pipeline</p>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <select
                                        value={debugExportFormat}
                                        onChange={(event) => setDebugExportFormat(event.target.value as DebugExportFormat)}
                                        className="text-[11px] border border-amber-300 rounded px-2 py-1 bg-white text-amber-800 dark:border-amber-700 dark:bg-amber-900/50 dark:text-amber-200"
                                        aria-label="Experimental debug export format"
                                      >
                                        <option value="dst">DST</option>
                                        <option value="pes">PES</option>
                                        <option value="jef">JEF</option>
                                        <option value="vp3">VP3</option>
                                        <option value="exp">EXP</option>
                                      </select>
                                      <button
                                        onClick={handleGenerateExperimentalDebugFile}
                                        disabled={!modernExportEnabled || !modernExportEligibility.enabled || !coordinatePlan || isGeneratingDebugFile}
                                        className="px-2.5 py-1 text-[11px] font-semibold rounded border border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200 disabled:opacity-60 disabled:cursor-not-allowed dark:border-amber-700 dark:bg-amber-900/50 dark:text-amber-200"
                                      >
                                        {isGeneratingDebugFile ? 'Generating Modern Export...' : 'Export with Modern Pipeline'}
                                      </button>
                                    </div>
                                  </div>

                                  {!modernExportEligibility.enabled && (
                                    <p className="text-[10px] text-amber-700 dark:text-amber-300">{modernExportEligibility.reason}</p>
                                  )}

                                  {comparisonStatusMessage && (
                                    <p className="text-[10px] text-amber-700 dark:text-amber-300">{comparisonStatusMessage}</p>
                                  )}
                                </>
                              ) : (
                                <p className="text-[10px] text-amber-700 dark:text-amber-300">Comparison and modern export are available only for logo-fill designs.</p>
                              )}

                              {debugExportError && (
                                <p className="text-[11px] text-red-600 dark:text-red-400">{debugExportError}</p>
                              )}

                              {debugExportFilename && (
                                <p className="text-[10px] text-amber-700 dark:text-amber-300">Generated {debugExportFilename}</p>
                              )}

                              {debugExportWarnings.length > 0 && (
                                <ul className="space-y-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                                  {debugExportWarnings.slice(0, 5).map((warning) => (
                                    <li key={warning}>&bull; {warning}</li>
                                  ))}
                                </ul>
                              )}

                              {modernExportAuditRecord && modernExportSummaryText && (
                                <div className="rounded border border-emerald-300/60 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-1.5 space-y-1">
                                  <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">Modern export completed</p>
                                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300">File: {modernExportAuditRecord.export.filename}</p>
                                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300">Comparison reviewed: yes</p>
                                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300">Modern warnings: {modernExportAuditRecord.export.warningCount.toLocaleString()}</p>
                                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300">Stitch delta vs legacy: {typeof modernExportAuditRecord.comparison.stitchCountDelta === 'number' ? modernExportAuditRecord.comparison.stitchCountDelta.toLocaleString(undefined, { signDisplay: 'always' }) : 'n/a'}</p>
                                  <button
                                    onClick={handleCopyModernExportSummary}
                                    className="px-2 py-0.5 text-[10px] font-semibold rounded border border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:border-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200"
                                  >
                                    Copy export summary
                                  </button>
                                  {copyModernExportSummaryStatus && (
                                    <p className="text-[10px] text-emerald-700 dark:text-emerald-300">{copyModernExportSummaryStatus}</p>
                                  )}
                                </div>
                              )}
                              {comparisonError && (
                                <p className="text-[11px] text-red-600 dark:text-red-400">{comparisonError}</p>
                              )}

                              {comparisonResult && (
                                <div className="rounded border border-amber-300/60 bg-white/70 dark:bg-amber-900/20 px-2 py-1.5 space-y-1">
                                  <div className="grid grid-cols-[1fr_1fr_1fr] gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                                    <p className="font-semibold">Metric</p>
                                    <p className="font-semibold">Legacy</p>
                                    <p className="font-semibold">Modern</p>
                                    <p>Stitches</p>
                                    <p>{comparisonResult.legacy.metrics.stitchCount?.toLocaleString() ?? 'n/a'}</p>
                                    <p>{comparisonResult.modern.metrics.stitchCount?.toLocaleString() ?? 'n/a'}</p>
                                    <p>Trims</p>
                                    <p>{comparisonResult.legacy.metrics.trimCount?.toLocaleString() ?? 'n/a'}</p>
                                    <p>{comparisonResult.modern.metrics.trimCount?.toLocaleString() ?? 'n/a'}</p>
                                    <p>Warnings</p>
                                    <p>{comparisonResult.legacy.metrics.warningCount.toLocaleString()}</p>
                                    <p>{comparisonResult.modern.metrics.warningCount.toLocaleString()}</p>
                                    <p>File size</p>
                                    <p>{formatBytes(comparisonResult.legacy.metrics.fileSizeBytes)}</p>
                                    <p>{formatBytes(comparisonResult.modern.metrics.fileSizeBytes)}</p>
                                  </div>
                                  {comparisonConclusion && (
                                    <p className="text-[10px] text-amber-700 dark:text-amber-300">{comparisonConclusion}</p>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-4">
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Target Format
                </label>
                <select
                  value={settings.targetFormat}
                  onChange={(e) => update('targetFormat', e.target.value as EmbroideryFormat)}
                  className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                  aria-label="Target embroidery format"
                >
                  {EMBROIDERY_FORMAT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-text-muted mt-0.5">
                  {selectedFormat.machineHint}. Export the final .{settings.targetFormat} from Inkscape with Ink/Stitch.
                </p>
              </div>

              {!textOnlyEditorMode && (
                <div>
                  <label className="text-xs font-medium text-text-secondary block mb-1">
                    Stitch Plan
                  </label>
                  <select
                    value={settings.stitchType}
                    onChange={(e) => {
                      userEditedStitchType.current = true;
                      const stitchType = e.target.value as EmbroiderySettings['stitchType'];
                      if (stitchType === 'auto_fill_outline') {
                        setSettings(current => ({ ...current, stitchType, rowSpacing: 0.2, fillStitchLength: 3 }));
                      } else {
                        update('stitchType', stitchType);
                      }
                    }}
                    className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                    aria-label="Embroidery stitch plan"
                  >
                    {STITCH_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-text-muted mt-0.5">
                    The treatment sets the default; this changes how shapes are sewn. {selectedStitchType.hint}
                  </p>
                  {!useTracedSatin && !settings.outlineOnly && settings.stitchType !== 'running_stitch' && (
                    <div className="mt-3">
                      <label htmlFor="embroidery-fill-method" className="text-xs font-medium text-text-secondary block mb-1">
                        Fill method
                      </label>
                      <select
                        id="embroidery-fill-method"
                        value={settings.fillMethod ?? 'tatami'}
                        onChange={(event) => update('fillMethod', event.target.value as NonNullable<EmbroiderySettings['fillMethod']>)}
                        disabled={(!useModernLogoPathPreview && !settings.letteringGraphics) || Boolean(settings.automaticSatinConversion)}
                        className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                        aria-label="Embroidery fill method"
                      >
                        <option value="tatami">Tatami (top fill only)</option>
                        <option value="tatami_underlay">Tatami + supporting underlay</option>
                      </select>
                      <p className="text-[10px] text-text-muted mt-0.5">
                        {settings.letteringGraphics
                          ? 'Top fill only has no supporting layer. The second option adds contained support where each shape has a safe route; narrow shapes on white paper stay top-fill-only.'
                          : useModernLogoPathPreview && !settings.automaticSatinConversion
                          ? 'Top rows and sparse perpendicular underlay. Preview and machine export use the same choice.'
                          : 'Fill methods are available for filled logos using the modern preview and export.'}
                      </p>
                    </div>
                  )}
                  {useTracedSatin && (
                    <div className="mt-2">
                      <label htmlFor="satin-line-scope" className="text-xs font-medium text-text-secondary block mb-1">
                        Satin line coverage
                      </label>
                      <select
                        id="satin-line-scope"
                        value={settings.satinLineScope ?? 'all'}
                        onChange={(event) => update('satinLineScope', event.target.value as NonNullable<EmbroiderySettings['satinLineScope']>)}
                        className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                      >
                        <option value="all">Every traced image line, including lettering</option>
                        <option value="thin">Only lines detected as thin line art</option>
                      </select>
                      <p className="text-[10px] text-text-muted mt-0.5">
                        Every-line coverage uses the reference satin width where space permits and narrower zigzags in close details. Thin-only coverage leaves other lines as running stitches.
                      </p>
                      <label htmlFor="satin-small-design-detail" className="text-xs font-medium text-text-secondary block mt-3 mb-1">
                        Small-design detail
                      </label>
                      <select
                        id="satin-small-design-detail"
                        value={settings.satinSmallDesignDetail ?? 'simplify'}
                        onChange={(event) => update('satinSmallDesignDetail', event.target.value as NonNullable<EmbroiderySettings['satinSmallDesignDetail']>)}
                        className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                      >
                        <option value="simplify">Automatically simplify at 50 mm or smaller</option>
                        <option value="keep">Keep all traced details</option>
                      </select>
                    </div>
                  )}
                  {!useTracedSatin && (
                    <>
                      <label className="flex items-center gap-2 mt-2 cursor-pointer group">
                        <input
                          type="checkbox"
                          checked={settings.automaticSatinConversion ?? false}
                          onChange={(e) => update('automaticSatinConversion', e.target.checked)}
                          className="w-3.5 h-3.5 rounded border-border-subtle text-accent focus:ring-accent/40 accent-indigo-500"
                          aria-label="Automatically convert eligible satin regions"
                        />
                        <span className="text-xs font-medium text-text-secondary group-hover:text-foreground transition-colors">
                          Automatically convert eligible satin regions
                        </span>
                      </label>
                      <p className="text-[10px] text-text-muted mt-0.5 ml-[22px]">
                        Eligible narrow fills convert individually; other regions keep standard routing.
                      </p>
                      <label className="flex items-center gap-2 mt-2 cursor-pointer group">
                        <input
                          type="checkbox"
                          checked={settings.outlineOnly ?? false}
                          onChange={(e) => update('outlineOnly', e.target.checked)}
                          className="w-3.5 h-3.5 rounded border-border-subtle text-accent focus:ring-accent/40 accent-indigo-500"
                        />
                        <span className="text-xs font-medium text-text-secondary group-hover:text-foreground transition-colors">
                          Highlights only
                        </span>
                      </label>
                      <p className="text-[10px] text-text-muted mt-0.5 ml-[22px]">
                        Stitch outlines and edges only — skip dense fill
                      </p>
                    </>
                  )}
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Lettering stitch style
                </label>
                <select
                  value={settings.letteringStyle ?? 'font_default'}
                  onChange={(e) => update('letteringStyle', e.target.value as EmbroiderySettings['letteringStyle'])}
                  className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                  aria-label="Embroidery lettering stitch style"
                >
                  {LETTERING_STYLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-text-muted mt-0.5">
                  {LETTERING_STYLE_OPTIONS.find((option) => option.value === (settings.letteringStyle ?? 'font_default'))?.hint}
                </p>
              </div>

              <div>
                <details className="mt-3 rounded-lg border border-border-subtle bg-background/50">
                  <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-text-secondary">
                    Advanced: Hoop size — {settings.hoopWidth} × {settings.hoopHeight} mm{autoSelectHoop && automaticHoopChoice ? ' (auto)' : ''}
                  </summary>
                  <div className="px-3 pb-3">
                    <label className="flex items-center gap-2 mb-2 text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        checked={autoSelectHoop}
                        onChange={(event) => setAutoSelectHoop(event.target.checked)}
                        aria-label="Automatically select a hoop that fits the design"
                      />
                      Automatically select the smallest hoop that fits
                    </label>
                    <label className="text-xs font-medium text-text-secondary block mb-1">Hoop Size</label>
                    <select
                      value={selectedHoopValue}
                      onChange={(e) => {
                        if (e.target.value === CUSTOM_HOOP_VALUE) return;
                        const [w, h] = e.target.value.split('x').map(Number);
                        updateHoopSize({ hoopWidth: w, hoopHeight: h });
                      }}
                      className="w-full px-3 py-2 bg-background border border-border-subtle rounded-lg text-sm text-foreground"
                      aria-label="Hoop size"
                    >
                      {HOOP_SIZE_PRESETS.map((preset) => (
                        <option key={`${preset.width}x${preset.height}`} value={`${preset.width}x${preset.height}`}>
                          {preset.label}
                        </option>
                      ))}
                      {selectedHoopValue === CUSTOM_HOOP_VALUE && (
                        <option value={CUSTOM_HOOP_VALUE}>
                          Custom — {settings.hoopWidth} × {settings.hoopHeight} mm
                        </option>
                      )}
                    </select>
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <NumberField
                        label="Width (mm)"
                        value={settings.hoopWidth}
                        min={MIN_HOOP_SIZE_MM}
                        max={MAX_HOOP_SIZE_MM}
                        step={1}
                        onChange={(value) => updateHoopSize({ hoopWidth: value })}
                      />
                      <NumberField
                        label="Height (mm)"
                        value={settings.hoopHeight}
                        min={MIN_HOOP_SIZE_MM}
                        max={MAX_HOOP_SIZE_MM}
                        step={1}
                        onChange={(value) => updateHoopSize({ hoopHeight: value })}
                      />
                    </div>
                  </div>
                </details>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <details className="rounded-lg border border-border-subtle bg-background/50">
                  <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-text-secondary">
                    Advanced tracing options
                  </summary>
                  <div className="space-y-3 px-3 pb-3">
                    <p className="text-[10px] text-text-muted">
                      The treatment above chooses these settings automatically. Change them only to override how the source is traced.
                    </p>
                    <div>
                      <label className="text-xs font-medium text-text-secondary block mb-1">Tracing mode</label>
                      <select
                        value={settings.artworkStyle}
                        onChange={(e) => {
                          const style = e.target.value as EmbroiderySettings['artworkStyle'];
                          setSettings(current => ({ ...current, letteringGraphics: false, perceptionCategoryHint: 'auto' }));
                          if (style === 'line_art' && !userEditedStitchType.current && FILL_ONLY_TYPES.has(settings.stitchType)) {
                            clearActivePreset();
                            setSettings(current => ({ ...current, artworkStyle: style, stitchType: 'outline_light_fill' }));
                            setLastResult(null);
                          } else if (style === 'logo' && !userEditedStitchType.current) {
                            clearActivePreset();
                            setSettings(current => ({ ...current, artworkStyle: style, stitchType: 'auto_fill' }));
                            setLastResult(null);
                          } else if ((style === 'cartoon_render' || style === 'shaded') && !userEditedStitchType.current) {
                            clearActivePreset();
                            setSettings(current => ({ ...current, artworkStyle: style, stitchType: 'outline_light_fill' }));
                            setLastResult(null);
                          } else {
                            update('artworkStyle', style);
                          }
                        }}
                        className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                        aria-label="Tracing mode"
                      >
                        <option value="auto">Auto-detect</option>
                        <option value="line_art">Line art (outlines, text, clean drawings)</option>
                        <option value="logo">{settings.letteringGraphics
                          ? 'Lettering & graphics (crisp color regions)'
                          : 'Logo / flat graphic (crisp regions)'}</option>
                        <option value="cartoon_render">Cartoon render / plush character</option>
                        <option value="shaded">Shaded / photo (detailed texture)</option>
                      </select>
                      <p className="text-[10px] text-text-muted mt-0.5">
                        {settings.artworkStyle === 'auto'
                          ? 'Automatically chooses line, logo, character, or shaded tracing.'
                          : settings.artworkStyle === 'line_art'
                          ? 'Centerline for outline stitches; fill tracing for filled lettering.'
                          : settings.artworkStyle === 'logo'
                          ? 'Keeps hard color edges and removes stray pixels.'
                          : settings.artworkStyle === 'cartoon_render'
                          ? 'Simplifies soft renders into larger stitchable color regions.'
                          : 'Keeps more source texture for detailed images and photos.'}
                      </p>
                    </div>
                    {settings.artworkStyle === 'auto' && (
                      <div>
                        <label className="text-xs font-medium text-text-secondary block mb-1">Image category hint</label>
                        <select
                          value={settings.perceptionCategoryHint ?? 'auto'}
                          onChange={(e) => {
                            const hint = e.target.value as NonNullable<EmbroiderySettings['perceptionCategoryHint']>;
                            clearActivePreset();
                            setSettings(current => ({ ...current, perceptionCategoryHint: hint }));
                            setLastResult(null);
                          }}
                          className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                          aria-label="Image category hint"
                          data-testid="perception-category-hint"
                        >
                          <option value="auto">Auto-detect</option>
                          <option value="architecture">Architecture</option>
                          <option value="logo">Logo / brand mark</option>
                          <option value="cartoon">Cartoon / character</option>
                          <option value="botanical">Botanical</option>
                          <option value="figure">Figure / person</option>
                          <option value="other">Other / unsure</option>
                        </select>
                        <p className="text-[10px] text-text-muted mt-0.5">
                          This hint only affects automatic tracing and is hidden when a tracing mode is selected.
                        </p>
                      </div>
                    )}
                  </div>
                </details>
              </div>

              <div>
                <span className="text-xs font-medium text-text-secondary block mb-2">Thread Colors</span>
                <div className="grid grid-cols-4 gap-2">
                  {settings.threadColors.map((color, index) => (
                    <div key={index} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-text-muted truncate" title={hexToThreadName(color)}>{hexToThreadName(color)}</span>
                        {settings.threadColors.length > 1 && (
                          <button
                            onClick={() => removeThreadColor(index)}
                            className="text-[10px] text-red-400 hover:text-red-600 transition-colors"
                            aria-label={`Remove thread color ${index + 1}`}
                          >
                            &times;
                          </button>
                        )}
                      </div>
                      <input
                        type="color"
                        value={color}
                        onChange={(e) => updateThreadColor(index, e.target.value)}
                        className="h-9 w-full rounded-lg border border-border-subtle bg-surface p-1"
                        aria-label={`Thread color ${index + 1}`}
                      />
                    </div>
                  ))}
                </div>
                {settings.threadColors.length < 12 && (
                  <button
                    onClick={addThreadColor}
                    className="mt-2 text-xs text-accent hover:text-accent-hover transition-colors"
                    aria-label="Add thread color"
                  >
                    + Add color
                  </button>
                )}
                <button
                  onClick={() => setShowPaletteSelector(true)}
                  className="mt-2 ml-3 text-xs text-accent hover:text-accent-hover transition-colors"
                  aria-label="Open thread palette"
                >
                  🎨 Thread Palette
                </button>

                <div className="mt-3 flex items-center gap-2">
                  <span className="text-[10px] text-text-muted whitespace-nowrap">Set all to</span>
                  <input
                    type="color"
                    value={settings.threadColors[0] ?? '#ffffff'}
                    onChange={(e) => setAllThreadColors(e.target.value)}
                    className="h-6 w-8 rounded border border-border-subtle bg-surface p-0.5 cursor-pointer"
                    aria-label="Set all thread colors"
                  />
                  {[
                    { color: '#ffffff', label: 'White' },
                    { color: '#f5f0e6', label: 'Ivory' },
                    { color: '#111827', label: 'Black' },
                    { color: '#c9b77d', label: 'Gold' },
                  ].map(({ color, label }) => (
                    <button
                      key={color}
                      onClick={() => setAllThreadColors(color)}
                      className="w-5 h-5 rounded-full border-2 border-border-subtle hover:border-accent/50 transition-all"
                      style={{ backgroundColor: color }}
                      title={`All ${label}`}
                      aria-label={`Set all threads to ${label}`}
                    />
                  ))}
                </div>
              </div>

              {/* Fabric Color — preview background */}
              <div>
                <span className="text-xs font-medium text-text-secondary block mb-1">Fabric Color</span>
                <p className="text-[10px] text-text-muted mb-2">Set to match your fabric so the preview is accurate (e.g. dark for white-on-white embroidery)</p>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={settings.fabricColor}
                    onChange={(e) => update('fabricColor', e.target.value)}
                    className="h-8 w-12 rounded-lg border border-border-subtle bg-surface p-0.5"
                    aria-label="Fabric color"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { color: '#ede8df', label: 'Natural' },
                      { color: '#ffffff', label: 'White' },
                      { color: '#1e293b', label: 'Navy' },
                      { color: '#111827', label: 'Black' },
                      { color: '#991b1b', label: 'Burgundy' },
                      { color: '#f5f5dc', label: 'Cream' },
                      { color: '#d4c5a9', label: 'Khaki' },
                      { color: '#6b7280', label: 'Gray' },
                    ].map(({ color, label }) => (
                      <button
                        key={color}
                        onClick={() => update('fabricColor', color)}
                        className={`w-6 h-6 rounded-full border-2 transition-all ${settings.fabricColor === color ? 'border-accent scale-110' : 'border-border-subtle hover:border-accent/50'}`}
                        style={{ backgroundColor: color }}
                        title={label}
                        aria-label={`${label} fabric`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {useTracedSatin ? null : settings.stitchType === 'running_stitch' ? (
                <NumberField
                  label="Running Stitch Length (mm)"
                  value={settings.runningStitchLength}
                  min={0.5}
                  max={8}
                  step={0.1}
                  onChange={(value) => update('runningStitchLength', value)}
                />
              ) : settings.stitchType === 'manual_stitch' ? (
                <p className="text-xs text-text-muted">Each source path vertex becomes a stitch point. The path is simplified to avoid unsafe short stitches.</p>
              ) : settings.stitchType === 'zigzag' || settings.stitchType === 'ripple_stitch' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <NumberField
                    label="Stitch Length (mm)"
                    value={settings.runningStitchLength}
                    min={0.5}
                    max={8}
                    step={0.1}
                    onChange={(value) => update('runningStitchLength', value)}
                  />
                  <NumberField
                    label={settings.stitchType === 'zigzag' ? 'Zigzag Width (mm)' : 'Ripple Width (mm)'}
                    value={settings.rowSpacing}
                    min={0.2}
                    max={1.6}
                    step={0.05}
                    onChange={(value) => update('rowSpacing', value)}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <NumberField
                    label="Max Stitch (mm)"
                    value={settings.fillStitchLength}
                    min={0.5}
                    max={8}
                    step={0.1}
                    onChange={(value) => update('fillStitchLength', value)}
                  />
                  <NumberField
                    label="Row Spacing (mm)"
                    value={settings.rowSpacing}
                    min={0.1}
                    max={3}
                    step={0.05}
                    onChange={(value) => update('rowSpacing', value)}
                  />
                  <NumberField
                    label="Pull Comp. (mm)"
                    value={settings.pullCompensation}
                    min={0}
                    max={2}
                    step={0.05}
                    onChange={(value) => update('pullCompensation', value)}
                  />
                </div>
              )}
            </div>
          </div>

          {!textOnlyEditorMode && textEditorPanel}

          <div className="rounded-lg border border-border-subtle bg-background p-3 text-xs text-text-secondary">
            <div className="flex items-center gap-3 mb-2">
              <button
                onClick={() => setExportMode('direct')}
                className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${effectiveExportMode === 'direct' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300' : 'text-text-muted hover:text-foreground'}`}
              >
                Direct Export
              </button>
              <button
                onClick={() => setExportMode('handoff')}
                className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${effectiveExportMode === 'handoff' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300' : 'text-text-muted hover:text-foreground'}`}
              >
                Ink/Stitch Handoff
              </button>
            </div>
            {effectiveExportMode === 'direct' ? (
              <p className="text-text-muted">
                Download a .{settings.targetFormat} machine file directly. Review the stitch sequence and test-sew under supervision before use.
                {!['pes', 'dst', 'jef', 'vp3', 'exp'].includes(settings.targetFormat) && (
                  <span className="block mt-1 text-amber-600 dark:text-amber-400">
                    Direct export supports PES, DST, JEF, VP3, and EXP. For .{settings.targetFormat}, use Ink/Stitch Handoff mode.
                  </span>
                )}
              </p>
            ) : (
              <>
                <p className="font-semibold text-foreground">Ink/Stitch handoff</p>
                <ol className="mt-2 list-decimal list-inside space-y-1">
                  <li>Download the Ink/Stitch SVG from this panel.</li>
                  <li>Open it in Inkscape with Ink/Stitch installed.</li>
                  <li>Run Extensions &gt; Ink/Stitch &gt; Params, preview, then save a copy as .{settings.targetFormat}.</li>
                </ol>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-text-muted">
                  <a
                    href="https://github.com/inkstitch/inkstitch/releases/tag/v3.2.2"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-accent transition-colors"
                  >
                    Ink/Stitch v3.2.2
                  </a>
                  <a
                    href="https://inkstitch.org/docs/file-formats/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-accent transition-colors"
                  >
                    Supported formats
                  </a>
                </div>
              </>
            )}
          </div>

          {traceError && (
            <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-800/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              {traceError}
            </div>
          )}

          {perceptionVerdict && (
            <div
              data-testid="perception-badge"
              className="inline-flex items-center gap-1.5 self-start rounded-full border border-border-subtle bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-text-muted"
              title="Detected by the perception classifier"
            >
              <span className="text-text-muted/70">Detected:</span>
              <span className="text-text capitalize">{perceptionVerdict.category}</span>
              {perceptionVerdict.confidence !== null && (
                <span className="text-text-muted/70 font-mono">
                  {Math.round(perceptionVerdict.confidence * 100)}%
                </span>
              )}
            </div>
          )}

          {effectiveExportMode === 'direct' && (
            isColorTracing ? (
              <div className="flex items-center justify-center h-[60px] rounded-lg border border-border-subtle bg-white">
                <p className="text-sm text-text-muted animate-pulse">Tracing colors…</p>
              </div>
            ) : colorSvg ? (
              <div className="space-y-2">
                {previewSource === 'modern-logo-flat' && autoModernPreview && autoModernPreviewExport && autoModernPreviewFingerprint === autoModernPreviewFingerprintInput ? (
                  <div className="flex flex-wrap items-center gap-3 text-[10px] text-text-muted font-mono">
                    <span>{autoModernPreview.stitchCount.toLocaleString()} stitches</span>
                    <span>{autoModernPreview.colorCount} thread colors</span>
                  </div>
                ) : stitchPlan && (
                  <div className="flex flex-wrap items-center gap-3 text-[10px] text-text-muted font-mono">
                    <span>{stitchPlan.stitchCount.toLocaleString()} stitches</span>
                    <span>{stitchPlan.colorChanges} color changes</span>
                    <span>{stitchPlan.width.toFixed(1)} &times; {stitchPlan.height.toFixed(1)} mm</span>
                  </div>
                )}
                {stitchPlan && previewSource !== 'modern-logo-flat' && (
                  <div className="flex flex-wrap gap-2 mt-1">
                    {stitchPlan.blocks.map((block, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-[10px] text-text-muted">
                        <span className="w-3 h-3 rounded-sm border border-border-subtle" style={{ backgroundColor: block.color }} />
                        <span>{block.stitches.length.toLocaleString()} stitches</span>
                      </div>
                    ))}
                  </div>
                )}
                {stitchPlan && previewSource !== 'modern-logo-flat' && (
                  <div className="mt-2">
                    <button
                      onClick={() => setShowAnimated(!showAnimated)}
                      className="text-xs text-accent hover:text-accent-hover transition-colors"
                    >
                      {showAnimated ? 'Hide' : 'Show'} Animated Preview
                    </button>
                    {showAnimated && <AnimatedStitchPreview plan={stitchPlan} />}
                  </div>
                )}
              </div>
            ) : (
              <>
                {stitchPlan && (
                  <div className="mt-2">
                    <button
                      onClick={() => setShowAnimated(!showAnimated)}
                      className="text-xs text-accent hover:text-accent-hover transition-colors"
                    >
                      {showAnimated ? 'Hide' : 'Show'} Animated Preview
                    </button>
                    {showAnimated && <AnimatedStitchPreview plan={stitchPlan} />}
                  </div>
                )}
              </>
            )
          )}

          {smallSatinQualityWarning && !smallSatinReviewComplete && effectiveExportMode === 'direct' && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Download paused. <a className="underline" href="#small-satin-quality-warning">Review the small satin design warning</a> before exporting.
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            {effectiveExportMode === 'direct' ? (
              <>
                <button
                  onClick={downloadMachineFile}
                  disabled={(!stitchPlan && !imageData) || (stitchPlan?.stitchCount === 0 && !lineArtExportPlan?.stitchCount && !modernLogoFlatPreview?.stitchCount && !modernPatchPreview?.stitchCount) || isColorTracing || isRotatingImage || Boolean(rotationError) || (rotationRequested && !colorSvg) || Boolean(manualReviewExportReason) || !textArtworkReady || !smallSatinReviewComplete}
                  className="btn-lift px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 rounded-lg"
                  aria-label={`Download ${['pes','dst','jef','vp3','exp'].includes(settings.targetFormat) ? settings.targetFormat.toUpperCase() : 'PES'} file`}
                  aria-describedby={smallSatinQualityWarning ? 'small-satin-quality-warning' : undefined}
                >
                  {isColorTracing ? 'Preparing export...' : `Download .${['pes','dst','jef','vp3','exp'].includes(settings.targetFormat) ? settings.targetFormat : 'pes'}`}
                </button>
                {importedPlan && !showTextOverlay && (
                  <button
                    onClick={downloadInkstitchSvg}
                    className="btn-lift px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                    aria-label="Download stitch preview SVG"
                  >
                    Download Stitch Preview SVG
                  </button>
                )}
              </>
            ) : (
              <button
                onClick={downloadInkstitchSvg}
                disabled={importedPlan && !showTextOverlay ? false : !embroideryInputSvg}
                className="btn-lift px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-400 rounded-lg"
                aria-label={importedPlan && !showTextOverlay ? 'Download stitch preview SVG' : 'Download Ink/Stitch SVG'}
              >
                {importedPlan && !showTextOverlay ? 'Download Stitch Preview SVG' : 'Download Ink/Stitch SVG'}
              </button>
            )}
            {previewResult && (
              <span className="text-xs text-text-muted font-mono">
                {previewResult.pathCount} embroidery paths &rarr; .{settings.targetFormat}
              </span>
            )}
          </div>

          {effectiveExportMode === 'direct' && manualReviewExportReason && (
            <div className="rounded-lg border border-amber-300/70 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800/60 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <p className="font-semibold">Automatic machine export is disabled for this source.</p>
              <p className="mt-1">{manualReviewExportReason}</p>
              <p className="mt-1 text-amber-700 dark:text-amber-300">Choose a manual classification above if this is a clean logo, cartoon, line drawing, or photo-ready source.</p>
            </div>
          )}

          {lastResult && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">
              Ink/Stitch handoff SVG generated with {lastResult.pathCount} paths.
            </p>
          )}

          {exportMode === 'direct' && debugExportError && (
            <p className="text-[11px] text-red-600 dark:text-red-400">{debugExportError}</p>
          )}

          {exportMode === 'direct' && debugExportFilename && (
            <p className="text-[10px] text-amber-700 dark:text-amber-300">Generated {debugExportFilename}</p>
          )}

          {/* Import PES/DST file */}
          <div className="mt-4 pt-4 border-t border-border-subtle">
            <label className="text-xs font-medium text-text-secondary block mb-2">Import Embroidery File</label>
            <div className="flex items-center gap-2">
              <input
                type="file"
                accept=".pes,.dst"
                onChange={handleImportFile}
                className="text-xs text-text-muted file:mr-2 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-surface file:text-foreground hover:file:bg-surface-hover"
                aria-label="Import PES or DST file"
              />
              {importedPlan && (
                <button
                  onClick={() => { setImportedPlan(null); setImportedFileName(null); setImportStatus(null); onColorSvgChange?.(colorSvg ?? null); }}
                  className="text-[10px] text-red-500 hover:text-red-700 transition-colors whitespace-nowrap"
                >
                  Clear import
                </button>
              )}
            </div>
            <p className="text-[10px] text-text-muted mt-1">Supported: .pes, .dst</p>
            {importStatus && (
              <p
                role="status"
                aria-live="polite"
                className={`text-[10px] mt-1 ${importStatus.startsWith('Failed') || importStatus.startsWith('Unsupported') ? 'text-red-500' : 'text-emerald-600'}`}
              >
                {importStatus}
              </p>
            )}
            {importedPlan && (
              <p className="text-[10px] text-text-muted mt-1">
                The stitch preview SVG is for viewing stitch geometry; it does not retain editable satin settings or trim commands.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Thread Palette Selector Modal */}
      {showPaletteSelector && (
        <ThreadPaletteSelector
          currentColors={settings.threadColors}
          onColorSelect={handlePaletteColorSelect}
          onClose={() => setShowPaletteSelector(false)}
        />
      )}
    </div>
  );
}
