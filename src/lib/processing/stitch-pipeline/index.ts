export { STITCH, JUMP, TRIM, COLOR_CHANGE, STOP, END } from './types';
export type { Stitch, StitchBlock, StitchPlan } from './types';

import type { EmbroiderySettings } from '../../types';
import type { StitchBlock, StitchPlan, SvgGeometry, SvgPathData } from './types';
import { JUMP, STITCH } from './types';
import {
  applySvgTransform,
  extractPathsWithColors,
  orderSatinPathSubpaths,
  parseSvgGeometry,
  readPreferredThreadOrder,
} from './svg-parser';
import { createElements, normalizePalette, hexLuminance } from './element-factory';
import { assemblePlan, computePlanStats } from './plan-assembler';
import { computeBoundingBox, computeHoopScale, fitToHoop } from './hoop-fitter';
import { SatinColumnElement } from './elements/satin-column';
import { BeanStitchElement } from './elements/bean-stitch';
import { RunningStitchElement, type RunningStitchDigitizeOptions } from './elements/running-stitch';
import { distance, flattenPath, pointsEqual, type Point } from '../svg-path';
import {
  EMBROIDERY_STITCH_ROLE,
  EMBROIDERY_SVG_ATTR,
  EMBROIDERY_TRACE_PROFILE,
  hasEmbroiderySvgFlag,
} from '../../embroidery-svg-contract';
import { classifySatins } from '../../embroidery-v2/satin-classifier';
import { svgToDesignIR } from '../../embroidery-v2/svg-to-ir';
import type { ExperimentalSatinFragment, ExperimentalSatinPathOutcome } from './experimental-satin-fallback';
import { ExperimentalRailSatinElement, firstFittedRailSatinCrossing, joinContiguousRailSections, validateFittedRailSatin, type ExperimentalRailReplacement, type ProtectedOpening } from './experimental-rail-satin';
import { auditPolylineCoverage } from '../experimental-polyline-coverage';

const EDGE_BORDER_REFERENCE_COLOR = '__lasertrace_edge_border_reference__';
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MIN_EDGE_PERIMETER = 3;
const MIN_EDGE_AREA = 0.5;
const TEXT_HOOP_MARGIN_MM = 3;

interface EdgeContour {
  points: Point[];
  area: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  sample: Point;
}

interface GridPoint {
  x: number;
  y: number;
}

interface GridSegment {
  start: GridPoint;
  end: GridPoint;
}

export interface DigitizeOptions {
  /** Keep SVG coordinates in their physical canvas instead of centering the design to the hoop. */
  fitToHoop?: boolean;
  /** Research-only settings for plain v1 line-art running stitches. */
  experimentalRunningStitch?: RunningStitchDigitizeOptions;
  /** Research only: report skipped satin fragments and disable direct bridges. */
  experimentalSatinFallback?: (fragments: ExperimentalSatinFragment[]) => void;
  /** Research only: report the planned stitch disposition of each traced subpath. */
  experimentalSatinAudit?: (outcomes: ExperimentalSatinPathOutcome[]) => void;
  /** Research only: replace selected complete SVG paths with authored rail sections. */
  experimentalRailReplacements?: ExperimentalRailReplacement[];
  /** Research only: let each paired-rail column enter at either end while retaining underlay-first order. */
  experimentalRailReverseRouting?: boolean;
  /** Receives opening polygons in final fitted coordinates for PES verification. */
  experimentalFittedOpenings?: (openings: ProtectedOpening[]) => void;
  /** Receives the research rail source-mm to fitted-mm transform for decoded coverage. */
  experimentalFittedRailTransform?: (transform: { scale: number; offsetX: number; offsetY: number }) => void;
}

