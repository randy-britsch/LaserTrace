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
  dpr: number,
  canvasWidth: number,
  canvasHeight: number,
): { hasLowContrast: boolean } {
  const threadW = Math.max(2, Math.min(4, 0.5 * layout.scale));
  const { r: fr, g: fg, b: fb } = hexToRgb(fabricColor);
  const fabricLum = rgbLuminance(fr, fg, fb);

  const offscreen = document.createElement('canvas');
  offscreen.width = canvasWidth * dpr;
  offscreen.height = canvasHeight * dpr;
  const octx = offscreen.getContext('2d')!;
  // Pre-fill with fabric color so antialiasing blends against fabric, not transparent black
  octx.fillStyle = fabricColor;
  octx.fillRect(0, 0, offscreen.width, offscreen.height);
  octx.scale(dpr, dpr);
  octx.lineWidth = threadW;
  octx.lineJoin = 'round';
  octx.lineCap = 'round';

  let hasLowContrast = false;

  for (const block of plan.blocks) {
    const sts = block.stitches;
    if (sts.length === 0) continue;

    const { r, g, b } = hexToRgb(block.color);
    const threadLum = rgbLuminance(r, g, b);
    const contrast = contrastRatio(threadLum, fabricLum);
    const lowContrast = contrast < 0.2;

    if (lowContrast) {
      hasLowContrast = true;
      const shade = shadeHex(block.color, -70);

      octx.strokeStyle = shade;
      octx.lineWidth = threadW * 1.4;
      octx.beginPath();
      let bx = layout.tx(sts[0].x);
      let by = layout.ty(sts[0].y);
      for (let i = 1; i < sts.length; i++) {
        const s = sts[i];
        if (s.cmd === STITCH) {
          const sx = layout.tx(s.x);
          const sy = layout.ty(s.y);
          octx.moveTo(bx, by);
          octx.lineTo(sx, sy);
          bx = sx;
          by = sy;
        } else {
          bx = layout.tx(s.x);
          by = layout.ty(s.y);
        }
      }
      octx.stroke();

      octx.strokeStyle = block.color;
      octx.lineWidth = threadW * 0.8;
      octx.beginPath();
      bx = layout.tx(sts[0].x);
      by = layout.ty(sts[0].y);
      for (let i = 1; i < sts.length; i++) {
        const s = sts[i];
        if (s.cmd === STITCH) {
          const sx = layout.tx(s.x);
          const sy = layout.ty(s.y);
          octx.moveTo(bx, by);
          octx.lineTo(sx, sy);
          bx = sx;
          by = sy;
        } else {
          bx = layout.tx(s.x);
          by = layout.ty(s.y);
        }
      }
      octx.stroke();
      octx.lineWidth = threadW;
      continue;
    }

    const dark = shadeHex(block.color, -60);
    const light = shadeHex(block.color, 60);
    const isDark = threadLum < 0.2;

    octx.shadowColor = 'transparent';
    octx.shadowBlur = 0;
    octx.shadowOffsetX = 0;
    octx.shadowOffsetY = 0;

    if (isDark) {
      octx.strokeStyle = block.color;
      octx.lineWidth = threadW * 1.5;
      octx.beginPath();
      let bx = layout.tx(sts[0].x);
      let by = layout.ty(sts[0].y);
      for (let i = 1; i < sts.length; i++) {
        const s = sts[i];
        if (s.cmd === STITCH) {
          const sx = layout.tx(s.x);
          const sy = layout.ty(s.y);
          octx.moveTo(bx, by);
          octx.lineTo(sx, sy);
          bx = sx;
          by = sy;
        } else {
          bx = layout.tx(s.x);
          by = layout.ty(s.y);
        }
      }
      octx.stroke();
      octx.lineWidth = threadW;
    } else {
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
            const grad = octx.createRadialGradient(
              lastX, lastY, 0,
              lastX, lastY, gLen * 1.4,
            );
            grad.addColorStop(0, dark);
            grad.addColorStop(0.05, block.color);
            grad.addColorStop(0.5, light);
            grad.addColorStop(0.9, block.color);
            grad.addColorStop(1.0, dark);

            octx.strokeStyle = grad;
            octx.beginPath();
            octx.moveTo(lastX, lastY);
            octx.lineTo(sx, sy);
            octx.stroke();
          }
          lastX = sx;
          lastY = sy;
        } else {
          lastX = layout.tx(s.x);
          lastY = layout.ty(s.y);
        }
      }
    }
  }

  // Composite stitches onto fabric
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(offscreen, 0, 0);
  ctx.restore();

  return { hasLowContrast };
}
