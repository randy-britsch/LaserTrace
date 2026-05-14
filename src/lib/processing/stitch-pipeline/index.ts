export { STITCH, JUMP, TRIM, COLOR_CHANGE, STOP, END } from './types';
export type { Stitch, StitchBlock, StitchPlan } from './types';

import type { EmbroiderySettings } from '../../types';
import type { StitchBlock, StitchPlan, SvgGeometry, SvgPathData } from './types';
import { JUMP, STITCH } from './types';
import { parseSvgGeometry, extractPathsWithColors } from './svg-parser';
import { createElements, normalizePalette, hexLuminance } from './element-factory';
import { assemblePlan, computePlanStats } from './plan-assembler';
import { fitToHoop } from './hoop-fitter';
import { SatinColumnElement } from './elements/satin-column';
import { distance, flattenPath, pointsEqual, type Point } from '../svg-path';

const EDGE_BORDER_REFERENCE_COLOR = '__lasertrace_edge_border_reference__';
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MIN_EDGE_PERIMETER = 3;
const MIN_EDGE_AREA = 0.5;

interface EdgeContour {
  points: Point[];
  area: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  sample: Point;
}

export function digitize(svgContent: string, settings: EmbroiderySettings): StitchPlan {
  const geometry = parseSvgGeometry(svgContent);
  const paths = extractPathsWithColors(svgContent);
  const palette = normalizePalette(settings.threadColors);
  if (palette.length === 0) palette.push('#111827');

  const scaleX = geometry.physicalWidth / geometry.viewBoxWidth;
  const scaleY = geometry.physicalHeight / geometry.viewBoxHeight;
  const offsetX = geometry.offsetX;
  const offsetY = geometry.offsetY;

  // Pre-adjust stitch params so density is correct after fitToHoop shrinks
  const designW = geometry.physicalWidth;
  const designH = geometry.physicalHeight;
  const hoopScale = Math.min(settings.hoopWidth / designW, settings.hoopHeight / designH, 1);
  const eff: EmbroiderySettings = hoopScale < 1 ? {
    ...settings,
    rowSpacing: settings.rowSpacing / hoopScale,
    fillStitchLength: settings.fillStitchLength / hoopScale,
    runningStitchLength: settings.runningStitchLength / hoopScale,
    pullCompensation: settings.pullCompensation / hoopScale,
  } : settings;

  const polylinesByPath: Point[][][] = paths.map(path => {
    const polylines = flattenPath(path.d);
    return polylines.map(pl =>
      pl.map(pt => ({
        x: (pt.x - offsetX) * scaleX,
        y: (pt.y - offsetY) * scaleY,
      })),
    );
  });

  const elements = createElements(paths, polylinesByPath, eff, palette);
  const blocks = assemblePlan(elements, eff);
  const edgePolylines = selectImageEdgePolylines(polylinesByPath, geometry);
  const borderColor = chooseBorderColor(blocks, paths, palette);
  const edgeBorderBlock = createSatinEdgeBorder(edgePolylines, borderColor, eff);
  const fitted = fitToHoop(
    edgeBorderBlock ? [...blocks, { ...edgeBorderBlock, color: EDGE_BORDER_REFERENCE_COLOR }] : blocks,
    settings.hoopWidth,
    settings.hoopHeight,
  );

  let fittedBlocks = fitted.blocks.filter(block => block.color !== EDGE_BORDER_REFERENCE_COLOR);
  const fittedEdgeBorder = fitted.blocks.find(block => block.color === EDGE_BORDER_REFERENCE_COLOR);
  if (fittedEdgeBorder) {
    fittedBlocks = appendBorderBlock(fittedBlocks, { ...fittedEdgeBorder, color: borderColor });
  }

  const stats = computePlanStats(fittedBlocks);

  return {
    blocks: fittedBlocks,
    width: fitted.width,
    height: fitted.height,
    stitchCount: stats.stitchCount,
    colorChanges: stats.colorChanges,
  };
}

function selectImageEdgePolylines(
  polylinesByPath: Point[][][],
  geometry: SvgGeometry,
): Point[][] {
  const contours = polylinesByPath
    .flatMap(polylines => polylines)
    .map(toClosedEdgeContour)
    .filter((contour): contour is EdgeContour => contour !== null);

  const edgeCandidates = contours.filter(contour =>
    !isLikelySvgFrameContour(contour, contours, geometry),
  );
  const containmentCandidates = edgeCandidates.length > 0 ? edgeCandidates : contours;

  const outerContours = containmentCandidates.filter((contour, index) =>
    !containmentCandidates.some((other, otherIndex) =>
      otherIndex !== index
      && other.area > contour.area
      && bboxContainsPoint(other.bbox, contour.sample)
      && pointInPolygon(contour.sample, other.points),
    ),
  );

  if (outerContours.length > 0) {
    return outerContours.map(contour => contour.points);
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

function createSatinEdgeBorder(
  edgePolylines: Point[][],
  borderColor: string,
  settings: EmbroiderySettings,
): StitchBlock | null {
  if (edgePolylines.length === 0) return null;

  const stitches = new SatinColumnElement(edgePolylines, borderColor).digitize(settings);
  if (stitches.length === 0) return null;
  return { color: borderColor, stitches };
}

function chooseBorderColor(
  blocks: StitchBlock[],
  paths: SvgPathData[],
  palette: string[],
): string {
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