export function digitize(
  svgContent: string,
  settings: EmbroiderySettings,
  options: DigitizeOptions = {},
): StitchPlan {
  if (options.experimentalRunningStitch && (settings.artworkStyle !== 'line_art'
    || settings.stitchType !== 'running_stitch' || settings.outlineOnly || settings.automaticSatinConversion)) {
    throw new Error('Experimental running-stitch routing only supports plain v1 line-art running stitches.');
  }
  if (options.experimentalSatinFallback && (settings.stitchType !== 'satin_traced_lines'
    || settings.outlineOnly || settings.automaticSatinConversion || options.experimentalRunningStitch)) {
    throw new Error('Experimental satin fallback requires plain traced satin without experimental running-stitch routing.');
  }
  if (options.experimentalRailReplacements && (settings.stitchType !== 'satin_traced_lines'
    || settings.outlineOnly || settings.automaticSatinConversion)) {
    throw new Error('Experimental rail satin requires plain traced satin.');
  }
  const geometry = parseSvgGeometry(svgContent);
  const preferredThreadOrder = readPreferredThreadOrder(svgContent);
  const paths = extractPathsWithColors(svgContent);
  const replacementIndices = new Set<number>();
  for (const replacement of options.experimentalRailReplacements ?? []) {
    if (replacement.sections.length === 0) {
      throw new Error(`Experimental rail replacement ${replacement.sourcePathIndex} has no sections.`);
    }
    for (const pathIndex of [replacement.sourcePathIndex, ...(replacement.coveredSourcePathIndices ?? [])]) {
      if (!Number.isInteger(pathIndex) || pathIndex < 0
        || pathIndex >= paths.length || replacementIndices.has(pathIndex)) {
        throw new Error(`Invalid or duplicate experimental rail replacement path ${pathIndex}.`);
      }
      replacementIndices.add(pathIndex);
    }
  }
  const rootSvgTag = svgContent.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const hoopMargin = paths.some(path => path.isText)
    ? TEXT_HOOP_MARGIN_MM
    : settings.letteringGraphics && hasEmbroiderySvgFlag(rootSvgTag, EMBROIDERY_SVG_ATTR.sourceColorRamp)
      ? 6 : 0;
  const palette = normalizePalette(settings.threadColors);
  if (palette.length === 0) palette.push('#111827');

  const scaleX = geometry.physicalWidth / geometry.viewBoxWidth;
  const scaleY = geometry.physicalHeight / geometry.viewBoxHeight;
  const offsetX = geometry.offsetX;
  const offsetY = geometry.offsetY;

  const designW = geometry.physicalWidth;
  const designH = geometry.physicalHeight;
  const flatOutlinedProfileAttribute = `${EMBROIDERY_SVG_ATTR.traceProfile}="${EMBROIDERY_TRACE_PROFILE.flatOutlinedIllustration}"`;
  const profileSettings: EmbroiderySettings = svgContent.includes(flatOutlinedProfileAttribute)
    ? { ...settings, flatOutlinedIllustration: true }
    : settings;

  const polylinesByPath: Point[][][] = paths.map(path => {
    const polylines = flattenPath(path.d);
    const transformedPolylines = polylines.map(pl =>
      pl.map((pt) => {
        const transformed = path.transform ? applySvgTransform(pt, path.transform) : pt;
        return {
          x: (transformed.x - offsetX) * scaleX,
          y: (transformed.y - offsetY) * scaleY,
        };
      }),
    );
    return path.embroideryTextElement === 'satin'
      ? orderSatinPathSubpaths(transformedPolylines)
      : transformedPolylines;
  });
  // A viewport-only SVG has no physical scale for its paths. Fit its source
  // geometry before digitizing so fill spacing, underlay, and routing limits
  // are evaluated in the same millimetres as an explicitly sized SVG.
  const hasViewBox = /<svg\b[^>]*\bviewBox\s*=/i.test(svgContent);
  const rawBounds = computePolylineBounds(polylinesByPath);
  const sourceScale = options.fitToHoop !== false && settings.letteringGraphics && !hasViewBox && rawBounds
    ? Math.min(1, computeHoopScale(rawBounds, settings.hoopWidth, settings.hoopHeight, hoopMargin))
    : 1;
  if (sourceScale < 1) {
    for (const polylines of polylinesByPath) {
      for (const polyline of polylines) {
        for (const point of polyline) {
          point.x *= sourceScale;
          point.y *= sourceScale;
        }
      }
    }
  }
  for (const replacement of options.experimentalRailReplacements ?? []) {
    const rails = replacement.sections.flatMap(section => [
      section.stations.map(station => station.left),
      section.stations.map(station => station.right),
      section.stations.map(station => ({
        x: (station.left.x + station.right.x) / 2,
        y: (station.left.y + station.right.y) / 2,
      })),
    ]);
    for (const pathIndex of [replacement.sourcePathIndex, ...(replacement.coveredSourcePathIndices ?? [])]) {
      if (paths[pathIndex].color.toLowerCase() !== paths[replacement.sourcePathIndex].color.toLowerCase()) {
        throw new Error(`Experimental rail replacement ${pathIndex} has a different source color; path was not replaced.`);
      }
      const source = polylinesByPath[pathIndex];
      if (source.length === 0 || source.some(polyline => polyline.length < 2)
        || rails.some(rail => rail.length < 2)) {
        throw new Error(`Experimental rail replacement ${pathIndex} has invalid source geometry.`);
      }
      const coverage = auditPolylineCoverage(source, rails, 0.5, 0.25);
      if (coverage.some(result => result.samplesBeyondTolerance > 0)) {
        const missing = coverage.reduce((sum, result) => sum + result.samplesBeyondTolerance, 0);
        throw new Error(`Experimental rail replacement ${pathIndex} leaves ${missing} source samples beyond 0.5 mm; path was not replaced.`);
      }
    }
  }

  const scaledPaths = paths.map(path => path.sourceOutlineWidth === undefined
    ? path
    : {
      ...path,
      sourceOutlineWidth: path.sourceOutlineWidth * Math.sqrt(Math.abs(scaleX * scaleY)) * sourceScale,
    });
  // The classifier measures regions in SVG physical units. A traced image
  // supplies only a pixel viewBox, so its apparent millimeter widths are
  // arbitrary and can yield pathological satin on a few tiny fragments.
  const rootAttributes = svgContent.match(/<svg\b([^>]*)>/i)?.[1] ?? '';
  const hasPhysicalDimension = (name: 'width' | 'height') =>
    new RegExp(`(?:^|\\s)${name}\\s*=\\s*["'][\\d.]+\\s*(?:mm|cm|in|pt)["']`, 'i')
      .test(rootAttributes);
  const canClassifySatin = hasPhysicalDimension('width') && hasPhysicalDimension('height');
  const elementInputs = settings.automaticSatinConversion && canClassifySatin
    ? prepareAutomaticSatinPaths(svgContent, scaledPaths, polylinesByPath, settings.rowSpacing)
    : { paths: scaledPaths, polylinesByPath };
  const buildBlocks = (scale: number): { blocks: StitchBlock[]; borderColor: string; fragments: ExperimentalSatinFragment[]; outcomes: ExperimentalSatinPathOutcome[] } => {
    const eff: EmbroiderySettings = scale < 1 ? {
      ...profileSettings,
      rowSpacing: profileSettings.rowSpacing / scale,
      fillStitchLength: profileSettings.fillStitchLength / scale,
      runningStitchLength: profileSettings.runningStitchLength / scale,
      pullCompensation: profileSettings.pullCompensation / scale,
      stitchScaleCompensation: 1 / scale,
    } : profileSettings;
    const fragments: ExperimentalSatinFragment[] = [];
    const outcomes: ExperimentalSatinPathOutcome[] = [];
    const elements = createElements(elementInputs.paths, elementInputs.polylinesByPath, eff, palette,
      options.experimentalSatinFallback ? fragments : undefined, replacementIndices,
      options.experimentalSatinAudit ? outcomes : undefined);
    for (const replacement of options.experimentalRailReplacements ?? []) {
      const color = paths[replacement.sourcePathIndex].color;
      for (const section of joinContiguousRailSections(replacement.sections)) {
        elements.push(new ExperimentalRailSatinElement(section, replacement.protectedOpenings, color,
          options.experimentalRailReverseRouting === true));
      }
    }
    const blocks = assemblePlan(elements, eff, options.experimentalRunningStitch,
      Boolean(options.experimentalSatinFallback || options.experimentalRailReplacements),
      preferredThreadOrder ?? undefined);
    // The silhouette is only a fallback when no path produced outline stitches.
    const shouldAddCartoonEdgeBorder = false;
    const shouldAddEdgeBorder = Boolean(settings.outlineOnly) && blocks.length === 0;
    const nonTextPolylinesByPath = polylinesByPath.filter((_, i) => !paths[i]?.isText);
    const rawEdgePolylines = shouldAddEdgeBorder
      ? selectImageEdgePolylines(nonTextPolylinesByPath, geometry, shouldAddCartoonEdgeBorder)
      : [];
    const edgePolylines = rawEdgePolylines.filter(pl => !isBannerLikePolyline(pl));
    const borderColor = chooseBorderColor(blocks, paths, palette, shouldAddCartoonEdgeBorder);
    const edgeBorderBlock = createEdgeBorder(edgePolylines, borderColor, eff);
    return {
      blocks: edgeBorderBlock ? [...blocks, { ...edgeBorderBlock, color: EDGE_BORDER_REFERENCE_COLOR }] : blocks,
      borderColor,
      fragments,
      outcomes,
    };
  };

  const sourceBounds = computePolylineBounds(polylinesByPath);
  let hoopScale = options.fitToHoop === false || !sourceBounds ? 1 : computeHoopScale(
    sourceBounds, settings.hoopWidth, settings.hoopHeight, hoopMargin,
  );
  let generated = buildBlocks(hoopScale);
  if (options.fitToHoop !== false) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const validBlocks = generated.blocks.filter(block => block.stitches.every(
        stitch => Number.isFinite(stitch.x) && Number.isFinite(stitch.y),
      ));
      const bbox = computeBoundingBox(validBlocks);
      const actualScale = bbox
        ? computeHoopScale(bbox, settings.hoopWidth, settings.hoopHeight, hoopMargin)
        : options.experimentalSatinFallback ? hoopScale : 1;
      // A smaller sewn footprint already fits at the current spacing scale.
      // Increasing the scale here can oscillate when stitch geometry changes
      // near a spacing threshold. The final hoop fit remains authoritative.
      if (actualScale >= hoopScale * 0.9999) break;
      hoopScale = actualScale;
      generated = buildBlocks(hoopScale);
    }
  }
  const { blocks, borderColor } = generated;
  const fitted = options.fitToHoop === false
    ? { blocks: blocks.filter(block => block.color !== EDGE_BORDER_REFERENCE_COLOR), width: designW, height: designH }
    : fitToHoop(
      blocks,
      settings.hoopWidth,
      settings.hoopHeight,
      hoopMargin,
    );

  let fittedBlocks = fitted.blocks.filter(block => block.color !== EDGE_BORDER_REFERENCE_COLOR);
  const fittedEdgeBorder = fitted.blocks.find(block => block.color === EDGE_BORDER_REFERENCE_COLOR);
  if (fittedEdgeBorder) {
    fittedBlocks = appendBorderBlock(fittedBlocks, { ...fittedEdgeBorder, color: borderColor });
  }

  if (options.experimentalRailReplacements?.length) {
    const bbox = computeBoundingBox(blocks);
    const fitScale = options.fitToHoop === false || !bbox ? 1
      : computeHoopScale(bbox, settings.hoopWidth, settings.hoopHeight, hoopMargin);
    const fitOffsetX = options.fitToHoop === false || !bbox ? 0
      : (Math.max(10, Math.min(400, settings.hoopWidth)) - fitted.width) / 2 - bbox.minX * fitScale;
    const fitOffsetY = options.fitToHoop === false || !bbox ? 0
      : (Math.max(10, Math.min(400, settings.hoopHeight)) - fitted.height) / 2 - bbox.minY * fitScale;
    const transform = (point: Point): Point => ({
      x: point.x * fitScale + fitOffsetX,
      y: point.y * fitScale + fitOffsetY,
    });
    options.experimentalFittedRailTransform?.({ scale: fitScale, offsetX: fitOffsetX, offsetY: fitOffsetY });
    const fittedOpenings: ProtectedOpening[] = [];
    for (const replacement of options.experimentalRailReplacements) {
      for (const opening of replacement.protectedOpenings) {
        fittedOpenings.push({ id: opening.id, polygon: opening.polygon.map(transform) });
        const crossingBlockIndex = fittedBlocks.findIndex(block =>
          !validateFittedRailSatin(block.stitches, opening, transform));
        if (crossingBlockIndex >= 0) {
          const block = fittedBlocks[crossingBlockIndex];
          const stitchIndex = firstFittedRailSatinCrossing(block.stitches, opening, transform);
          const crossing = stitchIndex === undefined ? ''
            : `, stitches ${stitchIndex - 1}–${stitchIndex} ${JSON.stringify(block.stitches.slice(stitchIndex - 1, stitchIndex + 1))}`;
          throw new Error(`Experimental rail replacement ${replacement.sourcePathIndex} closes protected opening ${opening.id} after fitting and grid rounding (block ${crossingBlockIndex}${crossing}).`);
        }
      }
    }
    options.experimentalFittedOpenings?.(fittedOpenings);
  }

  const stats = computePlanStats(fittedBlocks);
  options.experimentalSatinFallback?.(generated.fragments);
  options.experimentalSatinAudit?.(generated.outcomes);

  return {
    blocks: fittedBlocks,
    width: fitted.width,
    height: fitted.height,
    stitchCount: stats.stitchCount,
    colorChanges: stats.colorChanges,
  };
}

