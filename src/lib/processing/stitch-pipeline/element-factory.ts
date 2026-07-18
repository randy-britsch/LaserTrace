import { type Point } from '../svg-path';
import { JUMP, STITCH, type Stitch, type StitchElement, type SvgPathData } from './types';
import type { EmbroiderySettings } from '../../types';
import { RunningStitchElement } from './elements/running-stitch';
import { FillStitchElement, type FillStitchOptions } from './elements/fill-stitch';
import { FillWithSatinOutlineElement } from './elements/fill-with-satin-outline';
import { FillWithRunningOutlineElement } from './elements/fill-with-running-outline';
import { SatinColumnElement } from './elements/satin-column';
import { BeanStitchElement } from './elements/bean-stitch';
import { OutlineOnlyElement } from './elements/outline-only';
import { WhiteworkElement } from './elements/whitework';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const NEAR_WHITE_LUMINANCE = 245;
const CARTOON_RENDER_SOLID_ROW_SPACING_MAX = 0.55;
const CARTOON_RENDER_SOLID_STITCH_LENGTH_MAX = 2.4;
const CARTOON_RENDER_SOLID_MIN_POLYGON_AREA = 8;
const CARTOON_RENDER_SOLID_MIN_HOLE_AREA = 6;
const CARTOON_RENDER_SPARSE_MIN_POLYGON_AREA = 8;
const CARTOON_RENDER_TRIM_JUMP_DISTANCE = 12.0;
const CARTOON_RENDER_SOLID_FILL_ANGLE_DEG = 18;
const CARTOON_WHITE_DETAIL_LUMINANCE = 232;
const CARTOON_WHITE_DETAIL_SATURATION_MAX = 0.18;
const CARTOON_WHITE_DETAIL_MAX_DIM = 9;
const CARTOON_WHITE_DETAIL_MAX_BBOX_AREA = 70;
const CARTOON_WHITE_DETAIL_ROW_SPACING_MAX = 0.16;
const CARTOON_WHITE_DETAIL_STITCH_LENGTH_MAX = 0.65;
const CARTOON_LIGHT_REGION_LUMINANCE = 170;
const CARTOON_LIGHT_REGION_SATURATION_MAX = 0.35;
const CARTOON_LIGHT_REGION_ROW_SPACING_MAX = 0.65;
const CARTOON_LIGHT_REGION_STITCH_LENGTH_MAX = 4.0;
const CARTOON_WHITE_REGION_ROW_SPACING_MAX = 0.32;
const CARTOON_WHITE_REGION_STITCH_LENGTH_MAX = 2.0;
const CARTOON_DETAIL_LINE_LARGE_DIM = 18;
const CARTOON_DETAIL_LINE_MAX_DIM = 150;
const CARTOON_DETAIL_LINE_MAX_BBOX_AREA = 3000;
const CARTOON_DETAIL_LINE_MIN_LENGTH = 14;
const CARTOON_TEXT_DETAIL_MAX_DIM = 22;
const CARTOON_TEXT_DETAIL_MAX_BBOX_AREA = 420;
const CARTOON_TEXT_DETAIL_MIN_LENGTH = 2.5;
const CARTOON_RENDER_SPARSE_FILL_ANGLE_DEG = 62;
const CARTOON_RENDER_SPARSE_ROW_SPACING = 0.9;

class StrokeLineworkElement implements StitchElement {
  type = 'running-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    return new RunningStitchElement(this.polylines, this.color).digitize({
      ...settings,
      runningStitchLength: settings.fillStitchLength,
    });
  }
}

// Denser-than-default row+stitch lengths so small letterforms read as solid
// glyphs instead of striped/jagged shapes. Capped at the user's settings so a
// user explicitly choosing larger spacing isn't overridden upward. 0.25mm row
// spacing puts ~20 fill rows in a 5mm-tall letter, giving full thread coverage
// rather than visible stripes.
const TEXT_FILL_ROW_SPACING_MAX = 0.25;
const TEXT_FILL_STITCH_LENGTH_MAX = 1.0;
const TEXT_COMPLEX_RUNNING_POLYLINE_COUNT = 10;
const TEXT_COMPLEX_RUNNING_POINT_COUNT = 420;
const LINE_ART_SOURCE_INK_ROW_SPACING_MAX = 0.28;
const LINE_ART_SOURCE_INK_FILL_STITCH_LENGTH_MAX = 0.85;
const LINE_ART_COMPLEX_SOURCE_INK_POLYLINE_COUNT = 8;
const LINE_ART_COMPLEX_SOURCE_INK_POINT_COUNT = 260;

class TextFillElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const pointCount = this.polylines.reduce((sum, polyline) => sum + polyline.length, 0);
    if (
      this.polylines.length >= TEXT_COMPLEX_RUNNING_POLYLINE_COUNT
      || pointCount >= TEXT_COMPLEX_RUNNING_POINT_COUNT
    ) {
      return new RunningStitchElement(this.polylines, this.color).digitize({
        ...settings,
        runningStitchLength: Math.min(settings.runningStitchLength, 0.75),
      });
    }

    return new FillStitchElement(this.polylines, this.color).digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, TEXT_FILL_ROW_SPACING_MAX),
      fillStitchLength: Math.min(settings.fillStitchLength, TEXT_FILL_STITCH_LENGTH_MAX),
    });
  }
}

class SourceInkLineArtElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const pointCount = this.polylines.reduce((sum, polyline) => sum + polyline.length, 0);
    if (
      this.polylines.length >= LINE_ART_COMPLEX_SOURCE_INK_POLYLINE_COUNT
      || pointCount >= LINE_ART_COMPLEX_SOURCE_INK_POINT_COUNT
    ) {
      return new RunningStitchElement(this.polylines, this.color).digitize({
        ...settings,
        runningStitchLength: Math.min(settings.runningStitchLength, 0.85),
      });
    }

    return new FillStitchElement(this.polylines, this.color, {
      solidFill: true,
      respectHoles: true,
      evenOddFill: true,
    }).digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, LINE_ART_SOURCE_INK_ROW_SPACING_MAX),
      fillStitchLength: Math.min(settings.fillStitchLength, LINE_ART_SOURCE_INK_FILL_STITCH_LENGTH_MAX),
    });
  }
}

class DetailLineElement implements StitchElement {
  type = 'detail-line';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const scale = settings.stitchScaleCompensation ?? 1;
    const hasLargeContour = this.polylines.some((polyline) => {
      const bounds = polylineBounds(polyline);
      return bounds && Math.max(bounds.width, bounds.height) / Math.max(1, scale) >= CARTOON_DETAIL_LINE_LARGE_DIM;
    });
    const element = hasLargeContour
      ? new RunningStitchElement(this.polylines, this.color)
      : new BeanStitchElement(this.polylines, this.color);
    return element.digitize({
      ...settings,
      runningStitchLength: Math.min(settings.runningStitchLength, 1.2),
    });
  }
}

class CartoonWhiteFillElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const scale = settings.stitchScaleCompensation ?? 1;
    const detailPolylines: Point[][] = [];
    const regularPolylines: Point[][] = [];

    for (const polyline of this.polylines) {
      if (isSmallCartoonWhiteDetail(polyline, scale)) {
        detailPolylines.push(polyline);
      } else {
        regularPolylines.push(polyline);
      }
    }

    const stitches: Stitch[] = [];
    if (regularPolylines.length > 0) {
      appendElementStitches(
        stitches,
        new FillStitchElement(regularPolylines, this.color, {
          solidFill: true,
          minPolygonArea: CARTOON_RENDER_SOLID_MIN_POLYGON_AREA,
          respectHoles: true,
        }).digitize({
          ...settings,
          rowSpacing: Math.min(settings.rowSpacing, CARTOON_WHITE_REGION_ROW_SPACING_MAX * scale),
          fillStitchLength: Math.min(settings.fillStitchLength, CARTOON_WHITE_REGION_STITCH_LENGTH_MAX * scale),
        }),
      );
    }

    if (detailPolylines.length > 0) {
      appendElementStitches(
        stitches,
        new FillStitchElement(detailPolylines, this.color, {
          solidFill: true,
          minPolygonArea: 0,
          respectHoles: true,
        }).digitize({
          ...settings,
          rowSpacing: Math.min(settings.rowSpacing, CARTOON_WHITE_DETAIL_ROW_SPACING_MAX * scale),
          fillStitchLength: Math.min(settings.fillStitchLength, CARTOON_WHITE_DETAIL_STITCH_LENGTH_MAX * scale),
        }),
      );
    }

    return stitches;
  }
}

