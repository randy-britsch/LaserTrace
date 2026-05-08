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

  // Supersample at 2x beyond DPR so anti-alias fringe becomes sub-pixel
  const ssf = 2;
  const offscreen = document.createElement('canvas');
  offscreen.width = canvasWidth * dpr * ssf;
  offscreen.height = canvasHeight * dpr * ssf;
  const octx = offscreen.getContext('2d')!;
  octx.fillStyle = fabricColor;
  octx.fillRect(0, 0, offscreen.width, offscreen.height);
  octx.scale(dpr * ssf, dpr * ssf);
  octx.lineWidth = threadW;
  octx.lineJoin = 'round';
  octx.lineCap = 'round';

  let hasLowContrast = false;

  // Classify blocks into dark (outline) and non-dark (fill) for two-pass rendering.
  // Pass 1: draw dark outlines extra-wide as an "undercoat" to fill gaps.
  // Pass 2: draw fills normally (they paint over the undercoat interior).
  // Pass 3: draw dark outlines at normal width on top.
  const darkBlocks: typeof plan.blocks = [];
  const fillBlocks: typeof plan.blocks = [];
  const lowContrastBlocks: typeof plan.blocks = [];

  for (const block of plan.blocks) {
    if (block.stitches.length === 0) continue;
    const { r, g, b } = hexToRgb(block.color);
    const threadLum = rgbLuminance(r, g, b);
    const contrast = contrastRatio(threadLum, fabricLum);
    if (contrast < 0.2) {
      lowContrastBlocks.push(block);
      hasLowContrast = true;
    } else if (threadLum < 0.2) {
      darkBlocks.push(block);
    } else {
      fillBlocks.push(block);
    }
  }

  function strokeBlockOn(
    target: CanvasRenderingContext2D,
    block: typeof plan.blocks[0],
    width: number,
    style?: string,
  ) {
    const sts = block.stitches;
    target.strokeStyle = style ?? block.color;
    target.lineWidth = width;
    target.beginPath();
    let bx = layout.tx(sts[0].x);
    let by = layout.ty(sts[0].y);
    for (let i = 1; i < sts.length; i++) {
      const s = sts[i];
      if (s.cmd === STITCH) {
        const sx = layout.tx(s.x);
        const sy = layout.ty(s.y);
        target.moveTo(bx, by);
        target.lineTo(sx, sy);
        bx = sx;
        by = sy;
      } else {
        bx = layout.tx(s.x);
        by = layout.ty(s.y);
      }
    }
    target.stroke();
  }

  // Pass 1: Dark undercoat on main offscreen
  for (const block of darkBlocks) {
    strokeBlockOn(octx, block, threadW * 6);
  }

  // Pass 2: Fill blocks on main offscreen
  for (const block of fillBlocks) {
    const dark = shadeHex(block.color, -60);
    const light = shadeHex(block.color, 60);
    const sts = block.stitches;

    octx.shadowColor = 'transparent';
    octx.shadowBlur = 0;
    octx.shadowOffsetX = 0;
    octx.shadowOffsetY = 0;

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
          octx.lineWidth = threadW;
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

  // Pass 3: Render dark outlines on a separate transparent canvas, then
  // threshold alpha to eliminate anti-aliased semi-transparent edge pixels.
  // Root cause: canvas strokes always anti-alias, creating grey blending
  // between outline edges and fill colors. Thresholding gives hard edges
  // so outlines either fully cover fills (opaque) or don't (transparent).
  const outlineCanvas = document.createElement('canvas');
  outlineCanvas.width = offscreen.width;
  outlineCanvas.height = offscreen.height;
  const olCtx = outlineCanvas.getContext('2d')!;
  olCtx.scale(dpr * ssf, dpr * ssf);
  olCtx.lineJoin = 'round';
  olCtx.lineCap = 'round';

  for (const block of darkBlocks) {
    strokeBlockOn(olCtx, block, threadW * 3);
  }

  // Threshold: snap semi-transparent anti-aliased pixels to fully opaque or
  // fully transparent. At 2x supersample, the resulting hard edges become
  // smooth after downscaling — no jaggedness at display resolution.
  const olData = olCtx.getImageData(0, 0, outlineCanvas.width, outlineCanvas.height);
  const px = olData.data;
  for (let i = 3; i < px.length; i += 4) {
    px[i] = px[i] > 127 ? 255 : 0;
  }
  olCtx.putImageData(olData, 0, 0);

  // Composite hard-edged outlines onto the fill canvas
  octx.save();
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.drawImage(outlineCanvas, 0, 0);
  octx.restore();

  // Low-contrast blocks rendered separately
  for (const block of lowContrastBlocks) {
    const shade = shadeHex(block.color, -70);
    strokeBlockOn(octx, block, threadW * 1.4, shade);
    strokeBlockOn(octx, block, threadW * 0.8);
  }

  // Downscale supersampled canvas onto display canvas using nearest-neighbor
  // to avoid bilinear interpolation creating new grey fringe at color boundaries.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(offscreen, 0, 0, offscreen.width, offscreen.height,
    0, 0, canvasWidth * dpr, canvasHeight * dpr);
  ctx.restore();

  return { hasLowContrast };
}
