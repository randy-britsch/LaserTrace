import { type Point } from '../svg-path';
import type { StitchElement, SvgPathData } from './types';
import type { EmbroiderySettings } from '../../types';
import { RunningStitchElement } from './elements/running-stitch';
import { FillStitchElement } from './elements/fill-stitch';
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
        // Double-stitch: original + parallel offset for bolder text/stroke coverage
        elements.push(new BeanStitchElement(polylines, color));
        elements.push(new BeanStitchElement(offsetPolylines(polylines, 0.35), color));
      } else {
        elements.push(new StrokeLineworkElement(polylines, color));
      }
      continue;
    }

    // Dark/black outlines use running stitches instead of fill — they're thin
    // boundary strokes, not regions to crosshatch.
    if (settings.stitchType === 'auto_fill' && hexLuminance(color) < 30) {
      elements.push(new RunningStitchElement(polylines, color));
    } else {
      const element = createElementForStitchType(settings.stitchType, polylines, color);
      elements.push(element);
    }
  }

  return elements;
}

function offsetPolylines(polylines: Point[][], offset: number): Point[][] {
  return polylines.map(pl => {
    if (pl.length < 2) return pl;
    return pl.map((pt, i) => {
      const prev = pl[Math.max(0, i - 1)];
      const next = pl[Math.min(pl.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 0.001) return pt;
      const nx = -dy / len;
      const ny = dx / len;
      return { x: pt.x + nx * offset, y: pt.y + ny * offset };
    });
  });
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
): StitchElement {
  switch (stitchType) {
    case 'running_stitch':
      return new RunningStitchElement(polylines, color);
    case 'auto_fill':
      return new FillStitchElement(polylines, color);
    case 'satin_column':
      return new SatinColumnElement(polylines, color);
    case 'bean_stitch':
      return new BeanStitchElement(polylines, color);
    case 'auto_fill_outline':
      return new FillWithSatinOutlineElement(polylines, color);
    case 'outline_light_fill':
      return new FillWithRunningOutlineElement(polylines, color);
    case 'whitework':
      return new WhiteworkElement(polylines, color);
    default:
      return new RunningStitchElement(polylines, color);
  }
}