export function hexLuminance(hex: string): number {
  if (typeof hex !== 'string' || hex.length < 7 || hex[0] !== '#') return 128;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return 128;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function hexSaturation(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) || 0;
  const g = parseInt(hex.slice(3, 5), 16) || 0;
  const b = parseInt(hex.slice(5, 7), 16) || 0;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx > 0 ? (mx - mn) / mx : 0;
}

function isCartoonWhiteThread(hex: string): boolean {
  return hexLuminance(hex) >= CARTOON_WHITE_DETAIL_LUMINANCE
    && hexSaturation(hex) <= CARTOON_WHITE_DETAIL_SATURATION_MAX;
}

function isCartoonLightNeutralThread(hex: string): boolean {
  return isCartoonWhiteThread(hex)
    || hexLuminance(hex) >= CARTOON_LIGHT_REGION_LUMINANCE
    && hexSaturation(hex) <= CARTOON_LIGHT_REGION_SATURATION_MAX;
}

function isNearBlackCartoonInk(hex: string): boolean {
  return hexLuminance(hex) < 50 && hexSaturation(hex) < 0.25;
}

function shouldSuppressSolidCartoonFill(color: string, polylines: readonly Point[][], scale: number): boolean {
  if (isNearBlackCartoonInk(color)) return true;
  if (hexLuminance(color) >= 55) return false;
  if (polylines.length <= 2) return false;

  const safeScale = Math.max(1, scale);
  let totalArea = 0;
  const maxAllowedArea = hexLuminance(color) < 55 ? 160 : 800;
  const maxAllowedDim = hexLuminance(color) < 55 ? 11 : 30;
  return polylines.some((polyline) => {
    const bounds = polylineBounds(polyline);
    if (!bounds) return false;
    const finalArea = bounds.area / (safeScale * safeScale);
    const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
    totalArea += finalArea;
    return finalArea > maxAllowedArea || finalMaxDim > maxAllowedDim;
  }) || totalArea > maxAllowedArea;
}

function shouldRestoreSuppressedSolidCartoonDetail(color: string, polylines: readonly Point[][], scale: number): boolean {
  if (isNearBlackCartoonInk(color) || hexLuminance(color) >= 55) return false;

  const safeScale = Math.max(1, scale);
  let totalArea = 0;
  let maxDim = 0;
  for (const polyline of polylines) {
    const bounds = polylineBounds(polyline);
    if (!bounds) continue;
    totalArea += bounds.area / (safeScale * safeScale);
    maxDim = Math.max(maxDim, Math.max(bounds.width, bounds.height) / safeScale);
  }

  return totalArea <= 450 && maxDim <= 18;
}

function polylineBounds(polyline: readonly Point[]): { width: number; height: number; area: number } | null {
  if (polyline.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const point of polyline) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }

  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  return { width, height, area: width * height };
}

function polylineLength(polyline: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < polyline.length; i++) {
    const prev = polyline[i - 1];
    const point = polyline[i];
    length += Math.sqrt((point.x - prev.x) ** 2 + (point.y - prev.y) ** 2);
  }
  return length;
}

function pointInPolyline(point: Point, polyline: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polyline.length - 1; i < polyline.length; j = i++) {
    const xi = polyline[i].x;
    const yi = polyline[i].y;
    const xj = polyline[j].x;
    const yj = polyline[j].y;
    const intersects = ((yi > point.y) !== (yj > point.y))
      && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function polylineCentroid(polyline: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const point of polyline) {
    x += point.x;
    y += point.y;
  }
  const count = Math.max(1, polyline.length);
  return { x: x / count, y: y / count };
}

function polygonArea(points: readonly Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length - 1; i++) {
    area += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
  }
  return area / 2;
}