function computePolylineBounds(polylinesByPath: Point[][][]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const polylines of polylinesByPath) {
    for (const polyline of polylines) {
      for (const point of polyline) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);
      }
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

function prepareAutomaticSatinPaths(
  svgContent: string,
  paths: SvgPathData[],
  polylinesByPath: Point[][][],
  rowSpacing: number,
): { paths: SvgPathData[]; polylinesByPath: Point[][][] } {
  const regions = classifySatins(svgToDesignIR(svgContent)).ir.regions;
  const sourceLocations = new Map<number, { pathIndex: number; polylineIndex: number }>();
  let sourceIndex = 0;
  for (let pathIndex = 0; pathIndex < polylinesByPath.length; pathIndex++) {
    for (let polylineIndex = 0; polylineIndex < polylinesByPath[pathIndex].length; polylineIndex++) {
      if (polylinesByPath[pathIndex][polylineIndex].length < 2) continue;
      sourceLocations.set(sourceIndex++, { pathIndex, polylineIndex });
    }
  }

  const candidatesByPath = new Map<number, Array<{
    polylineIndex: number;
    sourceIndex: number;
    rails: [Point[], Point[]];
  }>>();
  for (const region of regions) {
    const sourceMatch = /^svg-closed#(\d+)\+satin-auto$/.exec(region.sourceTag ?? '');
    if (!sourceMatch || region.role !== 'satin' || region.geometry.kind !== 'rails') continue;

    const regionSourceIndex = Number(sourceMatch[1]);
    const location = sourceLocations.get(regionSourceIndex);
    if (!location) continue;
    const path = paths[location.pathIndex];
    if (
      path.paintType !== 'fill'
      || path.embroideryTextElement
      || path.isText
      || (path.stitchRole !== undefined && path.stitchRole !== EMBROIDERY_STITCH_ROLE.fillRegion)
      || (path.sourceRegionRole !== undefined && path.sourceRegionRole !== 'fill')
      || path.lineArtSourceInk
      || path.lineArtFillOverlay
      || path.detailMode === 'line'
    ) {
      continue;
    }

    const candidates = candidatesByPath.get(location.pathIndex) ?? [];
    candidates.push({
      polylineIndex: location.polylineIndex,
      sourceIndex: regionSourceIndex,
      rails: region.geometry.rails.rails,
    });
    candidatesByPath.set(location.pathIndex, candidates);
  }

  if (candidatesByPath.size === 0) return { paths, polylinesByPath };

  const convertedPaths: SvgPathData[] = [];
  const convertedPolylines: Point[][][] = [];
  for (let pathIndex = 0; pathIndex < paths.length; pathIndex++) {
    const path = paths[pathIndex];
    const pathPolylines = polylinesByPath[pathIndex];
    const candidates = candidatesByPath.get(pathIndex);
    if (!candidates) {
      convertedPaths.push(path);
      convertedPolylines.push(pathPolylines);
      continue;
    }

    const satinSubpaths = new Set(candidates.map(candidate => candidate.polylineIndex));
    const remainingPolylines = pathPolylines.filter((_, index) => !satinSubpaths.has(index));
    if (remainingPolylines.length > 0) {
      convertedPaths.push(path);
      convertedPolylines.push(remainingPolylines);
    }

    candidates.sort((left, right) => left.polylineIndex - right.polylineIndex);
    for (const candidate of candidates) {
      convertedPaths.push({
        ...path,
        automaticSatinRegion: true,
        embroideryTextElement: 'satin',
        embroideryTextGroup: 'automatic-satin-regions',
        embroiderySatinSpacing: Math.min(0.4, Math.max(0.2, rowSpacing)),
      });
      convertedPolylines.push(candidate.rails);
    }
  }

  return { paths: convertedPaths, polylinesByPath: convertedPolylines };
}

