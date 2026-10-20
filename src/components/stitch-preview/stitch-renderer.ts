import type { StitchPlan } from '../../lib/processing/stitch-pipeline/types';
import { STITCH } from '../../lib/processing/stitch-pipeline/types';
import type { StitchLayout } from '../../lib/stitch-renderer';
import { getRenderOrderedBlockIndices } from '../../lib/stitch-renderer';

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const num = parseInt(hex.slice(1), 16);
  return {
    r: (num >> 16) & 0xff,
    g: (num >> 8) & 0xff,
    b: num & 0xff,
  };
}

export function rgbLuminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function rgbSaturation(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx > 0 ? (mx - mn) / mx : 0;
}

export function contrastRatio(lum1: number, lum2: number): number {
  return Math.abs(lum1 - lum2);
}

function shadeHex(hex: string, pct: number): string {
  const num = parseInt(hex.slice(1), 16);
  const amt = Math.round(2.55 * pct);
  const R = Math.max(0, Math.min(255, (num >> 16) + amt));
  const G = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amt));
  const B = Math.max(0, Math.min(255, (num & 0xff) + amt));
  return '#' + ((1 << 24) + (R << 16) + (G << 8) + B).toString(16).slice(1);
}

function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function renderFabricStitches(
  ctx: CanvasRenderingContext2D,
  plan: StitchPlan,
  layout: StitchLayout,
  fabricColor: string,
): { hasLowContrast: boolean } {
  const threadW = Math.max(1.2, Math.min(4.5, 0.8 * layout.scale));
  const { r: fr, g: fg, b: fb } = hexToRgb(fabricColor);
  const fabricLum = rgbLuminance(fr, fg, fb);
  const fabricSat = rgbSaturation(fr, fg, fb);
  const isWhiteFabric = fabricLum > 0.97 && fabricSat < 0.08;

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  let hasLowContrast = false;

  // Render order: largest stitch counts first (background), smallest last
  // (foreground). Prevents the dominant black-outline pass from painting over
  // small light highlights (eye whites, glove highlights, etc.).
  const renderOrder = getRenderOrderedBlockIndices(plan);
  for (const bi of renderOrder) {
    const block = plan.blocks[bi];
    const sts = block.stitches;
    if (sts.length === 0) continue;

    const { r, g, b } = hexToRgb(block.color);
    const threadLum = rgbLuminance(r, g, b);
    const threadSat = rgbSaturation(r, g, b);
    const blockLowContrast = contrastRatio(threadLum, fabricLum) < 0.2;
    const isNearWhiteThread = threadLum > 0.92 && threadSat < 0.08;
    const softenWhitePreview = blockLowContrast && isNearWhiteThread && !isWhiteFabric;
    if (blockLowContrast) {
      hasLowContrast = true;
    }

    drawBlock(ctx, block, layout, threadW, {
      lowContrast: blockLowContrast && threadSat < 0.08,
      softenWhitePreview,
    });
  }

  return { hasLowContrast };
}

function drawBlock(
  ctx: CanvasRenderingContext2D,
  block: StitchPlan['blocks'][number],
  layout: StitchLayout,
  lineWidth: number,
  options: { lowContrast?: boolean; softenWhitePreview?: boolean } = {},
): void {
  const { lowContrast = false, softenWhitePreview = false } = options;
  const sts = block.stitches;
  const runBreaks = sts.reduce((count, s) => count + (s.cmd === STITCH ? 0 : 1), 0);
  const isFillBlock = runBreaks > 20;
  const rowGap = estimateRowGap(sts, layout);
  const threadW = isFillBlock && rowGap
    ? Math.max(0.95, Math.min(3.6, rowGap * 1.12))
    : lineWidth;

  const shadowShade = softenWhitePreview ? -22 : lowContrast ? -70 : -20;
  const shadowAlpha = softenWhitePreview ? 0.22 : lowContrast ? 0.6 : 0.24;
  const grooveShade = softenWhitePreview ? -14 : lowContrast ? -55 : -12;
  const grooveAlpha = softenWhitePreview ? 0.2 : lowContrast ? 0.55 : 0.18;

  const shadow = rgba(shadeHex(block.color, shadowShade), shadowAlpha);
  const lowlight = rgba(shadeHex(block.color, grooveShade), grooveAlpha);
  const light = softenWhitePreview
    ? 'rgba(255, 255, 255, 0.82)'
    : lowContrast
    ? 'rgba(235, 225, 200, 0.5)'
    : rgba(shadeHex(block.color, 18), 0.12);
  const highlightW = Math.max(0.45, threadW * (softenWhitePreview ? 0.42 : lowContrast ? 0.35 : 0.28));
  const grooveW = Math.max(0.35, threadW * (softenWhitePreview ? 0.18 : lowContrast ? 0.28 : 0.2));

  strokeSegments(ctx, block, layout, shadow, threadW * 1.25, {
    yOffset: threadW * 0.18,
  });
  strokeSegments(ctx, block, layout, block.color, threadW);
  strokeSegments(ctx, block, layout, lowlight, grooveW, {
    normalOffset: threadW * 0.34,
  });
  strokeSegments(ctx, block, layout, light, highlightW, {
    normalOffset: -threadW * 0.24,
  });

  if (isFillBlock) {
    const needlePointFill = softenWhitePreview
      ? rgba(shadeHex(block.color, -25), 0.14)
      : rgba(shadeHex(block.color, -55), 0.28);
    drawNeedlePoints(ctx, block, layout, needlePointFill, threadW);
  }
}