function groupPolylinesByOuterContour(polylines: readonly Point[][]): Point[][][] {
  const areas = polylines.map(polyline => Math.abs(polygonArea(polyline)));
  const samples = polylines.map(polyline => polylineCentroid(polyline));
  const parents = polylines.map((polyline, index) => {
    let parentIndex = -1;
    let parentArea = Infinity;
    for (let otherIndex = 0; otherIndex < polylines.length; otherIndex++) {
      if (otherIndex === index || areas[otherIndex] <= areas[index]) continue;
      if (areas[otherIndex] >= parentArea) continue;
      if (pointInPolyline(samples[index], polylines[otherIndex])) {
        parentIndex = otherIndex;
        parentArea = areas[otherIndex];
      }
    }
    return parentIndex;
  });
  const depths = parents.map((_, index) => {
    let depth = 0;
    let cursor = parents[index];
    while (cursor >= 0) {
      depth++;
      cursor = parents[cursor];
    }
    return depth;
  });

  const groups: Point[][][] = [];
  const groupByOuterIndex = new Map<number, Point[][]>();
  for (let index = 0; index < polylines.length; index++) {
    if (depths[index] % 2 !== 0) continue;
    const group = [polylines[index]];
    groups.push(group);
    groupByOuterIndex.set(index, group);
  }

  for (let index = 0; index < polylines.length; index++) {
    if (depths[index] % 2 === 0) continue;
    let cursor = parents[index];
    while (cursor >= 0 && depths[cursor] % 2 !== 0) {
      cursor = parents[cursor];
    }
    const group = groupByOuterIndex.get(cursor);
    if (group) group.push(polylines[index]);
  }

  return groups.length > 0 ? groups : polylines.map(polyline => [polyline]);
}

function isSmallCartoonWhiteDetail(polyline: readonly Point[], scale: number): boolean {
  const bounds = polylineBounds(polyline);
  if (!bounds) return false;

  const safeScale = Math.max(1, scale);
  const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
  const finalArea = bounds.area / (safeScale * safeScale);
  return finalMaxDim > 0
    && finalMaxDim <= CARTOON_WHITE_DETAIL_MAX_DIM
    && finalArea <= CARTOON_WHITE_DETAIL_MAX_BBOX_AREA;
}

function keptCartoonBlackOutlinePolylines(
  polylines: readonly Point[][],
  _scale: number,
  mode: 'source-outline' | 'solid-blob',
): Point[][] {
  return polylines.filter((polyline) => {
    const bounds = polylineBounds(polyline);
    if (!bounds) return false;
    const finalMaxDim = Math.max(bounds.width, bounds.height);
    const finalArea = bounds.area;
    const finalLength = polylineLength(polyline);

    if (mode === 'solid-blob') return false;

    return finalMaxDim >= 12
      && finalMaxDim <= 45
      && finalArea >= 120
      && finalArea <= 1200
      && finalLength >= 25;
  });
}

function isKeptCartoonDetailLine(color: string, polylines: readonly Point[][], scale: number): boolean {
  const luminance = hexLuminance(color);
  const saturation = hexSaturation(color);
  const isSourceDetailColor = saturation >= 0.35 && luminance < 180;
  const isLightTextDetailColor = luminance >= 135 && luminance < NEAR_WHITE_LUMINANCE && saturation <= 0.35;
  if (!isSourceDetailColor && !isLightTextDetailColor) return false;
  const isCoolDarkDetail = luminance < 120
    && (() => {
      const r = parseInt(color.slice(1, 3), 16) || 0;
      const g = parseInt(color.slice(3, 5), 16) || 0;
      const b = parseInt(color.slice(5, 7), 16) || 0;
      return b >= r && b >= g;
    })();

  const safeScale = Math.max(1, scale);
  return polylines.some((polyline) => {
    const bounds = polylineBounds(polyline);
    if (!bounds) return false;
    const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
    const finalArea = bounds.area / (safeScale * safeScale);
    const finalLength = polylineLength(polyline) / safeScale;
    const isSmallDetail = isCoolDarkDetail
      && finalMaxDim > 0
      && finalMaxDim <= 12
      && finalArea <= 36;
    const isMeaningfulContour = finalMaxDim >= CARTOON_DETAIL_LINE_MIN_LENGTH
      && finalMaxDim <= CARTOON_DETAIL_LINE_MAX_DIM
      && finalArea <= CARTOON_DETAIL_LINE_MAX_BBOX_AREA
      && finalLength >= CARTOON_DETAIL_LINE_MIN_LENGTH;
    const isTextLikeLightDetail = isLightTextDetailColor
      && finalMaxDim > 0
      && finalMaxDim <= CARTOON_TEXT_DETAIL_MAX_DIM
      && finalArea <= CARTOON_TEXT_DETAIL_MAX_BBOX_AREA
      && finalLength >= CARTOON_TEXT_DETAIL_MIN_LENGTH;
    return finalMaxDim > 0
      && (isSmallDetail || isMeaningfulContour || isTextLikeLightDetail);
  });
}

