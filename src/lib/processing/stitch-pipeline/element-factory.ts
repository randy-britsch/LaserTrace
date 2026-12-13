import { type Point } from '../svg-path';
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
import { REFERENCE_SATIN_LINE_WIDTH_MM, SatinColumnElement } from './elements/satin-column';
import { BeanStitchElement } from './elements/bean-stitch';
import { DecorativeLineStitchElement, ManualStitchElement } from './elements/decorative-line-stitch';
import { OutlineOnlyElement } from './elements/outline-only';
import { WhiteworkElement } from './elements/whitework';
import { AuthoredRunningTextElement, AuthoredSatinTextElement } from './elements/authored-satin-text';
import { planTracedSatinClearance } from './traced-satin-clearance';
import { selectExperimentalSatinFallback, type ExperimentalSatinFragment, type ExperimentalSatinPathOutcome } from './experimental-satin-fallback';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const NEAR_WHITE_LUMINANCE = 245;
const CARTOON_RENDER_SOLID_ROW_SPACING_MAX = 0.34;
const CARTOON_RENDER_SOLID_STITCH_LENGTH_MAX = 2.4;
const CARTOON_RENDER_LARGE_FILL_ROW_SPACING_MAX = 0.55;
const CARTOON_RENDER_LARGE_FILL_STITCH_LENGTH_MAX = 3.2;
const FLAT_OUTLINED_ILLUSTRATION_ROW_SPACING_MIN = 1.05;
const FLAT_OUTLINED_SOLID_ROW_SPACING_MAX = 0.7;
const FLAT_OUTLINED_ILLUSTRATION_STITCH_LENGTH_MIN = 3.2;
const CARTOON_RENDER_SOLID_MIN_POLYGON_AREA = 8;
const CARTOON_RENDER_SOLID_MIN_HOLE_AREA = 6;
const CARTOON_RENDER_SOURCE_LINEWORK_MIN_HOLE_AREA = 40;
const CARTOON_RENDER_SPARSE_MIN_POLYGON_AREA = 8;
const CARTOON_RENDER_TRIM_JUMP_DISTANCE = 10.0;
const CARTOON_RENDER_SOLID_FILL_ANGLE_DEG = 18;
const SOURCE_OUTLINE_RENDER_LAYER = 100;
const FOREGROUND_SOURCE_FILL_RENDER_LAYER = SOURCE_OUTLINE_RENDER_LAYER + 1;
const FOREGROUND_FEATURE_OUTLINE_RENDER_LAYER = FOREGROUND_SOURCE_FILL_RENDER_LAYER + 1;
const CLOSED_SOURCE_OUTLINE_RENDER_LAYER = FOREGROUND_FEATURE_OUTLINE_RENDER_LAYER + 1;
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
const CARTOON_SOURCE_OUTLINE_OVERBROAD_MAX_DIM = 120;
const CARTOON_SOURCE_OUTLINE_OVERBROAD_BBOX_AREA = 12000;
const CARTOON_TEXT_DETAIL_MAX_DIM = 22;
const CARTOON_TEXT_DETAIL_MAX_BBOX_AREA = 420;
const CARTOON_TEXT_DETAIL_MIN_LENGTH = 2.5;
const CARTOON_RENDER_SPARSE_FILL_ANGLE_DEG = CARTOON_RENDER_SOLID_FILL_ANGLE_DEG;
const CARTOON_RENDER_SPARSE_ROW_SPACING = 0.42;
const CARTOON_RENDER_LARGE_SPARSE_ROW_SPACING = 0.34;
const CARTOON_RENDER_LARGE_SPARSE_MIN_DIM = 24;
const CARTOON_RENDER_LARGE_SPARSE_MIN_BBOX_AREA = 320;
const SOURCE_OUTLINE_DIRECT_BRIDGE_MAX_MM = 4.5;
const CARTOON_DUPLICATE_DARK_DETAIL_MAX_DIM = 9;
const CARTOON_DUPLICATE_DARK_DETAIL_MAX_BBOX_AREA = 70;
const CARTOON_FINAL_OUTLINE_MIN_DIM = 10;
const CARTOON_FINAL_OUTLINE_MIN_AREA = 45;
const CARTOON_FINAL_OUTLINE_MIN_LENGTH = 20;
const CARTOON_FINAL_OUTLINE_MAX_POLYLINES_PER_PATH = 18;
const CARTOON_TOP_SOURCE_DETAIL_RENDER_LAYER = 7;
const CARTOON_TOP_HARDWARE_DETAIL_RENDER_LAYER = 8;
const CARTOON_TOP_PROTECTED_DARK_DETAIL_RENDER_LAYER = 9;

interface CartoonLineworkRegion {
  color: string;
  polylines: Point[][];
  bounds: { minX: number; minY: number; maxX: number; maxY: number; area: number };
}

interface CartoonCompactDetailSignature {
  color: string;
  bounds: { minX: number; minY: number; maxX: number; maxY: number; area: number };
}

class LayeredElement implements StitchElement {
  type: string;
  polylines: Point[][];
  color: string;
  routeRunsIndependently?: boolean;
  autorouteRunningStitch?: boolean;
  preserveSequence?: boolean;
  reversible?: boolean;
  routeGroupKey?: string;
  directBridgeMaxMm?: number;

  constructor(private inner: StitchElement, public renderLayer: number, directBridgeMaxMm?: number) {
    this.type = inner.type;
    this.polylines = inner.polylines;
    this.color = inner.color;
    this.routeRunsIndependently = inner.routeRunsIndependently;
    this.autorouteRunningStitch = inner.autorouteRunningStitch;
    this.preserveSequence = inner.preserveSequence;
    this.reversible = inner.reversible;
    this.routeGroupKey = inner.routeGroupKey;
    this.directBridgeMaxMm = directBridgeMaxMm ?? inner.directBridgeMaxMm;
  }

