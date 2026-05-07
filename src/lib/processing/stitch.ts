/**
 * Stitch Digitizer
 *
 * Converts SVG path data into stitch coordinates — the core engine
 * that replaces the Ink/Stitch handoff approach with direct digitization.
 *
 * Supports:
 * - Running stitch: walk along paths at configurable stitch length
 * - Fill stitch: scanline fill of closed polygons with configurable row spacing & angle
 *
 * Output is a StitchPlan containing StitchBlocks, each with an array of
 * [x, y] stitch coordinates in mm and a thread color.
 */

import type { EmbroiderySettings } from '../types';
import { flattenPath, distance, pointsEqual, type Point } from './svg-path';
import { digitizeSatinColumn, digitizeBeanStitch, digitizeZigzag } from './stitch-types';
import { contourFill, circularFill, meanderFill } from './advanced-fills';

// ─── Stitch Constants ───────────────────────────────────────────────────────

export const STITCH = 0;
export const JUMP = 1;
export const TRIM = 2;
export const COLOR_CHANGE = 3;
export const STOP = 4;
export const END = 5;

export interface Stitch {
  x: number;   // mm, absolute
  y: number;   // mm, absolute
  cmd: number; // STITCH, JUMP, TRIM, etc.
}

export interface StitchBlock {
  stitches: Stitch[];
  color: string; // hex color
}

export interface StitchPlan {
  blocks: StitchBlock[];
  width: number;   // mm
  height: number;  // mm
  stitchCount: number;
  colorChanges: number;
}

// ─── SVG Geometry Parsing ───────────────────────────────────────────────────

interface SvgGeometry {
  viewBox: [number, number, number, number];
  physWidth: number;  // mm
  physHeight: number; // mm
}

function parseSvgGeometry(svg: string): SvgGeometry {
  const rootMatch = svg.match(/<svg\b([^>]*)>/i);
  const attrs = rootMatch?.[1] ?? '';

  const vbMatch = attrs.match(/viewBox\s*=\s*"([^"]*)"/i);
  const wMatch = attrs.match(/width\s*=\s*"([\d.]+)/i);
  const hMatch = attrs.match(/height\s*=\s*"([\d.]+)/i);

  let vbW = 100, vbH = 100, vbX = 0, vbY = 0;
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      [vbX, vbY, vbW, vbH] = parts;
    }
  }

  const physWidth = wMatch ? parseFloat(wMatch[1]) : vbW;
  const physHeight = hMatch ? parseFloat(hMatch[1]) : vbH;

  return {
    viewBox: [vbX, vbY, vbW, vbH],
    physWidth,
    physHeight,
  };
}

function extractPathsWithColors(svg: string): { d: string; color: string }[] {
  const pathRegex = /<path\b([^>]*)>/gi;
  const results: { d: string; color: string }[] = [];
  let match;

  while ((match = pathRegex.exec(svg)) !== null) {
    const attrs = match[1];
    const dMatch = attrs.match(/\bd\s*=\s*"([^"]*)"/i);
    if (!dMatch || !dMatch[1].trim()) continue;

    // Extract color from fill or stroke
    const fillMatch = attrs.match(/fill\s*=\s*"([^"]*)"/i);
    const strokeMatch = attrs.match(/stroke\s*=\s*"([^"]*)"/i);
    const fill = fillMatch?.[1];
    const stroke = strokeMatch?.[1];

    let color = '#111827';
    if (fill && fill !== 'none') color = fill;
    else if (stroke && stroke !== 'none') color = stroke;

    results.push({ d: dMatch[1], color });
  }

  return results;
}

// ─── Main Digitizer ─────────────────────────────────────────────────────────

/**
 * Digitize an SVG into a stitch plan.
 * This is the core function that replaces the Ink/Stitch handoff —
 * it converts SVG vector paths directly into embroidery stitch coordinates.
 */