function appendElementStitches(target: Stitch[], stitches: readonly Stitch[]): void {
  if (stitches.length === 0) return;

  const firstNeedlePoint = stitches.find(stitch => stitch.cmd === STITCH || stitch.cmd === JUMP) ?? stitches[0];
  if (target.length > 0) {
    target.push({ x: firstNeedlePoint.x, y: firstNeedlePoint.y, cmd: JUMP });
  }
  target.push(...stitches);
}

function createFillElement(
  stitchType: string,
  polylines: Point[][],
  color: string,
  fillOptions: FillStitchOptions,
  isGeneratedCartoon: boolean,
): StitchElement {
  const element = createElementForStitchType(stitchType, polylines, color, fillOptions);
  const isDarkSolidCartoon = isGeneratedCartoon && fillOptions.solidFill && hexLuminance(color) < 50;
  if (!isSolidFillPlan(stitchType)) return element;
  if (isDarkSolidCartoon) return new DarkSolidCartoonFillElement(element);
  if (isGeneratedCartoon) return new CartoonRenderFillDensityElement(element);
  return new SolidFillRowCapElement(element);
}

export function normalizePalette(colors: string[]): string[] {
  return colors.filter(c => HEX_RE.test(c.trim()));
}

export function createElements(
  paths: SvgPathData[],
  polylinesByPath: Point[][][],
  settings: EmbroiderySettings,
  palette: string[],
): StitchElement[] {
  const elements: StitchElement[] = [];
  const topLayerBlackOutlines: StitchElement[] = [];

  for (let i = 0; i < paths.length; i++) {
    const path = paths[i];
    const pathColor = path.color;
    let polylines = polylinesByPath[i];
    if (!polylines || polylines.length === 0) continue;

    const pathColorLower = pathColor.toLowerCase();
    let color = palette.find(c => c.toLowerCase() === pathColorLower) ?? pathColor;
    const isGeneratedCartoon = path.traceMode === 'cartoon_render';
    if (isGeneratedCartoon && isCartoonWhiteThread(color)) {
      color = palette.find(c => c.toLowerCase() === '#ffffff') ?? color;
    }
    const shouldTrimCartoonTravel = isGeneratedCartoon
      && isSolidFillPlan(settings.stitchType)
      && path.detailMode !== 'line';
    const isDarkUnmarkedCartoonPath = path.fillMode === undefined && hexLuminance(color) < 50;
    const isCartoonSolidFillPath = isGeneratedCartoon
      && path.detailMode !== 'line'
      && !isDarkUnmarkedCartoonPath;
    const fillOptions: FillStitchOptions = {
      solidFill: path.fillMode === 'solid' || isCartoonSolidFillPath,
      sparseFill: path.fillMode === 'sparse',
      minPolygonArea: isGeneratedCartoon
        ? path.fillMode === 'sparse'
          ? CARTOON_RENDER_SPARSE_MIN_POLYGON_AREA
          : CARTOON_RENDER_SOLID_MIN_POLYGON_AREA
        : undefined,
      minHoleArea: isCartoonSolidFillPath
        ? CARTOON_RENDER_SOLID_MIN_HOLE_AREA
        : undefined,
      fillAngleDeg: isGeneratedCartoon
        ? path.fillMode === 'sparse'
          ? CARTOON_RENDER_SPARSE_FILL_ANGLE_DEG
          : CARTOON_RENDER_SOLID_FILL_ANGLE_DEG
        : undefined,
      sparseRowSpacing: isGeneratedCartoon && path.fillMode === 'sparse'
        ? CARTOON_RENDER_SPARSE_ROW_SPACING
        : undefined,
      suppressOutline: isGeneratedCartoon && path.fillMode === 'sparse',
      // Cartoon_render emits inner contours that represent real holes in the
      // outer fill (e.g. the V-gap between legs inside a body-shadow shape).
      // Honor those holes during solid scanline fill instead of treating each
      // contour as an independent island.
      respectHoles: isCartoonSolidFillPath || path.lineArtSourceInk === true,
      evenOddFill: path.lineArtSourceInk === true,
      trimBetweenGroups: shouldTrimCartoonTravel,
      trimJumpDistance: undefined,
    };

    // Text overlays are always rendered as solid filled glyphs, regardless of
    // outlineOnly/stitchType. Treating text as "Highlights only" traces the
    // letter outlines (illegible for script fonts), and routing through any
    // fill mode that strips text paths makes the overlay disappear entirely.
    if (path.isText) {
      elements.push(new TextFillElement(polylines, color));
      continue;
    }

    if (path.detailMode === 'line') {
      if (isGeneratedCartoon && !isKeptCartoonDetailLine(color, polylines, settings.stitchScaleCompensation ?? 1)) {
        continue;
      }
      elements.push(new DetailLineElement(polylines, color));
      continue;
    }

    if (isGeneratedCartoon && isSolidFillPlan(settings.stitchType) && isDarkUnmarkedCartoonPath) {
      const outlinePolylines = keptCartoonBlackOutlinePolylines(polylines, settings.stitchScaleCompensation ?? 1, 'source-outline');
      if (outlinePolylines.length > 0) {
        topLayerBlackOutlines.push(new DetailLineElement(outlinePolylines, color));
      }
      continue;
    }

    if (isGeneratedCartoon && isSolidFillPlan(settings.stitchType) && isCartoonLightNeutralThread(color)) {
      elements.push(new CartoonWhiteFillElement(polylines, color));
      continue;
    }

    // Near-black cartoon ink from raster traces is usually an anti-aliased
    // outline blob, not a filled embroidery region. Stitch its useful contour
    // boundaries as a final outline pass and drop tiny compact blobs that read
    // as random splotches in PES viewers.
    if (
      isGeneratedCartoon
      && path.fillMode === 'solid'
      && isSolidFillPlan(settings.stitchType)
      && shouldSuppressSolidCartoonFill(color, polylines, settings.stitchScaleCompensation ?? 1)
    ) {
      if (shouldRestoreSuppressedSolidCartoonDetail(color, polylines, settings.stitchScaleCompensation ?? 1)) {
        topLayerBlackOutlines.push(new DetailLineElement(polylines, color));
      }
      continue;
    }

    if (settings.outlineOnly) {
      const luminance = hexLuminance(color);
      const saturation = hexSaturation(color);
      if (luminance >= NEAR_WHITE_LUMINANCE && saturation < 0.12) continue;
      elements.push(new OutlineOnlyElement(polylines, color));
      continue;
    }

    if (path.lineArtFillOverlay && path.fillMode === 'solid') {
      elements.push(createFillElement('auto_fill', polylines, color, fillOptions, isGeneratedCartoon));
      continue;
    }

    if (path.lineArtSourceInk && path.fillMode === 'solid') {
      elements.push(new SourceInkLineArtElement(polylines, color));
      continue;
    }

    // Preserve stroke-only SVG detail as line work instead of turning it into
    // filled regions, which wipes out fine architectural lines in the preview.
    if (path.paintType === 'stroke' && isFillLikeStitchType(settings.stitchType)) {
      if (usesBeanStitchOutline(settings.stitchType)) {
        elements.push(new BeanStitchElement(polylines, color));
      } else {
        elements.push(new StrokeLineworkElement(polylines, color));
      }
      continue;
    }

    // Dark/black outlines use running stitches instead of fill — they're thin
    // boundary strokes, not regions to crosshatch.  Cartoon_render paths that
    // the color-trace route marked as solidFill already bypassed this check
    // via the !fillOptions.solidFill guard, so filled black areas (eyes, ears,
    // shoes) still get proper fill stitches.
    if (settings.stitchType === 'auto_fill' && !fillOptions.solidFill && hexLuminance(color) < 30) {
      elements.push(new RunningStitchElement(polylines, color));
    } else if (path.fillMode === 'sparse' && isSolidFillPlan(settings.stitchType) && !isGeneratedCartoon) {
      elements.push(new FillWithRunningOutlineElement(polylines, color, fillOptions));
    } else {
      // Solid-fill plans need fairly dense rows to produce a continuous filled
      // look on fabric. Generated cartoon fills are split by outer contour so
      // body parts/regions route as separate embroidery objects instead of one
      // large same-color stitch field with visible travel between parts.
      const regionGroups = isGeneratedCartoon && (fillOptions.solidFill || fillOptions.sparseFill)
        ? groupPolylinesByOuterContour(polylines)
        : [polylines];
      for (const regionPolylines of regionGroups) {
        elements.push(createFillElement(settings.stitchType, regionPolylines, color, fillOptions, isGeneratedCartoon));
      }
    }
  }

  elements.push(...topLayerBlackOutlines);

  return elements;
}