  digitize(settings: EmbroiderySettings) {
    return this.inner.digitize(settings);
  }

  digitizeVariants(settings: EmbroiderySettings) {
    return this.inner.digitizeVariants?.(settings) ?? [];
  }
}

class StrokeLineworkElement implements StitchElement {
  type = 'running-stitch';
  routeRunsIndependently = true;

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
const CARTOON_PROTECTED_SOURCE_DETAIL_RAW_MAX_DIM = 90;
const CARTOON_PROTECTED_SOURCE_DETAIL_RAW_MAX_BBOX_AREA = 6000;
const CARTOON_BLACK_FILL_DETAIL_MIN_DIM = 3;
const CARTOON_BLACK_FILL_DETAIL_MIN_BBOX_AREA = 8;
const CARTOON_SOURCE_DETAIL_MIN_DIM = 0.35;
const CARTOON_SOURCE_DETAIL_MIN_BBOX_AREA = 0.12;
const CARTOON_SOURCE_DETAIL_MAX_DIM = 7;
const CARTOON_SOURCE_DETAIL_MAX_BBOX_AREA = 28;
const CARTOON_PROTECTED_SOURCE_DETAIL_MAX_DIM = 7.5;
const CARTOON_PROTECTED_SOURCE_DETAIL_MAX_BBOX_AREA = 42;
const CARTOON_SOURCE_DETAIL_ROW_SPACING_MAX = 0.18;
const CARTOON_SOURCE_DETAIL_STITCH_LENGTH_MAX = 0.8;
const CARTOON_SOURCE_DETAIL_OUTLINE_RUNNING_LENGTH_MAX = 0.8;
const CARTOON_COLORED_SOURCE_DETAIL_MAX_DIM = 82;
const CARTOON_COLORED_SOURCE_DETAIL_MAX_BBOX_AREA = 5600;
const CARTOON_COLORED_SOURCE_DETAIL_ROW_SPACING_MAX = 0.4;
const CARTOON_COLORED_SOURCE_DETAIL_STITCH_LENGTH_MAX = 2.2;
const CARTOON_COLORED_SOURCE_DETAIL_OUTLINE_RUNNING_LENGTH_MAX = 1.5;
const CARTOON_SOURCE_OUTLINE_RUNNING_LENGTH_MAX = 1.6;
const CARTOON_SOURCE_OUTLINE_LARGE_RUNNING_LENGTH_MAX = 2.2;
const CARTOON_DETAIL_MIN_POINT_SPACING = 0.3;
const CARTOON_SOURCE_OUTLINE_MIN_POINT_SPACING = 0.6;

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
  routeRunsIndependently = true;

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const pointCount = this.polylines.reduce((sum, polyline) => sum + polyline.length, 0);
    if (
      this.polylines.length >= LINE_ART_COMPLEX_SOURCE_INK_POLYLINE_COUNT
      || pointCount >= LINE_ART_COMPLEX_SOURCE_INK_POINT_COUNT
    ) {
      return new RunningStitchElement(this.polylines, this.color).digitize({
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

class CartoonColoredSourceDetailElement implements StitchElement {
  type = 'fill-stitch';
  routeRunsIndependently = true;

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
        respectHoles: true,
      }).digitize({
        ...settings,
        rowSpacing: Math.min(settings.rowSpacing, CARTOON_COLORED_SOURCE_DETAIL_ROW_SPACING_MAX * scale),
        fillStitchLength: Math.min(settings.fillStitchLength, CARTOON_COLORED_SOURCE_DETAIL_STITCH_LENGTH_MAX * scale),
      }),
    );
    appendElementStitches(
      stitches,
      new BeanStitchElement(polylines, this.color).digitize({
        ...settings,
        runningStitchLength: Math.min(settings.runningStitchLength, CARTOON_COLORED_SOURCE_DETAIL_OUTLINE_RUNNING_LENGTH_MAX * scale),
      }),
    );
    return filterTinyStepStitches(stitches, CARTOON_DETAIL_MIN_POINT_SPACING * scale);
  }
}

class DetailLineElement implements StitchElement {
  type = 'detail-line';
  routeRunsIndependently = true;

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
      runningStitchLength: Math.min(settings.runningStitchLength, 1.2 * Math.max(1, scale)),
    });
  }
}

class CartoonSourceOutlineElement implements StitchElement {
  type = 'detail-line';
  routeRunsIndependently = true;

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    const scale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const polylines = simplifyTinyStepPolylines(
      simplifyFinalOutlinePolylines(this.polylines),
      CARTOON_SOURCE_OUTLINE_MIN_POINT_SPACING * scale,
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
    }), CARTOON_SOURCE_OUTLINE_MIN_POINT_SPACING * scale);
  }
}