export function digitize(svgContent: string, settings: EmbroiderySettings): StitchPlan {
  const geometry = parseSvgGeometry(svgContent);
  const paths = extractPathsWithColors(svgContent);
  const palette = normalizePalette(settings.threadColors);

  // Scale factor from viewBox units to mm
  const scaleX = geometry.physWidth / geometry.viewBox[2];
  const scaleY = geometry.physHeight / geometry.viewBox[3];
  const offsetX = geometry.viewBox[0];
  const offsetY = geometry.viewBox[1];

  // SVG pixel dimensions are treated as mm, but fitToHoop will scale the
  // design down to the hoop. Pre-adjust stitch parameters so rowSpacing,
  // stitch length, etc. produce correct physical density after hoop fitting.
  const designW = geometry.physWidth;
  const designH = geometry.physHeight;
  const hoopScale = Math.min(settings.hoopWidth / designW, settings.hoopHeight / designH, 1);
  const eff: EmbroiderySettings = hoopScale < 1 ? {
    ...settings,
    rowSpacing: settings.rowSpacing / hoopScale,
    fillStitchLength: settings.fillStitchLength / hoopScale,
    runningStitchLength: settings.runningStitchLength / hoopScale,
    pullCompensation: settings.pullCompensation / hoopScale,
  } : settings;

  const blocks: StitchBlock[] = [];
  let totalStitches = 0;

  for (let i = 0; i < paths.length; i++) {
    const { d, color: pathColor } = paths[i];
    const pathColorLower = pathColor.toLowerCase();
    const color = palette.find(c => c.toLowerCase() === pathColorLower) ?? pathColor;

    const polylines = flattenPath(d);
    if (polylines.length === 0) continue;

    const mmPolylines = polylines.map((pl) =>
      pl.map((pt) => ({
        x: (pt.x - offsetX) * scaleX,
        y: (pt.y - offsetY) * scaleY,
      })),
    );

    let stitches: Stitch[];

    if (eff.outlineOnly) {
      // Highlights only: outline dark/black paths only — skip colored fill
      // regions whose outlines create unwanted inner borders
      if (hexLuminance(color) > 60) continue;
      stitches = digitizeRunningStitch(mmPolylines, eff.runningStitchLength);
    } else {
      switch (eff.stitchType) {
        case 'auto_fill':
          stitches = digitizeFill(mmPolylines, eff);
          break;
        case 'auto_fill_outline':
          stitches = digitizeFillWithOutline(mmPolylines, eff);
          break;
        case 'satin_column':
          stitches = digitizeSatinColumn(mmPolylines, 3.0, eff.rowSpacing);
          break;
        case 'bean_stitch':
          stitches = digitizeBeanStitch(mmPolylines, eff.runningStitchLength, 1);
          break;
        case 'zigzag':
          stitches = digitizeZigzag(mmPolylines, 2.0, eff.runningStitchLength);
          break;
        case 'contour_fill':
          stitches = mmPolylines.length > 0 ? contourFill(mmPolylines[0], eff.rowSpacing, eff.fillStitchLength) : [];
          break;
        case 'circular_fill':
          stitches = mmPolylines.length > 0 ? circularFill(mmPolylines[0], eff.rowSpacing, eff.fillStitchLength) : [];
          break;
        case 'meander_fill':
          stitches = mmPolylines.length > 0 ? meanderFill(mmPolylines[0], eff.rowSpacing, eff.fillStitchLength) : [];
          break;
        case 'running_stitch':
        default:
          stitches = digitizeRunningStitch(mmPolylines, eff.runningStitchLength);
          break;
      }
    }

    if (stitches.length > 0) {
      blocks.push({ stitches, color });
      totalStitches += stitches.filter(s => s.cmd === STITCH).length;
    }
  }

  // Sort blocks: lightest colors first, darkest last. This mirrors real
  // embroidery stitch order (fills first, outlines last) and ensures dark
  // outlines render on top in the preview, covering boundary imperfections
  // caused by independent per-color Potrace tracing.
  if (blocks.length > 1) {
    blocks.sort((a, b) => hexLuminance(b.color) - hexLuminance(a.color));
  }

  const plan = fitToHoop(blocks, settings.hoopWidth, settings.hoopHeight);

  return {
    blocks: plan.blocks,
    width: plan.width,
    height: plan.height,
    stitchCount: totalStitches,
    colorChanges: Math.max(0, blocks.length - 1),
  };
}