/**
 * True if a polyline looks like the banner-shaped silhouette of a connected
 * cursive script: it's long and thin (high aspect ratio) or has a perimeter
 * much larger than a compact shape of the same bbox area would (high
 * intricacy). Both signals are gated behind a perimeter floor so genuinely
 * small thin features (e.g. a needle/pole inside a logo) aren't dropped.
 */
function isBannerLikePolyline(pl: Point[]): boolean {
  if (pl.length < 2) return false;
  const BANNER_MIN_PERIMETER = 20;
  const BANNER_ASPECT_RATIO = 4;
  const BANNER_INTRICACY = 3;

  let perimeter = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pl.length; i++) {
    if (i > 0) perimeter += distance(pl[i - 1], pl[i]);
    const p = pl[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (perimeter < BANNER_MIN_PERIMETER) return false;

  const w = Math.max(0.001, maxX - minX);
  const h = Math.max(0.001, maxY - minY);
  const aspectRatio = Math.max(w, h) / Math.min(w, h);
  const intricacy = (perimeter * perimeter) / (16 * w * h);
  return aspectRatio >= BANNER_ASPECT_RATIO || intricacy >= BANNER_INTRICACY;
}

function selectImageEdgePolylines(
  polylinesByPath: Point[][][],
  geometry: SvgGeometry,
  tightSilhouette: boolean = false,
): Point[][] {
  const contours = polylinesByPath
    .flatMap(polylines => polylines)
    .map(toClosedEdgeContour)
    .filter((contour): contour is EdgeContour => contour !== null);

  const edgeCandidates = contours.filter(contour =>
    !isLikelySvgFrameContour(contour, contours, geometry),
  );
  const silhouette = traceUnionSilhouette(edgeCandidates.length > 0 ? edgeCandidates : contours, tightSilhouette);

  if (silhouette.length > 0) {
    return silhouette;
  }

  return polylinesByPath
    .flatMap(polylines => polylines)
    .map(polyline => polyline.filter(isFinitePoint))
    .filter(polyline => polyline.length >= 2 && polylinePerimeter(polyline) >= MIN_EDGE_PERIMETER);
}

function toClosedEdgeContour(polyline: Point[]): EdgeContour | null {
  const points = polyline.filter(isFinitePoint);
  if (points.length < 4) return null;

  const first = points[0];
  const last = points[points.length - 1];
  if (!pointsEqual(first, last, 0.25)) return null;

  const area = Math.abs(polygonArea(points));
  if (area < MIN_EDGE_AREA) return null;

  const perimeter = polylinePerimeter(points);
  if (perimeter < MIN_EDGE_PERIMETER) return null;

  return {
    points,
    area,
    bbox: polygonBBox(points),
    sample: polygonCentroid(points) ?? points[0],
  };
}

function createEdgeBorder(
  edgePolylines: Point[][],
  borderColor: string,
  settings: EmbroiderySettings,
): StitchBlock | null {
  if (edgePolylines.length === 0) return null;

  const isLineworkBorder = Boolean(settings.outlineOnly);
  const isCartoonBorder = settings.artworkStyle === 'cartoon_render';
  const stitches = isCartoonBorder
    ? new RunningStitchElement(edgePolylines, borderColor).digitize({
      ...settings,
      pullCompensation: 0,
      runningStitchLength: Math.max(settings.runningStitchLength, 2.5),
    })
    : isLineworkBorder
    ? new BeanStitchElement(edgePolylines, borderColor).digitize({
      ...settings,
      pullCompensation: 0,
      runningStitchLength: Math.max(settings.fillStitchLength, settings.runningStitchLength, 3),
    })
    : new SatinColumnElement(edgePolylines, borderColor).digitize(settings);

  if (stitches.length === 0) return null;
  return { color: borderColor, stitches };
}

function traceUnionSilhouette(contours: EdgeContour[], tightSilhouette: boolean = false): Point[][] {
  if (contours.length === 0) return [];

  const bbox = combinedBBox(contours);
  const designW = bbox.maxX - bbox.minX;
  const designH = bbox.maxY - bbox.minY;
  const maxDim = Math.max(designW, designH);
  if (maxDim <= 0) return [];

  const targetCells = tightSilhouette ? 260 : 144;
  const maxCells = tightSilhouette ? 120000 : 50000;
  let cellSize = Math.max(tightSilhouette ? 0.18 : 0.35, maxDim / targetCells);
  let width = Math.ceil(designW / cellSize) + 6;
  let height = Math.ceil(designH / cellSize) + 6;

  if (width * height > maxCells) {
    const scaleUp = Math.sqrt((width * height) / maxCells);
    cellSize *= scaleUp;
    width = Math.ceil(designW / cellSize) + 6;
    height = Math.ceil(designH / cellSize) + 6;
  }

  const pad = 3;
  const mask = new Array<boolean>(width * height).fill(false);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const point = {
        x: bbox.minX + (x - pad + 0.5) * cellSize,
        y: bbox.minY + (y - pad + 0.5) * cellSize,
      };
      mask[y * width + x] = contours.some(contour =>
        bboxContainsPoint(contour.bbox, point) && pointInPolygon(point, contour.points),
      );
    }
  }

  const silhouetteMask = buildSilhouetteMask(mask, width, height, cellSize, tightSilhouette);

  const polylines = traceMaskBoundary(silhouetteMask, width, height)
    .map(loop => gridLoopToPolyline(loop, bbox.minX, bbox.minY, pad, cellSize))
    .map(polyline => tightSilhouette ? smoothClosedPolyline(polyline, 2) : polyline)
    .map(polyline => simplifyClosedPolyline(polyline, tightSilhouette ? cellSize * 0.45 : cellSize * 1.25))
    .filter(polyline =>
      polyline.length >= 4
      && Math.abs(polygonArea(polyline)) >= MIN_EDGE_AREA
      && polylinePerimeter(polyline) >= MIN_EDGE_PERIMETER,
    );

  const largestArea = Math.max(0, ...polylines.map(polyline => Math.abs(polygonArea(polyline))));
  return polylines.filter(polyline =>
    Math.abs(polygonArea(polyline)) >= Math.max(MIN_EDGE_AREA, largestArea * 0.05),
  );
}

