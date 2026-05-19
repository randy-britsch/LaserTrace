import { type Point } from '../svg-path';
import type { StitchElement, SvgPathData } from './types';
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

const TEXT_SATIN_ROW_SPACING = 0.08;

class TextSatinElement implements StitchElement {
  type = 'satin-column';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    return new SatinColumnElement(this.polylines, this.color).digitize({
      ...settings,
      rowSpacing: TEXT_SATIN_ROW_SPACING,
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

class TextFillElement implements StitchElement {
  type = 'fill-stitch';

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings) {
    return new FillStitchElement(this.polylines, this.color).digitize({
      ...settings,
      rowSpacing: Math.min(settings.rowSpacing, TEXT_FILL_ROW_SPACING_MAX),
      fillStitchLength: Math.min(settings.fillStitchLength, TEXT_FILL_STITCH_LENGTH_MAX),
    });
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

function hexSaturation(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) || 0;
  const g = parseInt(hex.slice(3, 5), 16) || 0;
  const b = parseInt(hex.slice(5, 7), 16) || 0;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx > 0 ? (mx - mn) / mx : 0;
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

  for (let i = 0; i < paths.length; i++) {
    const path = paths[i];
    const pathColor = path.color;
    const polylines = polylinesByPath[i];
    if (!polylines || polylines.length === 0) continue;

    const pathColorLower = pathColor.toLowerCase();
    const color = palette.find(c => c.toLowerCase() === pathColorLower) ?? pathColor;
    const fillOptions: FillStitchOptions = { solidFill: path.fillMode === 'solid' };

    // Text overlays are always rendered as solid filled glyphs, regardless of
    // outlineOnly/stitchType. Treating text as "Highlights only" traces the
    // letter outlines (illegible for script fonts), and routing through any
    // fill mode that strips text paths makes the overlay disappear entirely.
    if (path.isText) {
      elements.push(new TextFillElement(polylines, color));
      continue;
    }

    if (settings.outlineOnly) {
      const luminance = hexLuminance(color);
      const saturation = hexSaturation(color);
      if (luminance >= NEAR_WHITE_LUMINANCE && saturation < 0.12) continue;
      elements.push(new OutlineOnlyElement(polylines, color));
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
    // boundary strokes, not regions to crosshatch.
    if (settings.stitchType === 'auto_fill' && !fillOptions.solidFill && hexLuminance(color) < 30) {
      elements.push(new RunningStitchElement(polylines, color));
    } else {
      const element = createElementForStitchType(settings.stitchType, polylines, color, fillOptions);
      // Solid-fill plans need dense rows to produce a continuous filled look on
      // fabric. At the legacy 0.7mm default, adjacent fill rows leave a visible
      // gap and the sewn output looks like horizontal stripes instead of a
      // solid color region. Wrap the element to cap row spacing only for plans
      // the user picked to mean "solid fill". Sparse-by-design plans
      // (outline_light_fill, whitework) are NOT wrapped because their
      // sparseness is intentional.
      elements.push(isSolidFillPlan(settings.stitchType) ? new SolidFillRowCapElement(element) : element);
    }
  }

  return elements;
}

const SOLID_FILL_ROW_SPACING_MAX = 0.4;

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