const SOLID_FILL_ROW_SPACING_MAX = 0.55;
// Dark cartoon focal regions need tighter rows than generic fills so eyes and
// clothing read as solid, but not the previous ultra-dense 0.30mm/1.8mm pass
// that spent tens of thousands of stitches on black overlays.
const DARK_SOLID_CARTOON_ROW_SPACING_MAX = 0.45;
const DARK_SOLID_CARTOON_STITCH_LENGTH_MAX = 3.0;

function isSolidFillPlan(stitchType: string): boolean {
  return stitchType === 'auto_fill' || stitchType === 'auto_fill_outline';
}

class SolidFillRowCapElement implements StitchElement {
  type: string;
  polylines: Point[][];
  color: string;

  constructor(private inner: StitchElement) {
    this.type = inner.type;
    this.polylines = inner.polylines;
    this.color = inner.color;
  }

  digitize(settings: EmbroiderySettings) {
    return this.inner.digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, SOLID_FILL_ROW_SPACING_MAX),
    });
  }
}

class DarkSolidCartoonFillElement implements StitchElement {
  type: string;
  polylines: Point[][];
  color: string;

  constructor(private inner: StitchElement) {
    this.type = inner.type;
    this.polylines = inner.polylines;
    this.color = inner.color;
  }

  digitize(settings: EmbroiderySettings) {
    return this.inner.digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, DARK_SOLID_CARTOON_ROW_SPACING_MAX),
      fillStitchLength: Math.min(settings.fillStitchLength, DARK_SOLID_CARTOON_STITCH_LENGTH_MAX),
    });
  }
}

