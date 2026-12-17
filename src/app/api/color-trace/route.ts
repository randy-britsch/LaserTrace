/**
 * POST /api/color-trace
 *
 * Color-aware tracing for embroidery.
 * Auto-detects dominant colors from the image via median-cut quantization,
 * then traces each color region separately with Potrace.
 * Returns a multi-color SVG plus the detected palette.
 */

import { NextRequest, NextResponse } from 'next/server';
import sharp, { type OverlayOptions } from 'sharp';
import {
  absorbGreyNearBlackPixels,
  fillSmallMaskHoles,
  getGreyNearBlackAbsorptionMask,
  removeSmallMaskComponents,
} from '@/lib/color-trace-cleanup';
import {
  classifyWhiteBackedThinInk,
  inferWhiteBackedThinInkAnchors,
  orderThinInkThreads,
} from '@/lib/color-trace-thin-ink';
import {
  classifyFlatSourceColorRamps,
  collapseDominantNeutralLogoAliases,
  collapseSubtleLogoGradient,
  inferFourColorBotanicalLayerOrder,
  preserveBlackRegionSeparationWhileMergingAliases,
  reconcileRecoveredDetailsWithCounters,
  shouldDiscardBroadSourceInkComponent,
} from '@/lib/color-trace-helpers';
import {
  applyPaletteIndexMap,
  createCartoonRenderPaletteMap,
  getCartoonRenderProtectedColors,
  getCartoonRenderSmoothingProtection,
  hexToRgb,
  colorDistanceSq,
  createPaletteClassifier,
  detectEdgeBackground,
  extractDominantColors,
  hasLikelyCharacterInk,
  isLikelyCartoonRenderTrace,
  isLikelyFlatColorCartoonTrace,
  isLikelyLineArtSource,
  isLikelyLogoOrFlatGraphicTrace,
  isLikelySoftRenderedSource,
  shouldSkipNearWhitePixel,
  smoothCartoonRenderColorAssignment,
  smoothFlatCartoonColorAssignment,
  smoothFlatGraphicColorAssignment,
  smoothShadedColorAssignment,
} from '@/lib/color-quantization';
import {
  addEmbroiderySvgAttribute,
  EMBROIDERY_DETAIL_MODE,
  EMBROIDERY_FILL_MODE,
  EMBROIDERY_SOURCE_REGION_ROLE,
  EMBROIDERY_STITCH_ROLE,
  EMBROIDERY_SVG_ATTR,
  EMBROIDERY_TRACE_PROFILE,
  EMBROIDERY_TRACE_MODE,
  markSourceRegionPath,
  markSourceRegionGroupPath,
  markDetailLinePath,
  markStitchRolePath,
  markCartoonRenderPath as markContractCartoonRenderPath,
  markSourceDetailPath as markContractSourceDetailPath,
  type EmbroiderySvgStitchRole,
  type EmbroiderySvgSourceRegionRole,
} from '@/lib/embroidery-svg-contract';
import { distance, flattenPath, parseSvgPath, type Point } from '@/lib/processing/svg-path';
import { simplifyPath } from '@/lib/processing/edge-stitches/path-simplifier';
import { vectorize } from '@/lib/processing/vectorize';
import { DEFAULT_SETTINGS } from '@/lib/types';
import { removeNoisyTranslucentFringe } from '@/lib/embroidery/alpha-artifact-cleanup';
import { resolveArtworkStyle, logPerceptionHeuristicDiscrepancy, type PerceptionCategoryHint } from './perception-classify';

interface ColorStats {
  chroma: number;
  hue: number | null;
  luminance: number;
  saturation: number;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface SubpathSummary {
  area: number;
  aspectRatio: number;
  bounds: Bounds;
  bboxArea: number;
  fillRatio: number;
  maxDim: number;
  perimeter: number;
}

interface DetailOverlayCandidate {
  path: string;
  score: number;
}

// Complex illustrated artwork can require several Potrace passes. Keep the
// production function alive long enough to finish the same trace as local dev.
export const maxDuration = 180;

const MAX_BODY_SIZE = 10 * 1024 * 1024;
const ALPHA_THRESHOLD = 128;
const PHOTO_COLOR_MERGE_THRESHOLD = 6000;
const LOGO_DETAIL_COLOR_MERGE_THRESHOLD = 3000;
// Bumped 4000 -> 5500: scanned/photographic cartoons (Knuckles, Floyd) over-split
// anti-alias halos into separate "shadow" colors; merge them earlier into the
// dominant base.
const CARTOON_RENDER_COLOR_MERGE_THRESHOLD = 5500;
const PHOTO_WHITE_MIN_RATIO = 0.005;
const CARTOON_RENDER_WHITE_MIN_RATIO = 0.00005;
const CARTOON_RENDER_WHITE_LUMINANCE_THRESHOLD = 218;
const CARTOON_RENDER_MIN_WHITE_COMPONENT_PIXELS = 16;
const CARTOON_RENDER_WHITE_EXPANSION_PASSES = 4;
// White-from-source rescue: kmeans pulls small bright features (e.g. an eye
// sclera) into a surrounding dominant cluster (red skin) when the feature is
// small enough that anti-alias boundary pixels dominate the centroid race.
// We rescue components of bright (lum >= LUMINANCE_THRESHOLD) low-saturation
// (sat < SAT_MAX) source pixels that were assigned to a non-white/non-black
// palette entry, provided the component is at least MIN_PIXELS large and
// doesn't touch the image edge (so we don't reclassify the background).
const CARTOON_RENDER_WHITE_RESCUE_LUMINANCE = 218;
const CARTOON_RENDER_WHITE_RESCUE_SATURATION_MAX = 0.3;
const CARTOON_RENDER_WHITE_RESCUE_MIN_PIXELS = 40;
const CARTOON_RENDER_DARK_MAX_HOLE_PIXELS = 220;
const CARTOON_RENDER_DARK_ISLAND_MAX_PIXELS = 5000;
// Preserve small enclosed whites such as eye sclera and teeth while still
// absorbing isolated speckle in dark regions.
const CARTOON_RENDER_WHITE_DARK_ISLAND_MAX_PIXELS = 80;
const CARTOON_RENDER_DARK_ISLAND_MIN_BOUNDARY_RATIO = 0.52;
const SHADED_TRACE_SMOOTH_RADIUS = 7;
const CARTOON_RENDER_TRACE_SMOOTH_RADIUS = 3;
const FLAT_COLOR_TRACE_SMOOTH_RADIUS = 3;
const FLAT_GRAPHIC_TRACE_SMOOTH_RADIUS = 1;
// Tuned against SodaShop Minnie commercial PES while preserving mid-size
// cartoon features (gray shoe sole detail, eye sclera, hand creases). 25
// killed shoe gray plates and left black outline blobs. 12 keeps speckle
// suppressed while preserving features down to ~12 px.
const CARTOON_RENDER_TURD_SIZE = 12;
const CARTOON_RENDER_DETAIL_TURD_SIZE = 1;
const CARTOON_RENDER_BASE_MIN_COMPONENT_RATIO = 0.00008;
// Black ink pass: keep enough cleanup to suppress scan noise, but preserve
// tiny facial ink such as Floyd's pupil. Larger values merged those details
// into nearby hair/outline slabs once the dark-detail circle synthesis was
// removed.
const CARTOON_RENDER_BLACK_TURD_SIZE = 10;
// Threshold above which the per-color detail overlay is suppressed because the
// raw trace already produced too many noisy paths (signals scanned/photographic
// source where the overlay would just amplify speckle).
const CARTOON_RENDER_DETAIL_OVERLAY_NOISE_THRESHOLD = 50;
const CARTOON_RENDER_DETAIL_OVERLAY_MAX_PER_COLOR = 14;
const CARTOON_RENDER_MAX_COLORS = 14;
const CARTOON_RENDER_DETAIL_DARK_LINE_LUMINANCE_MAX = 225;
const CARTOON_RENDER_SOURCE_INK_LUMINANCE = 52;
const CARTOON_RENDER_PROTECTED_SOURCE_INK_LUMINANCE = 92;
const CARTOON_RENDER_SOURCE_INK_SATURATION_MAX = 0.62;
const CARTOON_RENDER_PROTECTED_SOURCE_INK_SATURATION_MAX = 0.78;
const CARTOON_RENDER_SOURCE_MAGENTA_LINE_LUMINANCE_MAX = 110;
const CARTOON_RENDER_SOURCE_MAGENTA_LINE_SATURATION_MIN = 0.4;
const CARTOON_RENDER_SOURCE_MAGENTA_LINE_MIN_SPREAD = 18;
const CARTOON_RENDER_SOURCE_BLUE_DETAIL_LUMINANCE_MAX = 120;
const CARTOON_RENDER_SOURCE_BLUE_DETAIL_SATURATION_MIN = 0.32;
const CARTOON_RENDER_HARDWARE_THREAD = '#c3c7c9';
const CARTOON_RENDER_HARDWARE_LUMINANCE_MIN = 115;
const CARTOON_RENDER_HARDWARE_LUMINANCE_MAX = 235;
const CARTOON_RENDER_HARDWARE_SATURATION_MAX = 0.22;
const MIN_AUTO_SOFT_RENDER_PIXELS = 20_000;

interface TextMask {
  x: number;
  y: number;
  width: number;
  height: number;
  padding?: number;
}

interface ColorTraceRequest {
  imageData: string;
  threadColors?: string[];   // optional override — auto-detects if empty/absent
  hoopWidth: number;
  hoopHeight: number;
  artworkStyle?: 'auto' | 'line_art' | 'logo' | 'cartoon_render' | 'shaded';
  traceProfile?: 'flat-outlined-illustration' | 'opaque-bold-lettering';
  debugAssignmentStages?: boolean;
  /**
   * Optional perception-category hint supplied by the user (“I know
   * this is architecture / a logo / …”). When set to anything other
   * than `'auto'` / `'other'`, the route uses this category directly
   * and skips the auto-detect classifier. See `PerceptionCategoryHint`
   * in `./perception-classify.ts`.
   */
  perceptionCategoryHint?: PerceptionCategoryHint;
  textMasks?: TextMask[];    // regions to white out before tracing (text replacement)
}

interface AssignmentDebugStage {
  stage: string;
  counts: Array<{ index: number; color: string; pixels: number }>;
  backgroundPixels: number;
}

function addPathAttribute(pathElement: string, name: string, value: string): string {
  return addEmbroiderySvgAttribute(pathElement, name, value);
}

function colorizePath(pathElement: string, color: string, fillMode?: 'sparse' | 'solid'): string {
  let next = pathElement;
  if (
    hasStitchRole(pathElement, EMBROIDERY_STITCH_ROLE.sourceOutline)
    && pathElement.includes(`${EMBROIDERY_SVG_ATTR.detailMode}="${EMBROIDERY_DETAIL_MODE.line}"`)
  ) {
    next = next.includes('fill=')
      ? next.replace(/fill="[^"]*"/, 'fill="none"')
      : next.replace('<path', '<path fill="none"');
    next = next.includes('stroke=')
      ? next.replace(/stroke="[^"]*"/, `stroke="${color}"`)
      : next.replace('<path', `<path stroke="${color}"`);
    return next;
  }

  if (next.includes('fill=')) {
    next = next.replace(/fill="[^"]*"/, `fill="${color}"`);
  } else {
    next = next.replace('<path', `<path fill="${color}"`);
  }

  if (fillMode) {
    next = addPathAttribute(next, EMBROIDERY_SVG_ATTR.fillMode, fillMode);
  }

  return next;
}

function summarizeAssignmentStage(stage: string, assignment: Uint8Array, threadColors: readonly string[]): AssignmentDebugStage {
  const counts = new Array(threadColors.length).fill(0) as number[];
  let backgroundPixels = 0;
  for (const colorIndex of assignment) {
    if (colorIndex === 255) {
      backgroundPixels++;
    } else if (colorIndex < counts.length) {
      counts[colorIndex]++;
    }
  }

  return {
    stage,
    counts: counts.map((pixels, index) => ({ index, color: threadColors[index], pixels })),
    backgroundPixels,
  };
}

type PotraceModule = typeof import('potrace');
type SharpModule = typeof sharp;

interface TraceMaskPathOptions {
  turdSize: number;
  alphaMax: number;
  optTolerance: number;
}

interface TraceMaskComponent {
  area: number;
  perimeter: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  touchesEdge: boolean;
  seedIndex: number;
}

interface TraceMaskSourceRegion {
  id: string;
  role: EmbroiderySvgSourceRegionRole;
  fillRatio: number;
  seedIndex: number;
}

async function traceMaskPathsWithPotrace(
  mask: Buffer,
  color: string,
  dimensions: { width: number; height: number },
  options: TraceMaskPathOptions,
  deps: { sharp: SharpModule; potrace: PotraceModule },
  sourceRegionOverride?: TraceMaskSourceRegion,
  offset?: { x: number; y: number },
): Promise<string[]> {
  const maskPng = await deps.sharp(mask, { raw: { width: dimensions.width, height: dimensions.height, channels: 1 } })
    .png()
    .toBuffer();

  const svg: string = await new Promise((resolve, reject) => {
    deps.potrace.trace(maskPng, {
      turdSize: options.turdSize,
      alphaMax: options.alphaMax,
      optTolerance: options.optTolerance,
      threshold: 128,
      color,
      background: 'transparent',
      turnPolicy: 'minority' as const,
    }, (err: Error | null, result: string) => {
      if (err) reject(err);
      else resolve(result);
    });
  });

  const paths = (svg.match(/<path[^>]*\/?\s*>/g) || []).map(pathElement => {
    if (!offset || (offset.x === 0 && offset.y === 0)) return pathElement;
    const pathData = extractPathD(pathElement);
    if (!pathData) return pathElement;
    const translated = parseSvgPath(pathData).map(command => (
      command.type === 'Z'
        ? 'Z'
        : `${command.type} ${command.points.map(point => `${point.x + offset.x} ${point.y + offset.y}`).join(' ')}`
    )).join(' ');
    return pathElement.replace(/(\bd\s*=\s*")[^"]*(")/i, (_match, prefix: string, suffix: string) => `${prefix}${translated}${suffix}`);
  });
  if (sourceRegionOverride) {
    return paths.map(pathElement => markSourceRegionPath(pathElement, sourceRegionOverride.id, sourceRegionOverride.role));
  }
  const sourceRegions = inferTraceMaskSourceRegions(mask, dimensions, color);
  if (sourceRegions.length === 1) {
    const [sourceRegion] = sourceRegions;
    return paths.map(pathElement => markSourceRegionPath(pathElement, sourceRegion.id, sourceRegion.role));
  }
  if (sourceRegions.length > 1) {
    const sharedRole = commonSourceRegionRole(sourceRegions);
    const groupedPaths = paths.map(pathElement => markSourceRegionGroupPath(pathElement, sourceRegions.map(region => region.id), sharedRole));
    const rgb = parseTraceHex(color);
    const luminance = rgb ? 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] : Infinity;
    const fillRegions = sourceRegions.filter(region => region.role === EMBROIDERY_SOURCE_REGION_ROLE.fill);
    if (sharedRole !== EMBROIDERY_SOURCE_REGION_ROLE.outline || luminance >= 70 || fillRegions.length === 0) {
      return groupedPaths;
    }

    const fillPaths = await Promise.all(fillRegions.map(async (region) => {
      const componentMask = createForegroundComponentMask(mask, dimensions, region.seedIndex);
      return traceMaskPathsWithPotrace(componentMask, color, dimensions, options, deps);
    }));
    return [...groupedPaths, ...fillPaths.flat()];
  }
  return paths;
}

interface CircularOutlineFit {
  centerX: number;
  centerY: number;
  radius: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function detectCircularOutlineFit(
  mask: Buffer,
  dimensions: { width: number; height: number },
): CircularOutlineFit | null {
  let minX = dimensions.width;
  let minY = dimensions.height;
  let maxX = -1;
  let maxY = -1;
  for (let index = 0; index < mask.length; index++) {
    if (mask[index] !== 0) continue;
    const x = index % dimensions.width;
    const y = (index - x) / dimensions.width;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  const boundsWidth = maxX - minX;
  const boundsHeight = maxY - minY;
  const outerRadius = Math.min(boundsWidth, boundsHeight) / 2;
  if (
    maxX < minX || maxY < minY || outerRadius < 24
    || Math.abs(boundsWidth - boundsHeight) / Math.max(boundsWidth, boundsHeight) > 0.025
  ) return null;

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const radialBins = Array.from({ length: 72 }, () => [] as number[]);
  for (let index = 0; index < mask.length; index++) {
    if (mask[index] !== 0) continue;
    const x = index % dimensions.width;
    const y = (index - x) / dimensions.width;
    const deltaX = x - centerX;
    const deltaY = y - centerY;
    const radius = Math.hypot(deltaX, deltaY);
    if (radius < outerRadius * 0.88 || radius > outerRadius + 1) continue;
    const angle = (Math.atan2(deltaY, deltaX) + Math.PI * 2) % (Math.PI * 2);
    const binIndex = Math.min(71, Math.floor(angle / (Math.PI * 2) * 72));
    radialBins[binIndex].push(radius);
  }

  const binRadii = radialBins.filter(bin => bin.length >= 3).map(median);
  if (binRadii.length < 65) return null;
  const radius = median(binRadii);
  const medianDeviation = median(binRadii.map(binRadius => Math.abs(binRadius - radius)));
  if (medianDeviation > Math.max(1.25, radius * 0.006)) return null;
  return { centerX, centerY, radius };
}

function splitCircularOutlineSegments(
  polyline: Array<{ x: number; y: number }>,
  circle: CircularOutlineFit,
): Array<Array<{ x: number; y: number }>> {
  const tolerance = Math.max(2.5, circle.radius * 0.015);
  const circularEdges = polyline.slice(1).map((end, index) => {
    const start = polyline[index];
    const startRadius = Math.hypot(start.x - circle.centerX, start.y - circle.centerY);
    const endRadius = Math.hypot(end.x - circle.centerX, end.y - circle.centerY);
    const segmentLength = Math.hypot(end.x - start.x, end.y - start.y);
    return Math.abs(startRadius - circle.radius) <= tolerance
      && Math.abs(endRadius - circle.radius) <= tolerance
      && Math.abs(startRadius - endRadius) <= Math.max(0.75, segmentLength * 0.35);
  });
  const isCircularArcRun = (startEdge: number, endEdge: number): boolean => {
    const run = polyline.slice(startEdge, endEdge + 2);
    let runLength = 0;
    let signedTurn = 0;
    let positiveTurns = 0;
    let negativeTurns = 0;
    for (let index = 1; index < run.length; index++) {
      runLength += Math.hypot(run[index].x - run[index - 1].x, run[index].y - run[index - 1].y);
      if (index < 2) continue;
      const previousAngle = Math.atan2(
        run[index - 1].y - run[index - 2].y,
        run[index - 1].x - run[index - 2].x,
      );
      const currentAngle = Math.atan2(
        run[index].y - run[index - 1].y,
        run[index].x - run[index - 1].x,
      );
      let turn = currentAngle - previousAngle;
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      signedTurn += turn;
      if (turn > 0.005) positiveTurns++;
      if (turn < -0.005) negativeTurns++;
    }
    const dominantTurns = Math.max(positiveTurns, negativeTurns);
    const turnCount = positiveTurns + negativeTurns;
    const expectedTurn = runLength / circle.radius;
    return runLength >= 12
      && Math.abs(signedTurn) >= Math.max(0.06, expectedTurn * 0.4)
      && Math.abs(signedTurn) <= expectedTurn * 2
      && dominantTurns / Math.max(1, turnCount) >= 0.7;
  };
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];
  const appendEdge = (edgeIndex: number) => {
    const start = polyline[edgeIndex];
    const end = polyline[edgeIndex + 1];
    if (current.length === 0) current.push(start);
    else if (current[current.length - 1] !== start) current.push(start);
    current.push(end);
  };
  let edgeIndex = 0;
  while (edgeIndex < circularEdges.length) {
    if (!circularEdges[edgeIndex]) {
      appendEdge(edgeIndex);
      edgeIndex++;
      continue;
    }
    const runStart = edgeIndex;
    while (edgeIndex < circularEdges.length && circularEdges[edgeIndex]) edgeIndex++;
    const runEnd = edgeIndex - 1;
    if (isCircularArcRun(runStart, runEnd)) {
      if (current.length >= 2) segments.push(current);
      current = [];
      continue;
    }
    for (let runEdge = runStart; runEdge <= runEnd; runEdge++) appendEdge(runEdge);
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

function estimateSourceOutlineWidth(
  points: readonly { x: number; y: number }[],
  sourceAssignment: Uint8Array,
  dimensions: { width: number; height: number },
  outlineColorIndex: number,
): number | null {
  if (points.length < 2) return null;

  const maxHalfWidth = Math.max(4, Math.min(64, Math.round(Math.min(dimensions.width, dimensions.height) * 0.08)));
  const sampleStride = Math.max(1, Math.floor(points.length / 32));
  const widths: number[] = [];
  for (let pointIndex = 0; pointIndex < points.length; pointIndex += sampleStride) {
    const point = points[pointIndex];
    const previous = points[Math.max(0, pointIndex - 1)];
    const next = points[Math.min(points.length - 1, pointIndex + 1)];
    const tangentX = next.x - previous.x;
    const tangentY = next.y - previous.y;
    const tangentLength = Math.hypot(tangentX, tangentY);
    if (tangentLength < 0.001) continue;

    const normalX = -tangentY / tangentLength;
    const normalY = tangentX / tangentLength;
    const halfWidth = (direction: number): number => {
      let extent = 0;
      for (let offset = 0.5; offset <= maxHalfWidth; offset += 0.5) {
        const x = Math.round(point.x + normalX * direction * offset);
        const y = Math.round(point.y + normalY * direction * offset);
        if (
          x < 0 || x >= dimensions.width || y < 0 || y >= dimensions.height
          || sourceAssignment[y * dimensions.width + x] !== outlineColorIndex
        ) break;
        extent = offset + 0.5;
      }
      return extent;
    };

    const width = halfWidth(-1) + halfWidth(1);
    if (width >= 3 && width < maxHalfWidth * 1.8) widths.push(width);
  }

  if (widths.length === 0) return null;
  widths.sort((a, b) => a - b);
  const middle = Math.floor(widths.length / 2);
  const medianWidth = widths.length % 2 === 0
    ? (widths[middle - 1] + widths[middle]) / 2
    : widths[middle];
  return Math.round(medianWidth * 2) / 2;
}

function withSourceOutlineWidth(path: string, width: number | null): string {
  if (width === null) return path;
  const widthValue = width.toFixed(1);
  const visibleStroke = /\sstroke-width="[^"]*"/.test(path)
    ? path.replace(/\sstroke-width="[^"]*"/, ` stroke-width="${widthValue}"`)
    : path.replace(/<path\b/, `<path stroke-width="${widthValue}"`);
  const widthAttribute = new RegExp(`\\s${EMBROIDERY_SVG_ATTR.sourceOutlineWidth}="[^"]*"`);
  return widthAttribute.test(visibleStroke)
    ? visibleStroke.replace(widthAttribute, ` ${EMBROIDERY_SVG_ATTR.sourceOutlineWidth}="${widthValue}"`)
    : addEmbroiderySvgAttribute(visibleStroke, EMBROIDERY_SVG_ATTR.sourceOutlineWidth, widthValue);
}

function createCircularOutlinePath(circle: CircularOutlineFit, color: string, sourceWidth: number | null): string {
  const radius = circle.radius.toFixed(3);
  const centerY = circle.centerY.toFixed(3);
  const leftX = (circle.centerX - circle.radius).toFixed(3);
  const rightX = (circle.centerX + circle.radius).toFixed(3);
  const path = `<path d="M ${leftX} ${centerY} A ${radius} ${radius} 0 1 0 ${rightX} ${centerY} A ${radius} ${radius} 0 1 0 ${leftX} ${centerY} Z" fill="none" stroke="${color}" stroke-width="1"/>`;
  const withRegion = markSourceRegionPath(
    path,
    `src-outline-divider-${color.slice(1)}-circle`,
    EMBROIDERY_SOURCE_REGION_ROLE.outline,
  );
  const withDetailMode = addEmbroiderySvgAttribute(withRegion, EMBROIDERY_SVG_ATTR.detailMode, EMBROIDERY_DETAIL_MODE.line);
  const withStitchRole = markStitchRolePath(withDetailMode, EMBROIDERY_STITCH_ROLE.sourceOutline);
  return withSourceOutlineWidth(withStitchRole, sourceWidth);
}

async function traceOutlineCenterlinePaths(
  mask: Buffer,
  dimensions: { width: number; height: number },
  color: string,
  sourceAssignment: Uint8Array,
  outlineColorIndex: number,
  fillColorIndices: ReadonlySet<number>,
  allowDifferentBoundaryColors = false,
  includeSourceOutlinePixels = false,
): Promise<string[]> {
  const circularOutline = includeSourceOutlinePixels
    ? detectCircularOutlineFit(mask, dimensions)
    : null;
  const circleSamples = circularOutline
    ? Array.from({ length: 96 }, (_, index) => {
      const angle = (index / 96) * Math.PI * 2;
      return {
        x: circularOutline.centerX + Math.cos(angle) * circularOutline.radius,
        y: circularOutline.centerY + Math.sin(angle) * circularOutline.radius,
      };
    })
    : [];
  const circularOutlineWidth = circularOutline
    ? estimateSourceOutlineWidth(circleSamples, sourceAssignment, dimensions, outlineColorIndex)
    : null;
  const estimatedSourceWidths: number[] = circularOutlineWidth === null ? [] : [circularOutlineWidth];
  const dividerMask = Buffer.alloc(mask.length, 255);
  const sampleRadius = Math.max(3, Math.round(Math.min(dimensions.width, dimensions.height) * 0.018));
  const directions = Array.from({ length: 16 }, (_, index) => {
    const angle = index * Math.PI / 8;
    return [Math.cos(angle), Math.sin(angle)] as const;
  });
  for (let y = sampleRadius; y < dimensions.height - sampleRadius; y++) {
    for (let x = sampleRadius; x < dimensions.width - sampleRadius; x++) {
      const index = y * dimensions.width + x;
      if (mask[index] !== 0) continue;
      if (circularOutline) {
        const radius = Math.hypot(x - circularOutline.centerX, y - circularOutline.centerY);
        if (Math.abs(radius - circularOutline.radius) <= Math.max(3, circularOutline.radius * 0.05)) continue;
      }
      if (includeSourceOutlinePixels && sourceAssignment[index] === outlineColorIndex) {
        dividerMask[index] = 0;
        continue;
      }
      for (const [dx, dy] of directions) {
        const leftX = Math.round(x + dx * sampleRadius);
        const leftY = Math.round(y + dy * sampleRadius);
        const rightX = Math.round(x - dx * sampleRadius);
        const rightY = Math.round(y - dy * sampleRadius);
        const leftColor = sourceAssignment[leftY * dimensions.width + leftX];
        const rightColor = sourceAssignment[rightY * dimensions.width + rightX];
        const leftIsFill = fillColorIndices.has(leftColor);
        const rightIsFill = fillColorIndices.has(rightColor);
        if (
          (leftIsFill && rightColor === leftColor)
          || (allowDifferentBoundaryColors && leftIsFill && rightIsFill)
          || (allowDifferentBoundaryColors && (
            (leftIsFill && rightColor === 255)
            || (rightIsFill && leftColor === 255)
          ))
        ) {
          dividerMask[index] = 0;
          break;
        }
      }
    }
  }

  const visited = new Uint8Array(dividerMask.length);
  const minComponentArea = Math.max(12, Math.round(dimensions.width * dimensions.height * 0.0004));
  for (let start = 0; start < dividerMask.length; start++) {
    if (visited[start] || dividerMask[start] !== 0) continue;
    const component = [start];
    visited[start] = 1;
    for (let cursor = 0; cursor < component.length; cursor++) {
      const index = component[cursor];
      const x = index % dimensions.width;
      const y = (index - x) / dimensions.width;
      for (let offsetY = -1; offsetY <= 1; offsetY++) {
        for (let offsetX = -1; offsetX <= 1; offsetX++) {
          const nextX = x + offsetX;
          const nextY = y + offsetY;
          const nextIndex = nextY * dimensions.width + nextX;
          if (
            nextX < 0 || nextX >= dimensions.width || nextY < 0 || nextY >= dimensions.height
            || visited[nextIndex] || dividerMask[nextIndex] !== 0
          ) continue;
          visited[nextIndex] = 1;
          component.push(nextIndex);
        }
      }
    }
    if (component.length < minComponentArea) {
      for (const index of component) dividerMask[index] = 255;
    }
  }

  let minX = dimensions.width;
  let minY = dimensions.height;
  let maxX = -1;
  let maxY = -1;
  for (let index = 0; index < dividerMask.length; index++) {
    if (dividerMask[index] !== 0) continue;
    const x = index % dimensions.width;
    const y = (index - x) / dimensions.width;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (maxX < minX || maxY < minY) return [];
  const padding = 2;
  const left = Math.max(0, minX - padding);
  const top = Math.max(0, minY - padding);
  const right = Math.min(dimensions.width - 1, maxX + padding);
  const bottom = Math.min(dimensions.height - 1, maxY + padding);
  const width = right - left + 1;
  const height = bottom - top + 1;
  if (width * height > 1_000_000) return [];

  const croppedMask = Buffer.alloc(width * height, 255);
  for (let y = top; y <= bottom; y++) {
    const sourceStart = y * dimensions.width + left;
    const targetStart = (y - top) * width;
    dividerMask.copy(croppedMask, targetStart, sourceStart, sourceStart + width);
  }

  const centerlineScale = allowDifferentBoundaryColors && width * height > 40_000 ? 0.75 : 1;
  const centerlineWidth = Math.max(1, Math.round(width * centerlineScale));
  const centerlineHeight = Math.max(1, Math.round(height * centerlineScale));
  const scaleX = centerlineWidth / width;
  const scaleY = centerlineHeight / height;
  const image = await sharp(croppedMask, { raw: { width, height, channels: 1 } })
    .resize(centerlineWidth, centerlineHeight, { kernel: 'nearest' })
    .png()
    .toBuffer();
  const result = await vectorize(image, centerlineWidth, centerlineHeight, {
    ...DEFAULT_SETTINGS,
    centerLine: true,
    threshold: 128,
    minFeatureSize: 2,
    pathSimplification: 1,
  });
  const normalizedColor = color.toLowerCase();
  const paths = result.svg.match(/<path[^>]*\/?\s*>/g) ?? [];
  const centerlinePaths = paths.flatMap((path, index) => {
    const pathData = path.match(/\sd="([^"]*)"/)?.[1] ?? '';
    // The raster skeleton has pixel stair-steps; simplify in source pixels before hoop scaling.
    const polylines = flattenPath(pathData).map(polyline => simplifyPath(
      polyline.map(point => ({
        x: point.x / scaleX + left,
        y: point.y / scaleY + top,
      })),
      3.5,
    ));
    return polylines.flatMap((polyline, polylineIndex) => {
      const segments = circularOutline
        ? splitCircularOutlineSegments(polyline, circularOutline)
        : [polyline];
      return segments.flatMap((segment, segmentIndex) => {
      let sampleCount = 0;
      let outlineSamples = 0;
      let totalLength = 0;
      for (let pointIndex = 1; pointIndex < segment.length; pointIndex++) {
        const start = segment[pointIndex - 1];
        const end = segment[pointIndex];
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.hypot(dx, dy);
        if (length < 0.001) continue;
        totalLength += length;
        const sampleSteps = Math.max(1, Math.ceil(length / 3));
        for (let step = 0; step < sampleSteps; step++) {
          const ratio = (step + 0.5) / sampleSteps;
          const x = start.x + dx * ratio;
          const y = start.y + dy * ratio;
          sampleCount++;
          const centerX = Math.round(x);
          const centerY = Math.round(y);
          if (
            centerX >= 0 && centerX < dimensions.width && centerY >= 0 && centerY < dimensions.height
            && dividerMask[centerY * dimensions.width + centerX] === 0
            && sourceAssignment[centerY * dimensions.width + centerX] === outlineColorIndex
          ) outlineSamples++;
        }
      }
      if (totalLength < 8 || outlineSamples / Math.max(1, sampleCount) < 0.6) return [];

      const sourceWidth = estimateSourceOutlineWidth(segment, sourceAssignment, dimensions, outlineColorIndex);
      const polylineData = `M ${segment.map(point => `${point.x} ${point.y}`).join(' L ')}`;
      const translated = path
        .replace(/\sd="[^"]*"/, ` d="${polylineData}"`)
        .replace(/\sfill="[^"]*"/, ' fill="none"')
      .replace('stroke="#000000"', `stroke="${normalizedColor}"`);
      if (sourceWidth !== null) estimatedSourceWidths.push(sourceWidth);
      const withSourceWidth = withSourceOutlineWidth(translated, sourceWidth);
      const withRegion = markSourceRegionPath(
        withSourceWidth,
        `src-outline-divider-${normalizedColor.slice(1)}-${index}-${polylineIndex}-${segmentIndex}`,
        EMBROIDERY_SOURCE_REGION_ROLE.outline,
      );
      const withDetailMode = addEmbroiderySvgAttribute(withRegion, EMBROIDERY_SVG_ATTR.detailMode, EMBROIDERY_DETAIL_MODE.line);
      return [markStitchRolePath(withDetailMode, EMBROIDERY_STITCH_ROLE.sourceOutline)];
      });
    });
  });
  const centerlineGeometry = centerlinePaths.map(path => {
    const pathData = path.match(/\sd="([^"]*)"/)?.[1] ?? '';
    const polyline = flattenPath(pathData).flat();
    const length = polyline.slice(1).reduce((total, point, pointIndex) => (
      total + distance(point, polyline[pointIndex])
    ), 0);
    return {
      path,
      polyline,
      length,
      bounds: polyline.reduce((bounds, point) => ({
        minX: Math.min(bounds.minX, point.x),
        minY: Math.min(bounds.minY, point.y),
        maxX: Math.max(bounds.maxX, point.x),
        maxY: Math.max(bounds.maxY, point.y),
      }), {
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
      }),
    };
  });
  const nonRedundantCenterlinePaths = centerlineGeometry
    .filter(candidate => candidate.polyline.length >= 2)
    .filter((candidate, candidateIndex, candidates) => !candidates.some((other, otherIndex) => {
      if (candidateIndex === otherIndex || other.length < candidate.length * 1.35) return false;
      if (
        candidate.bounds.minX < other.bounds.minX - 2
        || candidate.bounds.maxX > other.bounds.maxX + 2
        || candidate.bounds.minY < other.bounds.minY - 2
        || candidate.bounds.maxY > other.bounds.maxY + 2
      ) return false;
      // Remove only fragments that substantially retrace a longer skeleton path.
      const sampleCount = Math.max(2, Math.ceil(candidate.length / 2));
      let nearOtherPath = 0;
      for (let sampleIndex = 0; sampleIndex <= sampleCount; sampleIndex++) {
        const targetDistance = candidate.length * sampleIndex / sampleCount;
        let traversed = 0;
        let sample: Point | null = null;
        for (let pointIndex = 1; pointIndex < candidate.polyline.length; pointIndex++) {
          const start = candidate.polyline[pointIndex - 1];
          const end = candidate.polyline[pointIndex];
          const segmentLength = distance(start, end);
          if (traversed + segmentLength >= targetDistance) {
            const ratio = segmentLength === 0 ? 0 : (targetDistance - traversed) / segmentLength;
            sample = {
              x: start.x + (end.x - start.x) * ratio,
              y: start.y + (end.y - start.y) * ratio,
            };
            break;
          }
          traversed += segmentLength;
        }
        if (!sample) sample = candidate.polyline[candidate.polyline.length - 1];
        const nearestDistance = other.polyline.slice(1).reduce((nearest, point, pointIndex) => {
          const start = other.polyline[pointIndex];
          const dx = point.x - start.x;
          const dy = point.y - start.y;
          const lengthSquared = dx * dx + dy * dy;
          const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
            ((sample!.x - start.x) * dx + (sample!.y - start.y) * dy) / lengthSquared,
          ));
          return Math.min(nearest, Math.hypot(sample!.x - (start.x + ratio * dx), sample!.y - (start.y + ratio * dy)));
        }, Number.POSITIVE_INFINITY);
        if (nearestDistance <= 2) nearOtherPath++;
      }
      return nearOtherPath / (sampleCount + 1) >= 0.85;
    }))
    .map(({ path }) => path);
  const survivingSourceWidths = nonRedundantCenterlinePaths
    .map(path => Number(path.match(new RegExp(`${EMBROIDERY_SVG_ATTR.sourceOutlineWidth}="([0-9.]+)"`))?.[1]))
    .filter(Number.isFinite);
  estimatedSourceWidths.splice(
    0,
    estimatedSourceWidths.length,
    ...(circularOutlineWidth === null ? [] : [circularOutlineWidth]),
    ...survivingSourceWidths,
  );
  estimatedSourceWidths.sort((a, b) => a - b);
  const middleWidth = Math.floor(estimatedSourceWidths.length / 2);
  const referenceSourceWidth = estimatedSourceWidths.length === 0
    ? null
    : estimatedSourceWidths.length % 2 === 0
      ? (estimatedSourceWidths[middleWidth - 1] + estimatedSourceWidths[middleWidth]) / 2
      : estimatedSourceWidths[middleWidth];
  const normalizeSourceWidth = (width: number | null): number | null => {
    if (referenceSourceWidth === null) return width;
    const sourceWidth = width ?? referenceSourceWidth;
    return Math.round(Math.max(referenceSourceWidth * 0.75, Math.min(sourceWidth, referenceSourceWidth * 1.25)) * 2) / 2;
  };
  const normalizedCenterlinePaths = nonRedundantCenterlinePaths.map(path => {
    const width = Number(path.match(new RegExp(`${EMBROIDERY_SVG_ATTR.sourceOutlineWidth}="([0-9.]+)"`))?.[1]);
    return withSourceOutlineWidth(path, normalizeSourceWidth(Number.isFinite(width) ? width : null));
  });
  return circularOutline
    ? [...normalizedCenterlinePaths, createCircularOutlinePath(
      circularOutline,
      normalizedColor,
      referenceSourceWidth ?? normalizeSourceWidth(circularOutlineWidth),
    )]
    : normalizedCenterlinePaths;
}

function commonSourceRegionRole(sourceRegions: readonly TraceMaskSourceRegion[]): EmbroiderySvgSourceRegionRole | undefined {
  const [firstRegion] = sourceRegions;
  if (!firstRegion) return undefined;
  if (sourceRegions.some(region => region.role === EMBROIDERY_SOURCE_REGION_ROLE.outline)) {
    return EMBROIDERY_SOURCE_REGION_ROLE.outline;
  }
  return sourceRegions.every(region => region.role === firstRegion.role) ? firstRegion.role : undefined;
}

function inferTraceMaskSourceRegions(
  mask: Buffer,
  dimensions: { width: number; height: number },
  color: string,
): TraceMaskSourceRegion[] {
  const normalizedColor = color.toLowerCase().replace(/[^0-9a-f]/g, '');
  const components = collectForegroundComponents(mask, dimensions);
  const rgb = parseTraceHex(color);
  const luminance = rgb ? 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] : Infinity;
  const alignedGlyphs = new Set<number>();
  if (luminance < 70) {
    const alignmentTolerance = Math.max(3, dimensions.height * 0.008);
    const candidates = components.filter(component => {
      const width = component.maxX - component.minX + 1;
      const height = component.maxY - component.minY + 1;
      return component.area >= Math.max(128, dimensions.width * dimensions.height * 0.0005)
        && height >= Math.max(10, dimensions.height * 0.025)
        && width <= height * 2.5;
    });
    for (const component of candidates) {
      const row = candidates.filter(other =>
        Math.abs(other.minY - component.minY) <= alignmentTolerance
        && Math.abs(other.maxY - component.maxY) <= alignmentTolerance,
      );
      // Repeated shapes with a shared cap height and baseline are lettering.
      // Serif glyphs can be thin but still need their full filled silhouette.
      if (row.length >= 3) {
        for (const glyph of row) alignedGlyphs.add(glyph.seedIndex);
      }
    }
  }
  return components.map((component) => {
    const role = alignedGlyphs.has(component.seedIndex)
      ? EMBROIDERY_SOURCE_REGION_ROLE.fill
      : classifyTraceMaskSourceRegion(component, dimensions, color);
    const boundsArea = (component.maxX - component.minX + 1) * (component.maxY - component.minY + 1);
    return {
      id: `src-${role}-${normalizedColor}-${component.minY}-${component.minX}-${component.area}`,
      role,
      fillRatio: component.area / Math.max(1, boundsArea),
      seedIndex: component.seedIndex,
    };
  });
}

