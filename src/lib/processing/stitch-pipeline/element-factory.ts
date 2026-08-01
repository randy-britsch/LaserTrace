import { distance, pointsEqual, type Point } from '../svg-path';
import { JUMP, STITCH, TRIM, type Stitch, type StitchElement, type SvgPathData } from './types';
import type { EmbroiderySettings } from '../../types';
import {
  isEmbroideryCartoonRenderTraceMode,
  isEmbroideryFillRegionRole,
  isEmbroideryLineworkRole,
  isEmbroiderySourceDetailRole,
  isEmbroiderySourceOutlineRole,
  isEmbroiderySolidFillMode,
  isEmbroiderySparseFillMode,
  EMBROIDERY_STITCH_ROLE,
} from '../../embroidery-svg-contract';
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
const FLAT_OUTLINED_ILLUSTRATION_ROW_SPACING_MIN = 1.05;
const FLAT_OUTLINED_ILLUSTRATION_STITCH_LENGTH_MIN = 3.2;
const CARTOON_RENDER_SOLID_MIN_POLYGON_AREA = 8;
const CARTOON_RENDER_SOLID_MIN_HOLE_AREA = 6;
const CARTOON_RENDER_SPARSE_MIN_POLYGON_AREA = 8;
const CARTOON_RENDER_TRIM_JUMP_DISTANCE = 12.0;
const CARTOON_RENDER_SOLID_FILL_ANGLE_DEG = 18;
const CARTOON_WHITE_DETAIL_LUMINANCE = 232;
const CARTOON_WHITE_DETAIL_SATURATION_MAX = 0.18;
const CARTOON_WHITE_DETAIL_MAX_DIM = 9;
const CARTOON_WHITE_DETAIL_MAX_BBOX_AREA = 70;
const CARTOON_LIGHT_NEUTRAL_SOURCE_DETAIL_MAX_DIM = 16;
const CARTOON_LIGHT_NEUTRAL_SOURCE_DETAIL_MAX_BBOX_AREA = 220;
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
const CARTOON_SOURCE_OUTLINE_MAX_BBOX_AREA = 12000;
const CARTOON_TEXT_DETAIL_MAX_DIM = 22;
const CARTOON_TEXT_DETAIL_MAX_BBOX_AREA = 420;
const CARTOON_TEXT_DETAIL_MIN_LENGTH = 2.5;
const CARTOON_RENDER_SPARSE_FILL_ANGLE_DEG = 62;
const CARTOON_RENDER_SPARSE_ROW_SPACING = 0.9;
const CARTOON_FINAL_OUTLINE_MIN_DIM = 10;
const CARTOON_FINAL_OUTLINE_MIN_AREA = 45;
const CARTOON_FINAL_OUTLINE_MIN_LENGTH = 20;
const CARTOON_FINAL_OUTLINE_MAX_POLYLINES_PER_PATH = 18;
const CARTOON_TOP_SOURCE_DETAIL_RENDER_LAYER = 7;
const CARTOON_TOP_HARDWARE_DETAIL_RENDER_LAYER = 8;

class LayeredElement implements StitchElement {
  type: string;
  polylines: Point[][];
  color: string;

  constructor(private inner: StitchElement, public renderLayer: number) {
    this.type = inner.type;
    this.polylines = inner.polylines;
    this.color = inner.color;
  }

  digitize(settings: EmbroiderySettings) {
    return this.inner.digitize(settings);
  }
}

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
// user explicitly choosing larger spacing isn't overridden upward.
// Standard tatami spacing fully covers lettering without stacking excessive
// thread in narrow script joins.
const TEXT_FILL_ROW_SPACING_MAX = 0.4;
const TEXT_FILL_STITCH_LENGTH_MAX = 1.0;
const TEXT_FILL_MIN_STITCH_LENGTH = 0.45;
const TEXT_OUTLINE_RUNNING_STITCH_LENGTH_MAX = 1.0;
const LINE_ART_SOURCE_INK_ROW_SPACING_MAX = 0.28;
const LINE_ART_SOURCE_INK_FILL_STITCH_LENGTH_MAX = 0.85;
const LINE_ART_COMPLEX_SOURCE_INK_POLYLINE_COUNT = 8;
const LINE_ART_COMPLEX_SOURCE_INK_POINT_COUNT = 260;
const DIRECT_SVG_DARK_DETAIL_ROW_SPACING_MAX = 0.18;
const DIRECT_SVG_DARK_DETAIL_STITCH_LENGTH_MAX = 0.8;
const DIRECT_SVG_DARK_DETAIL_MAX_DIM = 24;
const DIRECT_SVG_DARK_DETAIL_MAX_BBOX_AREA = 260;
const DIRECT_SVG_DARK_DETAIL_RAW_MAX_DIM = 18;
const DIRECT_SVG_DARK_DETAIL_RAW_MAX_BBOX_AREA = 220;
const CARTOON_SOURCE_DETAIL_RAW_MAX_DIM = 36;
const CARTOON_SOURCE_DETAIL_RAW_MAX_BBOX_AREA = 1200;
const CARTOON_PROTECTED_SOURCE_DETAIL_RAW_MAX_DIM = 72;
const CARTOON_PROTECTED_SOURCE_DETAIL_RAW_MAX_BBOX_AREA = 3600;
const CARTOON_BLACK_FILL_DETAIL_MIN_DIM = 3;
const CARTOON_BLACK_FILL_DETAIL_MIN_BBOX_AREA = 8;
const CARTOON_SOURCE_DETAIL_MIN_DIM = 0.35;
const CARTOON_SOURCE_DETAIL_MIN_BBOX_AREA = 0.12;
const CARTOON_SOURCE_DETAIL_MAX_DIM = 7;
const CARTOON_SOURCE_DETAIL_MAX_BBOX_AREA = 28;
const CARTOON_PROTECTED_SOURCE_DETAIL_MAX_DIM = 6.2;
const CARTOON_PROTECTED_SOURCE_DETAIL_MAX_BBOX_AREA = 28;
const CARTOON_SOURCE_DETAIL_ROW_SPACING_MAX = 0.18;
const CARTOON_SOURCE_DETAIL_STITCH_LENGTH_MAX = 0.8;
const CARTOON_SOURCE_DETAIL_OUTLINE_RUNNING_LENGTH_MAX = 0.8;
const CARTOON_SOURCE_OUTLINE_RUNNING_LENGTH_MAX = 1.6;
const CARTOON_SOURCE_OUTLINE_LARGE_RUNNING_LENGTH_MAX = 2.2;
const CARTOON_DETAIL_MIN_POINT_SPACING = 0.3;

class TextFillElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const trimJumps = (stitchRun: Stitch[]) => stitchRun.flatMap((stitch, index) => (
      stitch.cmd === JUMP && stitchRun[index - 1]?.cmd !== TRIM
        ? [{ x: stitch.x, y: stitch.y, cmd: TRIM }, stitch]
        : [stitch]
    ));
    const stitches = new FillStitchElement(this.polylines, this.color, {
      solidFill: true,
      respectHoles: true,
      trimBetweenGroups: true,
      trimJumpDistance: 3,
    }).digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, TEXT_FILL_ROW_SPACING_MAX),
      fillStitchLength: Math.min(settings.fillStitchLength, TEXT_FILL_STITCH_LENGTH_MAX),
    });

    const filtered: Stitch[] = [];
    let previousStitch: { x: number; y: number } | null = null;
    for (const stitch of stitches) {
      if (stitch.cmd !== STITCH) {
        filtered.push(stitch);
        previousStitch = null;
        continue;
      }
      if (
        previousStitch
        && Math.hypot(stitch.x - previousStitch.x, stitch.y - previousStitch.y) < TEXT_FILL_MIN_STITCH_LENGTH
      ) {
        continue;
      }
      filtered.push(stitch);
      previousStitch = stitch;
    }
    const rawOutline = new RunningStitchElement(this.polylines, this.color).digitize({
      ...settings,
      runningStitchLength: Math.min(
        settings.runningStitchLength,
        TEXT_OUTLINE_RUNNING_STITCH_LENGTH_MAX,
      ),
    });
    const outline = trimJumps(rawOutline);
    if (filtered.length === 0) return outline;
    if (outline.length === 0) return filtered;
    return [
      ...filtered,
      { x: outline[0].x, y: outline[0].y, cmd: TRIM },
      { x: outline[0].x, y: outline[0].y, cmd: JUMP },
      ...outline,
    ];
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
      return new RunningStitchElement(orderSourceInkPolylines(this.polylines), this.color).digitize({
        ...settings,
        runningStitchLength: Math.min(settings.runningStitchLength, 0.95),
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

function orderSourceInkPolylines(polylines: Point[][]): Point[][] {
  if (polylines.length <= 1) return polylines;

  const seedCount = Math.min(12, polylines.length);
  const seedIndices = new Set<number>();
  for (let index = 0; index < seedCount; index++) {
    seedIndices.add(Math.round(index * (polylines.length - 1) / Math.max(1, seedCount - 1)));
  }

  let bestRoute: { polylines: Point[][]; maxJump: number; longJumps: number; travel: number } | null = null;
  for (const seedIndex of seedIndices) {
    const candidate = routeSourceInkPolylines(polylines, seedIndex);
    if (
      !bestRoute
      || candidate.maxJump < bestRoute.maxJump
      || (candidate.maxJump === bestRoute.maxJump && candidate.longJumps < bestRoute.longJumps)
      || (candidate.maxJump === bestRoute.maxJump
        && candidate.longJumps === bestRoute.longJumps
        && candidate.travel < bestRoute.travel)
    ) {
      bestRoute = candidate;
    }
  }

  return bestRoute?.polylines ?? polylines;
}

function routeSourceInkPolylines(
  polylines: Point[][],
  seedIndex: number,
): { polylines: Point[][]; maxJump: number; longJumps: number; travel: number } {
  const seed = polylines[seedIndex];
  const remaining = polylines.filter((_, index) => index !== seedIndex);
  const ordered = [seed];
  let current = seed[seed.length - 1];
  let maxJump = 0;
  let longJumps = 0;
  let travel = 0;

  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestPointIndex = 0;
    let bestDistance = Infinity;

    for (let index = 0; index < remaining.length; index++) {
      const polyline = remaining[index];
      const closed = pointsEqual(polyline[0], polyline[polyline.length - 1]);
      const candidateIndices = closed
        ? polyline.slice(0, -1).map((_, pointIndex) => pointIndex)
        : [0, polyline.length - 1];
      for (const pointIndex of candidateIndices) {
        const candidateDistance = distance(current, polyline[pointIndex]);
        if (candidateDistance < bestDistance) {
          bestDistance = candidateDistance;
          bestIndex = index;
          bestPointIndex = pointIndex;
        }
      }
    }

    const next = remaining.splice(bestIndex, 1)[0];
    const closed = pointsEqual(next[0], next[next.length - 1]);
    let routed: Point[];
    if (closed) {
      const ring = next.slice(0, -1);
      routed = [...ring.slice(bestPointIndex), ...ring.slice(0, bestPointIndex)];
      routed.push(routed[0]);
    } else {
      routed = bestPointIndex === next.length - 1 ? next.slice().reverse() : next;
    }
    ordered.push(routed);
    current = routed[routed.length - 1];
    maxJump = Math.max(maxJump, bestDistance);
    if (bestDistance > 7) longJumps++;
    travel += bestDistance;
  }

  return { polylines: ordered, maxJump, longJumps, travel };
}

class DirectSvgDarkDetailElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const scale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const stitches: Stitch[] = [];
    appendElementStitches(
      stitches,
      new FillStitchElement(this.polylines, this.color, {
        tinyDetail: true,
        solidFill: true,
      }).digitize({
        ...settings,
        rowSpacing: Math.min(settings.rowSpacing, DIRECT_SVG_DARK_DETAIL_ROW_SPACING_MAX),
        fillStitchLength: Math.min(settings.fillStitchLength, DIRECT_SVG_DARK_DETAIL_STITCH_LENGTH_MAX),
      }),
    );
    appendElementStitches(
      stitches,
      new BeanStitchElement(this.polylines, this.color).digitize({
        ...settings,
        runningStitchLength: Math.min(settings.runningStitchLength, 0.55),
      }),
    );
    return stitches;
  }
}

class CartoonSourceDarkDetailElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const scale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const polylines = simplifyTinyStepPolylines(this.polylines, CARTOON_DETAIL_MIN_POINT_SPACING * scale);
    const stitches: Stitch[] = [];
    appendElementStitches(
      stitches,
      new FillStitchElement(polylines, this.color, {
        tinyDetail: true,
        solidFill: true,
        minPolygonArea: 0,
      }).digitize({
        ...settings,
        rowSpacing: Math.min(settings.rowSpacing, CARTOON_SOURCE_DETAIL_ROW_SPACING_MAX * scale),
        fillStitchLength: Math.min(settings.fillStitchLength, CARTOON_SOURCE_DETAIL_STITCH_LENGTH_MAX * scale),
      }),
    );
    appendElementStitches(
      stitches,
      new BeanStitchElement(polylines, this.color).digitize({
        ...settings,
        runningStitchLength: Math.min(settings.runningStitchLength, CARTOON_SOURCE_DETAIL_OUTLINE_RUNNING_LENGTH_MAX * scale),
      }),
    );
    return filterTinyStepStitches(stitches, CARTOON_DETAIL_MIN_POINT_SPACING * scale);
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

class CartoonSourceOutlineElement implements StitchElement {
  type = 'detail-line';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const scale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const polylines = simplifyTinyStepPolylines(
      simplifyFinalOutlinePolylines(this.polylines),
      CARTOON_DETAIL_MIN_POINT_SPACING * scale,
    );
    const hasLargeContour = polylines.some(polyline => {
      const bounds = polylineBounds(polyline);
      return bounds && Math.max(bounds.width, bounds.height) / scale >= CARTOON_DETAIL_LINE_LARGE_DIM;
    });
    const runningLengthMax = hasLargeContour
      ? CARTOON_SOURCE_OUTLINE_LARGE_RUNNING_LENGTH_MAX
      : CARTOON_SOURCE_OUTLINE_RUNNING_LENGTH_MAX;
    return filterTinyStepStitches(new RunningStitchElement(polylines, this.color).digitize({
      ...settings,
      runningStitchLength: Math.min(settings.runningStitchLength, runningLengthMax * scale),
    }), CARTOON_DETAIL_MIN_POINT_SPACING * scale);
  }
}

class DirectSvgOuterLineworkElement implements StitchElement {
  type = 'detail-line';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    return new RunningStitchElement(simplifyLineworkPolylines(this.polylines), this.color).digitize({
      ...settings,
      runningStitchLength: Math.max(settings.runningStitchLength, 8.0),
    });
  }
}

class CartoonFinalOutlineElement implements StitchElement {
  type = 'detail-line';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    return new RunningStitchElement(simplifyFinalOutlinePolylines(this.polylines), this.color).digitize({
      ...settings,
      runningStitchLength: Math.max(settings.runningStitchLength, 2.6),
    });
  }
}

const CARTOON_BLACK_FILL_DETAIL_SOURCE = {
  generatedFill: 'generated-fill',
  sourceDetail: 'source-detail',
  protectedSourceDetail: 'protected-source-detail',
} as const;

type CartoonBlackFillDetailSource = typeof CARTOON_BLACK_FILL_DETAIL_SOURCE[keyof typeof CARTOON_BLACK_FILL_DETAIL_SOURCE];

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

class CartoonLightNeutralSourceDetailElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const scale = settings.stitchScaleCompensation ?? 1;
    const detailPolylines: Point[][] = [];
    const regularPolylines: Point[][] = [];

    for (const polyline of this.polylines) {
      if (isCompactCartoonLightNeutralSourceDetail(polyline, scale)) {
        detailPolylines.push(polyline);
      } else {
        regularPolylines.push(polyline);
      }
    }

    const stitches: Stitch[] = [];
    if (regularPolylines.length > 0) {
      appendElementStitches(stitches, new CartoonWhiteFillElement(regularPolylines, this.color).digitize(settings));
    }

    if (detailPolylines.length > 0) {
      appendElementStitches(
        stitches,
        new FillStitchElement(detailPolylines, this.color, {
          tinyDetail: true,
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

function directSvgDarkDetailPolylines(color: string, polylines: readonly Point[][], scale: number): Point[][] {
  if (hexLuminance(color) >= 50) return [];

  const safeScale = Math.max(1, scale);
  return polylines.filter((polyline) => {
    const bounds = polylineBounds(polyline);
    if (!bounds) return false;
    const rawMaxDim = Math.max(bounds.width, bounds.height);
    if (rawMaxDim > DIRECT_SVG_DARK_DETAIL_RAW_MAX_DIM || bounds.area > DIRECT_SVG_DARK_DETAIL_RAW_MAX_BBOX_AREA) {
      return false;
    }
    const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
    const finalArea = bounds.area / (safeScale * safeScale);
    return finalMaxDim > 0
      && finalMaxDim <= DIRECT_SVG_DARK_DETAIL_MAX_DIM
      && finalArea <= DIRECT_SVG_DARK_DETAIL_MAX_BBOX_AREA;
  });
}

function cartoonBlackFillDetailPolylines(
  color: string,
  polylines: readonly Point[][],
  scale: number,
  source: CartoonBlackFillDetailSource = CARTOON_BLACK_FILL_DETAIL_SOURCE.generatedFill,
): Point[][] {
  const safeScale = Math.max(1, scale);
  if (hexLuminance(color) >= 50) return [];

  const isExplicitSourceDetail = source === CARTOON_BLACK_FILL_DETAIL_SOURCE.sourceDetail
    || source === CARTOON_BLACK_FILL_DETAIL_SOURCE.protectedSourceDetail;
  const candidates = isExplicitSourceDetail
    ? polylines
    : directSvgDarkDetailPolylines(color, polylines, scale);

  return candidates.filter((polyline) => {
    const bounds = polylineBounds(polyline);
    if (!bounds) return false;
    const rawMaxDim = Math.max(bounds.width, bounds.height);
    const rawMaxAllowed = source === CARTOON_BLACK_FILL_DETAIL_SOURCE.protectedSourceDetail
      ? CARTOON_PROTECTED_SOURCE_DETAIL_RAW_MAX_DIM
      : source === CARTOON_BLACK_FILL_DETAIL_SOURCE.sourceDetail
      ? CARTOON_SOURCE_DETAIL_RAW_MAX_DIM
      : DIRECT_SVG_DARK_DETAIL_RAW_MAX_DIM;
    const rawAreaAllowed = source === CARTOON_BLACK_FILL_DETAIL_SOURCE.protectedSourceDetail
      ? CARTOON_PROTECTED_SOURCE_DETAIL_RAW_MAX_BBOX_AREA
      : source === CARTOON_BLACK_FILL_DETAIL_SOURCE.sourceDetail
      ? CARTOON_SOURCE_DETAIL_RAW_MAX_BBOX_AREA
      : DIRECT_SVG_DARK_DETAIL_RAW_MAX_BBOX_AREA;
    if (rawMaxDim > rawMaxAllowed || bounds.area > rawAreaAllowed) {
      return false;
    }
    const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
    const finalArea = bounds.area / (safeScale * safeScale);
    const minFinalDim = isExplicitSourceDetail ? CARTOON_SOURCE_DETAIL_MIN_DIM : CARTOON_BLACK_FILL_DETAIL_MIN_DIM;
    const minFinalArea = isExplicitSourceDetail ? CARTOON_SOURCE_DETAIL_MIN_BBOX_AREA : CARTOON_BLACK_FILL_DETAIL_MIN_BBOX_AREA;
    const maxFinalDim = source === CARTOON_BLACK_FILL_DETAIL_SOURCE.protectedSourceDetail
      ? CARTOON_PROTECTED_SOURCE_DETAIL_MAX_DIM
      : source === CARTOON_BLACK_FILL_DETAIL_SOURCE.sourceDetail
      ? CARTOON_SOURCE_DETAIL_MAX_DIM
      : DIRECT_SVG_DARK_DETAIL_MAX_DIM;
    const maxFinalArea = source === CARTOON_BLACK_FILL_DETAIL_SOURCE.protectedSourceDetail
      ? CARTOON_PROTECTED_SOURCE_DETAIL_MAX_BBOX_AREA
      : source === CARTOON_BLACK_FILL_DETAIL_SOURCE.sourceDetail
      ? CARTOON_SOURCE_DETAIL_MAX_BBOX_AREA
      : DIRECT_SVG_DARK_DETAIL_MAX_BBOX_AREA;
    return finalMaxDim > 0
      && finalMaxDim <= maxFinalDim
      && finalArea <= maxFinalArea
      && finalMaxDim >= minFinalDim
      && finalArea >= minFinalArea;
  });
}

function cartoonBlackFillDetailSourceForRole(role: SvgPathData['stitchRole']): CartoonBlackFillDetailSource {
  if (role === EMBROIDERY_STITCH_ROLE.tinyDetail) return CARTOON_BLACK_FILL_DETAIL_SOURCE.protectedSourceDetail;
  if (isEmbroiderySourceDetailRole(role)) return CARTOON_BLACK_FILL_DETAIL_SOURCE.sourceDetail;
  return CARTOON_BLACK_FILL_DETAIL_SOURCE.generatedFill;
}

function chooseCartoonFinalOutlineColor(paths: readonly SvgPathData[], palette: readonly string[]): string | null {
  const candidates = [...palette, ...paths.map(path => path.color)]
    .filter((color): color is string => typeof color === 'string' && HEX_RE.test(color));
  let best: string | null = null;
  let bestLuminance = Infinity;
  for (const color of candidates) {
    const luminance = hexLuminance(color);
    if (luminance < 55 && luminance < bestLuminance) {
      best = color;
      bestLuminance = luminance;
    }
  }
  return best;
}

function cartoonFinalOutlinePolylines(color: string, polylines: readonly Point[][], scale: number): Point[][] {
  if (hexLuminance(color) < 60) return [];

  const safeScale = Math.max(1, scale);
  return polylines
    .filter((polyline) => {
      const bounds = polylineBounds(polyline);
      if (!bounds) return false;
      const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
      const finalArea = bounds.area / (safeScale * safeScale);
      const finalLength = polylineLength(polyline) / safeScale;
      return finalMaxDim >= CARTOON_FINAL_OUTLINE_MIN_DIM
        && finalArea >= CARTOON_FINAL_OUTLINE_MIN_AREA
        && finalLength >= CARTOON_FINAL_OUTLINE_MIN_LENGTH;
    })
    .slice(0, CARTOON_FINAL_OUTLINE_MAX_POLYLINES_PER_PATH);
}

function addCartoonFinalOutline(
  target: StitchElement[],
  polylines: readonly Point[][],
  sourceColor: string,
  outlineColor: string | null,
  scale: number,
): void {
  if (!outlineColor) return;
  const outlinePolylines = cartoonFinalOutlinePolylines(sourceColor, polylines, scale);
  if (outlinePolylines.length === 0) return;
  target.push(new CartoonFinalOutlineElement(outlinePolylines, outlineColor));
}

function isLargeDirectSvgDarkLinework(color: string, polylines: readonly Point[][], scale: number): boolean {
  if (hexLuminance(color) >= 50) return false;
  const safeScale = Math.max(1, scale);
  return polylines.some((polyline) => {
    const bounds = polylineBounds(polyline);
    if (!bounds) return false;
    return Math.max(bounds.width, bounds.height) / safeScale >= CARTOON_DETAIL_LINE_LARGE_DIM;
  });
}

function simplifyLineworkPolylines(polylines: readonly Point[][]): Point[][] {
  return polylines.map((polyline) => {
    if (polyline.length <= 80) return [...polyline];
    const simplified: Point[] = [];
    for (let index = 0; index < polyline.length; index += 5) {
      simplified.push(polyline[index]);
    }
    const last = polyline[polyline.length - 1];
    if (simplified[simplified.length - 1] !== last) simplified.push(last);
    return simplified;
  });
}

function simplifyFinalOutlinePolylines(polylines: readonly Point[][]): Point[][] {
  return polylines.map((polyline) => {
    if (polyline.length <= 120) return [...polyline];
    const simplified: Point[] = [];
    for (let index = 0; index < polyline.length; index += 3) {
      simplified.push(polyline[index]);
    }
    const last = polyline[polyline.length - 1];
    if (simplified[simplified.length - 1] !== last) simplified.push(last);
    return simplified;
  });
}

function simplifyTinyStepPolylines(polylines: readonly Point[][], minSpacing: number): Point[][] {
  if (minSpacing <= 0) return polylines.map(polyline => [...polyline]);
  return polylines.map((polyline) => {
    if (polyline.length <= 2) return [...polyline];
    const simplified: Point[] = [polyline[0]];
    for (let index = 1; index < polyline.length - 1; index++) {
      const previous = simplified[simplified.length - 1];
      const point = polyline[index];
      if (Math.hypot(point.x - previous.x, point.y - previous.y) >= minSpacing) {
        simplified.push(point);
      }
    }
    const last = polyline[polyline.length - 1];
    const previous = simplified[simplified.length - 1];
    if (Math.hypot(last.x - previous.x, last.y - previous.y) >= minSpacing || simplified.length === 1) {
      simplified.push(last);
    } else {
      simplified[simplified.length - 1] = last;
    }
    return simplified;
  });
}

function filterTinyStepStitches(stitches: readonly Stitch[], minSpacing: number): Stitch[] {
  if (minSpacing <= 0) return [...stitches];
  const filtered: Stitch[] = [];
  let previousStitch: Stitch | null = null;
  for (const stitch of stitches) {
    if (stitch.cmd !== STITCH) {
      filtered.push(stitch);
      previousStitch = null;
      continue;
    }
    if (
      previousStitch
      && Math.hypot(stitch.x - previousStitch.x, stitch.y - previousStitch.y) < minSpacing
    ) {
      continue;
    }
    filtered.push(stitch);
    previousStitch = stitch;
  }
  return filtered;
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

function isCompactCartoonLightNeutralSourceDetail(polyline: readonly Point[], scale: number): boolean {
  if (isSmallCartoonWhiteDetail(polyline, scale)) return true;
  const bounds = polylineBounds(polyline);
  if (!bounds) return false;

  const safeScale = Math.max(1, scale);
  const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
  const finalArea = bounds.area / (safeScale * safeScale);
  return finalMaxDim > 0
    && finalMaxDim <= CARTOON_LIGHT_NEUTRAL_SOURCE_DETAIL_MAX_DIM
    && finalArea <= CARTOON_LIGHT_NEUTRAL_SOURCE_DETAIL_MAX_BBOX_AREA;
}

function keptCartoonBlackOutlinePolylines(
  polylines: readonly Point[][],
  scale: number,
  mode: 'source-outline' | 'solid-blob',
): Point[][] {
  const safeScale = Math.max(1, scale);
  return polylines.filter((polyline) => {
    const bounds = polylineBounds(polyline);
    if (!bounds) return false;
    const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
    const finalArea = bounds.area / (safeScale * safeScale);
    const finalLength = polylineLength(polyline) / safeScale;

    if (mode === 'solid-blob') return false;

    return finalMaxDim >= 12
      && finalMaxDim <= CARTOON_DETAIL_LINE_MAX_DIM
      && finalArea >= 120
      && finalArea <= CARTOON_SOURCE_OUTLINE_MAX_BBOX_AREA
      && finalLength >= 25;
  });
}

function isKeptCartoonDetailLine(color: string, polylines: readonly Point[][], scale: number): boolean {
  const luminance = hexLuminance(color);
  const saturation = hexSaturation(color);
  const isSourceDetailColor = saturation >= 0.35 && luminance < 180;
  const isLightTextDetailColor = luminance >= 135 && luminance < NEAR_WHITE_LUMINANCE && saturation <= 0.35;
  const isNearBlackDetailColor = luminance < 50 && saturation < 0.3;
  if (!isSourceDetailColor && !isLightTextDetailColor && !isNearBlackDetailColor) return false;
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
    const isSmallDetail = (isCoolDarkDetail || isNearBlackDetailColor)
      && finalMaxDim > 0
      && finalMaxDim <= 12
      && finalArea <= 36;
    const isMeaningfulContour = finalMaxDim >= CARTOON_DETAIL_LINE_MIN_LENGTH
      && finalMaxDim <= CARTOON_DETAIL_LINE_MAX_DIM
      && finalArea <= CARTOON_DETAIL_LINE_MAX_BBOX_AREA
      && finalLength >= CARTOON_DETAIL_LINE_MIN_LENGTH;
    const isOverbroadNearBlackContour = isNearBlackDetailColor
      && finalMaxDim >= 55
      && finalArea >= 900
      && finalLength >= 120;
    const isTextLikeLightDetail = isLightTextDetailColor
      && finalMaxDim > 0
      && finalMaxDim <= CARTOON_TEXT_DETAIL_MAX_DIM
      && finalArea <= CARTOON_TEXT_DETAIL_MAX_BBOX_AREA
      && finalLength >= CARTOON_TEXT_DETAIL_MIN_LENGTH;
    return finalMaxDim > 0
      && (isSmallDetail || (isMeaningfulContour && !isOverbroadNearBlackContour) || isTextLikeLightDetail);
  });
}

function appendElementStitches(target: Stitch[], stitches: readonly Stitch[]): void {
  if (stitches.length === 0) return;

  const firstNeedlePoint = stitches.find(stitch => stitch.cmd === STITCH || stitch.cmd === JUMP) ?? stitches[0];
  if (target.length > 0) {
    target.push({ x: firstNeedlePoint.x, y: firstNeedlePoint.y, cmd: JUMP });
  }
  for (const stitch of stitches) {
    target.push(stitch);
  }
}

function createFillElement(
  stitchType: string,
  polylines: Point[][],
  color: string,
  fillOptions: FillStitchOptions,
  isGeneratedCartoon: boolean,
  preserveAutoFillRowSpacing: boolean = false,
  isFlatOutlinedIllustration: boolean = false,
): StitchElement {
  const element = createElementForStitchType(stitchType, polylines, color, fillOptions);
  const isDarkSolidFill = fillOptions.solidFill && hexLuminance(color) < 50;
  if (!isSolidFillPlan(stitchType)) return element;
  if (isFlatOutlinedIllustration) return new FlatOutlinedIllustrationFillDensityElement(element);
  if (isDarkSolidFill && preserveAutoFillRowSpacing) return new DirectSvgDarkSolidFillElement(element);
  if (isDarkSolidFill) return new DarkSolidCartoonFillElement(element);
  if (isGeneratedCartoon) return new CartoonRenderFillDensityElement(element);
  if (preserveAutoFillRowSpacing) return element;
  return new SolidFillRowCapElement(element);
}

function isCartoonTopSourceDetailRole(role: SvgPathData['stitchRole']): boolean {
  return isEmbroiderySourceDetailRole(role);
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
  const cartoonFinalOutlineColor = chooseCartoonFinalOutlineColor(paths, palette);

  for (let i = 0; i < paths.length; i++) {
    const path = paths[i];
    const pathColor = path.color;
    const polylines = polylinesByPath[i];
    if (!polylines || polylines.length === 0) continue;

    const pathColorLower = pathColor.toLowerCase();
    let color = palette.find(c => c.toLowerCase() === pathColorLower) ?? pathColor;
    const isGeneratedCartoon = isEmbroideryCartoonRenderTraceMode(path.traceMode);
    if (isGeneratedCartoon && isCartoonWhiteThread(color)) {
      color = palette.find(c => c.toLowerCase() === '#ffffff') ?? color;
    }
    const isFillRegionRole = isEmbroideryFillRegionRole(path.stitchRole);
    const hasExplicitStitchRole = path.stitchRole !== undefined;
    const isSourceOutlineRole = isEmbroiderySourceOutlineRole(path.stitchRole);
    const isDetailLineRole = isEmbroideryLineworkRole(path.stitchRole) || path.detailMode === 'line';
    const shouldTrimCartoonTravel = isGeneratedCartoon
      && isSolidFillPlan(settings.stitchType)
      && !isDetailLineRole;
    const isDarkUnmarkedCartoonPath = path.fillMode === undefined && hexLuminance(color) < 50;
    const isCartoonSolidFillPath = isGeneratedCartoon
      && !isDetailLineRole
      && !isDarkUnmarkedCartoonPath;
    const isDirectSvgSolidFillPath = settings.directSvgSparseFill === true
      && isSolidFillPlan(settings.stitchType)
      && !isGeneratedCartoon
      && !isDetailLineRole;
    const isSolidFillMode = isEmbroiderySolidFillMode(path.fillMode);
    const isSparseFillMode = isEmbroiderySparseFillMode(path.fillMode);
    const fillOptions: FillStitchOptions = {
      solidFill: isSolidFillMode
        || (isFillRegionRole && !isSparseFillMode)
        || (isCartoonSolidFillPath && (!hasExplicitStitchRole || isFillRegionRole))
        || isDirectSvgSolidFillPath,
      sparseFill: isSparseFillMode,
      minPolygonArea: isGeneratedCartoon
        ? isSparseFillMode
          ? CARTOON_RENDER_SPARSE_MIN_POLYGON_AREA
          : CARTOON_RENDER_SOLID_MIN_POLYGON_AREA
        : undefined,
      minHoleArea: isCartoonSolidFillPath
        ? CARTOON_RENDER_SOLID_MIN_HOLE_AREA
        : undefined,
      fillAngleDeg: isGeneratedCartoon
        ? isSparseFillMode
          ? CARTOON_RENDER_SPARSE_FILL_ANGLE_DEG
          : CARTOON_RENDER_SOLID_FILL_ANGLE_DEG
        : undefined,
      sparseRowSpacing: isGeneratedCartoon && isSparseFillMode
        ? CARTOON_RENDER_SPARSE_ROW_SPACING
        : undefined,
      suppressOutline: isGeneratedCartoon && isSparseFillMode,
      // Cartoon_render emits inner contours that represent real holes in the
      // outer fill (e.g. the V-gap between legs inside a body-shadow shape).
      // Honor those holes during solid scanline fill instead of treating each
      // contour as an independent island.
      respectHoles: isCartoonSolidFillPath || path.lineArtSourceInk === true,
      evenOddFill: path.lineArtSourceInk === true,
      trimBetweenGroups: shouldTrimCartoonTravel && !settings.flatOutlinedIllustration,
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

    if (
      isGeneratedCartoon
      && isSolidFillMode
      && hexLuminance(color) < 50
      && isCartoonTopSourceDetailRole(path.stitchRole)
    ) {
      const detailPolylines = cartoonBlackFillDetailPolylines(
        color,
        polylines,
        settings.stitchScaleCompensation ?? 1,
        cartoonBlackFillDetailSourceForRole(path.stitchRole),
      );
      if (detailPolylines.length > 0) {
        topLayerBlackOutlines.push(new CartoonSourceDarkDetailElement(detailPolylines, color));
      }
      continue;
    }

    if (isDetailLineRole) {
      if (isGeneratedCartoon && !isSourceOutlineRole && !isKeptCartoonDetailLine(color, polylines, settings.stitchScaleCompensation ?? 1)) {
        continue;
      }
      if (isGeneratedCartoon && hexLuminance(color) < 50) {
        topLayerBlackOutlines.push(isSourceOutlineRole
          ? new CartoonSourceOutlineElement(polylines, color)
          : new DetailLineElement(polylines, color));
        continue;
      }
      if (!isGeneratedCartoon && isLargeDirectSvgDarkLinework(color, polylines, settings.stitchScaleCompensation ?? 1)) {
        elements.push(new DirectSvgOuterLineworkElement(polylines, color));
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
      const isTopLightNeutralDetail = isCartoonTopSourceDetailRole(path.stitchRole);
      const element = isTopLightNeutralDetail
        ? new CartoonLightNeutralSourceDetailElement(polylines, color)
        : new CartoonWhiteFillElement(polylines, color);
      elements.push(isTopLightNeutralDetail
        ? new LayeredElement(element, CARTOON_TOP_HARDWARE_DETAIL_RENDER_LAYER)
        : element);
      addCartoonFinalOutline(topLayerBlackOutlines, polylines, color, cartoonFinalOutlineColor, settings.stitchScaleCompensation ?? 1);
      continue;
    }

    // Near-black cartoon ink from raster traces is usually an anti-aliased
    // outline blob, not a filled embroidery region. Stitch its useful contour
    // boundaries as a final outline pass and drop tiny compact blobs that read
    // as random splotches in PES viewers.
    if (
      isGeneratedCartoon
      && isSolidFillMode
      && !isFillRegionRole
      && isSolidFillPlan(settings.stitchType)
      && shouldSuppressSolidCartoonFill(color, polylines, settings.stitchScaleCompensation ?? 1)
    ) {
      const detailPolylines = cartoonBlackFillDetailPolylines(color, polylines, settings.stitchScaleCompensation ?? 1);
      if (detailPolylines.length > 0) {
        topLayerBlackOutlines.push(new DirectSvgDarkDetailElement(detailPolylines, color));
      }
      if (shouldRestoreSuppressedSolidCartoonDetail(color, polylines, settings.stitchScaleCompensation ?? 1)) {
        topLayerBlackOutlines.push(new DetailLineElement(polylines, color));
      }
      continue;
    }

    if (path.lineArtFillOverlay && isSolidFillMode) {
      elements.push(createFillElement('auto_fill', polylines, color, fillOptions, isGeneratedCartoon, false, settings.flatOutlinedIllustration === true));
      continue;
    }

    if (path.lineArtSourceInk && isSolidFillMode) {
      elements.push(new SourceInkLineArtElement(polylines, color));
      continue;
    }

    if (settings.outlineOnly) {
      const luminance = hexLuminance(color);
      const saturation = hexSaturation(color);
      if (luminance >= NEAR_WHITE_LUMINANCE && saturation < 0.12) continue;
      elements.push(new OutlineOnlyElement(polylines, color));
      continue;
    }

    if (
      !isGeneratedCartoon
      && isSolidFillPlan(settings.stitchType)
      && path.paintType === 'fill'
      && directSvgDarkDetailPolylines(color, polylines, settings.stitchScaleCompensation ?? 1).length > 0
    ) {
      const detailPolylines = directSvgDarkDetailPolylines(color, polylines, settings.stitchScaleCompensation ?? 1);
      elements.push(new DirectSvgDarkDetailElement(detailPolylines, color));
      if (detailPolylines.length < polylines.length) {
        const detailSet = new Set(detailPolylines);
        const lineworkPolylines = polylines.filter(polyline => !detailSet.has(polyline));
        elements.push(isLargeDirectSvgDarkLinework(color, lineworkPolylines, settings.stitchScaleCompensation ?? 1)
          ? new DirectSvgOuterLineworkElement(lineworkPolylines, color)
          : new RunningStitchElement(lineworkPolylines, color));
      }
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
      elements.push(isLargeDirectSvgDarkLinework(color, polylines, settings.stitchScaleCompensation ?? 1)
        ? new DirectSvgOuterLineworkElement(polylines, color)
        : new RunningStitchElement(polylines, color));
    } else if (isSparseFillMode && isSolidFillPlan(settings.stitchType) && !isGeneratedCartoon) {
      elements.push(new FillWithRunningOutlineElement(polylines, color, fillOptions));
    } else {
      // Solid-fill plans need fairly dense rows to produce a continuous filled
      // look on fabric. Generated cartoon fills are split by outer contour so
      // body parts/regions route as separate embroidery objects instead of one
      // large same-color stitch field with visible travel between parts.
      const regionGroups = isGeneratedCartoon && (fillOptions.solidFill || fillOptions.sparseFill)
        ? groupPolylinesByOuterContour(polylines)
        : [polylines];
      const renderAsTopSourceDetail = isGeneratedCartoon && isCartoonTopSourceDetailRole(path.stitchRole);
      for (const regionPolylines of regionGroups) {
        const element = createFillElement(settings.stitchType, regionPolylines, color, fillOptions, isGeneratedCartoon, settings.directSvgSparseFill === true, settings.flatOutlinedIllustration === true);
        elements.push(renderAsTopSourceDetail
          ? new LayeredElement(element, CARTOON_TOP_SOURCE_DETAIL_RENDER_LAYER)
          : element);
      }
      if (isGeneratedCartoon
        && !settings.flatOutlinedIllustration
        && isSolidFillPlan(settings.stitchType)
        && (fillOptions.solidFill || fillOptions.sparseFill)) {
        addCartoonFinalOutline(topLayerBlackOutlines, polylines, color, cartoonFinalOutlineColor, settings.stitchScaleCompensation ?? 1);
      }
    }
  }

  elements.push(...topLayerBlackOutlines.map(element => new LayeredElement(element, CARTOON_TOP_SOURCE_DETAIL_RENDER_LAYER)));

  return elements;
}

const SOLID_FILL_ROW_SPACING_MAX = 0.55;
// Dark cartoon focal regions need tighter rows than generic fills so eyes and
// clothing read as solid, but not the previous ultra-dense 0.30mm/1.8mm pass
// that spent tens of thousands of stitches on black overlays.
const DARK_SOLID_CARTOON_ROW_SPACING_MAX = 0.45;
const DARK_SOLID_CARTOON_STITCH_LENGTH_MAX = 3.0;
const LARGE_DARK_SOLID_CARTOON_MIN_DIM = 14;
const LARGE_DARK_SOLID_CARTOON_MIN_BBOX_AREA = 80;
const LARGE_DARK_SOLID_CARTOON_ROW_SPACING_MAX = 0.7;
const LARGE_DARK_SOLID_CARTOON_STITCH_LENGTH_MAX = 4.0;
const DIRECT_SVG_DARK_SOLID_ROW_SPACING_MAX = 0.38;
const DIRECT_SVG_DARK_SOLID_STITCH_LENGTH_MAX = 3.0;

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

  private isLargeDarkRegion(): boolean {
    return this.polylines.some(polyline => {
      const bounds = polylineBounds(polyline);
      if (!bounds) return false;
      return Math.max(bounds.width, bounds.height) >= LARGE_DARK_SOLID_CARTOON_MIN_DIM
        && bounds.area >= LARGE_DARK_SOLID_CARTOON_MIN_BBOX_AREA;
    });
  }

  digitize(settings: EmbroiderySettings) {
    const scale = settings.stitchScaleCompensation ?? 1;
    const rowSpacingMax = this.isLargeDarkRegion()
      ? LARGE_DARK_SOLID_CARTOON_ROW_SPACING_MAX
      : DARK_SOLID_CARTOON_ROW_SPACING_MAX;
    const fillStitchLengthMax = this.isLargeDarkRegion()
      ? LARGE_DARK_SOLID_CARTOON_STITCH_LENGTH_MAX
      : DARK_SOLID_CARTOON_STITCH_LENGTH_MAX;
    return this.inner.digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, rowSpacingMax * scale),
      fillStitchLength: Math.min(settings.fillStitchLength, fillStitchLengthMax * scale),
    });
  }
}

class DirectSvgDarkSolidFillElement implements StitchElement {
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
      rowSpacing: Math.min(settings.rowSpacing, DIRECT_SVG_DARK_SOLID_ROW_SPACING_MAX * scale),
      fillStitchLength: Math.min(settings.fillStitchLength, DIRECT_SVG_DARK_SOLID_STITCH_LENGTH_MAX * scale),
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

class FlatOutlinedIllustrationFillDensityElement implements StitchElement {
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
      rowSpacing: Math.max(settings.rowSpacing, FLAT_OUTLINED_ILLUSTRATION_ROW_SPACING_MIN * scale),
      fillStitchLength: Math.max(settings.fillStitchLength, FLAT_OUTLINED_ILLUSTRATION_STITCH_LENGTH_MIN * scale),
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
