import type { StitchPlan } from '../../lib/processing/stitch-pipeline/types';
import { STITCH } from '../../lib/processing/stitch-pipeline/types';
import type { StitchLayout } from '../../lib/stitch-renderer';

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

export function renderFabricStitches(
  ctx: CanvasRenderingContext2D,
  plan: StitchPlan,
  layout: StitchLayout,
  fabricColor: string,
  _dpr: number,
  _canvasWidth: number,
  _canvasHeight: number,
): { hasLowContrast: boolean } {
  const threadW = Math.max(5, Math.min(14, 1.8 * layout.scale));
  const { r: fr, g: fg, b: fb } = hexToRgb(fabricColor);
  const fabricLum = rgbLuminance(fr, fg, fb);

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  let hasLowContrast = false;

  for (let bi = 0; bi < plan.blocks.length; bi++) {
    const block = plan.blocks[bi];
    const sts = block.stitches;
    if (sts.length === 0) continue;

    const { r, g, b } = hexToRgb(block.color);
    const threadLum = rgbLuminance(r, g, b);
    if (contrastRatio(threadLum, fabricLum) < 0.2) {
      hasLowContrast = true;
    }

    drawBlock(ctx, block, layout, threadW);
  }

  return { hasLowContrast };
}

function drawBlock(
  ctx: CanvasRenderingContext2D,
  block: StitchPlan['blocks'][number],
  layout: StitchLayout,
  lineWidth: number,
): void {
  const sts = block.stitches;
  const dark = shadeHex(block.color, -55);
  const light = shadeHex(block.color, 30);
  const halfW = lineWidth * 0.5;

  ctx.lineWidth = lineWidth;

  let lastX = layout.tx(sts[0].x);
  let lastY = layout.ty(sts[0].y);

  for (let i = 1; i < sts.length; i++) {
    const s = sts[i];
    if (s.cmd === STITCH) {
      const sx = layout.tx(s.x);
      const sy = layout.ty(s.y);
      const dx = sx - lastX;
      const dy = sy - lastY;
      const gLen = Math.sqrt(dx * dx + dy * dy);

      if (gLen > 0.5) {
        const nx = -dy / gLen;
        const ny = dx / gLen;
        const mx = (lastX + sx) * 0.5;
        const my = (lastY + sy) * 0.5;

        ctx.strokeStyle = dark;
        ctx.lineWidth = lineWidth + 1.5;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(sx, sy);
        ctx.stroke();

        const grad = ctx.createLinearGradient(
          mx - nx * halfW, my - ny * halfW,
          mx + nx * halfW, my + ny * halfW,
        );
        grad.addColorStop(0, dark);
        grad.addColorStop(0.2, block.color);
        grad.addColorStop(0.45, light);
        grad.addColorStop(0.8, block.color);
        grad.addColorStop(1.0, dark);

        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = grad;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
      lastX = sx;
      lastY = sy;
    } else {
      lastX = layout.tx(s.x);
      lastY = layout.ty(s.y);
    }
  }
}