function createForegroundComponentMask(
  mask: Buffer,
  dimensions: { width: number; height: number },
  seedIndex: number,
): Buffer {
  const componentMask = Buffer.alloc(mask.length, 255);
  const visited = new Uint8Array(mask.length);
  const queue = [seedIndex];
  visited[seedIndex] = 1;

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const pixel = queue[cursor];
    const x = pixel % dimensions.width;
    const y = Math.floor(pixel / dimensions.width);
    componentMask[pixel] = 0;
    const neighbors = [
      x > 0 ? pixel - 1 : -1,
      x < dimensions.width - 1 ? pixel + 1 : -1,
      y > 0 ? pixel - dimensions.width : -1,
      y < dimensions.height - 1 ? pixel + dimensions.width : -1,
    ];
    for (const neighbor of neighbors) {
      if (neighbor < 0 || visited[neighbor] || mask[neighbor] !== 0) continue;
      visited[neighbor] = 1;
      queue.push(neighbor);
    }
  }

  return componentMask;
}

function createCroppedForegroundComponentMask(
  mask: Buffer,
  dimensions: { width: number; height: number },
  seedIndex: number,
): { mask: Buffer; width: number; height: number; offsetX: number; offsetY: number } {
  const visited = new Uint8Array(mask.length);
  const queue = [seedIndex];
  visited[seedIndex] = 1;
  let minX = dimensions.width;
  let minY = dimensions.height;
  let maxX = 0;
  let maxY = 0;

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const pixel = queue[cursor];
    const x = pixel % dimensions.width;
    const y = Math.floor(pixel / dimensions.width);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    const neighbors = [
      x > 0 ? pixel - 1 : -1,
      x < dimensions.width - 1 ? pixel + 1 : -1,
      y > 0 ? pixel - dimensions.width : -1,
      y < dimensions.height - 1 ? pixel + dimensions.width : -1,
    ];
    for (const neighbor of neighbors) {
      if (neighbor < 0 || visited[neighbor] || mask[neighbor] !== 0) continue;
      visited[neighbor] = 1;
      queue.push(neighbor);
    }
  }

  const padding = 2;
  const width = maxX - minX + 1 + padding * 2;
  const height = maxY - minY + 1 + padding * 2;
  const componentMask = Buffer.alloc(width * height, 255);
  for (const pixel of queue) {
    const x = pixel % dimensions.width;
    const y = Math.floor(pixel / dimensions.width);
    componentMask[(y - minY + padding) * width + x - minX + padding] = 0;
  }
  return {
    mask: componentMask,
    width,
    height,
    offsetX: minX - padding,
    offsetY: minY - padding,
  };
}

function detectSingleInkArtwork(
  pixels: Uint8Array,
  alphaMask: Uint8Array,
  width: number,
  height: number,
): { mask: Buffer; color: string; components: TraceMaskComponent[] } | null {
  const pixelCount = width * height;
  let sampled = 0;
  let white = 0;
  let darkCore = 0;
  let red = 0;
  let green = 0;
  let blue = 0;
  for (let i = 0; i < pixelCount; i += 4) {
    if (alphaMask[i] < ALPHA_THRESHOLD) continue;
    sampled++;
    const r = pixels[i * 3];
    const g = pixels[i * 3 + 1];
    const b = pixels[i * 3 + 2];
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    if (r >= 235 && g >= 235 && b >= 235 && Math.max(r, g, b) - Math.min(r, g, b) <= 15) white++;
    if (luminance < 50) {
      darkCore++;
      red += r;
      green += g;
      blue += b;
    }
  }
  if (sampled === 0 || white / sampled < 0.35 || darkCore / sampled < 0.03) return null;
  const core: [number, number, number] = [red / darkCore, green / darkCore, blue / darkCore];
  const coreLuminance = 0.299 * core[0] + 0.587 * core[1] + 0.114 * core[2];
  let otherColor = 0;
  for (let i = 0; i < pixelCount; i += 4) {
    if (alphaMask[i] < ALPHA_THRESHOLD) continue;
    const r = pixels[i * 3];
    const g = pixels[i * 3 + 1];
    const b = pixels[i * 3 + 2];
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    const inkFraction = Math.max(0, Math.min(1, (255 - luminance) / (255 - coreLuminance)));
    const expected = core.map(channel => 255 * (1 - inkFraction) + channel * inkFraction);
    if (Math.max(Math.abs(r - expected[0]), Math.abs(g - expected[1]), Math.abs(b - expected[2])) > 25) otherColor++;
  }
  // Accents and multicolor artwork must continue through the regular palette
  // tracer. This path is for a single ink plus its antialiasing on white.
  if (otherColor / sampled > 0.003) return null;

  const mask = Buffer.alloc(pixelCount, 255);
  for (let i = 0; i < pixelCount; i++) {
    if (alphaMask[i] < ALPHA_THRESHOLD) continue;
    const r = pixels[i * 3];
    const g = pixels[i * 3 + 1];
    const b = pixels[i * 3 + 2];
    if (0.299 * r + 0.587 * g + 0.114 * b < 180) mask[i] = 0;
  }
  const components = collectForegroundComponents(mask, { width, height })
    .filter(component => component.area >= 20);
  // Single connected silhouettes (like buildings) are valid single-ink art too;
  // requiring several disconnected glyphs drops their crisp binary trace path.
  if (components.length === 0 || components.length > 240) return null;
  const color = `#${core.map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
  return { mask, color, components };
}

function inferOpaqueBoldPaletteFromSource(
  pixels: Uint8Array,
  alphaMask: Uint8Array,
): string[] | null {
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  let foreground = 0;
  for (let index = 0; index < alphaMask.length; index++) {
    if (alphaMask[index] < ALPHA_THRESHOLD) continue;
    const r = pixels[index * 3];
    const g = pixels[index * 3 + 1];
    const b = pixels[index * 3 + 2];
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    if ((luminance >= 235 && spread < 45) || (luminance >= 200 && spread < 25)) continue;
    foreground++;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bucket.count++;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }
  if (foreground < 500) return null;

  const cores: [number, number, number][] = [];
  for (const bucket of [...buckets.values()]
    .filter(candidate => candidate.count >= Math.max(100, foreground * 0.005))
    .sort((a, b) => b.count - a.count)) {
    const rgb = [bucket.r, bucket.g, bucket.b]
      .map(sum => Math.round(sum / bucket.count)) as [number, number, number];
    const stats = getColorStats(...rgb);
    if (cores.some(core => {
      const other = getColorStats(...core);
      return colorDistanceSq(...rgb, ...core) < 55 * 55
        || (stats.hue !== null && other.hue !== null
          && stats.saturation >= 0.2 && other.saturation >= 0.2
          && hueDistance(stats.hue, other.hue) <= 18
          && Math.abs(stats.luminance - other.luminance) < 32)
        || (stats.saturation < 0.12 && other.saturation < 0.12
          && Math.abs(stats.luminance - other.luminance) < 35);
    })) continue;
    cores.push(rgb);
  }
  return cores.length >= 3 && cores.length <= 6
    ? cores.map(rgb => `#${rgb.map(channel => channel.toString(16).padStart(2, '0')).join('')}`)
    : null;
}

async function traceOpaqueBoldLettering(
  pixels: Uint8Array,
  alphaMask: Uint8Array,
  width: number,
  height: number,
  deps: { sharp: SharpModule; potrace: PotraceModule },
  requestedColors?: string[],
): Promise<{ svg: string; colors: string[] } | null> {
  const rawColors = extractDominantColors(pixels, width * height, alphaMask, {
    mergeThreshold: LOGO_DETAIL_COLOR_MERGE_THRESHOLD,
    preserveCharacterDetails: true,
    preserveLogoAccents: true,
    preferBrightBaseColors: true,
    whiteMinRatio: CARTOON_RENDER_WHITE_MIN_RATIO,
    maxColors: 13,
  });
  const logoPalette = inferFlatMultiInkLogoPalette(rawColors, pixels, alphaMask);
  const sourcePalette = inferOpaqueBoldPaletteFromSource(pixels, alphaMask);
  const hasNeutralInk = (palette: string[] | null): boolean => Boolean(palette?.some(color => {
    const stats = getColorStats(...hexToRgb(color));
    return stats.saturation < 0.12 && stats.luminance < 200;
  }));
  const inferred = sourcePalette && hasNeutralInk(sourcePalette) && !hasNeutralInk(logoPalette)
    ? sourcePalette : logoPalette ?? sourcePalette;
  if (!inferred) return null;

  // Nearby shades of one ink are usually raster shading, not extra thread
  // colors. Keep distinct blue inks when their brightness differs materially.
  const cores: string[] = [];
  for (const color of inferred) {
    const stats = getColorStats(...hexToRgb(color));
    if (cores.some(existing => {
      const other = getColorStats(...hexToRgb(existing));
      return stats.hue !== null && other.hue !== null
        && hueDistance(stats.hue, other.hue) <= 18
        && Math.abs(stats.luminance - other.luminance) < 25;
    })) continue;
    cores.push(color);
  }
  if (cores.length < 3 || cores.length > 6) return null;
  const validRequested = requestedColors?.filter(color => /^#[0-9a-f]{6}$/i.test(color));
  if (validRequested?.length && validRequested.length !== cores.length) return null;

  const coreRgb = cores.map(hexToRgb);
  const masks = cores.map(() => Buffer.alloc(width * height, 255));
  for (let index = 0; index < width * height; index++) {
    if (alphaMask[index] < ALPHA_THRESHOLD) continue;
    const r = pixels[index * 3];
    const g = pixels[index * 3 + 1];
    const b = pixels[index * 3 + 2];
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    if ((luminance >= 235 && spread < 45) || (luminance >= 200 && spread < 25)) continue;

    let nearest = 0;
    let bestDistance = Infinity;
    for (let color = 0; color < coreRgb.length; color++) {
      const distance = colorDistanceSq(r, g, b, ...coreRgb[color]);
      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = color;
      }
    }
    masks[nearest][index] = 0;
  }

  const groups = masks.map((mask, index) => ({
    mask,
    color: validRequested?.[index] ?? cores[index],
    components: collectForegroundComponents(mask, { width, height })
      .filter(component => component.area >= Math.max(24, Math.round(width * height * 0.00006))),
  })).filter(group => group.components.length > 0);
  if (groups.length < 3) return null;
  groups.sort((a, b) => a.components[0].minY - b.components[0].minY
    || a.components[0].minX - b.components[0].minX);

  const markup: string[] = [];
  for (const [colorIndex, group] of groups.entries()) {
    const paths: string[] = [];
    for (const component of group.components) {
      const cropped = createCroppedForegroundComponentMask(group.mask, { width, height }, component.seedIndex);
      const traced = await traceMaskPathsWithPotrace(cropped.mask, group.color,
        { width: cropped.width, height: cropped.height },
        { turdSize: 4, alphaMax: 0.9, optTolerance: 0.2 }, deps,
        {
          id: `src-fill-${colorIndex}-${component.minY}-${component.minX}-${component.area}`,
          role: EMBROIDERY_SOURCE_REGION_ROLE.fill,
          fillRatio: 1,
          seedIndex: component.seedIndex,
        },
        { x: cropped.offsetX, y: cropped.offsetY });
      paths.push(...traced.map(path => markStitchRolePath(
        colorizePath(path, group.color, EMBROIDERY_FILL_MODE.solid),
        EMBROIDERY_STITCH_ROLE.fillRegion)));
    }
    markup.push(`<g id="color-${colorIndex}" ${EMBROIDERY_SVG_ATTR.threadColor}="${group.color}">\n${paths.join('\n')}\n</g>`);
  }
  return {
    svg: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">\n${markup.join('\n')}\n</svg>`,
    colors: groups.map(group => group.color),
  };
}

function moveForegroundComponentToMasks(
  sourceMask: Buffer,
  dimensions: { width: number; height: number },
  seedIndex: number,
  visited: Uint8Array,
  componentMask: Buffer,
  remainingMask: Buffer,
): void {
  const queue = [seedIndex];
  visited[seedIndex] = 1;

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const pixel = queue[cursor];
    const x = pixel % dimensions.width;
    const y = Math.floor(pixel / dimensions.width);
    componentMask[pixel] = 0;
    remainingMask[pixel] = 255;

    const neighbors = [
      x > 0 ? pixel - 1 : -1,
      x < dimensions.width - 1 ? pixel + 1 : -1,
      y > 0 ? pixel - dimensions.width : -1,
      y < dimensions.height - 1 ? pixel + dimensions.width : -1,
    ];
    for (const neighbor of neighbors) {
      if (neighbor < 0 || visited[neighbor] || sourceMask[neighbor] !== 0) continue;
      visited[neighbor] = 1;
      queue.push(neighbor);
    }
  }
}

function classifyTraceMaskSourceRegion(
  component: TraceMaskComponent,
  dimensions: { width: number; height: number },
  color: string,
): EmbroiderySvgSourceRegionRole {
  const rgb = parseTraceHex(color);
  if (!rgb) return EMBROIDERY_SOURCE_REGION_ROLE.fill;
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const totalPixels = Math.max(1, dimensions.width * dimensions.height);
  const large = component.area > totalPixels * 0.08;
  if (component.touchesEdge && large && luminance > 210) return EMBROIDERY_SOURCE_REGION_ROLE.background;
  if (component.area < Math.max(128, totalPixels * 0.0005)) return EMBROIDERY_SOURCE_REGION_ROLE.detail;
  if (luminance < 70) {
    // Hollow glyphs have low bounding-box fill ratios even when their strokes
    // are broad solid regions. Keep those regions filled instead of tracing
    // them as single running-stitch centerlines.
    const estimatedStrokeWidth = (2 * component.area) / Math.max(1, component.perimeter);
    const broadStrokeThreshold = Math.max(8, Math.min(dimensions.width, dimensions.height) * 0.035);
    if (estimatedStrokeWidth >= broadStrokeThreshold) return EMBROIDERY_SOURCE_REGION_ROLE.fill;
    const boundsArea = (component.maxX - component.minX + 1) * (component.maxY - component.minY + 1);
    const fillRatio = component.area / Math.max(1, boundsArea);
    const width = component.maxX - component.minX + 1;
    const height = component.maxY - component.minY + 1;
    const aspectRatio = Math.max(width, height) / Math.max(1, Math.min(width, height));
    return fillRatio >= 0.2 && (large || aspectRatio >= 1.6)
      ? EMBROIDERY_SOURCE_REGION_ROLE.fill
      : EMBROIDERY_SOURCE_REGION_ROLE.outline;
  }
  if (luminance > 220) return EMBROIDERY_SOURCE_REGION_ROLE.highlight;
  return EMBROIDERY_SOURCE_REGION_ROLE.fill;
}

function parseTraceHex(color: string): [number, number, number] | null {
  const match = color.match(/^#([0-9a-f]{6})$/i);
  if (!match) return null;
  return [
    Number.parseInt(match[1].slice(0, 2), 16),
    Number.parseInt(match[1].slice(2, 4), 16),
    Number.parseInt(match[1].slice(4, 6), 16),
  ];
}

function markCartoonRenderPath(pathElement: string): string {
  return markContractCartoonRenderPath(pathElement);
}

function chooseReplacementForWhiteComponent(
  component: readonly number[],
  assignment: Uint8Array,
  width: number,
  height: number,
  isWhiteIdx: readonly boolean[],
  isBlackIdx: readonly boolean[],
): number | null {
  const voteForColor = (includeBlack: boolean): number | null => {
    const votes = new Map<number, number>();

    for (const index of component) {
      const x = index % width;
      const y = (index - x) / width;
      const x0 = Math.max(0, x - 2);
      const x1 = Math.min(width - 1, x + 2);
      const y0 = Math.max(0, y - 2);
      const y1 = Math.min(height - 1, y + 2);

      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const color = assignment[ny * width + nx];
          if (color === 255 || isWhiteIdx[color]) continue;
          if (!includeBlack && isBlackIdx[color]) continue;
          votes.set(color, (votes.get(color) ?? 0) + 1);
        }
      }
    }

    let bestColor: number | null = null;
    let bestVotes = 0;
    for (const [color, votesForColor] of votes) {
      if (votesForColor > bestVotes) {
        bestColor = color;
        bestVotes = votesForColor;
      }
    }
    return bestColor;
  };

  return voteForColor(false) ?? voteForColor(true);
}

function absorbSmallWhiteComponents(
  assignment: Uint8Array,
  width: number,
  height: number,
  isWhiteIdx: readonly boolean[],
  isBlackIdx: readonly boolean[],
  minPixels: number,
): void {
  const visited = new Uint8Array(assignment.length);
  const neighbors = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0],           [1, 0],
    [-1, 1],  [0, 1],  [1, 1],
  ] as const;

  for (let i = 0; i < assignment.length; i++) {
    const color = assignment[i];
    if (visited[i] || color === 255 || !isWhiteIdx[color]) continue;

    const component: number[] = [];
    const stack = [i];
    visited[i] = 1;

    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      const x = current % width;
      const y = (current - x) / width;

      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (visited[next]) continue;
        const nextColor = assignment[next];
        if (nextColor === 255 || !isWhiteIdx[nextColor]) continue;
        visited[next] = 1;
        stack.push(next);
      }
    }

    if (component.length >= minPixels) continue;

    const replacement = chooseReplacementForWhiteComponent(
      component,
      assignment,
      width,
      height,
      isWhiteIdx,
      isBlackIdx,
    );
    if (replacement === null) continue;

    for (const index of component) {
      assignment[index] = replacement;
    }
  }
}

/**
 * Rescue bright low-saturation source pixels that kmeans misclassified
 * (e.g. when a small white feature is surrounded by a dominant saturated
 * color and gets pulled into that cluster). Walks the original RGB pixels,
 * finds connected components that pass the white gate but were assigned to
 * a non-white, non-black palette entry, and reassigns those components to
 * the white palette index when they exceed a minimum size and don't touch
 * the image edge (avoids reclassifying the white background).
 */