function strokeSegments(
  ctx: CanvasRenderingContext2D,
  block: StitchPlan['blocks'][number],
  layout: StitchLayout,
  strokeStyle: string,
  lineWidth: number,
  options: { normalOffset?: number; yOffset?: number } = {},
): void {
  const sts = block.stitches;
  const { normalOffset = 0, yOffset = 0 } = options;
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  let lastX = layout.tx(sts[0].x);
  let lastY = layout.ty(sts[0].y);

  for (let i = 1; i < sts.length; i++) {
    const s = sts[i];
    if (s.cmd === STITCH) {
      const sx = layout.tx(s.x);
      const sy = layout.ty(s.y);
      const dx = sx - lastX;
      const dy = sy - lastY;
      const len = Math.sqrt(dx * dx + dy * dy);
      const nx = len > 0 ? -dy / len : 0;
      const ny = len > 0 ? dx / len : 0;
      const ox = nx * normalOffset;
      const oy = ny * normalOffset + yOffset;
      ctx.moveTo(lastX + ox, lastY + oy);
      ctx.lineTo(sx + ox, sy + oy);
      lastX = sx;
      lastY = sy;
    } else {
      lastX = layout.tx(s.x);
      lastY = layout.ty(s.y);
    }
  }
  ctx.stroke();
}

function estimateRowGap(
  stitches: StitchPlan['blocks'][number]['stitches'],
  layout: StitchLayout,
): number | null {
  const rowYs: number[] = [];
  let inRun = false;

  for (const stitch of stitches) {
    if (stitch.cmd === STITCH) {
      if (!inRun) {
        rowYs.push(layout.ty(stitch.y));
        inRun = true;
      }
    } else {
      inRun = false;
    }
  }

  if (rowYs.length < 3) return null;
  rowYs.sort((a, b) => a - b);
  const uniqueYs: number[] = [];
  for (const y of rowYs) {
    if (uniqueYs.length === 0 || Math.abs(y - uniqueYs[uniqueYs.length - 1]) > 0.35) {
      uniqueYs.push(y);
    }
  }

  const gaps: number[] = [];
  for (let i = 1; i < uniqueYs.length; i++) {
    const gap = uniqueYs[i] - uniqueYs[i - 1];
    if (gap > 0.35) gaps.push(gap);
  }
  if (gaps.length === 0) return null;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

function drawNeedlePoints(
  ctx: CanvasRenderingContext2D,
  block: StitchPlan['blocks'][number],
  layout: StitchLayout,
  fillStyle: string,
  threadW: number,
): void {
  const radius = Math.max(0.35, Math.min(0.9, threadW * 0.32));
  ctx.fillStyle = fillStyle;
  let pointIndex = 0;

  for (const stitch of block.stitches) {
    if (stitch.cmd !== STITCH) continue;
    pointIndex++;
    if (pointIndex % 3 !== 0) continue;
    ctx.beginPath();
    ctx.ellipse(layout.tx(stitch.x), layout.ty(stitch.y), radius, radius * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