function chooseBorderColor(
  blocks: StitchBlock[],
  paths: SvgPathData[],
  palette: string[],
  preferPalette: boolean = false,
): string {
  const paletteColors = palette.filter(isHexColor);
  if (preferPalette && paletteColors.length > 0) return darkestColor(paletteColors);

  const blockColors = blocks.map(block => block.color).filter(isHexColor);
  if (blockColors.length > 0) return darkestColor(blockColors);

  const pathColors = paths.map(path => path.color).filter(isHexColor);
  if (pathColors.length > 0) return darkestColor(pathColors);

  return palette[0] ?? '#111827';
}

function darkestColor(colors: string[]): string {
  return colors.reduce(
    (darkest, color) => hexLuminance(color) < hexLuminance(darkest) ? color : darkest,
    colors[0],
  );
}

function isHexColor(color: string): boolean {
  return HEX_COLOR_RE.test(color.trim());
}

function isFinitePoint(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function polylinePerimeter(points: Point[]): number {
  let perimeter = 0;
  for (let i = 1; i < points.length; i++) {
    perimeter += distance(points[i - 1], points[i]);
  }
  return perimeter;
}

function polygonArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length - 1; i++) {
    area += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
  }
  return area / 2;
}

function polygonBBox(points: Point[]): EdgeContour['bbox'] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  return { minX, minY, maxX, maxY };
}