function rescueWhiteFromSource(
  assignment: Uint8Array,
  pixels: Uint8Array,
  alphaMask: Uint8Array,
  width: number,
  height: number,
  isWhiteIdx: readonly boolean[],
  isBlackIdx: readonly boolean[],
  luminanceThreshold: number,
  saturationMax: number,
  minComponentPixels: number,
): { rescued: number; components: number } {
  const whiteIdx = isWhiteIdx.findIndex(Boolean);
  if (whiteIdx < 0) return { rescued: 0, components: 0 };
  const ALPHA = 128;
  const candidate = new Uint8Array(width * height);
  // Pixels currently NOT assigned to white that would qualify under the gate.
  const needsRescue = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    if (alphaMask[i] < ALPHA) continue;
    const cur = assignment[i];
    if (cur !== 255 && isBlackIdx[cur]) continue;
    const r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = mx > 0 ? (mx - mn) / mx : 0;
    if (lum < luminanceThreshold || sat >= saturationMax) continue;
    candidate[i] = 1;
    if (cur === 255 || !isWhiteIdx[cur]) needsRescue[i] = 1;
  }
  const visited = new Uint8Array(width * height);
  let rescued = 0;
  let components = 0;
  for (let i = 0; i < width * height; i++) {
    if (!candidate[i] || visited[i]) continue;
    const stack = [i];
    visited[i] = 1;
    const comp: number[] = [];
    let touchEdge = false;
    while (stack.length > 0) {
      const p = stack.pop() as number;
      comp.push(p);
      const x = p % width;
      const y = (p - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchEdge = true;
      const ns = [
        x > 0 ? p - 1 : -1,
        x < width - 1 ? p + 1 : -1,
        y > 0 ? p - width : -1,
        y < height - 1 ? p + width : -1,
      ];
      for (const n of ns) {
        if (n < 0 || visited[n] || !candidate[n]) continue;
        visited[n] = 1;
        stack.push(n);
      }
    }
    if (process.env.SQUINT_DEBUG && comp.length >= 200) {
      let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
      let nrCount = 0;
      for (const p of comp) {
        const x = p % width, y = (p - x) / width;
        if (x < mnx) mnx = x; if (x > mxx) mxx = x;
        if (y < mny) mny = y; if (y > mxy) mxy = y;
        if (needsRescue[p]) nrCount++;
      }
      console.log(`[rescue-cc] size=${comp.length} bbox=${mnx}-${mxx},${mny}-${mxy} touchEdge=${touchEdge} needsRescue=${nrCount}`);
    }
    if (process.env.SQUINT_DEBUG && comp.length >= 200) {
      let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
      let nrCount = 0;
      for (const p of comp) {
        const x = p % width, y = (p - x) / width;
        if (x < mnx) mnx = x; if (x > mxx) mxx = x;
        if (y < mny) mny = y; if (y > mxy) mxy = y;
        if (needsRescue[p]) nrCount++;
      }
      console.log(`[rescue-cc] size=${comp.length} bbox=${mnx}-${mxx},${mny}-${mxy} touchEdge=${touchEdge} needsRescue=${nrCount}`);
    }
    if (touchEdge) continue;
    if (comp.length < minComponentPixels) continue;
    let compRescued = 0;
    for (const p of comp) {
      if (needsRescue[p]) {
        assignment[p] = whiteIdx;
        compRescued++;
      }
    }
    if (compRescued > 0) {
      components++;
      rescued += compRescued;
    }
  }
  return { rescued, components };
}

function expandWhiteComponents(
  assignment: Uint8Array,
  width: number,
  height: number,
  isWhiteIdx: readonly boolean[],
  isBlackIdx: readonly boolean[],
  passes: number,
): void {
  const whiteIdx = isWhiteIdx.findIndex(Boolean);
  if (whiteIdx < 0) return;

  for (let pass = 0; pass < passes; pass++) {
    const next = new Uint8Array(assignment);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const color = assignment[idx];
        if (color === 255 || !isWhiteIdx[color]) continue;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const nidx = ny * width + nx;
            const neighborColor = assignment[nidx];
            if (neighborColor === 255 || isWhiteIdx[neighborColor] || isBlackIdx[neighborColor]) continue;
            next[nidx] = whiteIdx;
          }
        }
      }
    }

    for (let i = 0; i < assignment.length; i++) assignment[i] = next[i];
  }
}

function collectForegroundComponents(mask: Buffer, dimensions: { width: number; height: number }): TraceMaskComponent[] {
  const pixelCount = dimensions.width * dimensions.height;
  const visited = new Uint8Array(pixelCount);
  const components: TraceMaskComponent[] = [];

  for (let start = 0; start < pixelCount; start++) {
    if (visited[start] || mask[start] !== 0) continue;
    const nextComponent = collectForegroundComponent(mask, visited, dimensions, start);
    if (nextComponent.area < 8) continue;
    components.push(nextComponent);
  }

  return components;
}

function collectForegroundComponent(
  mask: Buffer,
  visited: Uint8Array,
  dimensions: { width: number; height: number },
  start: number,
): TraceMaskComponent {
  const queue = [start];
  visited[start] = 1;
  let area = 0;
  let perimeter = 0;
  let minX = dimensions.width;
  let minY = dimensions.height;
  let maxX = 0;
  let maxY = 0;
  let touchesEdge = false;

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const pixel = queue[cursor];
    const pixelX = pixel % dimensions.width;
    const pixelY = Math.floor(pixel / dimensions.width);
    area++;
    minX = Math.min(minX, pixelX);
    minY = Math.min(minY, pixelY);
    maxX = Math.max(maxX, pixelX);
    maxY = Math.max(maxY, pixelY);
    touchesEdge ||= pixelX === 0 || pixelY === 0 || pixelX === dimensions.width - 1 || pixelY === dimensions.height - 1;

    const neighbors = [
      pixelX > 0 ? pixel - 1 : -1,
      pixelX < dimensions.width - 1 ? pixel + 1 : -1,
      pixelY > 0 ? pixel - dimensions.width : -1,
      pixelY < dimensions.height - 1 ? pixel + dimensions.width : -1,
    ];
    for (const neighbor of neighbors) {
      if (neighbor < 0 || mask[neighbor] !== 0) {
        perimeter++;
        continue;
      }
      if (visited[neighbor]) continue;
      visited[neighbor] = 1;
      queue.push(neighbor);
    }
  }

  return { area, perimeter, minX, minY, maxX, maxY, touchesEdge, seedIndex: start };
}

function getColorStats(r: number, g: number, b: number): ColorStats {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const chroma = mx - mn;
  let hue: number | null = null;

  if (chroma > 0) {
    if (mx === r) {
      hue = (60 * ((g - b) / chroma) + 360) % 360;
    } else if (mx === g) {
      hue = 60 * ((b - r) / chroma + 2);
    } else {
      hue = 60 * ((r - g) / chroma + 4);
    }
  }

  return {
    chroma,
    hue,
    luminance: 0.299 * r + 0.587 * g + 0.114 * b,
    saturation: mx > 0 ? (mx - mn) / mx : 0,
  };
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
}

function isCoolOrLightDarkRegionIsland(
  colorIndex: number,
  paletteStats: readonly ColorStats[],
  isWhiteIdx: readonly boolean[],
  isDarkTargetIdx: readonly boolean[],
): boolean {
  if (colorIndex === 255 || isDarkTargetIdx[colorIndex]) return false;
  if (isWhiteIdx[colorIndex]) return true;

  const stats = paletteStats[colorIndex];
  if (!stats) return false;

  const warmHardware =
    stats.hue !== null
    && stats.hue >= 18
    && stats.hue <= 75
    && stats.saturation >= 0.12
    && stats.luminance >= 55;
  if (warmHardware) return false;

  if (stats.luminance >= 185 && stats.saturation < 0.35) return true;
  if (stats.hue === null || stats.saturation < 0.16) return false;

  return (stats.hue >= 185 && stats.hue <= 260)
    || stats.hue >= 285
    || stats.hue <= 12;
}

function dilateBlackMask(mask: Buffer, width: number, height: number, passes: number): void {
  for (let pass = 0; pass < passes; pass++) {
    const next = Buffer.from(mask);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (mask[idx] === 0) continue;
        let touchesBlack = false;
        for (let dy = -1; dy <= 1 && !touchesBlack; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            if (mask[ny * width + nx] === 0) {
              touchesBlack = true;
              break;
            }
          }
        }
        if (touchesBlack) next[idx] = 0;
      }
    }
    mask.set(next);
  }
}

function erodeBlackMask(mask: Buffer, width: number, height: number, passes: number): void {
  for (let pass = 0; pass < passes; pass++) {
    const next = Buffer.from(mask);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (mask[idx] !== 0) continue;
        let keepBlack = true;
        for (let dy = -1; dy <= 1 && keepBlack; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) { keepBlack = false; break; }
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width || mask[ny * width + nx] !== 0) {
              keepBlack = false;
              break;
            }
          }
        }
        if (!keepBlack) next[idx] = 255;
      }
    }
    mask.set(next);
  }
}

function sourcePixelStats(pixels: Uint8Array, index: number): ColorStats {
  return getColorStats(
    pixels[index * 3],
    pixels[index * 3 + 1],
    pixels[index * 3 + 2],
  );
}

function restoreFlatLogoAccentColor(
  colors: string[],
  pixels: Uint8Array,
  alphaMask: Uint8Array,
): string[] {
  const accentIndices = colors.flatMap((hex, index) => {
    const stats = getColorStats(...hexToRgb(hex));
    return stats.hue !== null && stats.saturation >= 0.25 && stats.luminance < 225
      ? [index]
      : [];
  });
  if (accentIndices.length !== 1) return colors;

  const accentIndex = accentIndices[0];
  const target = getColorStats(...hexToRgb(colors[accentIndex]));
  const counts = new Map<number, number>();
  let matchingPixels = 0;
  for (let i = 0; i < alphaMask.length; i++) {
    if (alphaMask[i] < ALPHA_THRESHOLD) continue;
    const r = pixels[i * 3];
    const g = pixels[i * 3 + 1];
    const b = pixels[i * 3 + 2];
    const stats = getColorStats(r, g, b);
    if (stats.hue === null || hueDistance(stats.hue, target.hue!) > 15
      || stats.saturation < 0.5 || stats.luminance < 45 || stats.luminance > 225) continue;
    const rgb = (r << 16) | (g << 8) | b;
    counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
    matchingPixels++;
  }

  let mostCommon = 0;
  let support = 0;
  for (const [rgb, count] of counts) {
    if (count > support) {
      mostCommon = rgb;
      support = count;
    }
  }
  // A recurring exact source color identifies a flat accent. Gradients and
  // shaded art have no strong mode, so keep their quantized palette colors.
  if (support < Math.max(24, matchingPixels * 0.15)) return colors;
  const restored = `#${mostCommon.toString(16).padStart(6, '0')}`;
  return colors.map((hex, index) => index === accentIndex ? restored : hex);
}

function buildSaturatedLogoSourceHueMask(
  pixels: Uint8Array,
  alphaMask: Uint8Array,
  assignment: Uint8Array,
  width: number,
  height: number,
  colorIndex: number,
  target: ColorStats | undefined,
): Buffer | null {
  if (!target || target.hue === null || target.saturation < 0.32 || target.luminance < 20 || target.luminance > 210) {
    return null;
  }

  const mask = Buffer.alloc(width * height, 255);
  let sourcePixels = 0;
  let assignedPixels = 0;

  for (let i = 0; i < width * height; i++) {
    const assignedColor = assignment[i];
    if (assignedColor === colorIndex) assignedPixels++;
    if (alphaMask[i] < ALPHA_THRESHOLD) continue;
    if (assignedColor !== colorIndex) {
      const x = i % width;
      const y = Math.floor(i / width);
      const touchesTarget =
        (x > 0 && assignment[i - 1] === colorIndex)
        || (x < width - 1 && assignment[i + 1] === colorIndex)
        || (y > 0 && assignment[i - width] === colorIndex)
        || (y < height - 1 && assignment[i + width] === colorIndex);
      if (assignedColor !== 255 || !touchesTarget) continue;
    }
    const stats = sourcePixelStats(pixels, i);
    if (
      stats.hue === null
      || hueDistance(stats.hue, target.hue) > 32
      || stats.saturation < 0.12
      || stats.luminance > 245
      || (assignedColor === 255 && stats.luminance < target.luminance * 0.72)
    ) {
      continue;
    }
    mask[i] = 0;
    sourcePixels++;
  }

  if (sourcePixels < Math.max(24, assignedPixels * 0.45)) return null;

  removeSmallMaskComponents(mask, width, height, Math.max(12, Math.round(width * height * 0.000025)));
  fillSmallMaskHoles(mask, width, height, Math.max(18, Math.round(width * height * 0.000035)));

  return mask.includes(0) ? mask : null;
}

function localLuminanceSpread(
  pixels: Uint8Array,
  alphaMask: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number,
): number {
  let minLum = Infinity;
  let maxLum = -Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= height) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      if (nx < 0 || nx >= width) continue;
      const index = ny * width + nx;
      if (alphaMask[index] < ALPHA_THRESHOLD) continue;
      const stats = sourcePixelStats(pixels, index);
      minLum = Math.min(minLum, stats.luminance);
      maxLum = Math.max(maxLum, stats.luminance);
    }
  }
  return Number.isFinite(minLum) && Number.isFinite(maxLum) ? maxLum - minLum : 0;
}

function absorbOverlappingLogoAntialiasColorsIntoBlack(
  assignment: Uint8Array,
  width: number,
  height: number,
  paletteStats: readonly ColorStats[],
  isBlackIdx: readonly boolean[],
  isWhiteIdx: readonly boolean[],
): void {
  const blackIndex = largestColorIndex(assignment, isBlackIdx);
  if (blackIndex === null) return;

  const blackBounds = boundsForColor(assignment, width, height, blackIndex);
  if (!blackBounds) return;
  const blackWidth = Math.max(1, blackBounds.maxX - blackBounds.minX + 1);
  const blackHeight = Math.max(1, blackBounds.maxY - blackBounds.minY + 1);

  const counts = new Array(paletteStats.length).fill(0);
  let total = 0;
  for (const color of assignment) {
    if (color === 255) continue;
    counts[color]++;
    total++;
  }
  if (total === 0) return;

  const aliasColorIndices: number[] = [];
  for (let color = 0; color < paletteStats.length; color++) {
    if (color === blackIndex || isBlackIdx[color] || isWhiteIdx[color]) continue;
    if (counts[color] / total >= 0.06) continue;

    const stats = paletteStats[color];
    if (!stats) continue;
    if (stats.luminance < 30 || stats.saturation >= 0.6) continue;
    if (stats.saturation >= 0.24 && stats.chroma >= 32) continue;

    const colorBounds = boundsForColor(assignment, width, height, color);
    if (!colorBounds) continue;

    const colorWidth = Math.max(1, colorBounds.maxX - colorBounds.minX + 1);
    const colorHeight = Math.max(1, colorBounds.maxY - colorBounds.minY + 1);
    const overlapArea = boundsOverlapArea(blackBounds, colorBounds);
    const colorArea = colorWidth * colorHeight;
    const widthRatio = colorWidth / blackWidth;
    const heightRatio = colorHeight / blackHeight;

    if (overlapArea / colorArea < 0.72 || widthRatio < 0.55 || heightRatio < 0.55) continue;

    aliasColorIndices.push(color);
  }

  preserveBlackRegionSeparationWhileMergingAliases(assignment, width, height, aliasColorIndices, blackIndex);
}

function collapseFlatWordmarkAliasColors(
  assignment: Uint8Array,
  width: number,
  height: number,
  paletteStats: readonly ColorStats[],
  threadColors: string[],
  isBlackIdx: readonly boolean[],
  isWhiteIdx: readonly boolean[],
  sourcePixels: Uint8Array,
  alphaMask: Uint8Array,
): void {
  const blackIndex = largestColorIndex(assignment, isBlackIdx);
  if (blackIndex === null) return;

  const counts = new Array(paletteStats.length).fill(0);
  let total = 0;
  for (const color of assignment) {
    if (color === 255) continue;
    counts[color]++;
    total++;
  }
  if (total === 0) return;

  const darkNeutral = paletteStats.map((stats, index) => {
    return !isWhiteIdx[index]
      && (isBlackIdx[index] || (stats.luminance <= 70 && stats.saturation < 0.18));
  });
  const darkTotal = counts.reduce((sum, count, index) => darkNeutral[index] ? sum + count : sum, 0);
  const chromaticTotal = counts.reduce((sum, count, index) => {
    const stats = paletteStats[index];
    return stats.hue !== null && stats.saturation >= 0.25 && stats.chroma >= 32 ? sum + count : sum;
  }, 0);

  if (darkTotal / total < 0.6 || chromaticTotal / total > 0.22) return;

  const aliasColorIndices = darkNeutral
    .map((isDarkNeutral, index) => isDarkNeutral && index !== blackIndex && counts[index] > 0 ? index : -1)
    .filter(index => index !== -1);
  preserveBlackRegionSeparationWhileMergingAliases(assignment, width, height, aliasColorIndices, blackIndex);

  const accentIndices = paletteStats
    .map((stats, index) => ({ stats, index, count: counts[index] }))
    .filter(({ stats, index, count }) => {
      return count > 0
        && !darkNeutral[index]
        && !isWhiteIdx[index]
        && stats.hue !== null
        && stats.saturation >= 0.25
        && stats.chroma >= 32;
    });
  if (accentIndices.length < 2) return;

  const target = accentIndices.reduce((best, candidate) => {
    if (candidate.count !== best.count) return candidate.count > best.count ? candidate : best;
    return candidate.stats.luminance < best.stats.luminance ? candidate : best;
  });
  const targetHue = target.stats.hue;
  if (targetHue === null) return;
  if (accentIndices.some(candidate => candidate.stats.hue === null || hueDistance(candidate.stats.hue, targetHue) > 32)) return;

  threadColors[target.index] = restoreFlatLogoAccentColor(
    [threadColors[target.index]], sourcePixels, alphaMask,
  )[0];

  for (let i = 0; i < assignment.length; i++) {
    const color = assignment[i];
    if (color === 255 || color === target.index) continue;
    const stats = paletteStats[color];
    if (stats.hue === null || stats.saturation < 0.25 || stats.chroma < 32) continue;
    if (hueDistance(stats.hue, targetHue) <= 32) assignment[i] = target.index;
  }
}

function collapseFlatLogoNeutralFringeIntoChromaticForeground(
  assignment: Uint8Array,
  width: number,
  height: number,
  paletteStats: readonly ColorStats[],
  isWhiteIdx: readonly boolean[],
): void {
  const counts = new Array(paletteStats.length).fill(0);
  let total = 0;
  for (const color of assignment) {
    if (color === 255) continue;
    counts[color]++;
    total++;
  }
  if (total === 0) return;

  const foreground = paletteStats
    .map((stats, index) => ({ stats, index, count: counts[index] }))
    .filter(({ stats, index, count }) => (
      count > 0
      && !isWhiteIdx[index]
      && stats.hue !== null
      && stats.saturation >= 0.25
      && stats.chroma >= 32
    ))
    .sort((a, b) => b.count - a.count)[0];
  if (!foreground) return;

  const foregroundBounds = boundsForColor(assignment, width, height, foreground.index);
  if (!foregroundBounds) return;

  for (let color = 0; color < paletteStats.length; color++) {
    if (color === foreground.index || isWhiteIdx[color] || counts[color] === 0) continue;
    if (counts[color] / total > 0.2) continue;

    const stats = paletteStats[color];
    const isNeutralOrTintedFringe = stats.saturation < 0.24 || stats.chroma < 32;
    if (!isNeutralOrTintedFringe || stats.luminance < 90 || stats.luminance > 235) continue;

    const colorBounds = boundsForColor(assignment, width, height, color);
    if (!colorBounds) continue;
    const colorArea = Math.max(1, (colorBounds.maxX - colorBounds.minX + 1) * (colorBounds.maxY - colorBounds.minY + 1));
    if (boundsOverlapArea(foregroundBounds, colorBounds) / colorArea < 0.6) continue;
    for (let i = 0; i < assignment.length; i++) {
      if (assignment[i] === color) assignment[i] = foreground.index;
    }
  }
}

function dropOpaqueFlatLogoWhiteFabricPixels(
  assignment: Uint8Array,
  width: number,
  height: number,
  paletteStats: readonly ColorStats[],
  isWhiteIdx: readonly boolean[],
): void {
  const counts = new Array(paletteStats.length).fill(0);
  let total = 0;
  for (const color of assignment) {
    if (color === 255) continue;
    counts[color]++;
    total++;
  }
  if (total === 0) return;

  const hasChromaticForeground = paletteStats.some((stats, index) => (
    counts[index] / total >= 0.08
    && !isWhiteIdx[index]
    && stats.hue !== null
    && stats.saturation >= 0.25
    && stats.chroma >= 32
  ));
  if (!hasChromaticForeground) return;

  const edgeQueue: number[] = [];
  const enqueueEdgeWhite = (index: number) => {
    const color = assignment[index];
    if (color === 255 || !isWhiteIdx[color]) return;
    assignment[index] = 255;
    edgeQueue.push(index);
  };

  for (let x = 0; x < width; x++) {
    enqueueEdgeWhite(x);
    enqueueEdgeWhite((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    enqueueEdgeWhite(y * width);
    enqueueEdgeWhite(y * width + width - 1);
  }

  for (let cursor = 0; cursor < edgeQueue.length; cursor++) {
    const index = edgeQueue[cursor];
    const x = index % width;
    const y = Math.floor(index / width);
    for (let dy = -1; dy <= 1; dy++) {
      const nextY = y + dy;
      if (nextY < 0 || nextY >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nextX = x + dx;
        if (nextX < 0 || nextX >= width) continue;
        enqueueEdgeWhite(nextY * width + nextX);
      }
    }
  }

  const maxEnclosedCounterPixels = Math.max(24, Math.round(width * height * 0.0001));
  const visited = new Uint8Array(assignment.length);
  const neighbors = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0],           [1, 0],
    [-1, 1],  [0, 1],  [1, 1],
  ] as const;
  for (let start = 0; start < assignment.length; start++) {
    const startColor = assignment[start];
    if (visited[start] || startColor === 255 || !isWhiteIdx[startColor]) continue;
    const component: number[] = [];
    const stack = [start];
    const boundaryColors = new Map<number, number>();
    visited[start] = 1;
    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      const x = current % width;
      const y = Math.floor(current / width);
      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        const nextColor = assignment[next];
        if (nextColor !== 255 && isWhiteIdx[nextColor]) {
          if (!visited[next]) {
            visited[next] = 1;
            stack.push(next);
          }
        } else if (nextColor !== 255) {
          boundaryColors.set(nextColor, (boundaryColors.get(nextColor) ?? 0) + 1);
        }
      }
    }
    if (boundaryColors.size !== 1) continue;
    const [enclosingColor] = boundaryColors.keys();
    const enclosedColorStats = paletteStats[enclosingColor];
    const enclosedByDarkInk = enclosedColorStats?.luminance <= 80
      && enclosedColorStats.saturation < 0.18;
    if (component.length > maxEnclosedCounterPixels && !enclosedByDarkInk) continue;
    for (const index of component) assignment[index] = 255;
  }
}

function collapseMonochromeLogoAliasColors(
  assignment: Uint8Array,
  paletteStats: readonly ColorStats[],
  isWhiteIdx: readonly boolean[],
): boolean {
  let total = 0;
  let chromaticTotal = 0;
  for (const color of assignment) {
    if (color === 255 || color >= paletteStats.length) continue;
    total++;
    const stats = paletteStats[color];
    if (stats.hue !== null && stats.saturation >= 0.22 && stats.chroma >= 24) chromaticTotal++;
  }
  if (total === 0) return false;
  if (chromaticTotal / total > 0.08) return false;
  return collapseDominantNeutralLogoAliases(assignment, paletteStats, isWhiteIdx);
}

function collapseTransparentLogoFringeColors(
  assignment: Uint8Array,
  paletteStats: readonly ColorStats[],
  alphaMask: Uint8Array,
): void {
  const counts = new Array(paletteStats.length).fill(0);
  const translucentCounts = new Array(paletteStats.length).fill(0);
  for (let i = 0; i < assignment.length; i++) {
    const color = assignment[i];
    if (color === 255) continue;
    counts[color]++;
    if (alphaMask[i] < 250) translucentCounts[color]++;
  }

  const remap = new Map<number, number>();
  for (let candidate = 0; candidate < paletteStats.length; candidate++) {
    if (counts[candidate] < 16 || translucentCounts[candidate] / counts[candidate] < 0.8) continue;
    const fringe = paletteStats[candidate];
    if (fringe.hue === null || fringe.saturation < 0.2) continue;
    const core = paletteStats
      .map((stats, index) => ({ stats, index }))
      .filter(({ stats, index }) => index !== candidate
        && counts[index] > counts[candidate] * 50
        && stats.hue !== null
        && hueDistance(stats.hue, fringe.hue!) <= 15
        && stats.luminance < fringe.luminance - 20
        && stats.saturation > fringe.saturation + 0.2)
      .sort((a, b) => counts[b.index] - counts[a.index])[0];
    if (core) remap.set(candidate, core.index);
  }
  if (remap.size === 0) return;
  for (let i = 0; i < assignment.length; i++) {
    assignment[i] = remap.get(assignment[i]) ?? assignment[i];
  }
}

function collapseSameHueLogoAliasColors(
  assignment: Uint8Array,
  width: number,
  height: number,
  palette: readonly number[][],
  paletteStats: readonly ColorStats[],
  isWhiteIdx: readonly boolean[],
  sourcePixels: Uint8Array,
): void {
  const counts = new Array(paletteStats.length).fill(0);
  const sourceSupportCounts = new Array(paletteStats.length).fill(0);
  let total = 0;
  const saturatedIndices: number[] = [];
  for (let color = 0; color < paletteStats.length; color++) {
    const stats = paletteStats[color];
    if (
      !isWhiteIdx[color]
      && stats.hue !== null
      && stats.saturation >= 0.28
      && stats.chroma >= 28
      && stats.luminance >= 20
      && stats.luminance <= 230
    ) {
      saturatedIndices.push(color);
    }
  }

  for (let i = 0; i < assignment.length; i++) {
    const color = assignment[i];
    if (color !== 255) {
      counts[color]++;
      total++;
    }

    const pixelIndex = i * 3;
    const r = sourcePixels[pixelIndex];
    const g = sourcePixels[pixelIndex + 1];
    const b = sourcePixels[pixelIndex + 2];
    for (const candidate of saturatedIndices) {
      const [cr, cg, cb] = palette[candidate];
      const dr = r - cr;
      const dg = g - cg;
      const db = b - cb;
      if (dr * dr + dg * dg + db * db <= 12 * 12 * 3) {
        sourceSupportCounts[candidate]++;
      }
    }
  }
  if (total === 0) return;

  const saturated = paletteStats
    .map((stats, index) => ({ stats, index, count: counts[index] }))
    .filter(({ stats, index, count }) => {
      return count > 0 && saturatedIndices.includes(index);
    });
  if (saturated.length < 2) return;

  const sorted = [...saturated].sort((a, b) => {
    if (a.count !== b.count) return b.count - a.count;
    return b.stats.saturation - a.stats.saturation;
  });
  const maxAliasHueDistance = 20;
  const minSourceSupportCount = Math.max(28, Math.round(total * 0.0018));
  const consumed = new Set<number>();
  const minClusterCount = Math.max(8, Math.round(total * 0.004));

  for (const seed of sorted) {
    if (consumed.has(seed.index) || seed.stats.hue === null) continue;

    const sameHue = saturated.filter(candidate => {
      return !consumed.has(candidate.index)
        && candidate.stats.hue !== null
          && hueDistance(candidate.stats.hue, seed.stats.hue!) <= maxAliasHueDistance;
    });
    const sameHueCount = sameHue.reduce((sum, candidate) => sum + candidate.count, 0);
    if (sameHue.length < 2 || sameHueCount < minClusterCount) continue;

    const target = sameHue.reduce((best, candidate) => {
      if (sourceSupportCounts[candidate.index] !== sourceSupportCounts[best.index]) {
        return sourceSupportCounts[candidate.index] > sourceSupportCounts[best.index] ? candidate : best;
      }
      if (candidate.count !== best.count) return candidate.count > best.count ? candidate : best;
      if (candidate.stats.saturation !== best.stats.saturation) {
        return candidate.stats.saturation > best.stats.saturation ? candidate : best;
      }
      return candidate.stats.luminance < best.stats.luminance ? candidate : best;
    });
    const targetHue = target.stats.hue;
    if (targetHue === null || target.count / sameHueCount < 0.34) continue;

    const targetBounds = boundsForColor(assignment, width, height, target.index);
    const targetArea = targetBounds
      ? (targetBounds.maxX - targetBounds.minX + 1) * (targetBounds.maxY - targetBounds.minY + 1)
      : 0;
    const aliasIndices = new Set(sameHue.flatMap(candidate => {
      if (candidate.index === target.index || candidate.stats.hue === null) return [];
      if (hueDistance(candidate.stats.hue, targetHue) > maxAliasHueDistance) return [];
      const candidateBounds = boundsForColor(assignment, width, height, candidate.index);
      const candidateArea = candidateBounds
        ? (candidateBounds.maxX - candidateBounds.minX + 1) * (candidateBounds.maxY - candidateBounds.minY + 1)
        : 0;
      const overlapArea = targetBounds && candidateBounds
        ? boundsOverlapArea(targetBounds, candidateBounds)
        : 0;
      const overlapRatio = overlapArea / Math.max(1, Math.min(targetArea, candidateArea));
      // Keep well-supported deep ink separate from a nearby dark fill. Their
      // shared hue and overlapping bounds can otherwise make real contours
      // look like duplicate anti-alias shades.
      const isSupportedDarkContour = candidate.stats.luminance < 48
        && target.stats.luminance >= candidate.stats.luminance + 8
        && target.stats.luminance < 80
        && candidate.count >= Math.max(minClusterCount, total * 0.01)
        && sourceSupportCounts[candidate.index] >= minSourceSupportCount;
      if (isSupportedDarkContour) return [];
      // An embedded shade made from many source colors is a gradient, while
      // a deliberate flat accent has one dominant source color.
      const possibleEmbeddedShade = candidate.count <= target.count * 0.4
        && overlapRatio >= 0.9
        && Math.abs(candidate.stats.luminance - target.stats.luminance) <= 25
        && hueDistance(candidate.stats.hue, targetHue) <= 12
        && colorDistanceSq(
          palette[candidate.index][0], palette[candidate.index][1], palette[candidate.index][2],
          palette[target.index][0], palette[target.index][1], palette[target.index][2],
        ) <= 4500;
      let isEmbeddedGradientShade = false;
      if (possibleEmbeddedShade && sourceSupportCounts[candidate.index] >= minSourceSupportCount) {
        const sourceBins = new Uint32Array(32 ** 3);
        let largestBin = 0;
        for (let pixel = 0; pixel < assignment.length; pixel++) {
          if (assignment[pixel] !== candidate.index) continue;
          const offset = pixel * 3;
          const bin = ((sourcePixels[offset] >> 3) << 10)
            | ((sourcePixels[offset + 1] >> 3) << 5)
            | (sourcePixels[offset + 2] >> 3);
          largestBin = Math.max(largestBin, ++sourceBins[bin]);
        }
        isEmbeddedGradientShade = largestBin < candidate.count * 0.6;
      }
      const overlappingFlatAlias = overlapRatio >= 0.95
        && candidate.count <= target.count * 0.5
        && candidateArea >= targetArea * 0.18
        && hueDistance(candidate.stats.hue, targetHue) <= 10;
      if (
        sourceSupportCounts[candidate.index] >= minSourceSupportCount
        && !isEmbeddedGradientShade
        && !overlappingFlatAlias
      ) return [];
      return candidate.count < target.count * 0.5 || overlapRatio >= 0.75
        ? [candidate.index]
        : [];
    }));
    if (aliasIndices.size === 0) continue;

    for (const candidate of sameHue) consumed.add(candidate.index);
    for (let i = 0; i < assignment.length; i++) {
      const color = assignment[i];
      if (color !== 255 && aliasIndices.has(color)) assignment[i] = target.index;
    }
  }
}