// ─── Running Stitch Digitizer ───────────────────────────────────────────────

/**
 * Walk along polylines at even intervals, producing stitch points.
 * Inserts JUMP between disconnected subpaths.
 */
function digitizeRunningStitch(polylines: Point[][], stitchLength: number): Stitch[] {
  const stitches: Stitch[] = [];
  const len = Math.max(0.5, stitchLength);

  for (let pi = 0; pi < polylines.length; pi++) {
    const pl = polylines[pi];
    if (pl.length < 2) continue;

    // Jump to start of subpath (except first)
    if (stitches.length > 0) {
      stitches.push({ x: pl[0].x, y: pl[0].y, cmd: TRIM });
      stitches.push({ x: pl[0].x, y: pl[0].y, cmd: JUMP });
    }

    // First stitch
    stitches.push({ x: pl[0].x, y: pl[0].y, cmd: STITCH });

    let remaining = 0;

    for (let i = 1; i < pl.length; i++) {
      const prev = pl[i - 1];
      const curr = pl[i];
      const segLen = distance(prev, curr);
      if (segLen < 0.001) continue;

      const dx = (curr.x - prev.x) / segLen;
      const dy = (curr.y - prev.y) / segLen;

      let walked = remaining > 0 ? len - remaining : 0;

      // If remaining from last segment gets us past this segment, accumulate
      if (remaining > 0 && remaining + segLen < len) {
        remaining += segLen;
        continue;
      }

      // Walk along segment at stitch intervals
      while (walked <= segLen) {
        if (walked > 0) {
          const x = prev.x + dx * walked;
          const y = prev.y + dy * walked;
          stitches.push({ x, y, cmd: STITCH });
        }
        walked += len;
      }

      remaining = segLen - (walked - len);
    }

    // Always stitch the endpoint
    const last = pl[pl.length - 1];
    const prevStitch = stitches[stitches.length - 1];
    if (!prevStitch || distance(prevStitch, last) > 0.1) {
      stitches.push({ x: last.x, y: last.y, cmd: STITCH });
    }
  }

  return stitches;
}

// ─── Fill Stitch Digitizer ──────────────────────────────────────────────────

/**
 * Scanline fill of closed polygons.
 * Casts horizontal scan lines at row-spacing intervals, finds intersections
 * with polygon edges, and generates stitch rows with alternating direction.
 */
function runningStitchOutline(closed: Point[], stitchLen: number): Stitch[] {
  const out: Stitch[] = [];
  out.push({ x: closed[0].x, y: closed[0].y, cmd: STITCH });
  for (let i = 1; i < closed.length; i++) {
    const prev = closed[i - 1];
    const curr = closed[i];
    const segLen = distance(prev, curr);
    if (segLen < 0.001) continue;
    const dx = (curr.x - prev.x) / segLen;
    const dy = (curr.y - prev.y) / segLen;
    let walked = stitchLen;
    while (walked < segLen) {
      out.push({ x: prev.x + dx * walked, y: prev.y + dy * walked, cmd: STITCH });
      walked += stitchLen;
    }
    const lastS = out[out.length - 1];
    if (distance(lastS, curr) > 0.1) {
      out.push({ x: curr.x, y: curr.y, cmd: STITCH });
    }
  }
  return out;
}