function combinedBBox(contours: EdgeContour[]): EdgeContour['bbox'] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const contour of contours) {
    if (contour.bbox.minX < minX) minX = contour.bbox.minX;
    if (contour.bbox.minY < minY) minY = contour.bbox.minY;
    if (contour.bbox.maxX > maxX) maxX = contour.bbox.maxX;
    if (contour.bbox.maxY > maxY) maxY = contour.bbox.maxY;
  }
  return { minX, minY, maxX, maxY };
}

function bboxContainsPoint(
  bbox: EdgeContour['bbox'],
  point: Point,
): boolean {
  return point.x >= bbox.minX
    && point.x <= bbox.maxX
    && point.y >= bbox.minY
    && point.y <= bbox.maxY;
}

function polygonCentroid(points: Point[]): Point | null {
  const signedArea = polygonArea(points);
  if (Math.abs(signedArea) < 0.001) return null;

  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const cross = points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
    cx += (points[i].x + points[i + 1].x) * cross;
    cy += (points[i].y + points[i + 1].y) * cross;
  }

  const factor = 1 / (6 * signedArea);
  return { x: cx * factor, y: cy * factor };
}

function isLikelySvgFrameContour(
  contour: EdgeContour,
  contours: EdgeContour[],
  geometry: SvgGeometry,
): boolean {
  const area = bboxArea(contour.bbox);
  if (area <= 0 || contour.area / area < 0.98) return false;

  const tolerance = Math.max(0.5, Math.min(geometry.physicalWidth, geometry.physicalHeight) * 0.01);
  const touchesViewport = contour.bbox.minX <= tolerance
    && contour.bbox.minY <= tolerance
    && contour.bbox.maxX >= geometry.physicalWidth - tolerance
    && contour.bbox.maxY >= geometry.physicalHeight - tolerance;

  if (!touchesViewport) return false;

  return contours.some(other =>
    other !== contour
    && other.area < contour.area
    && bboxContainsPoint(contour.bbox, other.sample)
    && pointInPolygon(other.sample, contour.points),
  );
}

function bboxArea(bbox: EdgeContour['bbox']): number {
  return Math.max(0, bbox.maxX - bbox.minX) * Math.max(0, bbox.maxY - bbox.minY);
}

function buildSilhouetteMask(
  mask: boolean[],
  width: number,
  height: number,
  cellSize: number,
  tightSilhouette: boolean = false,
): boolean[] {
  const closeRadius = tightSilhouette
    ? Math.max(1, Math.round(0.9 / cellSize))
    : Math.max(2, Math.round(2.5 / cellSize));
  const dilated = dilateMask(mask, width, height, closeRadius);
  const significant = keepSignificantComponents(dilated, width, height);
  return fillInteriorHoles(significant, width, height);
}