function consolidateSingleHueLogoPalette(colors: string[]): string[] {
  const entries = colors.map(hex => {
    const [r, g, b] = hexToRgb(hex);
    return { hex, stats: getColorStats(r, g, b) };
  });
  const ink = entries.filter(entry => entry.stats.luminance < 220);
  if (
    ink.length < 6
    || ink.some(entry => entry.stats.hue === null || entry.stats.saturation < 0.2)
  ) {
    return colors;
  }

  const referenceHue = ink[0].stats.hue!;
  if (ink.some(entry => hueDistance(entry.stats.hue!, referenceHue) > 25)) return colors;

  const sorted = [...ink].sort((a, b) => a.stats.luminance - b.stats.luminance);
  const gaps = sorted.slice(1).map((entry, index) => ({
    after: index,
    size: entry.stats.luminance - sorted[index].stats.luminance,
  })).sort((a, b) => b.size - a.size);
  if (gaps.length < 2 || gaps[1].size < 18) return colors;

  const [firstCut, secondCut] = gaps.slice(0, 2).map(gap => gap.after + 1).sort((a, b) => a - b);
  const bands = [
    sorted.slice(0, firstCut),
    sorted.slice(firstCut, secondCut),
    sorted.slice(secondCut),
  ];
  const representatives = bands.map(band => {
    const middle = (band[0].stats.luminance + band[band.length - 1].stats.luminance) / 2;
    return [...band].sort((a, b) => (
      Math.abs(a.stats.luminance - middle) - Math.abs(b.stats.luminance - middle)
      || b.stats.saturation - a.stats.saturation
    ))[0].hex;
  });
  return [...representatives, ...entries.filter(entry => entry.stats.luminance >= 220).map(entry => entry.hex)];
}

function inferFlatMultiInkLogoPalette(
  colors: string[],
  pixels: Uint8Array,
  alphaMask: Uint8Array,
): string[] | null {
  if (colors.length < 4) return null;
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  let inkPixels = 0;
  for (let i = 0; i < alphaMask.length; i += 2) {
    if (alphaMask[i] < ALPHA_THRESHOLD) continue;
    const r = pixels[i * 3];
    const g = pixels[i * 3 + 1];
    const b = pixels[i * 3 + 2];
    const stats = getColorStats(r, g, b);
    if (stats.luminance >= 210 || stats.saturation < 0.2) continue;
    inkPixels++;
    const key = (r >> 4 << 8) | (g >> 4 << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bucket.count++;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }
  if (inkPixels < 200) return null;
  // Small flat logo inks often appear only as outlines or highlight strokes.
  // Keep a color once it has stable source support instead of requiring it to
  // occupy 2.5% of all foreground ink (which drops accents like the gold trim
  // on the Westlake Thunder mark).
  const minimumSupport = Math.max(40, inkPixels * 0.005);
  const candidates = [...buckets.values()]
    .filter(bucket => bucket.count >= minimumSupport)
    .sort((a, b) => b.count - a.count)
    .map(bucket => [bucket.r, bucket.g, bucket.b].map(sum => Math.round(sum / bucket.count)) as [number, number, number]);
  const isBlend = (candidate: number[], start: number[], end: number[]): boolean => {
    const direction = end.map((channel, index) => channel - start[index]);
    const observed = candidate.map((channel, index) => channel - start[index]);
    const denominator = direction.reduce((sum, channel) => sum + channel * channel, 0);
    const ratio = observed.reduce((sum, channel, index) => sum + channel * direction[index], 0) / denominator;
    const residual = Math.hypot(...observed.map((channel, index) => channel - ratio * direction[index]));
    return ratio > 0.1 && ratio < 0.98 && residual < 22;
  };
  const white = [255, 255, 255];
  const cores: [number, number, number][] = [];
  for (const candidate of candidates) {
    if (cores.some(core => colorDistanceSq(...candidate, ...core) < 50 * 50 || isBlend(candidate, white, core))) continue;
    cores.push(candidate);
  }
  if (cores.length < 2 || cores.length > 6) return null;
  // Artwork with several inks plus neutral shades often uses those shades as
  // intentional fills. Leave its existing palette intact rather than
  // treating every light region as antialiasing around a darker ink.
  if (cores.length >= 4 && colors.filter(hex => {
    const stats = getColorStats(...hexToRgb(hex));
    return stats.luminance < 245 && stats.saturation < 0.15;
  }).length >= 2) return null;

  // Preserve accents that have meaningful source-pixel support. Palette
  // estimates can contain colors that never occur in the source, especially
  // where two inks meet, so inspect source buckets instead of those estimates.
  const explainedByInk = (rgb: [number, number, number]): boolean =>
    cores.some(core => colorDistanceSq(...rgb, ...core) < 65 * 65 || isBlend(rgb, white, core))
    || cores.some((core, index) => cores.slice(index + 1).some(other => isBlend(rgb, core, other)));
  const unmatched = [...buckets.values()].some(bucket =>
    bucket.count >= Math.max(20, inkPixels * 0.005)
    && !explainedByInk([bucket.r, bucket.g, bucket.b].map(sum => Math.round(sum / bucket.count)) as [number, number, number]));
  return unmatched ? null : cores.map(rgb => `#${rgb.map(channel => channel.toString(16).padStart(2, '0')).join('')}`);
}


function inferCompactSingleHueLogoPalette(
  colors: string[],
  pixels: Uint8Array,
  alphaMask: Uint8Array,
): string[] | null {
  if (colors.length < 7 || !colors.some(hex => {
    const [r, g, b] = hexToRgb(hex);
    return getColorStats(r, g, b).luminance >= 220;
  })) return null;

  const entries = colors.map(hex => {
    const rgb = hexToRgb(hex);
    return { hex, rgb, stats: getColorStats(...rgb) };
  });
  const support = new Array(entries.length).fill(0);
  let inkPixels = 0;
  for (let i = 0; i < alphaMask.length; i++) {
    if (alphaMask[i] < ALPHA_THRESHOLD) continue;
    const r = pixels[i * 3];
    const g = pixels[i * 3 + 1];
    const b = pixels[i * 3 + 2];
    if (getColorStats(r, g, b).luminance >= 220) continue;
    inkPixels++;
    let nearest = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let j = 0; j < entries.length; j++) {
      const [cr, cg, cb] = entries[j].rgb;
      const distance = colorDistanceSq(r, g, b, cr, cg, cb);
      if (distance < bestDistance) {
        nearest = j;
        bestDistance = distance;
      }
    }
    support[nearest]++;
  }
  if (inkPixels === 0) return null;

  const chromaticIndices = entries.flatMap((entry, index) =>
    entry.stats.luminance < 210 && entry.stats.saturation >= 0.2 && entry.stats.hue !== null
      ? [index]
      : [],
  );
  if (chromaticIndices.length < 6) return null;
  const dominant = chromaticIndices.reduce((best, index) => support[index] > support[best] ? index : best);
  const dominantHue = entries[dominant].stats.hue!;
  const sameHue = chromaticIndices.filter(index => hueDistance(entries[index].stats.hue!, dominantHue) <= 25);
  const sameHueSupport = sameHue.reduce((total, index) => total + support[index], 0);
  if (sameHue.length < 6 || sameHueSupport / inkPixels < 0.65) return null;

  const neutralDarkSupport = entries.reduce((total, entry, index) =>
    total + (entry.stats.luminance < 100 && !sameHue.includes(index) ? support[index] : 0), 0);
  if (neutralDarkSupport / inkPixels > 0.08) return null;

  const sorted = sameHue.sort((a, b) => entries[a].stats.luminance - entries[b].stats.luminance);
  const gaps = sorted.slice(1).map((index, position) => (
    entries[index].stats.luminance - entries[sorted[position]].stats.luminance
  )).sort((a, b) => b - a);
  if (gaps.length < 2 || gaps[1] < 15) return null;
  const darkest = entries[sorted[0]].stats.luminance;
  const lightest = entries[sorted[sorted.length - 1]].stats.luminance;
  const tonalRange = lightest - darkest;
  if (tonalRange < 90) return null;
  const darkLimit = darkest + tonalRange * 0.35;
  const lightLimit = lightest - tonalRange * 0.12;
  const bands = [
    sorted.filter(index => entries[index].stats.luminance <= darkLimit),
    sorted.filter(index => entries[index].stats.luminance > darkLimit && entries[index].stats.luminance < lightLimit),
    sorted.filter(index => entries[index].stats.luminance >= lightLimit),
  ];
  if (bands.some(band => band.length === 0)) return null;
  return bands.map((band, bandIndex) => {
    const representative = bandIndex === 1
      ? band.reduce((best, index) => (
        entries[index].stats.saturation > entries[best].stats.saturation ? index : best
      ))
      : band.reduce((best, index) => support[index] > support[best] ? index : best);
    return entries[representative].hex;
  });
}

function collapseSingleHueLogoAssignment(
  assignment: Uint8Array,
  threadColors: string[],
): void {
  const used = new Set<number>();
  for (const index of assignment) {
    if (index !== 255) used.add(index);
  }
  const activeIndices = [...used].sort((a, b) => a - b);
  const activeColors = activeIndices.map(index => threadColors[index]);
  const consolidated = consolidateSingleHueLogoPalette(activeColors);
  if (consolidated.length >= activeColors.length) return;

  const representatives = consolidated
    .map(hex => threadColors.findIndex(color => color.toLowerCase() === hex.toLowerCase()))
    .filter(index => index >= 0);
  const remap = new Map<number, number>();
  for (const index of activeIndices) {
    const [r, g, b] = hexToRgb(threadColors[index]);
    const stats = getColorStats(r, g, b);
    if (stats.luminance >= 220) continue;
    const candidates = representatives.filter(candidate => {
      const [cr, cg, cb] = hexToRgb(threadColors[candidate]);
      return getColorStats(cr, cg, cb).luminance < 220;
    });
    if (candidates.length === 0) continue;
    const target = candidates.reduce((best, candidate) => {
      const [br, bg, bb] = hexToRgb(threadColors[best]);
      const [cr, cg, cb] = hexToRgb(threadColors[candidate]);
      return colorDistanceSq(r, g, b, cr, cg, cb) < colorDistanceSq(r, g, b, br, bg, bb)
        ? candidate
        : best;
    });
    remap.set(index, target);
  }
  for (let i = 0; i < assignment.length; i++) {
    const target = remap.get(assignment[i]);
    if (target !== undefined) assignment[i] = target;
  }
}

function largestColorIndex(assignment: Uint8Array, predicate: readonly boolean[]): number | null {
  const counts = new Array(predicate.length).fill(0);
  for (const color of assignment) {
    if (color === 255 || !predicate[color]) continue;
    counts[color]++;
  }

  let bestIndex: number | null = null;
  let bestCount = 0;
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] > bestCount) {
      bestCount = counts[i];
      bestIndex = i;
    }
  }
  return bestIndex;
}

function boundsForColor(
  assignment: Uint8Array,
  width: number,
  height: number,
  color: number,
): Bounds | null {
  const bounds: Bounds = { minX: width, minY: height, maxX: -1, maxY: -1 };
  for (let i = 0; i < assignment.length; i++) {
    if (assignment[i] !== color) continue;
    const x = i % width;
    const y = (i - x) / width;
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
  }
  return bounds.maxX >= bounds.minX && bounds.maxY >= bounds.minY ? bounds : null;
}

function boundsOverlapArea(a: Bounds, b: Bounds): number {
  const width = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) + 1);
  const height = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) + 1);
  return width * height;
}

function absorbSmallCoolOrLightIslandsIntoDarkRegions(
  assignment: Uint8Array,
  width: number,
  height: number,
  paletteStats: readonly ColorStats[],
  isWhiteIdx: readonly boolean[],
  isDarkTargetIdx: readonly boolean[],
  maxPixels: number,
  minDarkBoundaryRatio: number,
  whiteMaxPixels: number,
): void {
  const visited = new Uint8Array(assignment.length);
  const neighbors = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0],           [1, 0],
    [-1, 1],  [0, 1],  [1, 1],
  ] as const;

  for (let i = 0; i < assignment.length; i++) {
    const color = assignment[i];
    if (
      visited[i]
      || !isCoolOrLightDarkRegionIsland(color, paletteStats, isWhiteIdx, isDarkTargetIdx)
    ) {
      continue;
    }

    const component: number[] = [];
    const stack = [i];
    const darkVotes = new Map<number, number>();
    let boundaryVotes = 0;
    let darkBoundaryVotes = 0;
    visited[i] = 1;

    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      const x = current % width;
      const y = (current - x) / width;

      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
          boundaryVotes++;
          continue;
        }

        const next = ny * width + nx;
        const nextColor = assignment[next];
        if (nextColor === color) {
          if (!visited[next]) {
            visited[next] = 1;
            stack.push(next);
          }
          continue;
        }

        boundaryVotes++;
        if (nextColor !== 255 && isDarkTargetIdx[nextColor]) {
          darkBoundaryVotes++;
          darkVotes.set(nextColor, (darkVotes.get(nextColor) ?? 0) + 1);
        }
      }
    }

    if (component.length > maxPixels || boundaryVotes === 0) continue;
    // White features (eye sclera, teeth, glove highlights) need stronger
    // protection than generic cool/light islands. Use a tighter cap so a
    // squinted-eye sclera ringed by black eyelashes survives, while small
    // accidental white speckles in dark clothing still get absorbed.
    if (isWhiteIdx[color] && component.length > whiteMaxPixels) continue;
    if (darkBoundaryVotes / boundaryVotes < minDarkBoundaryRatio) continue;

    let replacement: number | null = null;
    let bestVotes = 0;
    for (const [candidate, votes] of darkVotes) {
      if (votes > bestVotes) {
        replacement = candidate;
        bestVotes = votes;
      }
    }
    if (replacement === null) continue;

    for (const index of component) {
      assignment[index] = replacement;
    }
  }
}

function extractPathD(pathElement: string): string | null {
  return pathElement.match(/\bd\s*=\s*"([^"]*)"/i)?.[1] ?? null;
}