function scanlineFill(closed: Point[], rowSpacing: number, stitchLen: number, pullComp: number): Stitch[] {
  const stitches: Stitch[] = [];

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const pt of closed) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  let rowDir = 1;
  const startY = Math.ceil(minY / rowSpacing) * rowSpacing;
  const minRowLen = rowSpacing;

  for (let y = startY; y < maxY; y += rowSpacing) {
    const intersections: number[] = [];
    for (let i = 0; i < closed.length - 1; i++) {
      const a = closed[i];
      const b = closed[i + 1];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const t = (y - a.y) / (b.y - a.y);
        intersections.push(a.x + t * (b.x - a.x));
      }
    }
    intersections.sort((a, b) => a - b);

    for (let i = 0; i + 1 < intersections.length; i += 2) {
      let xStart = intersections[i] - pullComp;
      let xEnd = intersections[i + 1] + pullComp;
      const rowLen = Math.abs(xEnd - xStart);
      if (rowLen < minRowLen) continue;

      if (rowDir < 0) [xStart, xEnd] = [xEnd, xStart];

      if (stitches.length > 0) {
        stitches.push({ x: xStart, y, cmd: JUMP });
      }

      const dir = xEnd > xStart ? 1 : -1;
      const steps = Math.max(1, Math.floor(rowLen / stitchLen));
      for (let s = 0; s <= steps; s++) {
        const x = s === steps ? xEnd : xStart + dir * s * stitchLen;
        stitches.push({ x, y, cmd: STITCH });
      }
    }
    rowDir *= -1;
  }
  return stitches;
}

function digitizeFill(polylines: Point[][], settings: EmbroiderySettings): Stitch[] {
  const stitches: Stitch[] = [];
  const rowSpacing = Math.max(0.1, settings.rowSpacing);
  const stitchLen = Math.max(0.5, settings.fillStitchLength);
  const pullComp = settings.pullCompensation;

  // Thresholds scaled to rowSpacing so they work in design coordinate space
  // regardless of hoop scaling. rowSpacing is already adjusted for hoopScale.
  const minArea = rowSpacing * rowSpacing * 2;
  const minRowLen = rowSpacing * 1.5;

  const allClosed: Point[][] = [];
  const scanlineShapes: Point[][] = [];

  for (const polygon of polylines) {
    if (polygon.length < 3) continue;
    const closed = [...polygon];
    if (!pointsEqual(closed[0], closed[closed.length - 1])) {
      closed.push(closed[0]);
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const pt of closed) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    allClosed.push(closed);
    if ((maxX - minX) * (maxY - minY) >= minArea) {
      scanlineShapes.push(closed);
    }
  }

  if (scanlineShapes.length === 0) return stitches;

  // Combined scanline fill across filtered subpaths (even-odd rule preserves holes).
  let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;
  for (const closed of scanlineShapes) {
    for (const pt of closed) {
      if (pt.x < gMinX) gMinX = pt.x;
      if (pt.x > gMaxX) gMaxX = pt.x;
      if (pt.y < gMinY) gMinY = pt.y;
      if (pt.y > gMaxY) gMaxY = pt.y;
    }
  }

  let rowDir = 1;
  const startY = Math.ceil(gMinY / rowSpacing) * rowSpacing;
  const filledShapes = new Set<number>();

  for (let y = startY; y < gMaxY; y += rowSpacing) {
    const intersections: number[] = [];

    for (const closed of scanlineShapes) {
      for (let i = 0; i < closed.length - 1; i++) {
        const a = closed[i];
        const b = closed[i + 1];
        if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
          const t = (y - a.y) / (b.y - a.y);
          intersections.push(a.x + t * (b.x - a.x));
        }
      }
    }

    intersections.sort((a, b) => a - b);

    for (let i = 0; i + 1 < intersections.length; i += 2) {
      let xStart = intersections[i] - pullComp;
      let xEnd = intersections[i + 1] + pullComp;
      const rowLen = Math.abs(xEnd - xStart);
      if (rowLen < minRowLen) continue;

      if (rowDir < 0) [xStart, xEnd] = [xEnd, xStart];

      if (stitches.length > 0) {
        stitches.push({ x: xStart, y, cmd: JUMP });
      }

      const dir = xEnd > xStart ? 1 : -1;
      const steps = Math.max(1, Math.floor(rowLen / stitchLen));
      for (let s = 0; s <= steps; s++) {
        const x = s === steps ? xEnd : xStart + dir * s * stitchLen;
        stitches.push({ x, y, cmd: STITCH });
      }

      const rowMidX = (intersections[i] + intersections[i + 1]) / 2;
      for (let si = 0; si < allClosed.length; si++) {
        if (filledShapes.has(si)) continue;
        const c = allClosed[si];
        let cMinX = Infinity, cMaxX = -Infinity, cMinY = Infinity, cMaxY = -Infinity;
        for (const pt of c) {
          if (pt.x < cMinX) cMinX = pt.x;
          if (pt.x > cMaxX) cMaxX = pt.x;
          if (pt.y < cMinY) cMinY = pt.y;
          if (pt.y > cMaxY) cMaxY = pt.y;
        }
        if (y >= cMinY && y <= cMaxY && rowMidX >= cMinX && rowMidX <= cMaxX) {
          filledShapes.add(si);
        }
      }
    }
    rowDir *= -1;
  }

  // Fallback: unfilled shapes that pass scaled thresholds get running stitch.
  const minFallbackArea = rowSpacing * rowSpacing * 1.5;
  const minFallbackPerimeter = rowSpacing * 4;
  for (let si = 0; si < allClosed.length; si++) {
    if (filledShapes.has(si)) continue;
    const closed = allClosed[si];

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const pt of closed) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    if ((maxX - minX) * (maxY - minY) < minFallbackArea) continue;

    let perimeter = 0;
    for (let i = 1; i < closed.length; i++) {
      perimeter += distance(closed[i - 1], closed[i]);
    }
    if (perimeter < minFallbackPerimeter) continue;

    if (stitches.length > 0) {
      stitches.push({ x: closed[0].x, y: closed[0].y, cmd: TRIM });
      stitches.push({ x: closed[0].x, y: closed[0].y, cmd: JUMP });
    }
    const outline = runningStitchOutline(closed, stitchLen);
    stitches.push(...outline);
  }

  return stitches;
}

