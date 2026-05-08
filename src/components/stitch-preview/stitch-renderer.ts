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

  function strokeBlock(
    block: typeof plan.blocks[0],
    width: number,
    style?: string,
  ) {
    const sts = block.stitches;
    octx.strokeStyle = style ?? block.color;
    octx.lineWidth = width;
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
  }

  // Pass 1: Dark undercoat — extra-wide dark strokes fill the gap between
  // fill regions and outline edges.
  for (const block of darkBlocks) {
    strokeBlock(block, threadW * 6);
  }

  // Pass 2: Fill blocks (lightest-first order preserved from plan)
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

  // Pass 3: Dark outlines at wide width on top of fills to cover fill anti-alias fringe
  for (const block of darkBlocks) {
    strokeBlock(block, threadW * 3);
  }

  // Low-contrast blocks rendered separately
  for (const block of lowContrastBlocks) {
    const shade = shadeHex(block.color, -70);
    strokeBlock(block, threadW * 1.4, shade);
    strokeBlock(block, threadW * 0.8);
  }

  // Post-process: two-phase anti-alias fringe elimination.
  const pw = offscreen.width;
  const ph = offscreen.height;
  const imgData = octx.getImageData(0, 0, pw, ph);
  const px = imgData.data;

  // Phase 1: snap non-palette pixels to nearest known color
  const knownColors: [number, number, number][] = [[fr, fg, fb]];
  const seen = new Set<string>();
  seen.add(`${fr},${fg},${fb}`);
  for (const block of plan.blocks) {
    const { r, g, b } = hexToRgb(block.color);
    const key = `${r},${g},${b}`;
    if (!seen.has(key)) { seen.add(key); knownColors.push([r, g, b]); }
    const dk = hexToRgb(shadeHex(block.color, -60));
    const dkKey = `${dk.r},${dk.g},${dk.b}`;
    if (!seen.has(dkKey)) { seen.add(dkKey); knownColors.push([dk.r, dk.g, dk.b]); }
    const lt = hexToRgb(shadeHex(block.color, 60));
    const ltKey = `${lt.r},${lt.g},${lt.b}`;
    if (!seen.has(ltKey)) { seen.add(ltKey); knownColors.push([lt.r, lt.g, lt.b]); }
  }

  for (let i = 0; i < px.length; i += 4) {
    const pr = px[i], pg = px[i + 1], pb = px[i + 2];
    let minDist = Infinity;
    for (const [cr, cg, cb] of knownColors) {
      const d = (pr - cr) ** 2 + (pg - cg) ** 2 + (pb - cb) ** 2;
      if (d < minDist) minDist = d;
    }
    if (minDist < 25) continue;

    let bestR = pr, bestG = pg, bestB = pb;
    let bestD = Infinity;
    for (const [cr, cg, cb] of knownColors) {
      const d = (pr - cr) ** 2 + (pg - cg) ** 2 + (pb - cb) ** 2;
      if (d < bestD) { bestD = d; bestR = cr; bestG = cg; bestB = cb; }
    }
    px[i] = bestR;
    px[i + 1] = bestG;
    px[i + 2] = bestB;
  }

  // Phase 2: boundary-aware grey absorption — any grey-ish pixel adjacent to
  // black gets snapped to black. This catches fringe that Phase 1 misses when
  // the fringe color matches a known shade variant (e.g. dark shoe shade).
  // Run 2 iterations to erode a 2px fringe band.
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 1; y < ph - 1; y++) {
      for (let x = 1; x < pw - 1; x++) {
        const i = (y * pw + x) * 4;
        const pr = px[i], pg = px[i + 1], pb = px[i + 2];
        if (pr < 20 && pg < 20 && pb < 20) continue;
        const maxC = Math.max(pr, pg, pb);
        const minC = Math.min(pr, pg, pb);
        if (maxC - minC > 40) continue;
        if ((pr + pg + pb) / 3 > 200) continue;

        const offsets = [
          -pw * 4, pw * 4, -4, 4,
          -(pw + 1) * 4, -(pw - 1) * 4, (pw - 1) * 4, (pw + 1) * 4,
        ];
        let nearBlack = false;
        for (const off of offsets) {
          const ni = i + off;
          if (px[ni] < 20 && px[ni + 1] < 20 && px[ni + 2] < 20) {
            nearBlack = true;
            break;
          }
        }
        if (nearBlack) {
          px[i] = 0;
          px[i + 1] = 0;
          px[i + 2] = 0;
        }
      }
    }
  }
  octx.putImageData(imgData, 0, 0);

  // Composite stitches onto fabric
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(offscreen, 0, 0);
  ctx.restore();

  return { hasLowContrast };
}