function readPathAttribute(pathElement: string, name: string): string | undefined {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return pathElement.match(new RegExp(`\\b${escapedName}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
}

function readSourceRegionRole(pathElement: string): EmbroiderySvgSourceRegionRole | undefined {
  const role = readPathAttribute(pathElement, EMBROIDERY_SVG_ATTR.sourceRegionRole);
  return role && (Object.values(EMBROIDERY_SOURCE_REGION_ROLE) as string[]).includes(role)
    ? role as EmbroiderySvgSourceRegionRole
    : undefined;
}

function readStitchRole(pathElement: string): EmbroiderySvgStitchRole | undefined {
  const role = readPathAttribute(pathElement, EMBROIDERY_SVG_ATTR.stitchRole);
  return role && (Object.values(EMBROIDERY_STITCH_ROLE) as string[]).includes(role)
    ? role as EmbroiderySvgStitchRole
    : undefined;
}

function hasStitchRole(pathElement: string, role: EmbroiderySvgStitchRole): boolean {
  return readStitchRole(pathElement) === role;
}

function copySourceRegionProvenance(sourcePathElement: string, generatedPathElement: string): string {
  const sourceRegionId = readPathAttribute(sourcePathElement, EMBROIDERY_SVG_ATTR.sourceRegionId);
  const sourceRegionIds = readPathAttribute(sourcePathElement, EMBROIDERY_SVG_ATTR.sourceRegionIds)
    ?.split(/\s+/)
    .map((value) => value.trim())
    .filter(Boolean);
  const sourceRegionRole = readSourceRegionRole(sourcePathElement);

  if (sourceRegionId && sourceRegionRole) return markSourceRegionPath(generatedPathElement, sourceRegionId, sourceRegionRole);
  if (sourceRegionIds && sourceRegionIds.length > 0) return markSourceRegionGroupPath(generatedPathElement, sourceRegionIds, sourceRegionRole);
  if (sourceRegionId) return addEmbroiderySvgAttribute(generatedPathElement, EMBROIDERY_SVG_ATTR.sourceRegionId, sourceRegionId);
  return generatedPathElement;
}

function appendPathDataToFirstPath(pathMarkup: string, appendedPathData: string): string {
  if (!appendedPathData.trim()) return pathMarkup;
  return pathMarkup.replace(/(<path\b[^>]*\bd\s*=\s*")([^"]*)(")/i, (_match, prefix: string, pathData: string, suffix: string) => {
    return `${prefix}${pathData.trim()} ${appendedPathData.trim()}${suffix}`;
  });
}

function splitPathElementSubpaths(pathElement: string): string[] {
  const d = extractPathD(pathElement);
  if (!d) return [pathElement];
  const subpaths = splitSvgSubpaths(d);
  if (subpaths.length <= 1) return [pathElement];
  return subpaths.map(subpath => pathElement.replace(/\bd\s*=\s*"[^"]*"/i, `d="${subpath}"`));
}

function splitSvgSubpaths(d: string): string[] {
  return d.split(/(?=M)/g).map(part => part.trim()).filter(Boolean);
}

function buildSmallLogoAccentOverlayMask({
  assignment,
  width,
  height,
  targetColor,
  minPixels,
  maxPixels,
  maxDimensionPixels,
  isDarkNeighbor,
}: {
  assignment: Uint8Array;
  width: number;
  height: number;
  targetColor: number;
  minPixels: number;
  maxPixels: number;
  maxDimensionPixels: number;
  isDarkNeighbor: (color: number) => boolean;
}): Buffer | null {
  const visited = new Uint8Array(assignment.length);
  const overlayMask = Buffer.alloc(width * height, 255);
  let hasOverlayPixels = false;
  const neighbors = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const;

  for (let i = 0; i < assignment.length; i++) {
    if (visited[i] || assignment[i] !== targetColor) continue;

    const component: number[] = [];
    const stack = [i];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let boundaryVotes = 0;
    let darkBoundaryVotes = 0;
    visited[i] = 1;

    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      const x = current % width;
      const y = (current - x) / width;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);

      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        const nextColor = assignment[next];
        if (nextColor === targetColor) {
          if (!visited[next]) {
            visited[next] = 1;
            stack.push(next);
          }
          continue;
        }
        boundaryVotes++;
        if (nextColor !== 255 && isDarkNeighbor(nextColor)) darkBoundaryVotes++;
      }
    }

    const componentWidth = maxX - minX + 1;
    const componentHeight = maxY - minY + 1;
    const touchesEnoughDarkRegion = boundaryVotes > 0 && darkBoundaryVotes / boundaryVotes >= 0.18;
    if (
      component.length < minPixels
      || component.length > maxPixels
      || Math.max(componentWidth, componentHeight) > maxDimensionPixels
      || !touchesEnoughDarkRegion
    ) {
      continue;
    }

    hasOverlayPixels = true;
    for (const index of component) {
      overlayMask[index] = 0;
    }
  }

  return hasOverlayPixels ? overlayMask : null;
}

function polygonArea(points: readonly Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length - 1; i++) {
    area += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
  }
  return area / 2;
}

function polylinePerimeter(points: readonly Point[]): number {
  let perimeter = 0;
  for (let i = 1; i < points.length; i++) {
    perimeter += distance(points[i - 1], points[i]);
  }
  return perimeter;
}

function summarizeSubpath(d: string): SubpathSummary | null {
  const points = flattenPath(d, 0.75).flat();
  if (points.length < 4) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }

  const bboxW = maxX - minX;
  const bboxH = maxY - minY;
  const bboxArea = bboxW * bboxH;
  if (bboxW <= 0 || bboxH <= 0 || bboxArea <= 0) return null;

  const area = Math.abs(polygonArea(points));
  const perimeter = polylinePerimeter(points);
  const maxDim = Math.max(bboxW, bboxH);
  const minDim = Math.max(0.001, Math.min(bboxW, bboxH));
  return {
    area,
    aspectRatio: maxDim / minDim,
    bounds: { minX, minY, maxX, maxY },
    bboxArea,
    fillRatio: area / bboxArea,
    maxDim,
    perimeter,
  };
}

function collectInternalFeatureBounds(
  assignment: Uint8Array,
  width: number,
  height: number,
  isTarget: (color: number) => boolean,
  minPixels: number,
): Bounds[] {
  const visited = new Uint8Array(assignment.length);
  const bounds: Bounds[] = [];
  const neighbors = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0],           [1, 0],
    [-1, 1],  [0, 1],  [1, 1],
  ] as const;

  for (let i = 0; i < assignment.length; i++) {
    const color = assignment[i];
    if (visited[i] || !isTarget(color)) continue;

    const stack = [i];
    visited[i] = 1;
    let pixels = 0;
    let touchesEdge = false;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    while (stack.length > 0) {
      const current = stack.pop() as number;
      pixels += 1;
      const x = current % width;
      const y = (current - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesEdge = true;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);

      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (visited[next] || !isTarget(assignment[next])) continue;
        visited[next] = 1;
        stack.push(next);
      }
    }

    if (!touchesEdge && pixels >= minPixels) {
      bounds.push({ minX, minY, maxX, maxY });
    }
  }

  return bounds;
}

function boundsAreNear(a: Bounds, b: Bounds, padding: number): boolean {
  return a.maxX >= b.minX - padding
    && a.minX <= b.maxX + padding
    && a.maxY >= b.minY - padding
    && a.minY <= b.maxY + padding;
}

function paddedBoundsContainMostOfBounds(bounds: Bounds, container: Bounds, padding: number, minRatio: number): boolean {
  const minX = Math.max(bounds.minX, container.minX - padding);
  const minY = Math.max(bounds.minY, container.minY - padding);
  const maxX = Math.min(bounds.maxX, container.maxX + padding);
  const maxY = Math.min(bounds.maxY, container.maxY + padding);
  const overlapWidth = Math.max(0, maxX - minX);
  const overlapHeight = Math.max(0, maxY - minY);
  const boundsArea = Math.max(1, (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY));
  return (overlapWidth * overlapHeight) / boundsArea >= minRatio;
}

function isIsolatedCartoonBlackSpeck(
  pathElement: string,
  imageWidth: number,
  imageHeight: number,
  protectedFeatureBounds: readonly Bounds[],
): boolean {
  const d = extractPathD(pathElement);
  if (!d) return false;

  const summary = summarizeSubpath(d);
  if (!summary) return false;

  const minImageDim = Math.min(imageWidth, imageHeight);
  const maxSpeckDim = Math.max(7, minImageDim * 0.014);
  const maxSpeckArea = Math.max(42, minImageDim * minImageDim * 0.00018);
  const isCompactSpeck =
    summary.maxDim <= maxSpeckDim
    && summary.bboxArea <= maxSpeckArea
    && summary.aspectRatio <= 2.2
    && summary.fillRatio >= 0.38;

  if (!isCompactSpeck) return false;

  const protectionPadding = Math.max(8, minImageDim * 0.018);
  return !protectedFeatureBounds.some(bounds =>
    boundsAreNear(summary.bounds, bounds, protectionPadding),
  );
}

function isCartoonDetailOverlayCandidate(summary: SubpathSummary, imageWidth: number, imageHeight: number): boolean {
  const minImageDim = Math.min(imageWidth, imageHeight);
  const minUsefulDim = Math.max(4, minImageDim * 0.004);
  const maxUsefulDim = Math.max(24, minImageDim * 0.12);
  if (summary.maxDim < minUsefulDim || summary.maxDim > maxUsefulDim) return false;

  const minArea = Math.max(6, minImageDim * minImageDim * 0.000006);
  if (summary.area < minArea || summary.perimeter < Math.max(10, minImageDim * 0.012)) return false;

  const lineLike =
    summary.fillRatio <= 0.34
    || summary.aspectRatio >= 2.5
    || (summary.fillRatio <= 0.48 && summary.perimeter * summary.perimeter / (16 * summary.bboxArea) >= 1.35);
  const compactEnough =
    summary.bboxArea <= Math.max(900, minImageDim * minImageDim * 0.006)
    && (summary.fillRatio <= 0.5 || summary.aspectRatio >= 3.5);

  return lineLike && compactEnough;
}

function detailOverlayScore(summary: SubpathSummary): number {
  const intricacy = summary.perimeter * summary.perimeter / (16 * summary.bboxArea);
  return (
    Math.min(summary.perimeter, 260) * (1 - Math.min(summary.fillRatio, 0.85))
    + Math.min(intricacy, 3) * 28
    + Math.min(summary.aspectRatio, 5) * 8
    + Math.min(summary.area, 1800) * 0.01
  );
}

/**
 * Detect thin outline-like black subpaths that should NOT be filled.
 * Everything else defaults to solid fill — matching real embroidery where
 * black *areas* (eyes, ears, shoes) are densely stitched and only thin
 * boundary strokes remain as running-stitch outlines.
 */
function isThinCartoonBlackOutlinePath(pathElement: string, imageWidth: number, imageHeight: number): boolean {
  const d = extractPathD(pathElement);
  if (!d) return false;

  const summary = summarizeSubpath(d);
  if (!summary) return false;

  const minImageDim = Math.min(imageWidth, imageHeight);
  const minArea = Math.max(8, minImageDim * minImageDim * 0.00001);
  const maxSolidInkArea = Math.max(1200, minImageDim * minImageDim * 0.0016);
  const maxCompactDotArea = Math.max(80, minImageDim * minImageDim * 0.00035);
  const intricacy = summary.perimeter * summary.perimeter / (16 * summary.bboxArea);

  let reason = '';

  // Compact dots (pupils, mouth flecks) should remain solid fills even if tiny
  const isCompactDot = summary.aspectRatio <= 2.5
    && summary.fillRatio >= 0.35
    && summary.area <= maxCompactDotArea;

  const centerY = (summary.bounds.minY + summary.bounds.maxY) / 2;
  const isBroadLowerGarmentRegion = centerY >= imageHeight * 0.62
    && summary.maxDim >= Math.max(72, minImageDim * 0.14)
    && summary.area > maxSolidInkArea;
  if (isBroadLowerGarmentRegion) return false;

  // Too small to be a meaningful fill region — treat as outline (unless it's a dot)
  if (summary.area < minArea && !isCompactDot) reason = `area(${summary.area.toFixed(1)}) < minArea(${minArea.toFixed(1)})`;

  // Thin / elongated → outline stroke
  if (!reason && summary.fillRatio < 0.3) reason = `fillRatio(${summary.fillRatio.toFixed(3)}) < 0.3`;
  if (!reason && summary.aspectRatio > 3.5) reason = `aspectRatio(${summary.aspectRatio.toFixed(2)}) > 3.5`;

  // Cartoon ink outlines from anti-aliased source art can trace as closed,
  // blobby paths. Filling those paths dominates stitch count and creates a
  // heavy border; keep only compact black marks as solid regions.
  if (!reason && summary.area > maxSolidInkArea && (summary.fillRatio < 0.72 || intricacy > 1.75)) {
    reason = `large outline-like ink area(${summary.area.toFixed(1)}) fillRatio(${summary.fillRatio.toFixed(3)}) intricacy(${intricacy.toFixed(2)})`;
  }

  // Intricate & not very filled → decorative outline
  if (!reason && intricacy > 2.8 && summary.fillRatio < 0.45) reason = `intricacy(${intricacy.toFixed(2)}) > 2.8 && fillRatio(${summary.fillRatio.toFixed(3)}) < 0.45`;

  return !!reason;
}

function isBroadLowerCartoonGarmentPath(pathElement: string, imageWidth: number, imageHeight: number): boolean {
  const d = extractPathD(pathElement);
  if (!d) return false;

  const summary = summarizeSubpath(d);
  if (!summary) return false;

  const minImageDim = Math.min(imageWidth, imageHeight);
  const centerY = (summary.bounds.minY + summary.bounds.maxY) / 2;
  return centerY >= imageHeight * 0.58
    && summary.maxDim >= Math.max(72, minImageDim * 0.14)
    && summary.area >= Math.max(900, minImageDim * minImageDim * 0.0012)
    && summary.fillRatio >= 0.16;
}

function isBroadSourceDarkInkLinePath(pathElement: string, imageWidth: number, imageHeight: number): boolean {
  const d = extractPathD(pathElement);
  if (!d) return false;

  const summary = summarizeSubpath(d);
  if (!summary) return false;

  const minImageDim = Math.min(imageWidth, imageHeight);
  const maxCompactSolidArea = Math.max(140, minImageDim * minImageDim * 0.00035);
  const maxCompactSolidDim = Math.max(12, minImageDim * 0.026);
  const isCompactSolidMark = summary.aspectRatio <= 2.5
    && summary.fillRatio >= 0.35
    && summary.area <= maxCompactSolidArea
    && summary.maxDim <= maxCompactSolidDim;
  if (isCompactSolidMark) return false;

  const broadDim = Math.max(20, minImageDim * 0.035);
  const broadArea = Math.max(260, minImageDim * minImageDim * 0.0007);
  const intricacy = summary.perimeter * summary.perimeter / (16 * summary.bboxArea);

  return summary.maxDim >= broadDim
    || summary.area >= broadArea
    || summary.aspectRatio >= 3
    || summary.fillRatio < 0.72
    || intricacy > 1.75;
}

function isProtectedFeatureSolidDarkMark(pathElement: string, featureBounds: readonly Bounds[], imageWidth: number, imageHeight: number): boolean {
  if (featureBounds.length === 0) return false;
  const d = extractPathD(pathElement);
  if (!d) return false;

  const summary = summarizeSubpath(d);
  if (!summary) return false;

  const minImageDim = Math.min(imageWidth, imageHeight);
  const maxDim = Math.max(48, minImageDim * 0.045);
  const maxArea = Math.max(1200, minImageDim * minImageDim * 0.0012);
  if (summary.maxDim > maxDim || summary.area > maxArea || summary.fillRatio < 0.28 || summary.aspectRatio > 4.2) {
    return false;
  }

  const padding = Math.max(18, Math.round(minImageDim * 0.06));
  const maxFeatureDim = Math.max(180, minImageDim * 0.16);
  const maxFeatureArea = Math.max(24000, imageWidth * imageHeight * 0.016);
  return featureBounds.some(bounds => {
    const width = bounds.maxX - bounds.minX + 1;
    const height = bounds.maxY - bounds.minY + 1;
    return Math.max(width, height) <= maxFeatureDim
      && width * height <= maxFeatureArea
      && boundsAreNear(summary.bounds, bounds, padding);
  });
}

function isBroadProtectedFeatureSourceOutline(pathElement: string, featureBounds: readonly Bounds[], imageWidth: number, imageHeight: number): boolean {
  if (featureBounds.length === 0) return false;
  const d = extractPathD(pathElement);
  if (!d) return false;

  const summary = summarizeSubpath(d);
  if (!summary) return false;

  const minImageDim = Math.min(imageWidth, imageHeight);
  const broadDim = Math.max(40, minImageDim * 0.04);
  const broadArea = Math.max(1000, minImageDim * minImageDim * 0.0012);
  if (summary.maxDim < broadDim && summary.area < broadArea) return false;

  const maxFeatureDim = Math.max(90, minImageDim * 0.11);
  const maxFeatureArea = Math.max(1800, imageWidth * imageHeight * 0.006);
  const padding = Math.max(18, Math.round(minImageDim * 0.06));
  return featureBounds.some(bounds => {
    const width = bounds.maxX - bounds.minX + 1;
    const height = bounds.maxY - bounds.minY + 1;
    return Math.max(width, height) <= maxFeatureDim
      && width * height <= maxFeatureArea
      && paddedBoundsContainMostOfBounds(summary.bounds, bounds, padding, 0.72);
  });
}

function buildCartoonDetailOverlayPaths(
  pathElements: readonly string[],
  color: string,
  rgb: readonly [number, number, number],
  imageWidth: number,
  imageHeight: number,
  darkLineColor?: string,
): string[] {
  const stats = getColorStats(rgb[0], rgb[1], rgb[2]);
  const isNearWhite = stats.luminance > 230 && stats.saturation < 0.16;
  const isBrightBaseFill = stats.luminance > 170 && stats.saturation > 0.28;
  if (isNearWhite || isBrightBaseFill) return [];
  const strokeColor = darkLineColor && stats.luminance <= CARTOON_RENDER_DETAIL_DARK_LINE_LUMINANCE_MAX
    ? darkLineColor
    : color;

  const candidates: DetailOverlayCandidate[] = [];
  for (const pathElement of pathElements) {
    const d = extractPathD(pathElement);
    if (!d) continue;

    for (const subpath of splitSvgSubpaths(d)) {
      const summary = summarizeSubpath(subpath);
      if (!summary || !isCartoonDetailOverlayCandidate(summary, imageWidth, imageHeight)) continue;
      const generatedPath = markDetailLinePath(`<path d="${subpath}" fill="none" stroke="${strokeColor}" stroke-width="1" ${EMBROIDERY_SVG_ATTR.traceMode}="${EMBROIDERY_TRACE_MODE.cartoonRender}"/>`);
      candidates.push({
        path: copySourceRegionProvenance(pathElement, generatedPath),
        score: detailOverlayScore(summary),
      });
    }
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, CARTOON_RENDER_DETAIL_OVERLAY_MAX_PER_COLOR)
    .map(candidate => candidate.path);
}

export async function POST(request: NextRequest) {
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength) > MAX_BODY_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Image too large.' },
        { status: 413 },
      );
    }

    const body = await request.json() as ColorTraceRequest;
    const isFlatOutlinedIllustration = body.traceProfile === 'flat-outlined-illustration';
    const { imageData } = body;
    const requestedStyle = body.artworkStyle ?? 'auto';

    if (!imageData) {
      return NextResponse.json(
        { success: false, error: 'Missing imageData.' },
        { status: 400 },
      );
    }

    const potrace = await import('potrace');

    const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
    let imageBuffer: Buffer = Buffer.from(base64Data, 'base64');

    // Keep the (possibly padded) text-mask rects in original-image space so we
    // can re-apply them as alpha-zero exclusions after the resize+RGBA step.
    // Painting white pixels alone isn't enough: the color quantizer would
    // promote that white block to a thread color and potrace would emit its
    // rectangular perimeter, which then shows up as a strange border around
    // the text overlay when outlineOnly is enabled.
    const origMaskRects: { x: number; y: number; w: number; h: number }[] = [];

    // Apply text masks BEFORE quantization so the original lettering does not
    // contribute pixels (otherwise the trace re-emits it underneath the
    // user-provided text overlay).
    if (Array.isArray(body.textMasks) && body.textMasks.length > 0) {
      const srcMeta = await sharp(imageBuffer).metadata();
      const imgW = srcMeta.width ?? 0;
      const imgH = srcMeta.height ?? 0;
      const composites: OverlayOptions[] = [];
      for (const mask of body.textMasks) {
        const pad = mask.padding || 0;
        const mx = Math.max(0, Math.round(mask.x - pad));
        const my = Math.max(0, Math.round(mask.y - pad));
        const mw = Math.min(imgW - mx, Math.round(mask.width + pad * 2));
        const mh = Math.min(imgH - my, Math.round(mask.height + pad * 2));
        if (mw <= 0 || mh <= 0) continue;
        const whiteBlock = await sharp({
          create: { width: mw, height: mh, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
        }).png().toBuffer();
        composites.push({ input: whiteBlock, left: mx, top: my });
        origMaskRects.push({ x: mx, y: my, w: mw, h: mh });
      }
      if (composites.length > 0) {
        imageBuffer = await sharp(imageBuffer).composite(composites).toBuffer();
      }
    }

    const meta = await sharp(imageBuffer).metadata();
    const origW = meta.width ?? 400;
    const origH = meta.height ?? 400;
    const hasAlpha = meta.channels === 4 || meta.hasAlpha;
    const maxDim = 1400;
    const sourceMaxDim = Math.max(origW, origH);
    // Upscaling a small raster logo magnifies JPEG blocks into separate trace
    // regions and multiplies stitch commands without recovering detail.
    const scaleFactor = Math.min(maxDim / sourceMaxDim, 1);
    const w = Math.round(origW * scaleFactor);
    const h = Math.round(origH * scaleFactor);

    // Get RGBA data to preserve transparency info
    // For sources with native alpha, apply a 1-pixel median filter to collapse
    // anti-alias halos around outlines before color quantization. Median is
    // edge-preserving (unlike Gaussian blur), so tiny high-contrast features
    // such as character eye whites survive intact while photographic stipple
    // is suppressed.
    const sharpPipeline = sharp(imageBuffer)
      .resize(w, h, { fit: 'fill' })
      .ensureAlpha();
    if (hasAlpha) {
      sharpPipeline.median(1);
    }
    const { data: rgbaData } = await sharpPipeline
      .raw()
      .toBuffer({ resolveWithObject: true });

    const rgbaPixels = new Uint8Array(rgbaData);
    if (hasAlpha) removeNoisyTranslucentFringe(rgbaPixels);

    // Build an alpha mask and an RGB-only buffer (flattened onto white for opaque pixels)
    const alphaMask = new Uint8Array(w * h);
    const pixels = new Uint8Array(w * h * 3);

    for (let i = 0; i < w * h; i++) {
      const a = rgbaPixels[i * 4 + 3];
      alphaMask[i] = a;
      if (a < ALPHA_THRESHOLD) {
        // Transparent — set to white (will be skipped as background)
        pixels[i * 3] = 255;
        pixels[i * 3 + 1] = 255;
        pixels[i * 3 + 2] = 255;
      } else {
        // Alpha-blend onto white background for color detection
        const af = a / 255;
        pixels[i * 3]     = Math.round(rgbaPixels[i * 4]     * af + 255 * (1 - af));
        pixels[i * 3 + 1] = Math.round(rgbaPixels[i * 4 + 1] * af + 255 * (1 - af));
        pixels[i * 3 + 2] = Math.round(rgbaPixels[i * 4 + 2] * af + 255 * (1 - af));
      }
    }

    // Zero the alpha mask inside each text-mask rect so the pipeline treats
    // those pixels as background (no color group, no traced rectangle).
    if (origMaskRects.length > 0) {
      for (const rect of origMaskRects) {
        const rx0 = Math.max(0, Math.floor(rect.x * scaleFactor));
        const ry0 = Math.max(0, Math.floor(rect.y * scaleFactor));
        const rx1 = Math.min(w, Math.ceil((rect.x + rect.w) * scaleFactor));
        const ry1 = Math.min(h, Math.ceil((rect.y + rect.h) * scaleFactor));
        for (let yy = ry0; yy < ry1; yy++) {
          for (let xx = rx0; xx < rx1; xx++) {
            alphaMask[yy * w + xx] = 0;
          }
        }
      }
    }

    // Detect white background via edge flood-fill (only if image lacks alpha transparency)
    let transparentCount = 0;
    for (let i = 0; i < w * h; i++) {
      if (alphaMask[i] < ALPHA_THRESHOLD) transparentCount++;
    }
    const hasNativeTransparency = hasAlpha && transparentCount / (w * h) > 0.01;

    if (body.traceProfile === 'opaque-bold-lettering' && requestedStyle === 'logo'
      && !hasNativeTransparency && !body.textMasks?.length) {
      const lettering = await traceOpaqueBoldLettering(pixels, alphaMask, w, h,
        { sharp, potrace }, body.threadColors);
      if (lettering) {
        return NextResponse.json({
          success: true,
          svg: lettering.svg,
          colorCount: lettering.colors.length,
          detectedColors: lettering.colors,
          traceMode: 'flat_graphic',
          recommendedStitchType: 'auto_fill',
          perceptionCategory: 'logo',
          perceptionConfidence: 1,
          perceptionSource: 'requested',
        });
      }
    }

    if (requestedStyle === 'logo' && !hasNativeTransparency && !isFlatOutlinedIllustration
      && !body.threadColors?.length) {
      const singleInk = detectSingleInkArtwork(pixels, alphaMask, w, h);
      if (singleInk) {
        const paths: string[] = [];
        for (const component of singleInk.components) {
          const cropped = createCroppedForegroundComponentMask(singleInk.mask, { width: w, height: h }, component.seedIndex);
          const traced = await traceMaskPathsWithPotrace(
            cropped.mask,
            singleInk.color,
            { width: cropped.width, height: cropped.height },
            { turdSize: 1, alphaMax: 0.6, optTolerance: 0.08 },
            { sharp, potrace },
            {
              id: `src-fill-${singleInk.color.slice(1)}-${component.minY}-${component.minX}-${component.area}`,
              role: EMBROIDERY_SOURCE_REGION_ROLE.fill,
              fillRatio: 1,
              seedIndex: component.seedIndex,
            },
            { x: cropped.offsetX, y: cropped.offsetY },
          );
          paths.push(...traced.map(path => markStitchRolePath(
            colorizePath(path, singleInk.color, EMBROIDERY_FILL_MODE.solid),
            EMBROIDERY_STITCH_ROLE.fillRegion,
          )));
        }
        if (paths.length > 0) {
          const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">\n  <g id="color-0" ${EMBROIDERY_SVG_ATTR.threadColor}="${singleInk.color}">\n${paths.join('\n')}\n  </g>\n</svg>`;
          return NextResponse.json({
            success: true,
            svg,
            colorCount: 1,
            detectedColors: [singleInk.color],
            traceMode: 'flat_graphic',
            recommendedStitchType: 'auto_fill',
            perceptionCategory: 'logo',
            perceptionConfidence: 1,
            perceptionSource: 'requested',
          });
        }
      }
    }

    // Edge-background detection also clears pale anti-aliasing around strokes;
    // thin-ink lettering needs those pixels to keep faint strokes.
    const sourceAlphaMask = Uint8Array.from(alphaMask);
    if (!hasNativeTransparency) {
      const bgMask = detectEdgeBackground(pixels, w, h);
      for (let i = 0; i < w * h; i++) {
        if (bgMask[i]) {
          alphaMask[i] = 0; // mark as transparent so pipeline skips it
          transparentCount++;
        }
      }
    }
    const hasSignificantTransparency = hasNativeTransparency || transparentCount / (w * h) > 0.01;

    // Auto-detect colors from the image, or use provided override
    // Pass alpha mask so transparent pixels are excluded from color detection
    const providedColors = body.threadColors?.filter(c => /^#[0-9a-f]{6}$/i.test(c));
    // Behind COLOR_TRACE_PERCEPTION=1, route auto-mode through the
    // perception classifier (M-perc-7 second-half). When the flag is
    // off or the caller pinned a concrete style, `effectiveStyle ===
    // requestedStyle` and downstream dispatch is byte-for-byte
    // identical to the pre-perception path.
    const resolvedStyle = await resolveArtworkStyle(
      requestedStyle,
      pixels,
      alphaMask,
      w,
      h,
      body.perceptionCategoryHint ?? 'auto',
    );
    const effectiveStyle = resolvedStyle.style;
    const sourceLooksLineArt = isLikelyLineArtSource(
      pixels,
      w,
      h,
      hasNativeTransparency ? alphaMask : undefined,
    );
    const useLineArtPalette =
      effectiveStyle === 'line_art'
      || (effectiveStyle === 'auto' && sourceLooksLineArt);
    const sourceLooksSoftRendered = isLikelySoftRenderedSource(pixels, w, h, alphaMask);

    // M-perc-7b step 3 — `sourceHasCharacterInk` retirement on
    // perception path. Same retirement pattern as `likelyFlatCartoon`:
    // when perception is confidently active (auto-classifier or
    // user-supplied hint), trust `perceptionCategory === 'cartoon'`
    // directly. Otherwise (env off, pinned style, perception-unknown)
    // call the legacy pixel-level heuristic so existing callers stay
    // bit-stable.
    //
    // Note: this only affects dispatch when `effectiveStyle === 'auto'`
    // (perception said figure/unknown). The hint-cartoon and pinned-
    // cartoon paths bypass the auto branch entirely. So the
    // substitution moves figure/unknown verdicts away from auto-
    // promotion to cartoon_render — users who disagree should use the
    // perceptionCategoryHint UI dropdown to override.
    const perceptionActiveAndConfident =
      resolvedStyle.source === 'perception' || resolvedStyle.source === 'user-supplied';
    const sourceHasCharacterInk = perceptionActiveAndConfident
      ? resolvedStyle.perceptionCategory === 'cartoon'
      : hasLikelyCharacterInk(pixels, w, h, alphaMask);

    const autoSoftRenderedSource =
      effectiveStyle === 'auto'
      && sourceLooksSoftRendered
      && w * h >= MIN_AUTO_SOFT_RENDER_PIXELS;
    const autoCharacterRenderSource =
      effectiveStyle === 'auto'
      && sourceHasCharacterInk
      && w * h >= MIN_AUTO_SOFT_RENDER_PIXELS;
    const autoTransparentGraphicSource =
      effectiveStyle === 'auto'
      && hasSignificantTransparency
      && !useLineArtPalette;
    // White-backed multicolor lettering is classified against its own ink
    // anchors; the quantized palette would smear its thin strokes. Automatic
    // style selection treats such artwork as a flat logo.
    const thinInkLetteringAnchors = (effectiveStyle === 'logo'
      || (effectiveStyle === 'auto' && !autoCharacterRenderSource))
      && !useLineArtPalette && !body.threadColors?.some(color => /^#[0-9a-f]{6}$/i.test(color))
      && !hasNativeTransparency && !isFlatOutlinedIllustration
      ? inferWhiteBackedThinInkAnchors(pixels, sourceAlphaMask, w, h)
      : null;
    const preserveLogoDetailColors = effectiveStyle === 'logo' || thinInkLetteringAnchors !== null || (
      autoTransparentGraphicSource
    );
    const useCartoonPalette =
      !useLineArtPalette
      && (effectiveStyle === 'cartoon_render'
        || autoCharacterRenderSource);
    const rawDetectedColors = useLineArtPalette
      ? ['#000000']
      : extractDominantColors(pixels, w * h, alphaMask, {
        mergeThreshold: preserveLogoDetailColors
          ? LOGO_DETAIL_COLOR_MERGE_THRESHOLD
          : useCartoonPalette
          ? CARTOON_RENDER_COLOR_MERGE_THRESHOLD
          : PHOTO_COLOR_MERGE_THRESHOLD,
        preserveCharacterDetails: (useCartoonPalette && !isFlatOutlinedIllustration) || preserveLogoDetailColors,
        preserveLogoAccents: preserveLogoDetailColors,
        preferBrightBaseColors: useCartoonPalette || preserveLogoDetailColors,
        whiteMinRatio: useCartoonPalette || preserveLogoDetailColors ? CARTOON_RENDER_WHITE_MIN_RATIO : PHOTO_WHITE_MIN_RATIO,
        maxColors: useCartoonPalette
          ? CARTOON_RENDER_MAX_COLORS
          : preserveLogoDetailColors ? 13 : 12,
      });
    const hasUserProvidedColors = !!(providedColors && providedColors.length >= 1);
    const compactLogoColors = thinInkLetteringAnchors
      ? thinInkLetteringAnchors.map(anchor => anchor.hex)
      : preserveLogoDetailColors && !hasUserProvidedColors
      ? inferFlatMultiInkLogoPalette(rawDetectedColors, pixels, alphaMask)
        ?? inferCompactSingleHueLogoPalette(rawDetectedColors, pixels, alphaMask)
      : null;
    const baseLogoColors = compactLogoColors ?? (preserveLogoDetailColors
      ? consolidateSingleHueLogoPalette(rawDetectedColors)
      : rawDetectedColors);
    const consolidatedLogoColors = preserveLogoDetailColors && !hasUserProvidedColors && !thinInkLetteringAnchors
      ? restoreFlatLogoAccentColor(baseLogoColors, pixels, alphaMask)
      : baseLogoColors;
    const sourceWhiteFeatureAssignment = new Uint8Array(w * h);
    const inspectCompactLogoWhite = compactLogoColors !== null && !hasNativeTransparency;
    if (useCartoonPalette || inspectCompactLogoWhite) {
      for (let i = 0; i < w * h; i++) {
        if (alphaMask[i] < ALPHA_THRESHOLD) continue;
        const r = pixels[i * 3];
        const g = pixels[i * 3 + 1];
        const b = pixels[i * 3 + 2];
        if (inspectCompactLogoWhite && Math.min(r, g, b) >= 245) {
          sourceWhiteFeatureAssignment[i] = 1;
          continue;
        }
        if (!useCartoonPalette) continue;
        const maxChannel = Math.max(r, g, b);
        const minChannel = Math.min(r, g, b);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        const saturation = maxChannel > 0 ? (maxChannel - minChannel) / maxChannel : 0;
        if (luminance >= CARTOON_RENDER_WHITE_RESCUE_LUMINANCE
          && saturation <= CARTOON_RENDER_WHITE_RESCUE_SATURATION_MAX) {
          sourceWhiteFeatureAssignment[i] = 1;
        }
      }
    }
    const sourceWhiteFeatureBounds = (useCartoonPalette || inspectCompactLogoWhite) ? collectInternalFeatureBounds(
      sourceWhiteFeatureAssignment,
      w,
      h,
      color => color === 1,
      useCartoonPalette ? CARTOON_RENDER_WHITE_RESCUE_MIN_PIXELS : Math.max(40, Math.round(w * h * 0.005)),
    ) : [];
    const hasIsolatedWhiteFeature = useCartoonPalette && sourceWhiteFeatureBounds.some(bounds => {
      const featureWidth = bounds.maxX - bounds.minX + 1;
      const featureHeight = bounds.maxY - bounds.minY + 1;
      return featureWidth >= 4
        && featureHeight >= 4
        && featureWidth * featureHeight <= w * h * 0.02;
    });
    // An opaque compact print's tiny white counters and antialias gaps expose
    // fabric; only a substantial enclosed white region warrants white thread.
    const allowLogoWhiteThread = !inspectCompactLogoWhite || sourceWhiteFeatureBounds.length > 0;
    const addedWhiteHighlightColor = !thinInkLetteringAnchors
      && ((preserveLogoDetailColors && allowLogoWhiteThread) || hasIsolatedWhiteFeature)
      && !consolidatedLogoColors.some(hex => hexToRgb(hex).every(channel => channel > 240));
    const detectedColors = addedWhiteHighlightColor
      ? [...consolidatedLogoColors, '#ffffff']
      : consolidatedLogoColors;
    // A compact source-derived palette must keep its assignments through tracing,
    // just like an explicit user palette; alias cleanup would fragment its fills.
    const usingProvidedColors = hasUserProvidedColors || compactLogoColors !== null;
    const threadColors = hasUserProvidedColors ? providedColors : detectedColors;
    const palette = threadColors.map(hexToRgb);
    const assignmentDebugStages: AssignmentDebugStage[] | undefined = body.debugAssignmentStages ? [] : undefined;
    const captureAssignmentStage = (stage: string, currentAssignment: Uint8Array) => {
      assignmentDebugStages?.push(summarizeAssignmentStage(stage, currentAssignment, threadColors));
    };

    // Check if white is in the palette (don't skip white pixels if so)
    const hasWhiteThread = palette.some(([r, g, b]) => r > 240 && g > 240 && b > 240);

    const classifyPixel = createPaletteClassifier(palette, {
      preferChromaticLowSaturation: useCartoonPalette,
      // Floyd-style character eyes are often off-white after alpha blending,
      // so cartoon mode uses a lower neutral-white gate while still rejecting
      // saturated skin/clothing highlights.
      whiteLuminanceThreshold: useCartoonPalette ? CARTOON_RENDER_WHITE_LUMINANCE_THRESHOLD : 225,
    });

    // Classify every pixel to its nearest thread color
    const pathGroups: Array<{ colorIndex: number; luminance?: number; isBlack?: boolean; isWhite?: boolean; hasUnderlayFill?: boolean; drawPriority?: number; markup: string }> = [];
    const assignment = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      // Transparent pixels are always background (unstitched)
      if (alphaMask[i] < ALPHA_THRESHOLD) {
        assignment[i] = 255;
        continue;
      }

      const r = pixels[i * 3];
      const g = pixels[i * 3 + 1];
      const b = pixels[i * 3 + 2];

      // Edge/native alpha detection has already removed true background.
      // Preserve remaining opaque near-white pixels so eyes, highlights, and
      // pale subject regions do not become holes in shaded embroidery traces.
      const compactLogoFabricWhite = inspectCompactLogoWhite
        && !hasWhiteThread
        && Math.min(r, g, b) >= 205
        && Math.max(r, g, b) - Math.min(r, g, b) <= 36;
      if (compactLogoFabricWhite || shouldSkipNearWhitePixel(r, g, b, {
        hasWhiteThread,
        preserveOpaqueNearWhite: hasSignificantTransparency && !useLineArtPalette && !inspectCompactLogoWhite,
        threshold: useLineArtPalette ? 210 : undefined,
      })) {
        assignment[i] = 255; // background sentinel
        continue;
      }

      assignment[i] = classifyPixel(r, g, b);
    }
    captureAssignmentStage('initial-classifier', assignment);

    // ── Grey anti-alias cleanup ────────────────────────────────────
    // Anti-aliased edges produce intermediate grey pixels that get
    // their own palette entry. Reassign them to neighboring chromatic
    // colors so they don't trace as visible outline paths.
    // Skip when user provided explicit thread colors — they chose grey
    // deliberately, so respect their palette.

    const isGreyIdx = palette.map(([r, g, b]) => {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chromaSpread = mx - mn;
      // Only mid-luminance achromatic colors are anti-alias artifacts.
      // Black (lum<=25) and white (lum>=235) are real thread colors.
      if (lum <= 25 || lum >= 235) return false;
      return sat < 0.12 && chromaSpread < 20;
    });

    const isBlackIdx = palette.map(([r, g, b]) => {
      return (0.299 * r + 0.587 * g + 0.114 * b) < 30;
    });

    const isMutedDarkCartoonIdx = palette.map(([r, g, b], index) => {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const isWarmMutedBrown = r >= g && g >= b && sat < 0.45;
      // Threshold tightened from <100 to <60: at <100 the classifier swept up
      // medium body-shadow tones (cyan-tinted darks like #32455c/#4a5c75 on
      // cartoon characters) and merged them into the dark "ink" region, which
      // produced one oversized black blob covering body curves and inflated
      // the stitch count. <60 keeps real dark inks (true black, dark warm
      // browns) while leaving body shadows as their own thread colors.
      return !isBlackIdx[index] && lum < 60 && (sat < 0.35 || isWarmMutedBrown);
    });

    if (usingProvidedColors) {
      for (let c = 0; c < palette.length; c++) isGreyIdx[c] = false;
    }

    // Grey entries with significant pixel coverage are real design colors
    // (shoe heels, shadows), not anti-alias artifacts. Exempt them.
    let totalOpaque = 0;
    let totalGreyPixels = 0;
    let blackPixelCount = 0;
    const assignedPixelCounts = new Array(palette.length).fill(0);
    const greyPixelCounts = new Array(palette.length).fill(0);
    for (let i = 0; i < w * h; i++) {
      if (assignment[i] === 255) continue;
      totalOpaque++;
      assignedPixelCounts[assignment[i]]++;
      if (isGreyIdx[assignment[i]]) {
        greyPixelCounts[assignment[i]]++;
        totalGreyPixels++;
      }
      if (isBlackIdx[assignment[i]]) {
        blackPixelCount++;
      }
    }

    // Line art detection: black is the primary design content (>30% of opaque)
    // For line art, grey is always anti-aliasing of the black lines — keep it
    // marked for cleanup regardless of coverage.
    const isLineArt = useLineArtPalette || (
      effectiveStyle !== 'logo'
      && totalOpaque > 0
      && blackPixelCount / totalOpaque > 0.3
    );

    if (isLineArt) {
      // Line art: grey is anti-aliasing, keep all grey marked for cleanup
    } else if (totalOpaque > 0 && totalGreyPixels / totalOpaque > 0.15) {
      // If grey covers >15% of the image, it's intentional (greyscale art,
      // architectural drawings) — skip cleanup entirely.
      for (let c = 0; c < palette.length; c++) isGreyIdx[c] = false;
    } else {
      for (let c = 0; c < palette.length; c++) {
        if (isGreyIdx[c] && totalOpaque > 0 && greyPixelCounts[c] / totalOpaque > 0.005) {
          isGreyIdx[c] = false;
        }
      }
    }

    for (let pass = 0; pass < 12; pass++) {
      let changed = 0;
      const next = new Uint8Array(assignment);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          if (assignment[idx] === 255 || !isGreyIdx[assignment[idx]]) continue;

          const colorVotes: Record<number, number> = {};
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              if (nx < 0 || nx >= w) continue;
              const nColor = assignment[ny * w + nx];
              if (nColor === 255 || isGreyIdx[nColor] || isBlackIdx[nColor]) continue;
              colorVotes[nColor] = (colorVotes[nColor] || 0) + 1;
            }
          }

          let bestColor = assignment[idx];
          let bestCount = 0;
          for (const [color, count] of Object.entries(colorVotes)) {
            if (count > bestCount) {
              bestCount = count;
              bestColor = parseInt(color);
            }
          }
          if (bestCount > 0) {
            next[idx] = bestColor;
            changed++;
          }
        }
      }

      for (let i = 0; i < w * h; i++) assignment[i] = next[i];
      if (changed === 0) break;
    }

    for (let i = 0; i < w * h; i++) {
      if (assignment[i] === 255) continue;
      if (!isGreyIdx[assignment[i]]) continue;

      const px = i % w;
      const py = (i - px) / w;
      const r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2];

      // Spatial proximity bias: count non-grey palette colors within 10px radius
      const RADIUS = 10;
      const nearbyVotes: Record<number, number> = {};
      const x0 = Math.max(0, px - RADIUS), x1 = Math.min(w - 1, px + RADIUS);
      const y0 = Math.max(0, py - RADIUS), y1 = Math.min(h - 1, py + RADIUS);
      const r2 = RADIUS * RADIUS;
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const dx = nx - px, dy = ny - py;
          if (dx * dx + dy * dy > r2) continue;
          const nc = assignment[ny * w + nx];
          if (nc === 255 || isGreyIdx[nc]) continue;
          nearbyVotes[nc] = (nearbyVotes[nc] || 0) + 1;
        }
      }

      // Prefer spatially near colors; fall back to colorimetric nearest
      let bestIdx = assignment[i];
      let bestScore = Infinity;
      for (let c = 0; c < palette.length; c++) {
        if (isGreyIdx[c]) continue;
        const colorDist = colorDistanceSq(r, g, b, palette[c][0], palette[c][1], palette[c][2]);
        // Nearby colors get a proximity bonus (lower score = better)
        const proximityBonus = nearbyVotes[c] ? nearbyVotes[c] * 500 : 0;
        const score = colorDist - proximityBonus;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = c;
        }
      }
      assignment[i] = bestIdx;
    }
    captureAssignmentStage('after-grey-cleanup', assignment);

    // ── Boundary white cleanup ──────────────────────────────────
    // White is a legitimate thread color (gloves, eyes) but thin
    // strips of white at anti-aliased edges create visible outline
    // paths. Absorb white pixels mostly surrounded by non-white.
    const isWhiteIdx = palette.map(([r, g, b]) => r > 240 && g > 240 && b > 240);

    if (isWhiteIdx.some(Boolean)) {
      // For cartoon renders, use a very tight isolation threshold so only
      // truly isolated white pixels (edge anti-aliasing) are absorbed, while
      // intentional whites (eye highlights, gloves) are preserved.
      const whiteIsolationThreshold = useCartoonPalette ? 0.15 : 0.4;
      const whiteCleanupPasses = useCartoonPalette ? 2 : 4;

      for (let pass = 0; pass < whiteCleanupPasses; pass++) {
        let changed = 0;
        const next = new Uint8Array(assignment);

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            if (assignment[idx] === 255 || !isWhiteIdx[assignment[idx]]) continue;

            let whiteNeighbors = 0;
            let totalNeighbors = 0;
            const colorVotes: Record<number, number> = {};

            for (let dy = -1; dy <= 1; dy++) {
              const ny = y + dy;
              if (ny < 0 || ny >= h) continue;
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nx = x + dx;
                if (nx < 0 || nx >= w) continue;
                const nColor = assignment[ny * w + nx];
                if (nColor === 255) continue;
                totalNeighbors++;
                if (isWhiteIdx[nColor]) {
                  whiteNeighbors++;
                } else if (!isBlackIdx[nColor]) {
                  colorVotes[nColor] = (colorVotes[nColor] || 0) + 1;
                }
              }
            }

            if (totalNeighbors > 0 && whiteNeighbors < totalNeighbors * whiteIsolationThreshold) {
              let bestColor = assignment[idx];
              let bestCount = 0;
              for (const [color, count] of Object.entries(colorVotes)) {
                if (count > bestCount) {
                  bestCount = count;
                  bestColor = parseInt(color);
                }
              }
              if (bestCount > 0) {
                next[idx] = bestColor;
                changed++;
              }
            }
          }
        }

        for (let i = 0; i < w * h; i++) assignment[i] = next[i];
        if (changed === 0) break;
      }
    }
    captureAssignmentStage('after-white-boundary-cleanup', assignment);

    if (useCartoonPalette) {
      const rescue = rescueWhiteFromSource(
        assignment,
        pixels,
        alphaMask,
        w,
        h,
        isWhiteIdx,
        isBlackIdx,
        CARTOON_RENDER_WHITE_RESCUE_LUMINANCE,
        CARTOON_RENDER_WHITE_RESCUE_SATURATION_MAX,
        CARTOON_RENDER_WHITE_RESCUE_MIN_PIXELS,
      );
      if (rescue.rescued > 0) {
        console.log(`[color-trace] white rescue: ${rescue.components} component(s), ${rescue.rescued} px reassigned to white`);
      }
      absorbSmallWhiteComponents(
        assignment,
        w,
        h,
        isWhiteIdx,
        isBlackIdx,
        CARTOON_RENDER_MIN_WHITE_COMPONENT_PIXELS,
      );
      expandWhiteComponents(
        assignment,
        w,
        h,
        isWhiteIdx,
        isBlackIdx,
        CARTOON_RENDER_WHITE_EXPANSION_PASSES,
      );
    }
    captureAssignmentStage('after-cartoon-white-rescue', assignment);

    // ── Grey-near-black absorption ────────────────────────────────
    // Only absorb grey colors already identified as anti-alias fringe.
    // Real grey thread colors, including user-provided greys and grey
    // regions with meaningful coverage, must remain grey.
    const absorbGreyNearBlackIdx = getGreyNearBlackAbsorptionMask(
      palette,
      isGreyIdx,
      usingProvidedColors,
    );
    absorbGreyNearBlackPixels({
      assignment,
      width: w,
      height: h,
      isBlackIdx,
      absorbGreyIdx: absorbGreyNearBlackIdx,
    });
    captureAssignmentStage('after-grey-near-black-absorption', assignment);

    const likelyFlatGraphic = isLikelyLogoOrFlatGraphicTrace(palette, assignedPixelCounts, totalOpaque);
    // `likelyCartoonRender` retired on perception path for the same
    // reason as `likelyFlatCartoon` + `sourceHasCharacterInk` — three
    // heuristics all answer "is this a cartoon", and perception is
    // the authoritative answer when active. Bit-stable on legacy path.
    const likelyCartoonRender = perceptionActiveAndConfident
      ? resolvedStyle.perceptionCategory === 'cartoon'
      : isLikelyCartoonRenderTrace(palette, assignedPixelCounts, totalOpaque);

    // M-perc-7b step 3 — `likelyFlatCartoon` retirement on perception
    // path. Corpus replay 2026-06-05 (23 fixtures) showed the legacy
    // palette heuristic agrees with perception 91% of the time and
    // is wrong on the disagreements (sstemple-current-white, plumeria,
    // etc.) after the M-perc-9 cartoon-detector phantom-face + noisy-
    // background gates landed. When perception is confidently active
    // (auto-classifier verdict OR user-supplied hint), trust the
    // perception 'cartoon' category directly. Otherwise — env flag
    // off, caller-pinned style, or perception-unknown verdict — fall
    // back to the legacy palette heuristic so existing callers and
    // tests stay bit-stable. `perceptionActiveAndConfident` is
    // declared earlier in the function where `sourceHasCharacterInk`
    // uses the same retirement pattern.
    const likelyFlatCartoon = perceptionActiveAndConfident
      ? resolvedStyle.perceptionCategory === 'cartoon'
      : isLikelyFlatColorCartoonTrace(palette, assignedPixelCounts, totalOpaque);

    const useFlatGraphicTrace = !isLineArt && (
      effectiveStyle === 'logo'
      || thinInkLetteringAnchors !== null
      || (
        effectiveStyle === 'auto'
        && !autoSoftRenderedSource
        && !autoCharacterRenderSource
        && (likelyFlatCartoon || likelyFlatGraphic)
      )
    );
    const useCartoonRenderTrace = !isLineArt && !useFlatGraphicTrace && (
      effectiveStyle === 'cartoon_render'
      || (effectiveStyle === 'auto' && (autoCharacterRenderSource || (!autoSoftRenderedSource && likelyCartoonRender)))
    );
    const traceMode = isLineArt
      ? 'line_art'
      : useFlatGraphicTrace
        ? 'flat_graphic'
        : useCartoonRenderTrace
          ? 'cartoon_render'
          : 'shaded';

    // M-perc-7b step 2: log perception verdict vs legacy heuristics
    // side-by-side. Silent unless COLOR_TRACE_PERCEPTION_LOG=1.
    logPerceptionHeuristicDiscrepancy({
      resolved: resolvedStyle,
      traceMode,
      sourceLooksLineArt,
      sourceLooksSoftRendered,
      sourceHasCharacterInk,
      likelyFlatCartoon,
      likelyFlatGraphic,
      likelyCartoonRender,
    });
    const recommendedStitchType =
      traceMode === 'flat_graphic' || traceMode === 'cartoon_render'
        ? 'auto_fill'
        : 'outline_light_fill';

    if (useCartoonRenderTrace && !usingProvidedColors) {
      const paletteMap = createCartoonRenderPaletteMap(palette, assignedPixelCounts, totalOpaque);
      applyPaletteIndexMap(assignment, paletteMap);
    }
    captureAssignmentStage('after-cartoon-palette-map', assignment);

    const paletteStats = palette.map(([r, g, b]) => getColorStats(r, g, b));
    const cartoonRenderDarkLineThread = useCartoonRenderTrace
      ? threadColors[isBlackIdx.findIndex(Boolean)]
      : undefined;
    if (preserveLogoDetailColors && !usingProvidedColors) {
      absorbOverlappingLogoAntialiasColorsIntoBlack(
        assignment,
        w,
        h,
        paletteStats,
        isBlackIdx,
        isWhiteIdx,
      );
    }
    if (useFlatGraphicTrace && preserveLogoDetailColors && !usingProvidedColors) {
      collapseFlatWordmarkAliasColors(assignment, w, h, paletteStats, threadColors, isBlackIdx, isWhiteIdx, pixels, alphaMask);
      collapseFlatLogoNeutralFringeIntoChromaticForeground(assignment, w, h, paletteStats, isWhiteIdx);
      collapseMonochromeLogoAliasColors(assignment, paletteStats, isWhiteIdx);
      collapseSameHueLogoAliasColors(assignment, w, h, palette, paletteStats, isWhiteIdx, pixels);
      if (hasNativeTransparency) {
        collapseTransparentLogoFringeColors(assignment, paletteStats, alphaMask);
      }
      collapseSingleHueLogoAssignment(assignment, threadColors);
    }
    if (useCartoonRenderTrace) {
      const isDarkCartoonTargetIdx = palette.map((_, index) => isBlackIdx[index] || isMutedDarkCartoonIdx[index]);
      absorbSmallCoolOrLightIslandsIntoDarkRegions(
        assignment,
        w,
        h,
        paletteStats,
        isWhiteIdx,
        isDarkCartoonTargetIdx,
        CARTOON_RENDER_DARK_ISLAND_MAX_PIXELS,
        CARTOON_RENDER_DARK_ISLAND_MIN_BOUNDARY_RATIO,
        CARTOON_RENDER_WHITE_DARK_ISLAND_MAX_PIXELS,
      );
    }
    if (useFlatGraphicTrace && preserveLogoDetailColors && !usingProvidedColors) {
      collapseSubtleLogoGradient(assignment, palette, paletteStats, isWhiteIdx, pixels);
    }
    captureAssignmentStage('after-dark-island-absorption', assignment);

    const preserveFlatColorDetails = useFlatGraphicTrace;
    let sourceColorRampTrace = false;
    let sourceColorRampDarkestIndex = -1;
    let thinInkThreadOrder: string[] | null = null;
    if (thinInkLetteringAnchors && useFlatGraphicTrace && preserveLogoDetailColors) {
      const thinInkAssignment = classifyWhiteBackedThinInk(pixels, sourceAlphaMask, thinInkLetteringAnchors, w, h);
      assignment.set(thinInkAssignment);
      sourceColorRampTrace = true;
      thinInkThreadOrder = orderThinInkThreads(thinInkLetteringAnchors, thinInkAssignment);
    }
    if (useFlatGraphicTrace && preserveLogoDetailColors && !usingProvidedColors && !hasNativeTransparency) {
      const sourceRampAssignment = classifyFlatSourceColorRamps(pixels, alphaMask, palette, w, h);
      if (sourceRampAssignment) {
        assignment.set(sourceRampAssignment);
        sourceColorRampTrace = true;
        for (const color of sourceRampAssignment) {
          if (color === 255) continue;
          if (sourceColorRampDarkestIndex < 0
            || paletteStats[color].luminance < paletteStats[sourceColorRampDarkestIndex].luminance) {
            sourceColorRampDarkestIndex = color;
          }
        }
      }
      dropOpaqueFlatLogoWhiteFabricPixels(assignment, w, h, paletteStats, isWhiteIdx);
    }
    captureAssignmentStage('after-source-color-ramps', assignment);
    // Palette merge protection: controls which colors survive createCartoonRenderPaletteMap
    const preserveCartoonDetails = getCartoonRenderProtectedColors(palette, assignedPixelCounts, totalOpaque);
    // Smoothing protection: wider — also protects dark chromatic shadow boundaries
    const smoothingProtection = getCartoonRenderSmoothingProtection(palette, assignedPixelCounts, totalOpaque);
    const traceAssignment = isLineArt
      ? assignment
      : preserveFlatColorDetails
        ? preserveLogoDetailColors
          ? assignment
          : likelyFlatCartoon
          ? smoothFlatCartoonColorAssignment(
            assignment,
            w,
            h,
            palette.length,
            FLAT_COLOR_TRACE_SMOOTH_RADIUS,
            isBlackIdx,
          )
          : smoothFlatGraphicColorAssignment(
            assignment,
            w,
            h,
            palette.length,
            FLAT_GRAPHIC_TRACE_SMOOTH_RADIUS,
          )
        : useCartoonRenderTrace
          ? smoothCartoonRenderColorAssignment(
            assignment,
            w,
            h,
            palette.length,
            CARTOON_RENDER_TRACE_SMOOTH_RADIUS,
            smoothingProtection,
          )
          : smoothShadedColorAssignment(
            assignment,
            w,
            h,
            palette.length,
            SHADED_TRACE_SMOOTH_RADIUS,
          );
    captureAssignmentStage('trace-assignment', traceAssignment);

    const protectedWhiteFeatureBounds = useCartoonRenderTrace && !isFlatOutlinedIllustration
      ? collectInternalFeatureBounds(
        traceAssignment,
        w,
        h,
        color => color !== 255 && isWhiteIdx[color],
        CARTOON_RENDER_MIN_WHITE_COMPONENT_PIXELS,
      )
      : [];
    const detectedSourceWhiteDarkRecoveryBounds = useCartoonRenderTrace
      ? collectInternalFeatureBounds(
        sourceWhiteFeatureAssignment,
        w,
        h,
        color => color === 1,
        CARTOON_RENDER_MIN_WHITE_COMPONENT_PIXELS,
      ).filter(bounds => {
        const width = bounds.maxX - bounds.minX + 1;
        const height = bounds.maxY - bounds.minY + 1;
        return Math.max(width, height) <= Math.max(180, Math.round(Math.min(w, h) * 0.16))
          && width * height <= Math.max(24000, Math.round(w * h * 0.016));
      })
      : [];
    const sourceWhiteDarkRecoveryBounds = isFlatOutlinedIllustration
      ? []
      : detectedSourceWhiteDarkRecoveryBounds;
    const sourceWhiteEyeOutlineBounds = detectedSourceWhiteDarkRecoveryBounds.filter(bounds => {
      const centerY = (bounds.minY + bounds.maxY) / 2;
      const width = bounds.maxX - bounds.minX + 1;
      const height = bounds.maxY - bounds.minY + 1;
      const maxDim = Math.max(width, height);
      return centerY <= h * 0.68
        && maxDim <= Math.max(96, Math.round(Math.min(w, h) * 0.18));
    });
      const protectedSourceOutlineBounds = isFlatOutlinedIllustration ? [] : sourceWhiteEyeOutlineBounds;

    const traceMaskPaths = async (
      mask: Buffer,
      color: string,
      options: TraceMaskPathOptions,
    ): Promise<string[]> => traceMaskPathsWithPotrace(mask, color, { width: w, height: h }, options, { sharp, potrace });

    const traceOriginalDetailPaths = async (colorIndex: number): Promise<string[]> => {
      const mask = Buffer.alloc(w * h, 255);
      let hasPixels = false;
      for (let i = 0; i < w * h; i++) {
        if (assignment[i] !== colorIndex) continue;
        mask[i] = 0;
        hasPixels = true;
      }
      if (!hasPixels) return [];

      return traceMaskPaths(mask, threadColors[colorIndex], {
        turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
        alphaMax: 0.55,
        optTolerance: 0.05,
      });
    };

    const traceSourceDarkInkPaths = async (
      colorIndex: number,
      allowBroadComponents = isFlatOutlinedIllustration,
    ): Promise<string[]> => {
      const candidate = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) {
        if (alphaMask[i] < ALPHA_THRESHOLD) continue;
        const r = pixels[i * 3];
        const g = pixels[i * 3 + 1];
        const b = pixels[i * 3 + 2];
        const maxChannel = Math.max(r, g, b);
        const minChannel = Math.min(r, g, b);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        const saturation = maxChannel > 0 ? (maxChannel - minChannel) / maxChannel : 0;
        const isSourceInk = luminance <= CARTOON_RENDER_SOURCE_INK_LUMINANCE
          && saturation <= CARTOON_RENDER_SOURCE_INK_SATURATION_MAX;
        const isProtectedFeatureInk = luminance <= CARTOON_RENDER_PROTECTED_SOURCE_INK_LUMINANCE
          && saturation <= CARTOON_RENDER_PROTECTED_SOURCE_INK_SATURATION_MAX;
        if (!isSourceInk && !isProtectedFeatureInk) continue;
        candidate[i] = isSourceInk ? 1 : 2;
      }

      const visited = new Uint8Array(w * h);
      const mask = Buffer.alloc(w * h, 255);
      const minPixels = Math.max(10, Math.round(w * h * 0.000025));
      const maxPixels = Math.max(9000, Math.round(w * h * 0.018));
      const maxDim = Math.max(16, Math.round(Math.min(w, h) * 0.36));
      const protectedFeaturePadding = Math.max(18, Math.round(Math.min(w, h) * 0.06));
      const isNearProtectedFeature = (index: number): boolean => {
        if (protectedWhiteFeatureBounds.length === 0) return false;
        const x = index % w;
        const y = (index - x) / w;
        return protectedWhiteFeatureBounds.some(bounds =>
          x >= bounds.minX - protectedFeaturePadding
          && x <= bounds.maxX + protectedFeaturePadding
          && y >= bounds.minY - protectedFeaturePadding
          && y <= bounds.maxY + protectedFeaturePadding,
        );
      };
      const neighbors = [
        [-1, -1], [0, -1], [1, -1],
        [-1, 0],           [1, 0],
        [-1, 1],  [0, 1],  [1, 1],
      ] as const;

      for (let i = 0; i < w * h; i++) {
        if (!candidate[i] || visited[i]) continue;
        const component: number[] = [];
        const stack = [i];
        visited[i] = 1;
        let touchesEdge = false;
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;
        let hasStrictSourceInk = false;
        let hasProtectedFeatureInk = false;

        while (stack.length > 0) {
          const current = stack.pop() as number;
          component.push(current);
          hasStrictSourceInk = hasStrictSourceInk || candidate[current] === 1;
          hasProtectedFeatureInk = hasProtectedFeatureInk || isNearProtectedFeature(current);
          const x = current % w;
          const y = (current - x) / w;
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesEdge = true;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);

          for (const [dx, dy] of neighbors) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const next = ny * w + nx;
            if (visited[next] || !candidate[next]) continue;
            visited[next] = 1;
            stack.push(next);
          }
        }

        const widthPx = maxX - minX + 1;
        const heightPx = maxY - minY + 1;
        if (touchesEdge || component.length < minPixels) continue;
        const isBroadComponent = component.length > maxPixels || Math.max(widthPx, heightPx) > maxDim;
        if (shouldDiscardBroadSourceInkComponent(isBroadComponent, hasProtectedFeatureInk, allowBroadComponents)) continue;
        if (!hasStrictSourceInk) {
          const componentBounds = { minX, minY, maxX, maxY };
          if (!protectedWhiteFeatureBounds.some(bounds => boundsAreNear(componentBounds, bounds, protectedFeaturePadding))) continue;
        }
        for (const index of component) {
          if (isBroadComponent && !allowBroadComponents && !isNearProtectedFeature(index)) continue;
          mask[index] = 0;
        }
      }
      if (!mask.includes(0)) return [];

      removeSmallMaskComponents(mask, w, h, Math.max(10, Math.round(w * h * 0.000015)));
      if (useCartoonRenderTrace) {
        fillSmallMaskHoles(mask, w, h, CARTOON_RENDER_DARK_MAX_HOLE_PIXELS, { preserveElongatedHoles: true });
        dilateBlackMask(mask, w, h, 2);
      }
      return traceMaskPaths(mask, threadColors[colorIndex], {
        turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
        alphaMax: 0.65,
        optTolerance: 0.08,
      });
    };

    // A filled Potrace contour loses its inner contour when it is split into
    // separate embroidery paths. Trace the actual ink center instead: narrow
    // source strokes such as brows and petal dividers then remain single runs.
    const traceFlatIllustrationInkCenterlines = async (colorIndex: number): Promise<string[]> => {
      const mask = Buffer.alloc(w * h, 255);
      for (let i = 0; i < w * h; i++) {
        if (alphaMask[i] < ALPHA_THRESHOLD) continue;
        const r = pixels[i * 3];
        const g = pixels[i * 3 + 1];
        const b = pixels[i * 3 + 2];
        const maxChannel = Math.max(r, g, b);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        const saturation = maxChannel > 0 ? (maxChannel - Math.min(r, g, b)) / maxChannel : 0;
        if (luminance <= CARTOON_RENDER_SOURCE_INK_LUMINANCE
          && saturation <= CARTOON_RENDER_SOURCE_INK_SATURATION_MAX) mask[i] = 0;
      }
      if (!mask.includes(0)) return [];

      const scale = Math.min(1, 500 / Math.max(w, h));
      const traceWidth = Math.max(1, Math.round(w * scale));
      const traceHeight = Math.max(1, Math.round(h * scale));
      const png = await sharp(mask, { raw: { width: w, height: h, channels: 1 } })
        .resize(traceWidth, traceHeight, { kernel: 'nearest' })
        .png()
        .toBuffer();
      const traced = await vectorize(png, traceWidth, traceHeight, {
        ...DEFAULT_SETTINGS,
        centerLine: true,
        threshold: 128,
        minFeatureSize: 2,
        pathSimplification: 1,
      });
      const sourceScaleX = w / traceWidth;
      const sourceScaleY = h / traceHeight;
      const minimumLength = Math.max(8, Math.min(traceWidth, traceHeight) * 0.018);
      return (traced.svg.match(/<path[^>]*\/?\s*>/g) ?? []).flatMap(path => {
        const data = extractPathD(path);
        if (!data) return [];
        const points = flattenPath(data).flat();
        if (points.length < 2) return [];
        const length = points.slice(1).reduce((sum, point, index) => (
          sum + Math.hypot(point.x - points[index].x, point.y - points[index].y)
        ), 0);
        if (length < minimumLength) return [];
        const scaledData = `M ${points.map(point => `${(point.x * sourceScaleX).toFixed(2)} ${(point.y * sourceScaleY).toFixed(2)}`).join(' L ')}`;
        const outline = `<path d="${scaledData}" fill="none" stroke="${threadColors[colorIndex]}" stroke-width="2"/>`;
        return [markCartoonRenderPath(markDetailLinePath(markStitchRolePath(outline, EMBROIDERY_STITCH_ROLE.sourceOutline)))];
      });
    };

    const traceSourceLowerDarkGarmentPaths = async (colorIndex: number): Promise<string[]> => {
      const candidate = new Uint8Array(w * h);
      const minImageDim = Math.min(w, h);
      for (let i = 0; i < w * h; i++) {
        if (alphaMask[i] < ALPHA_THRESHOLD) continue;
        const y = Math.floor(i / w);
        if (y < h * 0.48) continue;
        const r = pixels[i * 3];
        const g = pixels[i * 3 + 1];
        const b = pixels[i * 3 + 2];
        const maxChannel = Math.max(r, g, b);
        const minChannel = Math.min(r, g, b);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        const saturation = maxChannel > 0 ? (maxChannel - minChannel) / maxChannel : 0;
        const isDarkGarmentPixel = luminance <= 78
          && maxChannel <= 140
          && (saturation <= 0.55 || luminance <= 42);
        if (isDarkGarmentPixel) candidate[i] = 1;
      }

      const visited = new Uint8Array(w * h);
      const mask = Buffer.alloc(w * h, 255);
      const minPixels = Math.max(140, Math.round(w * h * 0.00045));
      const maxPixels = Math.max(18000, Math.round(w * h * 0.045));
      const minWidth = Math.max(26, Math.round(minImageDim * 0.07));
      const minHeight = Math.max(14, Math.round(minImageDim * 0.032));
      const minFillRatio = 0.16;
      const neighbors = [
        [-1, -1], [0, -1], [1, -1],
        [-1, 0],           [1, 0],
        [-1, 1],  [0, 1],  [1, 1],
      ] as const;

      let hasPixels = false;
      for (let i = 0; i < w * h; i++) {
        if (!candidate[i] || visited[i]) continue;
        const component: number[] = [];
        const stack = [i];
        visited[i] = 1;
        let touchesEdge = false;
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;

        while (stack.length > 0) {
          const current = stack.pop() as number;
          component.push(current);
          const x = current % w;
          const y = (current - x) / w;
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesEdge = true;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);

          for (const [dx, dy] of neighbors) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const next = ny * w + nx;
            if (visited[next] || !candidate[next]) continue;
            visited[next] = 1;
            stack.push(next);
          }
        }

        const widthPx = maxX - minX + 1;
        const heightPx = maxY - minY + 1;
        const centerY = (minY + maxY) / 2;
        const fillRatio = component.length / Math.max(1, widthPx * heightPx);
        if (
          touchesEdge
          || component.length < minPixels
          || component.length > maxPixels
          || widthPx < minWidth
          || heightPx < minHeight
          || fillRatio < minFillRatio
          || centerY < h * 0.58
        ) {
          continue;
        }

        for (const index of component) {
          mask[index] = 0;
          hasPixels = true;
        }
      }

      if (!hasPixels) return [];
      return traceMaskPaths(mask, threadColors[colorIndex], {
        turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
        alphaMax: 0.68,
        optTolerance: 0.08,
      });
    };

    const traceProtectedFeatureCompactDarkFillPaths = async (colorIndex: number): Promise<string[]> => {
      const protectedDarkFeatureBounds = [...protectedWhiteFeatureBounds, ...sourceWhiteDarkRecoveryBounds];
      if (protectedDarkFeatureBounds.length === 0) return [];

      const minImageDim = Math.min(w, h);
      const maxFeatureDim = Math.max(36, Math.round(minImageDim * 0.16));
      const maxFeatureArea = Math.max(1200, Math.round(w * h * 0.02));
      const minClusterPixels = Math.max(8, Math.round(w * h * 0.000005));
      const maxClusterPixels = Math.max(3200, Math.round(w * h * 0.0035));
      const maxClusterDim = Math.max(96, Math.round(minImageDim * 0.09));
      const selectedMask = Buffer.alloc(w * h, 255);
      const scanned = new Uint8Array(w * h);
      const highlightScanned = new Uint8Array(w * h);
      const neighbors = [
        [-1, -1], [0, -1], [1, -1],
        [-1, 0],           [1, 0],
        [-1, 1],  [0, 1],  [1, 1],
      ] as const;

      const isProtectedDarkPixel = (index: number): boolean => {
        if (alphaMask[index] < ALPHA_THRESHOLD) return false;
        const r = pixels[index * 3];
        const g = pixels[index * 3 + 1];
        const b = pixels[index * 3 + 2];
        const maxChannel = Math.max(r, g, b);
        const minChannel = Math.min(r, g, b);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        const saturation = maxChannel > 0 ? (maxChannel - minChannel) / maxChannel : 0;
        return luminance <= CARTOON_RENDER_PROTECTED_SOURCE_INK_LUMINANCE
          && saturation <= CARTOON_RENDER_PROTECTED_SOURCE_INK_SATURATION_MAX;
      };

      const isCompactNeutralRetinaPixel = (index: number): boolean => {
        if (alphaMask[index] < ALPHA_THRESHOLD) return false;
        const r = pixels[index * 3];
        const g = pixels[index * 3 + 1];
        const b = pixels[index * 3 + 2];
        const maxChannel = Math.max(r, g, b);
        const minChannel = Math.min(r, g, b);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        const saturation = maxChannel > 0 ? (maxChannel - minChannel) / maxChannel : 0;
        return luminance <= CARTOON_RENDER_PROTECTED_SOURCE_INK_LUMINANCE
          && (saturation <= 0.35 || maxChannel <= 70);
      };

      const isRetinaDarkPixel = (index: number): boolean => {
        if (alphaMask[index] < ALPHA_THRESHOLD) return false;
        const r = pixels[index * 3];
        const g = pixels[index * 3 + 1];
        const b = pixels[index * 3 + 2];
        const maxChannel = Math.max(r, g, b);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        return luminance <= 120 && maxChannel <= 170;
      };

      let hasPixels = false;
      for (const bounds of protectedDarkFeatureBounds) {
        const featureWidth = bounds.maxX - bounds.minX + 1;
        const featureHeight = bounds.maxY - bounds.minY + 1;
        const featureMaxDim = Math.max(featureWidth, featureHeight);
        const featureArea = featureWidth * featureHeight;
        if (featureMaxDim <= Math.max(36, Math.round(minImageDim * 0.035))
          && featureArea <= Math.max(700, Math.round(w * h * 0.0005))) {
          const highlightPadding = Math.max(8, Math.round(featureMaxDim * 1.25));
          const left = Math.max(0, bounds.minX - highlightPadding);
          const right = Math.min(w - 1, bounds.maxX + highlightPadding);
          const top = Math.max(0, bounds.minY - highlightPadding);
          const bottom = Math.min(h - 1, bounds.maxY + highlightPadding);
          const highlightMaxClusterPixels = Math.max(3600, Math.round(w * h * 0.0026));
          const highlightMaxClusterDim = Math.max(86, Math.round(minImageDim * 0.075));

          for (let y = top; y <= bottom; y++) {
            for (let x = left; x <= right; x++) {
              const index = y * w + x;
              if (highlightScanned[index] || !isRetinaDarkPixel(index)) continue;

              const component: number[] = [];
              const stack = [index];
              highlightScanned[index] = 1;
              let minX = w;
              let minY = h;
              let maxX = -1;
              let maxY = -1;

              while (stack.length > 0) {
                const current = stack.pop() as number;
                component.push(current);
                const cx = current % w;
                const cy = (current - cx) / w;
                minX = Math.min(minX, cx);
                minY = Math.min(minY, cy);
                maxX = Math.max(maxX, cx);
                maxY = Math.max(maxY, cy);

                for (const [dx, dy] of neighbors) {
                  const nx = cx + dx;
                  const ny = cy + dy;
                  if (nx < left || nx > right || ny < top || ny > bottom) continue;
                  const next = ny * w + nx;
                  if (highlightScanned[next] || !isRetinaDarkPixel(next)) continue;
                  highlightScanned[next] = 1;
                  stack.push(next);
                }
              }

              const clusterWidth = maxX - minX + 1;
              const clusterHeight = maxY - minY + 1;
              const componentBounds = { minX, minY, maxX, maxY };
              if (
                component.length < minClusterPixels
                || component.length > highlightMaxClusterPixels
                || Math.max(clusterWidth, clusterHeight) > highlightMaxClusterDim
                || !boundsAreNear(componentBounds, bounds, Math.max(3, Math.round(featureMaxDim * 0.3)))
              ) {
                continue;
              }

              for (const pixelIndex of component) {
                selectedMask[pixelIndex] = 0;
                hasPixels = true;
              }
            }
          }
        }

        if (Math.max(featureWidth, featureHeight) > maxFeatureDim) continue;
        if (featureWidth * featureHeight > maxFeatureArea) continue;

        const padding = Math.max(3, Math.round(Math.min(featureWidth, featureHeight) * 0.16));
        const innerPadding = Math.max(1, Math.round(Math.min(featureWidth, featureHeight) * 0.04));
        const scanLeft = Math.max(0, bounds.minX - padding);
        const scanRight = Math.min(w - 1, bounds.maxX + padding);
        const scanTop = Math.max(0, bounds.minY - padding);
        const scanBottom = Math.min(h - 1, bounds.maxY + padding);
        const featureLeft = Math.max(0, bounds.minX + innerPadding);
        const featureRight = Math.min(w - 1, bounds.maxX - innerPadding);
        const featureTop = Math.max(0, bounds.minY + innerPadding);
        const featureBottom = Math.min(h - 1, bounds.maxY - innerPadding);
        const isProtectedFeaturePixel = featureMaxDim <= Math.max(36, Math.round(minImageDim * 0.035))
          ? isProtectedDarkPixel
          : isCompactNeutralRetinaPixel;
        const left = scanLeft;
        const right = scanRight;
        const top = scanTop;
        const bottom = scanBottom;
        if (left > right || top > bottom) continue;

        for (let y = top; y <= bottom; y++) {
          for (let x = left; x <= right; x++) {
            const index = y * w + x;
            if (scanned[index] || !isProtectedFeaturePixel(index)) continue;

            const component: number[] = [];
            const stack = [index];
            scanned[index] = 1;
            let minX = w;
            let minY = h;
            let maxX = -1;
            let maxY = -1;
            let featureContactPixels = 0;

            while (stack.length > 0) {
              const current = stack.pop() as number;
              component.push(current);
              const cx = current % w;
              const cy = (current - cx) / w;
              minX = Math.min(minX, cx);
              minY = Math.min(minY, cy);
              maxX = Math.max(maxX, cx);
              maxY = Math.max(maxY, cy);
              if (cx >= featureLeft && cx <= featureRight && cy >= featureTop && cy <= featureBottom) {
                featureContactPixels++;
              }

              for (const [dx, dy] of neighbors) {
                const nx = cx + dx;
                const ny = cy + dy;
                if (nx < left || nx > right || ny < top || ny > bottom) continue;
                const next = ny * w + nx;
                if (scanned[next] || !isProtectedFeaturePixel(next)) continue;
                scanned[next] = 1;
                stack.push(next);
              }
            }

            const clusterWidth = maxX - minX + 1;
            const clusterHeight = maxY - minY + 1;
            const clusterMaxDim = Math.max(clusterWidth, clusterHeight);
            const clusterMinDim = Math.max(1, Math.min(clusterWidth, clusterHeight));
            const aspectRatio = clusterMaxDim / clusterMinDim;
            const touchesFeature = featureContactPixels > 0
              || !(maxX < bounds.minX - 1 || minX > bounds.maxX + 1 || maxY < bounds.minY - 1 || minY > bounds.maxY + 1);
            const isBroadProtectedComponent = component.length > maxClusterPixels
              || clusterMaxDim > maxClusterDim
              || aspectRatio > 4.2;
            if (isBroadProtectedComponent && touchesFeature) {
              const corePadding = Math.max(3, Math.round(Math.min(featureWidth, featureHeight) * 0.25));
              const coreLeft = Math.max(0, bounds.minX + corePadding);
              const coreRight = Math.min(w - 1, bounds.maxX - corePadding);
              const coreTop = Math.max(0, bounds.minY + corePadding);
              const coreBottom = Math.min(h - 1, bounds.maxY - corePadding);
              const interiorPixels = component.filter(pixelIndex => {
                const px = pixelIndex % w;
                const py = (pixelIndex - px) / w;
                return px >= coreLeft && px <= coreRight && py >= coreTop && py <= coreBottom;
              });
              if (interiorPixels.length >= minClusterPixels && interiorPixels.length <= maxClusterPixels) {
                for (const pixelIndex of interiorPixels) {
                  selectedMask[pixelIndex] = 0;
                  hasPixels = true;
                }
              }
              continue;
            }
            if (
              component.length < minClusterPixels
              || isBroadProtectedComponent
              || !touchesFeature
            ) {
              continue;
            }

            for (const pixelIndex of component) {
              selectedMask[pixelIndex] = 0;
              hasPixels = true;
            }
          }
        }
      }

      if (!hasPixels) return [];

      if (!selectedMask.includes(0)) return [];
      fillSmallMaskHoles(selectedMask, w, h, Math.max(24, Math.round(w * h * 0.00004)));
      dilateBlackMask(selectedMask, w, h, 2);
      return traceMaskPaths(selectedMask, threadColors[colorIndex], {
        turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
        alphaMax: 0.58,
        optTolerance: 0.04,
      });
    };

    const createSourceIrisPupilPaths = async (colorIndex: number): Promise<string[]> => {
      const irisMask = new Uint8Array(w * h);
      for (let index = 0; index < w * h; index++) {
        if (alphaMask[index] < ALPHA_THRESHOLD) continue;
        const stats = sourcePixelStats(pixels, index);
        if (stats.hue !== null && stats.hue >= 175 && stats.hue <= 230
          && stats.saturation >= 0.25 && stats.luminance >= 70 && stats.luminance <= 245) {
          irisMask[index] = 1;
        }
      }

      const irisBounds = collectInternalFeatureBounds(
        irisMask,
        w,
        h,
        color => color === 1,
        Math.max(24, Math.round(w * h * 0.00003)),
      ).filter(bounds => {
        const width = bounds.maxX - bounds.minX + 1;
        const height = bounds.maxY - bounds.minY + 1;
        const aspectRatio = width / Math.max(1, height);
        const centerY = (bounds.minY + bounds.maxY) / 2;
        return width >= 8
          && height >= 8
          && Math.max(width, height) <= Math.min(w, h) * 0.24
          && aspectRatio >= 0.45
          && aspectRatio <= 1.6
          && centerY <= h * 0.68;
      });
      const paths: string[] = [];
      const darkNeighbors = [
        [-1, -1], [0, -1], [1, -1],
        [-1, 0],           [1, 0],
        [-1, 1],  [0, 1],  [1, 1],
      ] as const;

      for (const bounds of irisBounds) {
        const visited = new Uint8Array(w * h);
        const candidates: number[][] = [];
        const irisArea = (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1);
        const minPupilPixels = Math.max(12, Math.round(irisArea * 0.008));
        const maxPupilPixels = Math.round(irisArea * 0.8);

        for (let y = bounds.minY; y <= bounds.maxY; y++) {
          for (let x = bounds.minX; x <= bounds.maxX; x++) {
            const start = y * w + x;
            if (visited[start] || alphaMask[start] < ALPHA_THRESHOLD) continue;
            const startStats = sourcePixelStats(pixels, start);
            if (startStats.luminance > 95 || startStats.saturation > 0.65) continue;

            const component: number[] = [];
            const stack = [start];
            visited[start] = 1;
            while (stack.length > 0) {
              const current = stack.pop() as number;
              component.push(current);
              const currentX = current % w;
              const currentY = (current - currentX) / w;
              for (const [dx, dy] of darkNeighbors) {
                const nextX = currentX + dx;
                const nextY = currentY + dy;
                if (nextX < bounds.minX || nextX > bounds.maxX || nextY < bounds.minY || nextY > bounds.maxY) continue;
                const next = nextY * w + nextX;
                if (visited[next] || alphaMask[next] < ALPHA_THRESHOLD) continue;
                const nextStats = sourcePixelStats(pixels, next);
                if (nextStats.luminance > 95 || nextStats.saturation > 0.65) continue;
                visited[next] = 1;
                stack.push(next);
              }
            }

            if (component.length >= minPupilPixels && component.length <= maxPupilPixels) {
              candidates.push(component);
            }
          }
        }

        const pupilPixels = candidates.sort((a, b) => b.length - a.length)[0];
        if (!pupilPixels) continue;
        const pupilMask = Buffer.alloc(w * h, 255);
        for (const index of pupilPixels) pupilMask[index] = 0;
        paths.push(...await traceMaskPaths(pupilMask, threadColors[colorIndex], {
          turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
          alphaMax: 0.58,
          optTolerance: 0.04,
        }));
      }

      return paths;
    };

    const createSourceWhiteEyeRetinaPaths = (colorIndex: number): string[] => {
      const paths: string[] = [];
      for (const bounds of sourceWhiteEyeOutlineBounds) {
        const featureWidth = bounds.maxX - bounds.minX + 1;
        const featureHeight = bounds.maxY - bounds.minY + 1;
        if (featureWidth < 12 || featureHeight < 12) continue;

        const padX = Math.max(2, Math.round(featureWidth * 0.22));
        const padY = Math.max(2, Math.round(featureHeight * 0.22));
        const left = Math.min(bounds.maxX, bounds.minX + padX);
        const right = Math.max(bounds.minX, bounds.maxX - padX);
        const top = Math.min(bounds.maxY, bounds.minY + padY);
        const bottom = Math.max(bounds.minY, bounds.maxY - padY);
        let count = 0;
        let sumX = 0;
        let sumY = 0;
        for (let y = top; y <= bottom; y++) {
          for (let x = left; x <= right; x++) {
            const index = y * w + x;
            if (alphaMask[index] < ALPHA_THRESHOLD) continue;
            const r = pixels[index * 3];
            const g = pixels[index * 3 + 1];
            const b = pixels[index * 3 + 2];
            const maxChannel = Math.max(r, g, b);
            const minChannel = Math.min(r, g, b);
            const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
            const saturation = maxChannel > 0 ? (maxChannel - minChannel) / maxChannel : 0;
            if (luminance > 95 || (maxChannel > 132 && saturation < 0.28)) continue;
            count += 1;
            sumX += x;
            sumY += y;
          }
        }
        if (count < Math.max(12, Math.round(featureWidth * featureHeight * 0.012))) continue;

        const cx = sumX / count;
        const cy = sumY / count;
        const rx = Math.min(Math.max(featureWidth * 0.08, 4), 12);
        const ry = Math.min(Math.max(featureHeight * 0.16, 8), 22);
        const d = [
          `M${(cx - rx).toFixed(3)} ${cy.toFixed(3)}`,
          `C${(cx - rx).toFixed(3)} ${(cy - ry * 0.552).toFixed(3)} ${(cx - rx * 0.552).toFixed(3)} ${(cy - ry).toFixed(3)} ${cx.toFixed(3)} ${(cy - ry).toFixed(3)}`,
          `C${(cx + rx * 0.552).toFixed(3)} ${(cy - ry).toFixed(3)} ${(cx + rx).toFixed(3)} ${(cy - ry * 0.552).toFixed(3)} ${(cx + rx).toFixed(3)} ${cy.toFixed(3)}`,
          `C${(cx + rx).toFixed(3)} ${(cy + ry * 0.552).toFixed(3)} ${(cx + rx * 0.552).toFixed(3)} ${(cy + ry).toFixed(3)} ${cx.toFixed(3)} ${(cy + ry).toFixed(3)}`,
          `C${(cx - rx * 0.552).toFixed(3)} ${(cy + ry).toFixed(3)} ${(cx - rx).toFixed(3)} ${(cy + ry * 0.552).toFixed(3)} ${(cx - rx).toFixed(3)} ${cy.toFixed(3)} Z`,
        ].join(' ');
        paths.push(`<path d="${d}" fill="${threadColors[colorIndex]}"/>`);
      }
      return paths;
    };

    const traceSourceMagentaLinePaths = async (colorIndex: number): Promise<string[]> => {
      const target = paletteStats[colorIndex];
      if (!target || target.hue === null) return [];
      const mask = Buffer.alloc(w * h, 255);
      let hasPixels = false;
      for (let i = 0; i < w * h; i++) {
        if (alphaMask[i] < ALPHA_THRESHOLD) continue;
        const x = i % w;
        const y = (i - x) / w;
        const stats = sourcePixelStats(pixels, i);
        if (
          stats.hue === null
          || hueDistance(stats.hue, target.hue) > 30
          || stats.luminance > CARTOON_RENDER_SOURCE_MAGENTA_LINE_LUMINANCE_MAX
          || stats.saturation < CARTOON_RENDER_SOURCE_MAGENTA_LINE_SATURATION_MIN
          || localLuminanceSpread(pixels, alphaMask, w, h, x, y, 2) < CARTOON_RENDER_SOURCE_MAGENTA_LINE_MIN_SPREAD
        ) {
          continue;
        }
        mask[i] = 0;
        hasPixels = true;
      }
      if (!hasPixels) return [];

      removeSmallMaskComponents(mask, w, h, Math.max(8, Math.round(w * h * 0.00004)));
      return traceMaskPaths(mask, threadColors[colorIndex], {
        turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
        alphaMax: 0.55,
        optTolerance: 0.04,
      });
    };

    const traceSourceBlueDetailPaths = async (colorIndex: number): Promise<string[]> => {
      const target = paletteStats[colorIndex];
      if (!target || target.hue === null) return [];
      const candidate = new Uint8Array(w * h);
      const minImageDim = Math.min(w, h);
      const minPixels = Math.max(10, Math.round(w * h * 0.000025));
      const maxAccentPixels = Math.max(520, Math.round(w * h * 0.0018));
      const maxLineThickness = Math.max(8, Math.round(minImageDim * 0.024));
      const maxBroadFillRatio = 0.48;
      const neighbors = [
        [-1, -1], [0, -1], [1, -1],
        [-1, 0],           [1, 0],
        [-1, 1],  [0, 1],  [1, 1],
      ] as const;

      for (let i = 0; i < w * h; i++) {
        if (alphaMask[i] < ALPHA_THRESHOLD) continue;
        const x = i % w;
        const y = (i - x) / w;
        const stats = sourcePixelStats(pixels, i);
        if (
          stats.hue === null
          || hueDistance(stats.hue, target.hue) > 34
          || stats.luminance > CARTOON_RENDER_SOURCE_BLUE_DETAIL_LUMINANCE_MAX
          || stats.saturation < CARTOON_RENDER_SOURCE_BLUE_DETAIL_SATURATION_MIN
          || localLuminanceSpread(pixels, alphaMask, w, h, x, y, 2) < CARTOON_RENDER_SOURCE_MAGENTA_LINE_MIN_SPREAD
        ) {
          continue;
        }
        candidate[i] = 1;
      }

      const mask = Buffer.alloc(w * h, 255);
      const visited = new Uint8Array(w * h);
      let hasPixels = false;
      for (let i = 0; i < w * h; i++) {
        if (visited[i] || !candidate[i]) continue;
        const component: number[] = [];
        const stack = [i];
        visited[i] = 1;
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;

        while (stack.length > 0) {
          const current = stack.pop() as number;
          component.push(current);
          const cx = current % w;
          const cy = (current - cx) / w;
          minX = Math.min(minX, cx);
          minY = Math.min(minY, cy);
          maxX = Math.max(maxX, cx);
          maxY = Math.max(maxY, cy);

          for (const [dx, dy] of neighbors) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const next = ny * w + nx;
            if (visited[next] || !candidate[next]) continue;
            visited[next] = 1;
            stack.push(next);
          }
        }

        if (component.length < minPixels) continue;
        const widthPx = maxX - minX + 1;
        const heightPx = maxY - minY + 1;
        const maxDim = Math.max(widthPx, heightPx);
        const minDim = Math.max(1, Math.min(widthPx, heightPx));
        const aspectRatio = maxDim / minDim;
        const fillRatio = component.length / Math.max(1, widthPx * heightPx);
        const isLineLike = minDim <= maxLineThickness && (aspectRatio >= 2.4 || fillRatio <= maxBroadFillRatio);
        const isSparseContourNetwork = fillRatio <= 0.14
          && component.length <= Math.max(9000, Math.round(w * h * 0.024))
          && maxDim <= Math.round(minImageDim * 0.82);
        const isCompactAccent = component.length <= maxAccentPixels
          && maxDim <= Math.max(28, Math.round(minImageDim * 0.09))
          && fillRatio <= 0.72;
        if (!isLineLike && !isSparseContourNetwork && !isCompactAccent) continue;

        for (const pixelIndex of component) {
          mask[pixelIndex] = 0;
          hasPixels = true;
        }
      }
      if (!hasPixels) return [];

      return traceMaskPaths(mask, threadColors[colorIndex], {
        turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
        alphaMax: 0.55,
        optTolerance: 0.04,
      });
    };

    const traceSourceNeutralHardwarePaths = async (expandPasses: number = 0): Promise<string[]> => {
      const candidate = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) {
        if (alphaMask[i] < ALPHA_THRESHOLD) continue;
        const r = pixels[i * 3];
        const g = pixels[i * 3 + 1];
        const b = pixels[i * 3 + 2];
        const maxChannel = Math.max(r, g, b);
        const minChannel = Math.min(r, g, b);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        const saturation = maxChannel > 0 ? (maxChannel - minChannel) / maxChannel : 0;
        if (
          luminance < CARTOON_RENDER_HARDWARE_LUMINANCE_MIN
          || luminance > CARTOON_RENDER_HARDWARE_LUMINANCE_MAX
          || saturation > CARTOON_RENDER_HARDWARE_SATURATION_MAX
        ) {
          continue;
        }
        candidate[i] = 1;
      }

      const visited = new Uint8Array(w * h);
      const mask = Buffer.alloc(w * h, 255);
      const minPixels = Math.max(12, Math.round(w * h * 0.00003));
      const maxPixels = Math.max(900, Math.round(w * h * 0.006));
      const maxDim = Math.max(18, Math.round(Math.min(w, h) * 0.24));
      const neighbors = [
        [-1, -1], [0, -1], [1, -1],
        [-1, 0],           [1, 0],
        [-1, 1],  [0, 1],  [1, 1],
      ] as const;

      for (let i = 0; i < w * h; i++) {
        if (!candidate[i] || visited[i]) continue;
        const component: number[] = [];
        const stack = [i];
        visited[i] = 1;
        let touchesEdge = false;
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;

        while (stack.length > 0) {
          const current = stack.pop() as number;
          component.push(current);
          const x = current % w;
          const y = (current - x) / w;
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesEdge = true;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);

          for (const [dx, dy] of neighbors) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const next = ny * w + nx;
            if (visited[next] || !candidate[next]) continue;
            visited[next] = 1;
            stack.push(next);
          }
        }

        const widthPx = maxX - minX + 1;
        const heightPx = maxY - minY + 1;
        if (touchesEdge || component.length < minPixels || component.length > maxPixels) continue;
        if (Math.max(widthPx, heightPx) > maxDim) continue;
        for (const index of component) mask[index] = 0;
      }

      if (expandPasses > 0) {
        dilateBlackMask(mask, w, h, expandPasses);
      }

      return traceMaskPaths(mask, CARTOON_RENDER_HARDWARE_THREAD, {
        turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
        alphaMax: 0.6,
        optTolerance: 0.06,
      });
    };

    const chooseCartoonLineColor = (sourceColor: number): number | null => {
      if (sourceColor === 255 || isWhiteIdx[sourceColor]) return null;
      const source = paletteStats[sourceColor];
      const chooseCandidate = (allowDarkNeutral: boolean): number | null => {
        let bestColor: number | null = null;
        let bestScore = Infinity;

        for (let c = 0; c < palette.length; c++) {
          if (c === sourceColor) continue;
          if (isWhiteIdx[c]) continue;
          const candidate = paletteStats[c];
          const sameHue =
            source.hue !== null
            && candidate.hue !== null
            && hueDistance(source.hue, candidate.hue) <= 42;
          const darkNeutral = candidate.luminance < 65 && candidate.saturation < 0.2;
          if (!sameHue && (!allowDarkNeutral || !darkNeutral)) continue;

          const meaningfullyDarker = candidate.luminance <= source.luminance - 12;
          if (!meaningfullyDarker && source.luminance > 95) continue;

          const score =
            candidate.luminance
            + (sameHue ? 0 : 36)
            + (c === sourceColor ? 24 : 0);
          if (score < bestScore) {
            bestColor = c;
            bestScore = score;
          }
        }

        return bestColor;
      };

      const sameHueLine = chooseCandidate(false);
      if (sameHueLine !== null) return sameHueLine;

      if (source.saturation >= 0.18 && source.chroma >= 18) return null;

      const neutralLine = chooseCandidate(true);
      if (neutralLine !== null) return neutralLine;

      for (let c = 0; c < palette.length; c++) {
        if (isWhiteIdx[c]) continue;
        const candidate = paletteStats[c];
        const darkNeutral = candidate.luminance < 65 && candidate.saturation < 0.2;
        if (darkNeutral) return c;
      }

      return source.luminance < 140 && source.saturation < 0.18 ? sourceColor : null;
    };

    const traceCartoonEdgeDetailPaths = async (): Promise<Map<number, string[]>> => {
      const masks = new Map<number, Buffer>();
      const ensureMask = (color: number): Buffer => {
        const existing = masks.get(color);
        if (existing) return existing;
        const mask = Buffer.alloc(w * h, 255);
        masks.set(color, mask);
        return mask;
      };

      const localRadius = 2;
      const minContrast = 10;
      const minSpread = 16;

      for (let y = localRadius; y < h - localRadius; y++) {
        for (let x = localRadius; x < w - localRadius; x++) {
          const idx = y * w + x;
          const sourceColor = assignment[idx];
          if (sourceColor === 255 || isWhiteIdx[sourceColor] || alphaMask[idx] < ALPHA_THRESHOLD) continue;

          const r = pixels[idx * 3];
          const g = pixels[idx * 3 + 1];
          const b = pixels[idx * 3 + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum > 185) continue;

          let neighborCount = 0;
          let neighborLum = 0;
          let minLum = Infinity;
          let maxLum = -Infinity;
          for (let dy = -localRadius; dy <= localRadius; dy++) {
            for (let dx = -localRadius; dx <= localRadius; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              const ny = y + dy;
              const nidx = ny * w + nx;
              if (alphaMask[nidx] < ALPHA_THRESHOLD || assignment[nidx] === 255) continue;
              const nr = pixels[nidx * 3];
              const ng = pixels[nidx * 3 + 1];
              const nb = pixels[nidx * 3 + 2];
              const nlum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
              neighborLum += nlum;
              minLum = Math.min(minLum, nlum);
              maxLum = Math.max(maxLum, nlum);
              neighborCount++;
            }
          }

          if (neighborCount < 6) continue;
          const avgLum = neighborLum / neighborCount;
          if (avgLum - lum < minContrast || maxLum - minLum < minSpread) continue;

          const lineColor = chooseCartoonLineColor(sourceColor);
          if (lineColor === null) continue;
          ensureMask(lineColor)[idx] = 0;
        }
      }

      const traced = new Map<number, string[]>();
      for (const [color, mask] of masks) {
        traced.set(color, await traceMaskPaths(mask, threadColors[color], {
          turdSize: CARTOON_RENDER_DETAIL_TURD_SIZE,
          alphaMax: 0.55,
          optTolerance: 0.05,
        }));
      }
      return traced;
    };

    const edgeDetailPathsByColor = useCartoonRenderTrace
      ? await traceCartoonEdgeDetailPaths()
      : new Map<number, string[]>();

    // Trace each color mask
    const activeColorIndices: number[] = [];
    for (let c = 0; c < palette.length; c++) {
      // Build a grayscale mask: 0 (black) where this color, 255 (white) elsewhere
      const mask = Buffer.alloc(w * h);
      let hasPixels = false;
      for (let i = 0; i < w * h; i++) {
        if (traceAssignment[i] === c) {
          mask[i] = 0;   // traced region
          hasPixels = true;
        } else {
          mask[i] = 255;  // background
        }
      }

      if (!hasPixels) continue;

      const sourceHueLogoMask = useFlatGraphicTrace && preserveLogoDetailColors && !usingProvidedColors
        ? buildSaturatedLogoSourceHueMask(pixels, alphaMask, traceAssignment, w, h, c, paletteStats[c])
        : null;
      if (sourceHueLogoMask) {
        // The source hue is more reliable than palette assignment at the
        // boundary of a small accent; unioning both leaves stray color marks.
        mask.set(sourceHueLogoMask);
      }

      // Clear outer 2px border to eliminate edge artifacts (spurious vertical/horizontal lines)
      const EDGE_CLEAR = 2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (x < EDGE_CLEAR || x >= w - EDGE_CLEAR || y < EDGE_CLEAR || y >= h - EDGE_CLEAR) {
            mask[y * w + x] = 255;
          }
        }
      }

      // User-selected flat logo palettes can still quantize antialias specks
      // into the wrong thread color. Apply the same component cleanup there.
      if (sourceColorRampTrace && c === sourceColorRampDarkestIndex) {
        removeSmallMaskComponents(mask, w, h, 1);
        fillSmallMaskHoles(mask, w, h, 3);
      } else if (preserveLogoDetailColors && (!usingProvidedColors || (hasUserProvidedColors && useFlatGraphicTrace))) {
        const minLogoComponentPixels = Math.max(16, Math.round(w * h * 0.00045));
        const minLogoWhiteComponentPixels = Math.max(16, Math.round(w * h * 0.000025));
        const minLogoAccentComponentPixels = Math.max(16, Math.round(w * h * 0.00008));
        const stats = paletteStats[c];
        const colorCoverage = totalOpaque > 0 ? assignedPixelCounts[c] / totalOpaque : 0;
        const isLogoAccent = !!stats
          && stats.hue !== null
          && stats.saturation >= 0.12
          && stats.luminance >= 35
          && stats.luminance <= 235
          && colorCoverage <= 0.35;
        const minComponentPixels = isWhiteIdx[c]
          ? minLogoWhiteComponentPixels
          : isLogoAccent
          ? minLogoAccentComponentPixels
          : minLogoComponentPixels;
        removeSmallMaskComponents(mask, w, h, minComponentPixels);
        if (!useFlatGraphicTrace) {
          fillSmallMaskHoles(mask, w, h, minComponentPixels * 2);
        }
      }

      if (useCartoonRenderTrace && (!isWhiteIdx[c] || isFlatOutlinedIllustration)) {
        const minCartoonComponentPixels = isFlatOutlinedIllustration && isWhiteIdx[c]
          ? Math.max(24, Math.round(w * h * 0.000025))
          : Math.max(24, Math.round(w * h * CARTOON_RENDER_BASE_MIN_COMPONENT_RATIO));
        removeSmallMaskComponents(mask, w, h, minCartoonComponentPixels);
      }

      const erosionPasses = isLineArt && isGreyIdx[c] ? 2 : 0;
      if (erosionPasses > 0) {
        // Erode dark/grey masks to remove thin boundary strips
        for (let pass = 0; pass < erosionPasses; pass++) {
          const eroded = Buffer.from(mask);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              if (mask[y * w + x] !== 0) continue;
              if ((y > 0 && mask[(y - 1) * w + x] === 255) ||
                  (y < h - 1 && mask[(y + 1) * w + x] === 255) ||
                  (x > 0 && mask[y * w + (x - 1)] === 255) ||
                  (x < w - 1 && mask[y * w + (x + 1)] === 255)) {
                eroded[y * w + x] = 255;
              }
            }
          }
          for (let i = 0; i < w * h; i++) mask[i] = eroded[i];
        }
      } else if (!useFlatGraphicTrace) {
        // Keep flat-graphic colors inside their source-owned masks. Growing
        // colors into the background creates a fringe and closes real gaps.
        // Dilate non-black masks by 1px, but only into background pixels —
        // don't expand into pixels owned by another color region.
        const dilated = Buffer.from(mask);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            if (mask[idx] === 0) continue; // already traced
            if (traceAssignment[idx] !== 255 && traceAssignment[idx] !== c) continue;
            if ((y > 0 && mask[(y - 1) * w + x] === 0) ||
                (y < h - 1 && mask[(y + 1) * w + x] === 0) ||
                (x > 0 && mask[y * w + (x - 1)] === 0) ||
                (x < w - 1 && mask[y * w + (x + 1)] === 0)) {
              dilated[idx] = 0;
            }
          }
        }
        for (let i = 0; i < w * h; i++) mask[i] = dilated[i];
      }

      const isBodyShadow = useCartoonRenderTrace && !isBlackIdx[c] && !isWhiteIdx[c] && paletteStats[c] && paletteStats[c].luminance < 110;
      const shouldFillDarkCartoonHoles =
        useCartoonRenderTrace
        && (isMutedDarkCartoonIdx[c] || isBodyShadow);

      if (shouldFillDarkCartoonHoles) {
        fillSmallMaskHoles(mask, w, h, CARTOON_RENDER_DARK_MAX_HOLE_PIXELS, { preserveElongatedHoles: true });
      }

      const isMonochromeLogoInk = useFlatGraphicTrace
        && preserveLogoDetailColors
        && !usingProvidedColors
        && isBlackIdx[c]
        && !paletteStats.some((stats, index) => {
          return !isWhiteIdx[index]
            && !isBlackIdx[index]
            && stats.hue !== null
            && stats.saturation >= 0.22
            && stats.chroma >= 24;
        });
      const isCartoonRenderDetailColor = useCartoonRenderTrace && smoothingProtection[c];
      const turdSize = isLineArt
        ? 2
        : isMonochromeLogoInk
          ? 3
        : preserveFlatColorDetails && isBlackIdx[c]
          ? 1
          : preserveFlatColorDetails
          ? preserveLogoDetailColors ? 1 : 5
            : useCartoonRenderTrace
              ? isCartoonRenderDetailColor
                // Black ink is "detail-protected" but on noisy/photographic
                // cartoon sources every anti-alias speck along an outline gets
                // its own tiny path. Use a higher turd_size for black detail to
                // suppress that stipple while still keeping real ink features
                // (eye detail, brow lines).
                ? isBlackIdx[c]
                  ? CARTOON_RENDER_BLACK_TURD_SIZE
                  : CARTOON_RENDER_DETAIL_TURD_SIZE
                // Same logic for unprotected black: anti-alias speckle along
                // outlines produces hundreds of tiny black islands. A larger
                // turd_size collapses them while leaving real ink shapes
                // intact (Knuckles' eyelids, mouth, brow ridge are >50 px).
                : isBlackIdx[c]
                  ? CARTOON_RENDER_BLACK_TURD_SIZE
                  : CARTOON_RENDER_TURD_SIZE
              : 0;
      const alphaMax = isMonochromeLogoInk ? 0.95 : useCartoonRenderTrace && !isCartoonRenderDetailColor ? 0.85 : 0.7;
      const optTolerance = isMonochromeLogoInk ? 0.28 : useCartoonRenderTrace && !isCartoonRenderDetailColor ? 0.2 : 0.1;

      const isSaturatedDarkCartoonOutlineColor = useCartoonRenderTrace
        && !isBlackIdx[c]
        && (paletteStats[c]?.luminance ?? Infinity) < 70
        && (paletteStats[c]?.saturation ?? 0) >= 0.22;
      const sourceRegions = (useFlatGraphicTrace && preserveLogoDetailColors) || isSaturatedDarkCartoonOutlineColor
        ? inferTraceMaskSourceRegions(mask, { width: w, height: h }, threadColors[c])
        : [];
      const fillColorIndices = new Set<number>();
      const outlineBoundaryColorIndices = new Set<number>();
      for (let fillColorIndex = 0; fillColorIndex < paletteStats.length; fillColorIndex++) {
        if (fillColorIndex === c) continue;
        const stats = paletteStats[fillColorIndex];
        if (stats && stats.luminance > 70) outlineBoundaryColorIndices.add(fillColorIndex);
        if (stats && stats.luminance > 70 && stats.luminance <= 220) fillColorIndices.add(fillColorIndex);
      }
      const outlineRegions = sourceRegions.filter(region => (
        region.role === EMBROIDERY_SOURCE_REGION_ROLE.outline
        && region.fillRatio <= 0.7
      ));
      const convertOutlineComponents = ((useFlatGraphicTrace && preserveLogoDetailColors) || isSaturatedDarkCartoonOutlineColor)
        && (paletteStats[c]?.luminance ?? Infinity) < 70
        && outlineRegions.length > 0
        && sourceRegions.length <= 64;
      // A solid wordmark can contain a few narrow glyph fragments (such as
      // punctuation) that the generic region classifier calls outlines. The
      // previous all-fill requirement then traced every letter as one compound
      // path and added centerlines through the glyphs. Keep each glyph as a
      // separate fill when one dark ink color dominates the artwork.
      let darkInkPixels = 0;
      let otherInkPixels = 0;
      if (useFlatGraphicTrace && isBlackIdx[c] && sourceRegions.length >= 6 && sourceRegions.length <= 64) {
        for (const assignedColor of traceAssignment) {
          if (assignedColor === 255 || isWhiteIdx[assignedColor]) continue;
          if (assignedColor === c) darkInkPixels++;
          else otherInkPixels++;
        }
      }
      const wordmarkLikeRegions = sourceRegions.length >= 6
        && sourceRegions.filter(region => region.role === EMBROIDERY_SOURCE_REGION_ROLE.fill).length >= sourceRegions.length * 0.8
        && darkInkPixels / Math.max(1, darkInkPixels + otherInkPixels) >= 0.95;
      const compactColorWordmark = compactLogoColors !== null
        && !isWhiteIdx[c]
        && (paletteStats[c]?.saturation ?? 0) >= 0.2
        && sourceRegions.length >= 6
        && sourceRegions.length <= 160
        && sourceRegions.filter(region => region.role === EMBROIDERY_SOURCE_REGION_ROLE.fill).length >= sourceRegions.length * 0.6;
      const separateWordmarkFills = useFlatGraphicTrace
        && preserveLogoDetailColors
        && sourceRegions.length >= 3
        && (compactColorWordmark
          || (isBlackIdx[c] && sourceRegions.length <= 64 && (sourceRegions.every(region => region.role === EMBROIDERY_SOURCE_REGION_ROLE.fill)
            || wordmarkLikeRegions)));
      let paths: string[];
      if (separateWordmarkFills) {
        // Each letter needs its own stitch object. One compound path lets the
        // fill planner sew visible travel lines between unrelated glyphs.
        paths = [];
        for (const region of sourceRegions) {
          const component = createCroppedForegroundComponentMask(mask, { width: w, height: h }, region.seedIndex);
          const regionPaths = await traceMaskPathsWithPotrace(
            component.mask,
            threadColors[c],
            { width: component.width, height: component.height },
            { turdSize, alphaMax, optTolerance },
            { sharp, potrace },
            { ...region, role: EMBROIDERY_SOURCE_REGION_ROLE.fill },
            { x: component.offsetX, y: component.offsetY },
          );
          paths.push(...regionPaths);
        }
      } else if (convertOutlineComponents) {
        const remainingMask = Buffer.from(mask);
        const outlineMask = Buffer.alloc(mask.length, 255);
        const outlineVisited = new Uint8Array(mask.length);
        for (const region of outlineRegions) {
          moveForegroundComponentToMasks(
            mask,
            { width: w, height: h },
            region.seedIndex,
            outlineVisited,
            outlineMask,
            remainingMask,
          );
        }
        // Preserve flat artwork's detected outline as its original filled
        // contour. Skeletonizing a thick border and expanding it back into
        // parallel stitch rails creates hooks and blunt overshoots at acute
        // corners (especially sail peaks). A closed contour lets the
        // embroidery planner follow the actual silhouette instead.
        const outlinePaths = useFlatGraphicTrace && preserveLogoDetailColors
          ? (await Promise.all(outlineRegions.map(async (region) => {
            const component = createCroppedForegroundComponentMask(
              mask,
              { width: w, height: h },
              region.seedIndex,
            );
            return traceMaskPathsWithPotrace(
              component.mask,
              threadColors[c],
              { width: component.width, height: component.height },
              { turdSize, alphaMax, optTolerance },
              { sharp, potrace },
              region,
              { x: component.offsetX, y: component.offsetY },
            );
          }))).flat()
          : await traceOutlineCenterlinePaths(
            outlineMask,
            { width: w, height: h },
            threadColors[c],
            traceAssignment,
            c,
            outlineBoundaryColorIndices,
            true,
            true,
          );
        if (outlinePaths.length > 0) {
          const remainingPaths = remainingMask.includes(0)
            ? await traceMaskPaths(remainingMask, threadColors[c], { turdSize, alphaMax, optTolerance })
            : [];
          paths = [...remainingPaths, ...outlinePaths];
        } else {
          paths = await traceMaskPaths(mask, threadColors[c], { turdSize, alphaMax, optTolerance });
        }
      } else {
        // Extract <path> elements from Potrace output
        paths = await traceMaskPaths(mask, threadColors[c], { turdSize, alphaMax, optTolerance });
      }
      if (paths.length > 0) {
        activeColorIndices.push(c);
        const sourceOutlineCenterlines = !separateWordmarkFills
          && !convertOutlineComponents
          && !isSaturatedDarkCartoonOutlineColor
          && sourceRegions.length > 0
          && sourceRegions.length <= 64
          && (paletteStats[c]?.saturation ?? 0) >= 0.22
          && sourceRegions.every(region => region.fillRatio <= 0.7)
          ? await traceOutlineCenterlinePaths(
            mask,
            { width: w, height: h },
            threadColors[c],
            traceAssignment,
            c,
            fillColorIndices,
          )
          : [];
        const fillMode = traceMode === 'flat_graphic' || (
          useCartoonRenderTrace
          && (isWhiteIdx[c] || isBlackIdx[c])
          && !isFlatOutlinedIllustration
        )
          ? undefined
          : useCartoonRenderTrace && (isMutedDarkCartoonIdx[c] || isBodyShadow)
            ? EMBROIDERY_FILL_MODE.solid
            : EMBROIDERY_FILL_MODE.sparse;
        const pathParts = useCartoonRenderTrace && isBlackIdx[c]
          ? paths.flatMap(splitPathElementSubpaths)
            .filter(path => !isIsolatedCartoonBlackSpeck(path, w, h, protectedWhiteFeatureBounds))
          : paths;
        const isCartoonUnderlayFillGroup = useCartoonRenderTrace && (isBlackIdx[c] || isMutedDarkCartoonIdx[c]);
        const coloredPaths = (isFlatOutlinedIllustration && isBlackIdx[c] ? [] : pathParts)
          .map(path => {
            const sourceRegionIds = readPathAttribute(path, EMBROIDERY_SVG_ATTR.sourceRegionIds)
              ?.split(/\s+/)
              .filter(Boolean) ?? [];
            const sourceRegionRole = readSourceRegionRole(path);
            const isFlatLogoFillPath = useFlatGraphicTrace
              && preserveLogoDetailColors
              && !isFlatOutlinedIllustration
              && (
                (compactColorWordmark && sourceRegionRole === EMBROIDERY_SOURCE_REGION_ROLE.fill)
                || (!usingProvidedColors && isBlackIdx[c] && (
                  sourceRegionRole === EMBROIDERY_SOURCE_REGION_ROLE.fill
                  || (sourceRegionIds.length >= 3
                    && sourceRegionIds.every(id => id.startsWith('src-outline-')))
                ))
              );
            const pathFillMode = useCartoonRenderTrace && isBlackIdx[c]
              ? isThinCartoonBlackOutlinePath(path, w, h) ? undefined : EMBROIDERY_FILL_MODE.solid
              : useFlatGraphicTrace && sourceRegionRole === EMBROIDERY_SOURCE_REGION_ROLE.highlight
                ? EMBROIDERY_FILL_MODE.solid
              : isFlatLogoFillPath
                ? EMBROIDERY_FILL_MODE.solid
                : fillMode;
            const colored = colorizePath(path, threadColors[c], pathFillMode);
            const rolePath = pathFillMode
              ? markStitchRolePath(colored, isCartoonUnderlayFillGroup ? EMBROIDERY_STITCH_ROLE.underlayFill : EMBROIDERY_STITCH_ROLE.fillRegion)
              : colored;
            return useCartoonRenderTrace ? markCartoonRenderPath(rolePath) : rolePath;
          });
        coloredPaths.push(...sourceOutlineCenterlines);
        const useSourceDetailTrace = useCartoonRenderTrace || preserveLogoDetailColors;
        const markSourceDetailPath = (path: string, protectedDetail = false): string => {
          const rolePath = markStitchRolePath(path, protectedDetail ? EMBROIDERY_STITCH_ROLE.tinyDetail : EMBROIDERY_STITCH_ROLE.sourceDetail);
          return useCartoonRenderTrace ? markCartoonRenderPath(rolePath) : markContractSourceDetailPath(rolePath);
        };
        const shouldRecoverSourceDarkInk = useSourceDetailTrace
          && isBlackIdx[c]
          && (!useFlatGraphicTrace || hasNativeTransparency || isFlatOutlinedIllustration);
        const sourceDarkInkPaths = shouldRecoverSourceDarkInk && !isFlatOutlinedIllustration
          ? reconcileRecoveredDetailsWithCounters(
            paths,
            (await traceSourceDarkInkPaths(c)).flatMap(splitPathElementSubpaths),
          ).flatMap(path => {
            if (isBroadLowerCartoonGarmentPath(path, w, h)) return [];
            const protectedSolidMark = isProtectedFeatureSolidDarkMark(path, protectedWhiteFeatureBounds, w, h);
            const shouldUseLineMode = !protectedSolidMark && (
              isThinCartoonBlackOutlinePath(path, w, h)
              || isBroadSourceDarkInkLinePath(path, w, h)
            );
            const colored = colorizePath(path, threadColors[c], shouldUseLineMode ? undefined : EMBROIDERY_FILL_MODE.solid);
            if (!shouldUseLineMode) return markSourceDetailPath(colored, protectedSolidMark);
            if (isBroadProtectedFeatureSourceOutline(path, protectedSourceOutlineBounds, w, h)) return [];

            const pathData = extractPathD(path);
            const sourceWidth = pathData
              ? estimateSourceOutlineWidth(
                flattenPath(pathData).flat(),
                traceAssignment,
                { width: w, height: h },
                c,
              )
              : null;
            const markedOutline = markStitchRolePath(
              withSourceOutlineWidth(colored, sourceWidth),
              EMBROIDERY_STITCH_ROLE.sourceOutline,
            );
            return markCartoonRenderPath(markDetailLinePath(markedOutline));
          })
          : [];
        const protectedFeatureCompactDarkFillPaths = useCartoonRenderTrace && isBlackIdx[c]
          ? (await traceProtectedFeatureCompactDarkFillPaths(c))
            .flatMap(splitPathElementSubpaths)
            .filter(path => !isThinCartoonBlackOutlinePath(path, w, h) && !isBroadSourceDarkInkLinePath(path, w, h))
            .map(path => markSourceDetailPath(colorizePath(path, threadColors[c], EMBROIDERY_FILL_MODE.solid), true))
          : [];
        const sourceWhiteEyeRetinaPaths = useCartoonRenderTrace
          && (isFlatOutlinedIllustration ? c === isBlackIdx.findIndex(Boolean) : isBlackIdx[c])
          ? (isFlatOutlinedIllustration ? await createSourceIrisPupilPaths(c) : createSourceWhiteEyeRetinaPaths(c))
            .map(path => markSourceDetailPath(colorizePath(path, threadColors[c], EMBROIDERY_FILL_MODE.solid), true))
          : [];
        const paletteStat = paletteStats[c];
        const paletteHue = paletteStat?.hue;
        const sourceBlueDetailPaths = useCartoonRenderTrace
          && !isBlackIdx[c]
          && !isWhiteIdx[c]
          && paletteHue !== null
          && paletteHue !== undefined
          && paletteHue >= 175
          && paletteHue <= 230
          && paletteStat.luminance <= 100
          ? (await traceSourceBlueDetailPaths(c)).flatMap(splitPathElementSubpaths).flatMap(path => {
            const d = extractPathD(path);
            if (!d) return [];
            const strokeColor = cartoonRenderDarkLineThread ?? threadColors[c];
            const summary = summarizeSubpath(d);
            const isCompactAccessory = summary
              && paletteStat.luminance <= 85
              && summary.maxDim <= Math.max(16, Math.round(Math.min(w, h) * 0.045))
              && summary.bboxArea <= Math.max(220, Math.round(w * h * 0.00075))
              && summary.fillRatio >= 0.22
              && summary.aspectRatio <= 2.8;
            if (isCompactAccessory) {
              return markSourceDetailPath(colorizePath(path, strokeColor, EMBROIDERY_FILL_MODE.solid), true);
            }
            return markDetailLinePath(`<path d="${d}" fill="none" stroke="${strokeColor}" stroke-width="1" ${EMBROIDERY_SVG_ATTR.traceMode}="${EMBROIDERY_TRACE_MODE.cartoonRender}"/>`);
          })
          : [];
        const sourceMagentaLinePaths = useCartoonRenderTrace
          && !isBlackIdx[c]
          && !isWhiteIdx[c]
          && paletteHue !== null
          && paletteHue !== undefined
          && paletteHue >= 300
          && paletteHue <= 350
          && paletteStat.luminance <= 90
          ? (await traceSourceMagentaLinePaths(c)).map(path => markCartoonRenderPath(colorizePath(path, threadColors[c])))
          : [];
        const originalDetailPaths = useCartoonRenderTrace && smoothingProtection[c]
          ? await traceOriginalDetailPaths(c)
          : [];
        // When the raw trace itself produces a large number of paths, the source
        // is photographic/anti-aliased rather than crisp vector art — adding the
        // detail overlay on top only amplifies stipple noise. Skip the overlay
        // for noisy colors.
        const overlayWouldAddNoise = paths.length > CARTOON_RENDER_DETAIL_OVERLAY_NOISE_THRESHOLD;
        const detailOverlayPaths = useCartoonRenderTrace && !isBlackIdx[c] && !overlayWouldAddNoise
          ? [
            ...buildCartoonDetailOverlayPaths(edgeDetailPathsByColor.get(c) ?? [], threadColors[c], palette[c], w, h, cartoonRenderDarkLineThread),
            ...buildCartoonDetailOverlayPaths(originalDetailPaths, threadColors[c], palette[c], w, h, cartoonRenderDarkLineThread),
            ...buildCartoonDetailOverlayPaths(paths, threadColors[c], palette[c], w, h, cartoonRenderDarkLineThread),
          ].slice(0, CARTOON_RENDER_DETAIL_OVERLAY_MAX_PER_COLOR)
          : [];
        const groupPaths = [
          ...coloredPaths,
          ...sourceDarkInkPaths,
          ...protectedFeatureCompactDarkFillPaths,
          ...sourceWhiteEyeRetinaPaths,
          ...sourceBlueDetailPaths,
          ...sourceMagentaLinePaths,
          ...(isFlatOutlinedIllustration ? [] : detailOverlayPaths),
        ];
        const hasUnderlayFill = groupPaths.some(path => hasStitchRole(path, EMBROIDERY_STITCH_ROLE.underlayFill));
        pathGroups.push({
          colorIndex: c,
          luminance: paletteStats[c]?.luminance,
          isBlack: isBlackIdx[c],
          isWhite: isWhiteIdx[c],
          hasUnderlayFill,
          drawPriority: hasUnderlayFill
            ? -1
            : sourceBlueDetailPaths.length > 0 || sourceMagentaLinePaths.length > 0 ? 2.5 : undefined,
          markup: `  <g id="color-${c}" ${EMBROIDERY_SVG_ATTR.threadColor}="${threadColors[c]}">\n${groupPaths.join('\n')}\n  </g>`,
        });
      }
    }

    if (useCartoonRenderTrace || preserveLogoDetailColors) {
      const hasOnlyBlackAndWhiteLogoThreads = useFlatGraphicTrace
        && preserveLogoDetailColors
        && !usingProvidedColors
        && !pathGroups.some(group => !group.isWhite && !group.isBlack);
      const compactHardwareMaxSubpathDim = Math.max(22, Math.round(Math.min(w, h) * 0.064));
      const compactHardwareMaxSubpathArea = Math.max(520, Math.round(w * h * 0.0018));
      const lowerHardwareMaxSubpathDim = Math.max(72, Math.round(Math.min(w, h) * 0.15));
      const lowerHardwareMaxSubpathArea = Math.max(5200, Math.round(w * h * 0.012));
      const isInsideEyeWhiteFeature = (
        bounds: { minX: number; minY: number; maxX: number; maxY: number },
        padRatio = 0.12,
      ): boolean => {
        const widthPx = bounds.maxX - bounds.minX + 1;
        const heightPx = bounds.maxY - bounds.minY + 1;
        const area = Math.max(1, widthPx * heightPx);
        const centerX = (bounds.minX + bounds.maxX) / 2;
        const centerY = (bounds.minY + bounds.maxY) / 2;

        return sourceWhiteEyeOutlineBounds.some(eyeBounds => {
          const padX = Math.max(3, Math.round((eyeBounds.maxX - eyeBounds.minX + 1) * padRatio));
          const padY = Math.max(3, Math.round((eyeBounds.maxY - eyeBounds.minY + 1) * padRatio));
          const minX = eyeBounds.minX - padX;
          const maxX = eyeBounds.maxX + padX;
          const minY = eyeBounds.minY - padY;
          const maxY = eyeBounds.maxY + padY;
          const overlapWidth = Math.max(0, Math.min(bounds.maxX, maxX) - Math.max(bounds.minX, minX) + 1);
          const overlapHeight = Math.max(0, Math.min(bounds.maxY, maxY) - Math.max(bounds.minY, minY) + 1);
          const overlapRatio = (overlapWidth * overlapHeight) / area;
          const centerInside = centerX >= minX && centerX <= maxX && centerY >= minY && centerY <= maxY;
          return centerInside || overlapRatio >= 0.42;
        });
      };
      const shouldRecoverNeutralHardware = (useCartoonRenderTrace && !isFlatOutlinedIllustration)
        || hasOnlyBlackAndWhiteLogoThreads;
      const hardwarePathEntries = (shouldRecoverNeutralHardware ? await traceSourceNeutralHardwarePaths() : [])
        .flatMap(splitPathElementSubpaths)
        .map(path => {
          const d = extractPathD(path);
          if (!d) return null;
          const summary = summarizeSubpath(d);
          if (!summary) return null;
          if (isInsideEyeWhiteFeature(summary.bounds, 0.75)) return null;
          const widthPx = summary.bounds.maxX - summary.bounds.minX + 1;
          const heightPx = summary.bounds.maxY - summary.bounds.minY + 1;
          const centerY = (summary.bounds.minY + summary.bounds.maxY) / 2;
          const isCompactHardware = Math.max(widthPx, heightPx) <= compactHardwareMaxSubpathDim
            && widthPx * heightPx <= compactHardwareMaxSubpathArea;
          const isLowerBodyHardware = centerY >= h * 0.70
            && Math.max(widthPx, heightPx) <= lowerHardwareMaxSubpathDim
            && widthPx * heightPx <= lowerHardwareMaxSubpathArea;
          if (!isCompactHardware && !isLowerBodyHardware) return null;
          return { path, isCompactHardware, isLowerBodyHardware };
        })
        .filter((entry): entry is { path: string; isCompactHardware: boolean; isLowerBodyHardware: boolean } => entry !== null);
      const darkHardwareThread = useCartoonRenderTrace ? cartoonRenderDarkLineThread : undefined;
      const darkHardwarePaths = darkHardwareThread
        ? hardwarePathEntries.filter(entry => entry.isCompactHardware && !entry.isLowerBodyHardware).map(entry => entry.path)
        : [];
      const hardwarePaths = hardwarePathEntries
        .filter(entry => !darkHardwarePaths.includes(entry.path))
        .map(entry => entry.path);
      if (darkHardwareThread && darkHardwarePaths.length > 0) {
        const darkHardwareThreadIndex = threadColors.findIndex(color => color.toLowerCase() === darkHardwareThread.toLowerCase());
        pathGroups.push({
          colorIndex: darkHardwareThreadIndex >= 0 ? darkHardwareThreadIndex : palette.length,
          luminance: 30,
          drawPriority: 5.5,
          markup: `  <g id="color-hardware-dark" ${EMBROIDERY_SVG_ATTR.threadColor}="${darkHardwareThread}">\n${darkHardwarePaths
            .map(path => {
              const rolePath = markStitchRolePath(
                colorizePath(path, darkHardwareThread, EMBROIDERY_FILL_MODE.solid),
                EMBROIDERY_STITCH_ROLE.tinyDetail,
              );
              return useCartoonRenderTrace ? markCartoonRenderPath(rolePath) : markContractSourceDetailPath(rolePath);
            })
            .join('\n')}\n  </g>`,
        });
      }
      if (hardwarePaths.length > 0) {
        const neutralDetailPathData = hardwarePaths.map(extractPathD).filter((pathData): pathData is string => !!pathData).join(' ');
        const blackGroupIndex = pathGroups.findIndex(group => group.isBlack);
        if (hasOnlyBlackAndWhiteLogoThreads && blackGroupIndex >= 0 && neutralDetailPathData) {
          pathGroups[blackGroupIndex] = {
            ...pathGroups[blackGroupIndex],
            markup: appendPathDataToFirstPath(pathGroups[blackGroupIndex].markup, neutralDetailPathData),
          };
        } else {
          pathGroups.push({
            colorIndex: palette.length,
            luminance: 198,
            drawPriority: 5,
            markup: `  <g id="color-hardware" ${EMBROIDERY_SVG_ATTR.threadColor}="${CARTOON_RENDER_HARDWARE_THREAD}">\n${hardwarePaths
              .map(path => {
                const colored = markStitchRolePath(
                  colorizePath(path, CARTOON_RENDER_HARDWARE_THREAD, EMBROIDERY_FILL_MODE.solid),
                  EMBROIDERY_STITCH_ROLE.sourceDetail,
                );
                return useCartoonRenderTrace ? markCartoonRenderPath(colored) : markContractSourceDetailPath(colored);
              })
              .join('\n')}\n  </g>`,
          });
        }
      }
    }

    if (useCartoonRenderTrace && !isFlatOutlinedIllustration) {
      const blackIndex = isBlackIdx.findIndex(Boolean);
      if (blackIndex >= 0) {
        const lowerDarkGarmentPaths = (await traceSourceLowerDarkGarmentPaths(blackIndex))
          .flatMap(splitPathElementSubpaths)
          .filter(path => !isThinCartoonBlackOutlinePath(path, w, h))
          .map(path => markCartoonRenderPath(markStitchRolePath(colorizePath(path, threadColors[blackIndex], EMBROIDERY_FILL_MODE.solid), EMBROIDERY_STITCH_ROLE.fillRegion)));
        const lateDarkPaths = (await traceSourceDarkInkPaths(blackIndex))
          .flatMap(splitPathElementSubpaths)
          .filter(path => !isBroadLowerCartoonGarmentPath(path, w, h) && !isThinCartoonBlackOutlinePath(path, w, h) && !isBroadSourceDarkInkLinePath(path, w, h))
          .map(path => markCartoonRenderPath(markStitchRolePath(colorizePath(path, threadColors[blackIndex], EMBROIDERY_FILL_MODE.solid), EMBROIDERY_STITCH_ROLE.tinyDetail)));
        const trueBlackIndex = threadColors.findIndex(color => color.toLowerCase() === '#000000');
        const retinaThreadIndex = trueBlackIndex >= 0 ? trueBlackIndex : blackIndex;
        const retinaDarkPaths = createSourceWhiteEyeRetinaPaths(retinaThreadIndex)
          .map(path => markCartoonRenderPath(markStitchRolePath(colorizePath(path, threadColors[retinaThreadIndex], EMBROIDERY_FILL_MODE.solid), EMBROIDERY_STITCH_ROLE.tinyDetail)));
        if (lowerDarkGarmentPaths.length > 0) {
          pathGroups.push({
            colorIndex: blackIndex,
            luminance: paletteStats[blackIndex]?.luminance,
            isBlack: true,
            drawPriority: 2.2,
            markup: `  <g id="color-${blackIndex}-lower-dark-garment" ${EMBROIDERY_SVG_ATTR.threadColor}="${threadColors[blackIndex]}">\n${lowerDarkGarmentPaths.join('\n')}\n  </g>`,
          });
        }
        const lateDarkMarkup = [...lateDarkPaths, ...retinaDarkPaths];
        if (lateDarkMarkup.length > 0) {
          pathGroups.push({
            colorIndex: blackIndex,
            luminance: paletteStats[blackIndex]?.luminance,
            isBlack: true,
            drawPriority: 4,
            markup: `  <g id="color-${blackIndex}-late-dark" ${EMBROIDERY_SVG_ATTR.threadColor}="${threadColors[blackIndex]}">\n${lateDarkMarkup.join('\n')}\n  </g>`,
          });
        }
      }
    }

    if (useCartoonRenderTrace && isFlatOutlinedIllustration) {
      const blackIndex = isBlackIdx.findIndex(Boolean);
      if (blackIndex >= 0) {
        const compactSourceOutlines = await traceFlatIllustrationInkCenterlines(blackIndex);
        if (compactSourceOutlines.length > 0) {
          pathGroups.push({
            colorIndex: blackIndex,
            luminance: paletteStats[blackIndex]?.luminance,
            isBlack: true,
            drawPriority: 4,
            markup: `  <g id="color-${blackIndex}-compact-source-outlines" ${EMBROIDERY_SVG_ATTR.threadColor}="${threadColors[blackIndex]}">\n${compactSourceOutlines.join('\n')}\n  </g>`,
          });
        }
      }
    }

    const activeColors = activeColorIndices.map(i => threadColors[i]);
    const preferredThreadOrder = thinInkThreadOrder ?? (sourceColorRampTrace
      ? inferFourColorBotanicalLayerOrder(activeColorIndices.map(index => ({
        hex: threadColors[index],
        hue: paletteStats[index].hue,
        luminance: paletteStats[index].luminance,
      })))
      : null);
    if ((useCartoonRenderTrace || preserveLogoDetailColors) && pathGroups.some(group => group.markup.includes(`${EMBROIDERY_SVG_ATTR.threadColor}="${CARTOON_RENDER_HARDWARE_THREAD}"`))) {
      activeColors.push(CARTOON_RENDER_HARDWARE_THREAD);
    }
    if (pathGroups.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No paths traced from the image.' },
        { status: 422 },
      );
    }

    const orderedPathGroups = [...pathGroups].sort((a, b) => {
      if (traceMode !== 'cartoon_render' && traceMode !== 'flat_graphic') return 0;
      const aStats = paletteStats[a.colorIndex];
      const bStats = paletteStats[b.colorIndex];
      const aIsBlack = a.isBlack ?? isBlackIdx[a.colorIndex] ?? false;
      const bIsBlack = b.isBlack ?? isBlackIdx[b.colorIndex] ?? false;
      const aPriority = a.drawPriority ?? (aIsBlack ? 2 : (a.isWhite ?? isWhiteIdx[a.colorIndex] ?? false) ? 1 : 0);
      const bPriority = b.drawPriority ?? (bIsBlack ? 2 : (b.isWhite ?? isWhiteIdx[b.colorIndex] ?? false) ? 1 : 0);
      if (aPriority !== bPriority) return aPriority - bPriority;
      if (aIsBlack !== bIsBlack) return aIsBlack ? 1 : -1;
      const aIsWhite = a.isWhite ?? isWhiteIdx[a.colorIndex] ?? false;
      const bIsWhite = b.isWhite ?? isWhiteIdx[b.colorIndex] ?? false;
      if (aIsWhite !== bIsWhite) return aIsWhite ? 1 : -1;
      return (b.luminance ?? bStats?.luminance ?? 0) - (a.luminance ?? aStats?.luminance ?? 0);
    });

    // Build combined multi-color SVG (no fixed width/height so it scales to container)
    const traceProfileAttribute = isFlatOutlinedIllustration
      ? ` ${EMBROIDERY_SVG_ATTR.traceProfile}="${EMBROIDERY_TRACE_PROFILE.flatOutlinedIllustration}"`
      : '';
    const threadOrderAttribute = preferredThreadOrder
      ? ` ${EMBROIDERY_SVG_ATTR.threadOrder}="${preferredThreadOrder.join(' ')}"`
      : '';
    const sourceColorRampAttribute = sourceColorRampTrace
      ? ` ${EMBROIDERY_SVG_ATTR.sourceColorRamp}="true"`
      : '';
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"${traceProfileAttribute}${threadOrderAttribute}${sourceColorRampAttribute}
     viewBox="0 0 ${w} ${h}">
${orderedPathGroups.map(group => group.markup).join('\n')}
</svg>`;

    return NextResponse.json({
      success: true,
      svg,
      colorCount: activeColors.length,
      detectedColors: activeColors,
      traceMode,
      recommendedStitchType,
      sourceColorRampTrace,
      preferredThreadOrder,
      // M-perc-7b step 4: expose perception verdict so the UI can show
      // a "Detected: <category>" badge. Always present in the response
      // shape; values may be undefined when the flag is off or the
      // caller pinned a style (`source === 'requested'`).
      perceptionCategory: resolvedStyle.perceptionCategory,
      perceptionConfidence: resolvedStyle.perceptionConfidence,
      perceptionSource: resolvedStyle.source,
      assignmentDebugStages,
    });
  } catch (error) {
    console.error('Color trace error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Color tracing failed.' },
      { status: 500 },
    );
  }
}