// ─── Fill + Satin Outline Digitizer ────────────────────────────────────────

/**
 * Auto-fill interior areas, then overlay satin column outlines on each
 * shape boundary. The raised satin border creates visible texture contrast
 * against the flat fill — essential for tone-on-tone (e.g. white-on-white)
 * embroidery where color alone doesn't distinguish the design.
 */
function digitizeFillWithOutline(polylines: Point[][], settings: EmbroiderySettings): Stitch[] {
  const fillStitches = settings.outlineOnly ? [] : digitizeFill(polylines, settings);

  // Fixed satin parameters — standard embroidery border values, not derived
  // from fill rowSpacing (which would produce insanely dense outlines)
  const satinWidth = 2.0;    // mm — standard satin column border width
  const satinSpacing = 0.4;  // mm — standard satin density
  const minPerimeter = 8.0;  // mm — skip tiny shapes
  const minArea = 4.0;       // mm² — skip shapes smaller than ~2x2mm

  const candidates: { closed: Point[]; area: number }[] = [];

  for (const polygon of polylines) {
    if (polygon.length < 3) continue;

    const closed = [...polygon];
    if (!pointsEqual(closed[0], closed[closed.length - 1])) {
      closed.push(closed[0]);
    }

    let perimeter = 0;
    for (let i = 1; i < closed.length; i++) {
      perimeter += distance(closed[i - 1], closed[i]);
    }
    if (perimeter < minPerimeter) continue;

    let mnX = Infinity, mxX = -Infinity, mnY = Infinity, mxY = -Infinity;
    for (const pt of closed) {
      if (pt.x < mnX) mnX = pt.x;
      if (pt.x > mxX) mxX = pt.x;
      if (pt.y < mnY) mnY = pt.y;
      if (pt.y > mxY) mxY = pt.y;
    }
    const area = (mxX - mnX) * (mxY - mnY);
    if (area < minArea) continue;

    candidates.push({ closed, area });
  }

  candidates.sort((a, b) => b.area - a.area);
  const selected = candidates.slice(0, 50);

  const outlineStitches: Stitch[] = [];

  for (const { closed } of selected) {
    if (outlineStitches.length > 0 || fillStitches.length > 0) {
      outlineStitches.push({ x: closed[0].x, y: closed[0].y, cmd: TRIM });
      outlineStitches.push({ x: closed[0].x, y: closed[0].y, cmd: JUMP });
    }

    if (settings.outlineOnly) {
      const running = runningStitchOutline(closed, settings.runningStitchLength);
      outlineStitches.push(...running);
    } else {
      const satin = digitizeSatinColumn([closed], satinWidth, satinSpacing, false);
      outlineStitches.push(...satin);
    }
  }

  return [...fillStitches, ...outlineStitches];
}