class CartoonRenderFillDensityElement implements StitchElement {
  type: string;
  polylines: Point[][];
  color: string;

  constructor(private inner: StitchElement) {
    this.type = inner.type;
    this.polylines = inner.polylines;
    this.color = inner.color;
  }

  digitize(settings: EmbroiderySettings) {
    const scale = settings.stitchScaleCompensation ?? 1;
    return this.inner.digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, CARTOON_RENDER_SOLID_ROW_SPACING_MAX * scale),
      fillStitchLength: Math.min(settings.fillStitchLength, CARTOON_RENDER_SOLID_STITCH_LENGTH_MAX * scale),
    });
  }
}

function usesBeanStitchOutline(stitchType: string): boolean {
  return stitchType === 'outline_light_fill'
    || stitchType === 'whitework';
}

function isFillLikeStitchType(stitchType: string): boolean {
  return stitchType === 'auto_fill'
    || stitchType === 'auto_fill_outline'
    || stitchType === 'outline_light_fill'
    || stitchType === 'whitework'
    || stitchType === 'contour_fill'
    || stitchType === 'circular_fill'
    || stitchType === 'meander_fill';
}

function createElementForStitchType(
  stitchType: string,
  polylines: Point[][],
  color: string,
  fillOptions: FillStitchOptions = {},
): StitchElement {
  switch (stitchType) {
    case 'running_stitch':
      return new RunningStitchElement(polylines, color);
    case 'auto_fill':
      return new FillStitchElement(polylines, color, fillOptions);
    case 'satin_column':
      return new SatinColumnElement(polylines, color);
    case 'bean_stitch':
      return new BeanStitchElement(polylines, color);
    case 'auto_fill_outline':
      return new FillWithSatinOutlineElement(polylines, color, fillOptions);
    case 'outline_light_fill':
      return new FillWithRunningOutlineElement(polylines, color, fillOptions);
    case 'whitework':
      return new WhiteworkElement(polylines, color, fillOptions);
    default:
      return new RunningStitchElement(polylines, color);
  }
}