class DirectSvgOuterLineworkElement implements StitchElement {
  type = 'detail-line';
  routeRunsIndependently = true;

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
  routeRunsIndependently = true;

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
      for (const detailGroup of groupPolylinesByOuterContour(detailPolylines)) {
        appendElementStitches(
          stitches,
          new FillStitchElement(detailGroup, this.color, {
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
      for (const detailGroup of groupPolylinesByOuterContour(detailPolylines)) {
        appendElementStitches(
          stitches,
          new FillStitchElement(detailGroup, this.color, {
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

function hasCartoonSourceDetailMetadata(path: SvgPathData): boolean {
  return path.sourceRegionRole === 'detail'
    || isEmbroiderySourceDetailRole(path.stitchRole)
    || path.sourceRegionIds?.some(id => id.startsWith('src-detail-')) === true;
}

function isCompactCartoonColoredSourceDetail(
  path: SvgPathData,
  color: string,
  polylines: readonly Point[][],
  scale: number,
): boolean {
  if (!hasCartoonSourceDetailMetadata(path)) return false;
  if (isCartoonLightNeutralThread(color) || isNearBlackCartoonInk(color)) return false;
  if (polylines.length > 3) return false;

  // A traced color path may combine large fill regions with small source
  // details. Shared provenance does not make every region a detail.
  const hasFillRegion = path.sourceRegionIds?.some(id => id.startsWith('src-fill-')) === true;
  const hasDetailRegion = path.sourceRegionIds?.some(id => id.startsWith('src-detail-')) === true;
  const mixedFillAndDetail = hasFillRegion && hasDetailRegion;

  const safeScale = Math.max(1, scale);
  let totalArea = 0;
  let maxDim = 0;
  for (const polyline of polylines) {
    const bounds = polylineBounds(polyline);
    if (!bounds) continue;
    totalArea += bounds.area / (safeScale * safeScale);
    maxDim = Math.max(maxDim, Math.max(bounds.width, bounds.height) / safeScale);
  }

  return maxDim > 0
    && maxDim <= (mixedFillAndDetail
      ? CARTOON_PROTECTED_SOURCE_DETAIL_MAX_DIM
      : CARTOON_COLORED_SOURCE_DETAIL_MAX_DIM)
    && totalArea <= (mixedFillAndDetail
      ? CARTOON_PROTECTED_SOURCE_DETAIL_MAX_BBOX_AREA
      : CARTOON_COLORED_SOURCE_DETAIL_MAX_BBOX_AREA);
}

function isLargeCartoonSparseFillRegion(
  polylines: readonly Point[][],
  scale: number,
): boolean {
  const bounds = polylinesBounds(polylines);
  if (!bounds) return false;
  const safeScale = Math.max(1, scale);
  const maxDim = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / safeScale;
  const area = bounds.area / (safeScale * safeScale);
  return maxDim >= CARTOON_RENDER_LARGE_SPARSE_MIN_DIM
    && area >= CARTOON_RENDER_LARGE_SPARSE_MIN_BBOX_AREA;
}

function filterDuplicateCartoonCompactDarkDetails(
  polylines: readonly Point[][],
  color: string,
  scale: number,
  seen: CartoonCompactDetailSignature[],
): Point[][] {
  if (hexLuminance(color) >= 60) return [...polylines];
  const safeScale = Math.max(1, scale);
  const kept: Point[][] = [];

  for (const polyline of polylines) {
    const bounds = polylineBounds(polyline);
    if (!bounds) {
      kept.push([...polyline]);
      continue;
    }

    const finalMaxDim = Math.max(bounds.width, bounds.height) / safeScale;
    const finalArea = bounds.area / (safeScale * safeScale);
    const isCompact = finalMaxDim <= CARTOON_DUPLICATE_DARK_DETAIL_MAX_DIM
      && finalArea <= CARTOON_DUPLICATE_DARK_DETAIL_MAX_BBOX_AREA;
    if (!isCompact) {
      kept.push([...polyline]);
      continue;
    }

    const isDuplicate = seen.some(previous => {
      if (previous.color.toLowerCase() !== color.toLowerCase()) return false;
      const overlap = boundsOverlapArea(bounds, previous.bounds);
      return overlap / Math.max(1, Math.min(bounds.area, previous.bounds.area)) >= 0.8;
    });
    if (isDuplicate) continue;

    seen.push({ color, bounds });
    kept.push([...polyline]);
  }

  return kept;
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

function buildCartoonLineworkRegions(
  paths: readonly SvgPathData[],
  polylinesByPath: readonly Point[][][],
  palette: readonly string[],
): CartoonLineworkRegion[] {
  const regions: CartoonLineworkRegion[] = [];
  for (let index = 0; index < paths.length; index++) {
    const path = paths[index];
    if (!isEmbroideryCartoonRenderTraceMode(path.traceMode)) continue;
    if (!isEmbroideryFillRegionRole(path.stitchRole)) continue;

    const color = palette.find(entry => entry.toLowerCase() === path.color.toLowerCase()) ?? path.color;
    if (!HEX_RE.test(color)) continue;
    if (hexLuminance(color) < 50 || isCartoonWhiteThread(color)) continue;

    const polylines = polylinesByPath[index];
    if (!polylines || polylines.length === 0) continue;
    const bounds = polylinesBounds(polylines);
    if (!bounds) continue;
    regions.push({ color, polylines, bounds });
  }
  return regions;
}

function regionalCartoonLineworkColor(
  path: SvgPathData,
  linePolylines: readonly Point[][],
  regions: readonly CartoonLineworkRegion[],
  palette: readonly string[],
  fallback: string,
): string {
  const sourceRegionColor = cartoonLineworkColorFromSourceRegions(path, palette, fallback);
  if (sourceRegionColor) return sourceRegionColor;

  const centroids = linePolylines.map(polyline => polylineCentroid(polyline));
  const lineBounds = polylinesBounds(linePolylines);
  const lineCenter = lineBounds
    ? { x: (lineBounds.minX + lineBounds.maxX) / 2, y: (lineBounds.minY + lineBounds.maxY) / 2 }
    : centroids[0];
  let bestRegion: CartoonLineworkRegion | null = null;
  let bestArea = Infinity;

  for (const region of regions) {
    if (
      lineCenter
      && pointInBounds(lineCenter, region.bounds, 12)
      && region.bounds.area < bestArea
    ) {
      bestRegion = region;
      bestArea = region.bounds.area;
      continue;
    }

    for (const polyline of region.polylines) {
      const bounds = polylineBounds(polyline);
      if (!bounds || bounds.area >= bestArea) continue;
      if (centroids.some(centroid => pointInPolyline(centroid, polyline))) {
        bestRegion = region;
        bestArea = bounds.area;
      }
    }
  }

  if (!bestRegion && lineBounds) {
    let bestOverlap = 0;
    for (const region of regions) {
      const overlap = boundsOverlapArea(lineBounds, region.bounds);
      if (overlap > bestOverlap) {
        bestRegion = region;
        bestOverlap = overlap;
      }
    }
  }

  if (!bestRegion) return fallback;
  return darkerCartoonLineworkColor(bestRegion.color, palette, fallback);
}

function cartoonLineworkColorFromSourceRegions(
  path: SvgPathData,
  palette: readonly string[],
  fallback: string,
): string | null {
  const ids = [
    ...(path.sourceRegionIds ?? []),
    ...(path.sourceRegionId ? [path.sourceRegionId] : []),
  ];
  const sourceFillColor = ids
    .map(id => /^src-fill-([0-9a-fA-F]{6})-/.exec(id)?.[1])
    .find((value): value is string => typeof value === 'string');
  if (!sourceFillColor) return null;

  const regionColor = palette.find(color => color.toLowerCase() === `#${sourceFillColor.toLowerCase()}`)
    ?? `#${sourceFillColor}`;
  if (!HEX_RE.test(regionColor)) return null;
  if (hexLuminance(regionColor) < 50 || isCartoonWhiteThread(regionColor)) return null;
  return darkerCartoonLineworkColor(regionColor, palette, fallback);
}

function polylinesBounds(polylines: readonly Point[][]): { minX: number; minY: number; maxX: number; maxY: number; area: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const polyline of polylines) {
    for (const point of polyline) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY, area: Math.max(0, maxX - minX) * Math.max(0, maxY - minY) };
}

function pointInBounds(
  point: Point,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  padding: number,
): boolean {
  return point.x >= bounds.minX - padding
    && point.x <= bounds.maxX + padding
    && point.y >= bounds.minY - padding
    && point.y <= bounds.maxY + padding;
}

function boundsOverlapArea(
  left: { minX: number; minY: number; maxX: number; maxY: number },
  right: { minX: number; minY: number; maxX: number; maxY: number },
): number {
  const width = Math.max(0, Math.min(left.maxX, right.maxX) - Math.max(left.minX, right.minX));
  const height = Math.max(0, Math.min(left.maxY, right.maxY) - Math.max(left.minY, right.minY));
  return width * height;
}

function darkerCartoonLineworkColor(regionColor: string, palette: readonly string[], fallback: string): string {
  const regionHue = hexHue(regionColor);
  if (regionHue === null) return fallback;

  const regionLuminance = hexLuminance(regionColor);
  if (regionLuminance < 85 && hexSaturation(regionColor) >= 0.25) return regionColor;

  const candidates = palette
    .filter(color => HEX_RE.test(color) && color.toLowerCase() !== regionColor.toLowerCase())
    .map(color => ({
      color,
      hue: hexHue(color),
      luminance: hexLuminance(color),
      saturation: hexSaturation(color),
    }))
    .filter(candidate => (
      candidate.hue !== null
      && candidate.luminance < regionLuminance - 8
      && candidate.luminance >= 25
      && candidate.saturation >= 0.25
      && hueDistance(candidate.hue, regionHue) <= 70
    ))
    .sort((left, right) => {
      const leftScore = hueDistance(left.hue!, regionHue) + Math.abs(left.luminance - 70) * 0.35;
      const rightScore = hueDistance(right.hue!, regionHue) + Math.abs(right.luminance - 70) * 0.35;
      return leftScore - rightScore;
    });

  return candidates[0]?.color ?? fallback;
}

function hexHue(hex: string): number | null {
  const r = parseInt(hex.slice(1, 3), 16) || 0;
  const g = parseInt(hex.slice(3, 5), 16) || 0;
  const b = parseInt(hex.slice(5, 7), 16) || 0;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  if (chroma === 0) return null;

  let hue: number;
  if (max === r) {
    hue = ((g - b) / chroma) % 6;
  } else if (max === g) {
    hue = (b - r) / chroma + 2;
  } else {
    hue = (r - g) / chroma + 4;
  }
  hue *= 60;
  return hue < 0 ? hue + 360 : hue;
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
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

function isOverbroadCartoonSourceOutline(polylines: readonly Point[][], scale: number): boolean {
  const bounds = polylinesBounds(polylines);
  if (!bounds) return false;
  const safeScale = Math.max(1, scale);
  const finalMaxDim = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / safeScale;
  const finalArea = bounds.area / (safeScale * safeScale);
  return finalMaxDim >= CARTOON_SOURCE_OUTLINE_OVERBROAD_MAX_DIM
    && finalArea >= CARTOON_SOURCE_OUTLINE_OVERBROAD_BBOX_AREA;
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

function polylineBounds(polyline: readonly Point[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  area: number;
} | null {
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
  return { minX, minY, maxX, maxY, width, height, area: width * height };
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

function polylineLengthWithinBounds(
  polyline: readonly Point[],
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  padding: number,
): number {
  let totalLength = 0;
  let containedLength = 0;
  for (let i = 1; i < polyline.length; i++) {
    const start = polyline[i - 1];
    const end = polyline[i];
    const segmentLength = Math.hypot(end.x - start.x, end.y - start.y);
    if (segmentLength === 0) continue;
    totalLength += segmentLength;
    const steps = Math.max(1, Math.ceil(segmentLength));
    for (let step = 0; step < steps; step++) {
      const ratio = (step + 0.5) / steps;
      if (pointInBounds({
        x: start.x + (end.x - start.x) * ratio,
        y: start.y + (end.y - start.y) * ratio,
      }, bounds, padding)) {
        containedLength += segmentLength / steps;
      }
    }
  }
  return totalLength > 0 ? containedLength / totalLength : 0;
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
  if (isFlatOutlinedIllustration) return new FlatOutlinedIllustrationFillDensityElement(element, fillOptions.sparseFill === true);
  if (isDarkSolidFill && preserveAutoFillRowSpacing) return new DirectSvgDarkSolidFillElement(element);
  if (isGeneratedCartoon && isDarkSolidFill) return new DarkSolidCartoonFillElement(element);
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
  experimentalSatinFragments?: ExperimentalSatinFragment[],
  experimentalExcludedPaths?: ReadonlySet<number>,
  experimentalSatinAudit?: ExperimentalSatinPathOutcome[],
): StitchElement[] {
  const elements: StitchElement[] = [];
  const satinClearance = settings.stitchType === 'satin_traced_lines'
    ? planTracedSatinClearance(polylinesByPath, REFERENCE_SATIN_LINE_WIDTH_MM, settings.fullSatinCoverage === true)
    : null;
  const topLayerBlackOutlines: StitchElement[] = [];
  const designBounds = polylineBounds(polylinesByPath.flat(2));
  const isForegroundSourceFillBounds = (regionBounds: ReturnType<typeof polylineBounds>) => (
    !!designBounds
    && !!regionBounds
    && designBounds.height > 0
    && regionBounds.maxY >= designBounds.maxY - Math.max(2, designBounds.height * 0.02)
    && regionBounds.width >= designBounds.width * 0.6
  );
  const foregroundSourceFillBounds: Array<NonNullable<ReturnType<typeof polylineBounds>>> = [];
  for (let pathIndex = 0; pathIndex < paths.length; pathIndex++) {
    const path = paths[pathIndex];
    if (path.sourceRegionRole !== 'fill' || path.paintType !== 'fill') continue;
    for (const regionPolylines of groupPolylinesByOuterContour(polylinesByPath[pathIndex] ?? [])) {
      const bounds = polylineBounds(regionPolylines.flat());
      if (bounds && isForegroundSourceFillBounds(bounds)) foregroundSourceFillBounds.push(bounds);
    }
  }
  const sourceOutlineDirectBridgeMax = SOURCE_OUTLINE_DIRECT_BRIDGE_MAX_MM
    * Math.max(1, settings.stitchScaleCompensation ?? 1);
  const cartoonFinalOutlineColor = chooseCartoonFinalOutlineColor(paths, palette);
  const cartoonLineworkRegions = buildCartoonLineworkRegions(paths, polylinesByPath, palette);
  const seenCartoonCompactDarkDetails: CartoonCompactDetailSignature[] = [];
  const hasGeneratedCartoonSourceLinework = paths.some(path => (
    isEmbroideryCartoonRenderTraceMode(path.traceMode)
    && (
      isEmbroideryLineworkRole(path.stitchRole)
      || isEmbroiderySourceOutlineRole(path.stitchRole)
      || path.detailMode === 'line'
    )
    && hexLuminance(path.color) < 60
  ));

  for (let i = 0; i < paths.length; i++) {
    if (experimentalExcludedPaths?.has(i)) continue;
    const path = paths[i];
    const pathColor = path.color;
    const polylines = polylinesByPath[i];
    if (!polylines || polylines.length === 0) continue;
    const isExplicitSourceForeground = path.sourceRegionRole === 'fill'
      || path.sourceRegionRole === 'detail'
      || path.sourceRegionRole === 'outline'
      || path.sourceRegionRole === 'highlight';
    if (settings.letteringGraphicsOmitWhite && !path.isText && !path.embroideryTextElement
      && !isExplicitSourceForeground
      && hexLuminance(pathColor) >= NEAR_WHITE_LUMINANCE && hexSaturation(pathColor) < 0.12) continue;

    const pathColorLower = pathColor.toLowerCase();
    let color = palette.find(c => c.toLowerCase() === pathColorLower) ?? pathColor;
    const isGeneratedCartoon = isEmbroideryCartoonRenderTraceMode(path.traceMode);
    if (isGeneratedCartoon && isCartoonWhiteThread(color)) {
      color = palette.find(c => c.toLowerCase() === '#ffffff') ?? color;
    }
    const isFillRegionRole = isEmbroideryFillRegionRole(path.stitchRole);
    const hasExplicitStitchRole = path.stitchRole !== undefined;
    // A traced component can originate from an outline-shaped source region
    // while explicitly representing a filled garment or shadow. Keep the
    // requested fill in that case instead of converting it to linework.
    const isSourceOutlineRole = isEmbroiderySourceOutlineRole(path.stitchRole)
      || (!isFillRegionRole && path.sourceRegionRole === 'outline');
    const isDetailLineRole = isEmbroideryLineworkRole(path.stitchRole) || path.detailMode === 'line' || isSourceOutlineRole;
    if (isGeneratedCartoon && isDetailLineRole && !isSourceOutlineRole && isNearBlackCartoonInk(color)) {
      color = regionalCartoonLineworkColor(path, polylines, cartoonLineworkRegions, palette, color);
    }
    if (settings.stitchType === 'satin_traced_lines') {
      const measuredWidthMm = path.sourceOutlineWidth === undefined
        ? undefined
        : path.sourceOutlineWidth / Math.max(1, settings.stitchScaleCompensation ?? 1);
      const isThinLine = measuredWidthMm === undefined
        ? settings.detectedThinLineArt === true
        : measuredWidthMm <= 1.5;
      const groups = new Map<number | null, Point[][]>();
      for (let polylineIndex = 0; polylineIndex < polylines.length; polylineIndex++) {
        const width = settings.satinLineScope !== 'thin' || isThinLine
          ? satinClearance?.widths[i]?.[polylineIndex] ?? null
          : null;
        if (experimentalSatinFragments && width !== null && satinClearance) {
          const selected = selectExperimentalSatinFallback(
            polylines[polylineIndex], color, width, satinClearance.detailRegions,
            settings, i, polylineIndex,
          );
          elements.push(selected.element);
          if (selected.fragment) experimentalSatinFragments.push(selected.fragment);
          experimentalSatinAudit?.push({
            pathIndex: i,
            subpathIndex: polylineIndex,
            status: selected.fragment?.outcome === 'running' ? 'running-fallback'
              : selected.fragment?.outcome === 'unrepresented' ? 'unrepresented' : 'satin-column',
            ...(selected.fragment?.reason ? { reason: selected.fragment.reason } : {}),
          });
          continue;
        }
        experimentalSatinAudit?.push({
          pathIndex: i,
          subpathIndex: polylineIndex,
          status: width === null ? 'running-no-column' : 'satin-column',
          ...(width === null ? { reason: settings.satinLineScope === 'thin' && !isThinLine ? 'scope' as const : 'clearance' as const } : {}),
        });
        const group = groups.get(width) ?? [];
        group.push(polylines[polylineIndex]);
        groups.set(width, group);
      }
      for (const [width, group] of groups) {
        elements.push(width === null
          ? new RunningStitchElement(group, color)
          : new SatinColumnElement(group, color, width,
            settings.fullSatinCoverage ? undefined : satinClearance?.detailRegions,
            settings.fullSatinCoverage === true));
      }
      continue;
    }
    const shouldTrimCartoonTravel = isGeneratedCartoon
      && isSolidFillPlan(settings.stitchType)
      && !isDetailLineRole;
    const cartoonTrimJumpDistance = CARTOON_RENDER_TRIM_JUMP_DISTANCE
      * Math.max(1, settings.stitchScaleCompensation ?? 1);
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
    const effectiveSparseFillMode = isSparseFillMode;
    // Paths are still in source canvas units here. Convert the intended mm
    // spacing to those units before the final fit to the hoop scales them down.
    const sparseFillScale = Math.max(1, settings.stitchScaleCompensation ?? 1);
    const fillOptions: FillStitchOptions = {
      solidFill: isSolidFillMode
        // Selecting Fill + satin outline is an explicit request to sew filled
        // areas. Generic traced fills often carry no fill-mode metadata; when
        // left unmarked they were scan-converted together with even/odd
        // semantics, which could cancel overlapping script strokes and leave
        // only scattered satin edge fragments.
        || (settings.stitchType === 'auto_fill_outline'
          && path.paintType === 'fill'
          && !effectiveSparseFillMode)
        || (isFillRegionRole && !effectiveSparseFillMode)
        || (isCartoonSolidFillPath && (!hasExplicitStitchRole || isFillRegionRole))
        || isDirectSvgSolidFillPath
        || (settings.letteringGraphics === true && path.paintType === 'fill' && isSolidFillPlan(settings.stitchType)),
      sparseFill: effectiveSparseFillMode,
      minPolygonArea: isGeneratedCartoon
        ? effectiveSparseFillMode
          ? CARTOON_RENDER_SPARSE_MIN_POLYGON_AREA
          : CARTOON_RENDER_SOLID_MIN_POLYGON_AREA
        : undefined,
      minHoleArea: isCartoonSolidFillPath
        ? hasGeneratedCartoonSourceLinework
          ? CARTOON_RENDER_SOURCE_LINEWORK_MIN_HOLE_AREA
          : CARTOON_RENDER_SOLID_MIN_HOLE_AREA
        : undefined,
      fillAngleDeg: isGeneratedCartoon
        ? effectiveSparseFillMode
          ? CARTOON_RENDER_SPARSE_FILL_ANGLE_DEG
          : CARTOON_RENDER_SOLID_FILL_ANGLE_DEG
        : undefined,
      sparseRowSpacing: isGeneratedCartoon && effectiveSparseFillMode
        ? (isFillRegionRole && isLargeCartoonSparseFillRegion(polylines, sparseFillScale)
          ? CARTOON_RENDER_LARGE_SPARSE_ROW_SPACING
          : CARTOON_RENDER_SPARSE_ROW_SPACING) * sparseFillScale
        : undefined,
      suppressOutline: isGeneratedCartoon && effectiveSparseFillMode,
      // Cartoon_render emits inner contours that represent real holes in the
      // outer fill (e.g. the V-gap between legs inside a body-shadow shape).
      // Honor those holes during solid scanline fill instead of treating each
      // contour as an independent island.
      respectHoles: isCartoonSolidFillPath
        || path.lineArtSourceInk === true
        || settings.letteringGraphics === true
        || settings.stitchType === 'auto_fill_outline',
      evenOddFill: path.fillRule === 'evenodd' || path.lineArtSourceInk === true,
      trimBetweenGroups: (shouldTrimCartoonTravel && !settings.flatOutlinedIllustration)
        || settings.letteringGraphics === true,
      trimJumpDistance: settings.letteringGraphics === true
        ? 3 * Math.max(1, settings.stitchScaleCompensation ?? 1)
        : shouldTrimCartoonTravel && !settings.flatOutlinedIllustration
          ? cartoonTrimJumpDistance
          : undefined,
    };

    if (isSourceOutlineRole && path.sourceOutlineWidth !== undefined) {
      const finalOutlineWidth = path.sourceOutlineWidth / Math.max(1, settings.stitchScaleCompensation ?? 1);
      const hasClosedOutline = polylines.some(polyline => (
        polyline.length > 2
        && Math.hypot(
          polyline[0].x - polyline[polyline.length - 1].x,
          polyline[0].y - polyline[polyline.length - 1].y,
        ) < 0.001
      ));
      const maxForegroundFeatureOutlineDim = designBounds ? designBounds.width * 0.12 : 0;
      const isForegroundFeatureOutline = !hasClosedOutline
        && polylines.length > 0
        && polylines.every(polyline => {
          const outlineBounds = polylineBounds(polyline);
          return foregroundSourceFillBounds.some(fillBounds => (
            !!outlineBounds
            && Math.max(outlineBounds.width, outlineBounds.height) <= maxForegroundFeatureOutlineDim
            &&
            polylineLengthWithinBounds(polyline, fillBounds, path.sourceOutlineWidth! / 2) >= 0.4
          ));
        });
      elements.push(new LayeredElement(
        isGeneratedCartoon && finalOutlineWidth <= 0.85
          ? new CartoonSourceOutlineElement(polylines, color)
          : new SatinColumnElement(polylines, color, path.sourceOutlineWidth),
        hasClosedOutline
          ? CLOSED_SOURCE_OUTLINE_RENDER_LAYER
          : isForegroundFeatureOutline
            ? FOREGROUND_FEATURE_OUTLINE_RENDER_LAYER
            : SOURCE_OUTLINE_RENDER_LAYER,
        sourceOutlineDirectBridgeMax,
      ));
      continue;
    }

    if (
      path.sourceRegionRole === 'outline'
      && path.stitchRole === undefined
      && path.paintType === 'fill'
    ) {
      if (isGeneratedCartoon && hexLuminance(color) < 60) {
        // Raster traces can represent an outline as a filled ink footprint
        // beneath a light interior. Sewing that footprint after light fills
        // paints white features (such as claws) dark. Keep the contour instead.
        topLayerBlackOutlines.push(new CartoonSourceOutlineElement(polylines, color));
        continue;
      }
      elements.push(createFillElement(
        settings.stitchType,
        polylines,
        color,
        { ...fillOptions, solidFill: true, sparseFill: false },
        isGeneratedCartoon,
        false,
        settings.flatOutlinedIllustration === true,
      ));
      continue;
    }

    if (path.embroideryTextElement && path.embroideryTextGroup) {
      const requestedLetteringStyle = settings.letteringStyle ?? 'font_default';
      const canUseSatin = path.embroideryTextElement === 'satin' || polylines.length >= 2;
      const useSatin = requestedLetteringStyle === 'satin'
        ? canUseSatin
        : requestedLetteringStyle === 'running'
          ? false
          : path.embroideryTextElement === 'satin';
      const authoredPolylines = !useSatin && path.embroideryTextElement === 'satin'
        ? polylines.slice(0, 2)
        : polylines;

      elements.push(useSatin
        ? new AuthoredSatinTextElement(
          authoredPolylines,
          color,
          path.embroideryTextGroup,
          path.embroiderySatinSpacing,
          path.embroideryCenterWalkUnderlayStitchLength,
          path.automaticSatinRegion
            ? { preserveSequence: false, reversible: true, alternateRailOrder: true }
            : undefined,
        )
        : new AuthoredRunningTextElement(
          authoredPolylines,
          color,
          path.embroideryTextGroup,
          path.embroideryRunningStitchLength,
        ));
      continue;
    }

    // Text overlays use dense, hole-aware fill plus an edge-defining running
    // pass so small scanline spans resolve into readable letterforms.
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
      const newDetailPolylines = filterDuplicateCartoonCompactDarkDetails(
        detailPolylines,
        color,
        settings.stitchScaleCompensation ?? 1,
        seenCartoonCompactDarkDetails,
      );
      if (newDetailPolylines.length > 0) {
        const element = new CartoonSourceDarkDetailElement(newDetailPolylines, color);
        if (path.stitchRole === EMBROIDERY_STITCH_ROLE.tinyDetail) {
          elements.push(new LayeredElement(element, CARTOON_TOP_PROTECTED_DARK_DETAIL_RENDER_LAYER));
        } else {
          topLayerBlackOutlines.push(element);
        }
      }
      continue;
    }

    if (isDetailLineRole) {
      if (isGeneratedCartoon && !isSourceOutlineRole && !isKeptCartoonDetailLine(color, polylines, settings.stitchScaleCompensation ?? 1)) {
        continue;
      }
      if (
        isGeneratedCartoon
        && isSourceOutlineRole
        && hexLuminance(color) < 50
        && isOverbroadCartoonSourceOutline(polylines, settings.stitchScaleCompensation ?? 1)
      ) {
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
      if (outlinePolylines.length > 0 && !hasGeneratedCartoonSourceLinework) {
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
      if (!hasGeneratedCartoonSourceLinework) {
        addCartoonFinalOutline(topLayerBlackOutlines, polylines, color, cartoonFinalOutlineColor, settings.stitchScaleCompensation ?? 1);
      }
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
      const newDetailPolylines = filterDuplicateCartoonCompactDarkDetails(
        detailPolylines,
        color,
        settings.stitchScaleCompensation ?? 1,
        seenCartoonCompactDarkDetails,
      );
      if (newDetailPolylines.length > 0) {
        topLayerBlackOutlines.push(new DirectSvgDarkDetailElement(newDetailPolylines, color));
      }
      if (shouldRestoreSuppressedSolidCartoonDetail(color, polylines, settings.stitchScaleCompensation ?? 1)) {
        const newLinePolylines = filterDuplicateCartoonCompactDarkDetails(
          polylines,
          color,
          settings.stitchScaleCompensation ?? 1,
          seenCartoonCompactDarkDetails,
        );
        if (newLinePolylines.length > 0) {
          topLayerBlackOutlines.push(new DetailLineElement(newLinePolylines, color));
        }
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

    if (
      settings.artworkStyle === 'logo'
      && settings.stitchType === 'auto_fill'
      && isFillRegionRole
      && isSolidFillMode
      && (path.sourceRegionIds?.length ?? 0) >= 3
      && hexLuminance(color) < 50
    ) {
      const fillElement = createFillElement(
        settings.stitchType,
        polylines,
        color,
        fillOptions,
        isGeneratedCartoon,
        settings.directSvgSparseFill === true,
        settings.flatOutlinedIllustration === true,
      );
      elements.push(new LogoWordmarkFillElement(fillElement));
      continue;
    }

    if (settings.outlineOnly && path.paintType === 'stroke') {
      elements.push(settings.stitchType === 'zigzag'
        || settings.stitchType === 'ripple_stitch'
        || settings.stitchType === 'manual_stitch'
        ? createElementForStitchType(settings.stitchType, polylines, color)
        : new RunningStitchElement(polylines, color));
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
      && !settings.letteringGraphics
      && !isSolidFillMode
      && !isFillRegionRole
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
      } else if (settings.stitchType === 'zigzag'
        || settings.stitchType === 'ripple_stitch'
        || settings.stitchType === 'manual_stitch') {
        elements.push(createElementForStitchType(settings.stitchType, polylines, color));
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
      const regionGroups = (isGeneratedCartoon && (fillOptions.solidFill || fillOptions.sparseFill))
        || (path.sourceRegionRole === 'fill' && path.paintType === 'fill')
        ? groupPolylinesByOuterContour(polylines)
        : [polylines];
      const renderAsTopSourceDetail = isGeneratedCartoon && isCartoonTopSourceDetailRole(path.stitchRole);
      for (const regionPolylines of regionGroups) {
        const regionBounds = path.sourceRegionRole === 'fill'
          ? polylineBounds(regionPolylines.flat())
          : null;
        const isForegroundSourceFill = isForegroundSourceFillBounds(regionBounds);
        if (
          isGeneratedCartoon
          && isCompactCartoonColoredSourceDetail(path, color, regionPolylines, settings.stitchScaleCompensation ?? 1)
        ) {
          elements.push(new LayeredElement(
            new CartoonColoredSourceDetailElement(regionPolylines, color),
            CARTOON_TOP_HARDWARE_DETAIL_RENDER_LAYER,
          ));
          continue;
        }

        const element = createFillElement(settings.stitchType, regionPolylines, color, fillOptions, isGeneratedCartoon, settings.directSvgSparseFill === true, settings.flatOutlinedIllustration === true);
        elements.push(renderAsTopSourceDetail
          ? new LayeredElement(element, CARTOON_TOP_SOURCE_DETAIL_RENDER_LAYER)
          : isForegroundSourceFill
            ? new LayeredElement(element, FOREGROUND_SOURCE_FILL_RENDER_LAYER)
            : element);
      }
      if (isGeneratedCartoon
        && !settings.flatOutlinedIllustration
        && isSolidFillPlan(settings.stitchType)
        && (fillOptions.solidFill || fillOptions.sparseFill)
        && !hasGeneratedCartoonSourceLinework) {
        addCartoonFinalOutline(topLayerBlackOutlines, polylines, color, cartoonFinalOutlineColor, settings.stitchScaleCompensation ?? 1);
      }
    }
  }

  elements.push(...topLayerBlackOutlines.map(element => new LayeredElement(element, CARTOON_TOP_SOURCE_DETAIL_RENDER_LAYER)));

  return elements;
}

const SOLID_FILL_ROW_SPACING_MAX = 0.7;
// Dark cartoon focal regions need tighter rows than generic fills so eyes and
// clothing read as solid, but not the previous ultra-dense 0.30mm/1.8mm pass
// that spent tens of thousands of stitches on black overlays.
const DARK_SOLID_CARTOON_ROW_SPACING_MAX = 0.45;
const DARK_SOLID_CARTOON_STITCH_LENGTH_MAX = 3.0;
const LARGE_DARK_SOLID_CARTOON_MIN_DIM = 14;
const LARGE_DARK_SOLID_CARTOON_MIN_BBOX_AREA = 80;
const LARGE_DARK_SOLID_CARTOON_ROW_SPACING_MAX = 0.45;
const LARGE_DARK_SOLID_CARTOON_STITCH_LENGTH_MAX = 3.0;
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
      rowSpacing: Math.min(settings.rowSpacing, SOLID_FILL_ROW_SPACING_MAX * (settings.stitchScaleCompensation ?? 1)),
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

class LogoWordmarkFillElement implements StitchElement {
  type = 'logo-wordmark-fill';
  polylines: Point[][];
  color: string;

  constructor(private inner: StitchElement) {
    this.polylines = inner.polylines;
    this.color = inner.color;
  }

  digitize(settings: EmbroiderySettings) {
    const stitches = this.inner.digitize(settings);
    const outline = new RunningStitchElement(this.polylines, this.color).digitize(settings);
    appendElementStitches(stitches, outline);
    return stitches;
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
    const isLargeRegion = this.polylines.some(polyline => {
      const bounds = polylineBounds(polyline);
      return bounds
        && Math.max(bounds.width, bounds.height) / scale >= 12
        && bounds.area / (scale * scale) >= 70;
    });
    return this.inner.digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, (isLargeRegion ? CARTOON_RENDER_LARGE_FILL_ROW_SPACING_MAX : CARTOON_RENDER_SOLID_ROW_SPACING_MAX) * scale),
      fillStitchLength: Math.min(settings.fillStitchLength, (isLargeRegion ? CARTOON_RENDER_LARGE_FILL_STITCH_LENGTH_MAX : CARTOON_RENDER_SOLID_STITCH_LENGTH_MAX) * scale),
    });
  }
}

class FlatOutlinedIllustrationFillDensityElement implements StitchElement {
  type: string;
  polylines: Point[][];
  color: string;

  constructor(private inner: StitchElement, private sparseFill: boolean) {
    this.type = inner.type;
    this.polylines = inner.polylines;
    this.color = inner.color;
  }

  digitize(settings: EmbroiderySettings) {
    const scale = settings.stitchScaleCompensation ?? 1;
    return this.inner.digitize({
      ...settings,
      rowSpacing: this.sparseFill
        ? Math.max(settings.rowSpacing, FLAT_OUTLINED_ILLUSTRATION_ROW_SPACING_MIN * scale)
        : Math.min(settings.rowSpacing, FLAT_OUTLINED_SOLID_ROW_SPACING_MAX * scale),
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
    || stitchType === 'meander_fill'
    || stitchType === 'zigzag'
    || stitchType === 'ripple_stitch'
    || stitchType === 'manual_stitch';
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
    case 'zigzag':
      return new DecorativeLineStitchElement(polylines, color, 'zigzag');
    case 'ripple_stitch':
      return new DecorativeLineStitchElement(polylines, color, 'ripple');
    case 'manual_stitch':
      return new ManualStitchElement(polylines, color);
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