function dilateMask(
  mask: boolean[],
  width: number,
  height: number,
  radius: number,
): boolean[] {
  const result = new Array<boolean>(width * height).fill(false);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;

      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > radius * radius) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            result[ny * width + nx] = true;
          }
        }
      }
    }
  }

  return result;
}

function keepSignificantComponents(
  mask: boolean[],
  width: number,
  height: number,
): boolean[] {
  const visited = new Array<boolean>(width * height).fill(false);
  const components: number[][] = [];

  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || visited[i]) continue;

    const component: number[] = [];
    const queue = [i];
    visited[i] = true;

    for (let qi = 0; qi < queue.length; qi++) {
      const current = queue[qi];
      component.push(current);
      const x = current % width;
      const y = Math.floor(current / width);

      for (const neighbor of filledNeighbors(x, y, width, height)) {
        if (visited[neighbor] || !mask[neighbor]) continue;
        visited[neighbor] = true;
        queue.push(neighbor);
      }
    }

    components.push(component);
  }

  const largest = Math.max(0, ...components.map(component => component.length));
  if (largest === 0) return mask;

  const minSize = Math.max(16, largest * 0.08);
  const result = new Array<boolean>(width * height).fill(false);
  for (const component of components) {
    if (component.length < minSize) continue;
    for (const index of component) result[index] = true;
  }

  return result;
}

function fillInteriorHoles(mask: boolean[], width: number, height: number): boolean[] {
  const outside = new Array<boolean>(width * height).fill(false);
  const queue: number[] = [];

  const enqueueIfOutside = (x: number, y: number) => {
    const index = y * width + x;
    if (mask[index] || outside[index]) return;
    outside[index] = true;
    queue.push(index);
  };

  for (let x = 0; x < width; x++) {
    enqueueIfOutside(x, 0);
    enqueueIfOutside(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueueIfOutside(0, y);
    enqueueIfOutside(width - 1, y);
  }

  for (let qi = 0; qi < queue.length; qi++) {
    const current = queue[qi];
    const x = current % width;
    const y = Math.floor(current / width);

    for (const neighbor of filledNeighbors(x, y, width, height)) {
      if (mask[neighbor] || outside[neighbor]) continue;
      outside[neighbor] = true;
      queue.push(neighbor);
    }
  }

  return mask.map((filled, index) => filled || !outside[index]);
}

function filledNeighbors(
  x: number,
  y: number,
  width: number,
  height: number,
): number[] {
  const neighbors: number[] = [];
  if (x > 0) neighbors.push(y * width + x - 1);
  if (x < width - 1) neighbors.push(y * width + x + 1);
  if (y > 0) neighbors.push((y - 1) * width + x);
  if (y < height - 1) neighbors.push((y + 1) * width + x);
  return neighbors;
}

function traceMaskBoundary(mask: boolean[], width: number, height: number): GridPoint[][] {
  const segments: GridSegment[] = [];
  const isFilled = (x: number, y: number) =>
    x >= 0 && x < width && y >= 0 && y < height && mask[y * width + x];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isFilled(x, y)) continue;

      if (!isFilled(x, y - 1)) {
        segments.push({ start: { x, y }, end: { x: x + 1, y } });
      }
      if (!isFilled(x + 1, y)) {
        segments.push({ start: { x: x + 1, y }, end: { x: x + 1, y: y + 1 } });
      }
      if (!isFilled(x, y + 1)) {
        segments.push({ start: { x: x + 1, y: y + 1 }, end: { x, y: y + 1 } });
      }
      if (!isFilled(x - 1, y)) {
        segments.push({ start: { x, y: y + 1 }, end: { x, y } });
      }
    }
  }

  const byStart = new Map<string, GridSegment[]>();
  for (const segment of segments) {
    const key = gridPointKey(segment.start);
    const bucket = byStart.get(key) ?? [];
    bucket.push(segment);
    byStart.set(key, bucket);
  }

  const loops: GridPoint[][] = [];
  for (const segment of segments) {
    if (!takeSegment(byStart, segment)) continue;

    const startKey = gridPointKey(segment.start);
    const loop = [segment.start, segment.end];
    let current = segment.end;

    for (let guard = 0; guard < segments.length; guard++) {
      if (gridPointKey(current) === startKey) break;
      const next = popSegment(byStart, current);
      if (!next) break;
      current = next.end;
      loop.push(current);
    }

    if (loop.length >= 4 && gridPointKey(loop[loop.length - 1]) === startKey) {
      loops.push(removeCollinearGridPoints(loop));
    }
  }

  return loops;
}

function takeSegment(
  byStart: Map<string, GridSegment[]>,
  segment: GridSegment,
): boolean {
  const bucket = byStart.get(gridPointKey(segment.start));
  if (!bucket) return false;

  const index = bucket.indexOf(segment);
  if (index === -1) return false;

  bucket.splice(index, 1);
  return true;
}

function popSegment(
  byStart: Map<string, GridSegment[]>,
  start: GridPoint,
): GridSegment | null {
  return byStart.get(gridPointKey(start))?.pop() ?? null;
}