// ─── Hoop Fitting ───────────────────────────────────────────────────────────

function fitToHoop(
  blocks: StitchBlock[],
  hoopWidth: number,
  hoopHeight: number,
): { blocks: StitchBlock[]; width: number; height: number } {
  if (blocks.length === 0) return { blocks, width: 0, height: 0 };

  // Find bounding box of all stitches
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const block of blocks) {
    for (const s of block.stitches) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }
  }

  const designW = maxX - minX || 1;
  const designH = maxY - minY || 1;
  const safeHoopW = clamp(hoopWidth, 10, 400);
  const safeHoopH = clamp(hoopHeight, 10, 400);

  // Scale to fit hoop while preserving aspect ratio
  const scale = Math.min(safeHoopW / designW, safeHoopH / designH, 1);
  const finalW = designW * scale;
  const finalH = designH * scale;

  // Center in hoop
  const offsetX = (safeHoopW - finalW) / 2 - minX * scale;
  const offsetY = (safeHoopH - finalH) / 2 - minY * scale;

  const fitted = blocks.map((block) => ({
    ...block,
    stitches: block.stitches.map((s) => ({
      x: s.x * scale + offsetX,
      y: s.y * scale + offsetY,
      cmd: s.cmd,
    })),
  }));

  return { blocks: fitted, width: finalW, height: finalH };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

const HEX_RE = /^#[0-9a-f]{6}$/i;

function normalizePalette(colors: string[]): string[] {
  const valid = colors.filter((c) => HEX_RE.test(c.trim()));
  return valid.length > 0 ? valid : ['#111827'];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hexLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) || 0;
  const g = parseInt(hex.slice(3, 5), 16) || 0;
  const b = parseInt(hex.slice(5, 7), 16) || 0;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Convert a StitchPlan into a simple SVG for preview rendering. */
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

  // Scale pixel dimensions up so the SVG rasterizes at good resolution
  // (viewBox is in mm — without this, a 50mm design would rasterize at 50px)
  const targetLong = 1200;
  const pixelScale = targetLong / Math.max(vw, vh);
  const pxW = Math.round(vw * pixelScale);
  const pxH = Math.round(vh * pixelScale);

  // Adaptive stroke width matching StitchPreview's canvas formula:
  // avgStitchGap = sqrt(area) / sqrt(stitchCount), then * 1.8
  const designW = (maxX - minX) || 1;
  const designH = (maxY - minY) || 1;
  const avgStitchGap = plan.stitchCount > 1
    ? Math.sqrt(designW * designH) / Math.sqrt(plan.stitchCount)
    : 1;
  const sw = Math.max(0.3, Math.min(1.5, avgStitchGap * 1.8));

  const paths = plan.blocks.map((block) => {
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

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${pxW}" height="${pxH}">${paths.join('\n')}</svg>`;
}