function removeCollinearGridPoints(loop: GridPoint[]): GridPoint[] {
  const closed = gridPointKey(loop[0]) === gridPointKey(loop[loop.length - 1])
    ? loop.slice(0, -1)
    : loop;
  const result: GridPoint[] = [];

  for (let i = 0; i < closed.length; i++) {
    const prev = closed[(i - 1 + closed.length) % closed.length];
    const current = closed[i];
    const next = closed[(i + 1) % closed.length];
    const isCollinear = (prev.x === current.x && current.x === next.x)
      || (prev.y === current.y && current.y === next.y);
    if (!isCollinear) result.push(current);
  }

  if (result.length > 0) result.push(result[0]);
  return result;
}

function gridLoopToPolyline(
  loop: GridPoint[],
  minX: number,
  minY: number,
  pad: number,
  cellSize: number,
): Point[] {
  return loop.map(point => ({
    x: minX + (point.x - pad) * cellSize,
    y: minY + (point.y - pad) * cellSize,
  }));
}

function gridPointKey(point: GridPoint): string {
  return `${point.x},${point.y}`;
}

function smoothClosedPolyline(points: Point[], iterations: number): Point[] {
  let open = pointsEqual(points[0], points[points.length - 1], 0.001)
    ? points.slice(0, -1)
    : [...points];
  if (open.length < 4) return points;

  for (let iteration = 0; iteration < iterations; iteration++) {
    const smoothed: Point[] = [];
    for (let i = 0; i < open.length; i++) {
      const current = open[i];
      const next = open[(i + 1) % open.length];
      smoothed.push({
        x: current.x * 0.75 + next.x * 0.25,
        y: current.y * 0.75 + next.y * 0.25,
      });
      smoothed.push({
        x: current.x * 0.25 + next.x * 0.75,
        y: current.y * 0.25 + next.y * 0.75,
      });
    }
    open = smoothed;
  }

  return [...open, open[0]];
}

function simplifyClosedPolyline(points: Point[], tolerance: number): Point[] {
  if (points.length <= 4) return points;

  const open = pointsEqual(points[0], points[points.length - 1], 0.001)
    ? points.slice(0, -1)
    : points;
  const simplified = douglasPeucker(open, tolerance);
  if (simplified.length === 0) return [];

  return [...simplified, simplified[0]];
}

function douglasPeucker(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points;

  let maxDistance = 0;
  let index = 0;
  const start = points[0];
  const end = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const currentDistance = perpendicularDistance(points[i], start, end);
    if (currentDistance > maxDistance) {
      index = i;
      maxDistance = currentDistance;
    }
  }

  if (maxDistance <= tolerance) return [start, end];

  const left = douglasPeucker(points.slice(0, index + 1), tolerance);
  const right = douglasPeucker(points.slice(index), tolerance);
  return [...left.slice(0, -1), ...right];
}

function perpendicularDistance(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(point, start);

  const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
  const projection = {
    x: start.x + t * dx,
    y: start.y + t * dy,
  };
  return distance(point, projection);
}

function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects = ((yi > point.y) !== (yj > point.y))
      && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function appendBorderBlock(blocks: StitchBlock[], borderBlock: StitchBlock): StitchBlock[] {
  const lastBlock = blocks[blocks.length - 1];
  if (!lastBlock || lastBlock.color.toLowerCase() !== borderBlock.color.toLowerCase()) {
    return [...blocks, borderBlock];
  }

  const firstBorderStitch = borderBlock.stitches[0];
  const connector = firstBorderStitch
    ? [{ x: firstBorderStitch.x, y: firstBorderStitch.y, cmd: JUMP }]
    : [];

  return [
    ...blocks.slice(0, -1),
    {
      ...lastBlock,
      stitches: [...lastBlock.stitches, ...connector, ...borderBlock.stitches],
    },
  ];
}

export function stitchPlanToSvg(plan: StitchPlan): string {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const block of plan.blocks) {
    for (const s of block.stitches) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }
  }
  const pad = 2;
  const vx = minX - pad, vy = minY - pad;
  const vw = (maxX - minX) + pad * 2;
  const vh = (maxY - minY) + pad * 2;

  const targetLong = 1200;
  const pixelScale = targetLong / Math.max(vw, vh);
  const pxW = Math.round(vw * pixelScale);
  const pxH = Math.round(vh * pixelScale);

  const designW = (maxX - minX) || 1;
  const designH = (maxY - minY) || 1;
  const avgStitchGap = plan.stitchCount > 1
    ? Math.sqrt(designW * designH) / Math.sqrt(plan.stitchCount)
    : 1;
  const sw = Math.max(0.3, Math.min(1.5, avgStitchGap * 1.8));

  const pathElements = plan.blocks.map(block => {
    const segments: string[] = [];
    let penDown = false;
    for (const s of block.stitches) {
      if (s.cmd === STITCH) {
        segments.push(penDown ? `L${s.x.toFixed(2)},${s.y.toFixed(2)}` : `M${s.x.toFixed(2)},${s.y.toFixed(2)}`);
        penDown = true;
      } else {
        penDown = false;
      }
    }
    if (segments.length === 0) return '';
    return `<path d="${segments.join(' ')}" fill="none" stroke="${block.color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }).filter(Boolean);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${pxW}" height="${pxH}">${pathElements.join('\n')}</svg>`;
}
