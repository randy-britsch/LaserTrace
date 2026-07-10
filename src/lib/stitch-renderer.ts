import type { StitchPlan } from '@/lib/processing/stitch';
import { STITCH, JUMP } from '@/lib/processing/stitch';

/**
 * Return block indices in render (Z) order.
 *
 * Honors the order produced by `assemblePlan`, which already sorts blocks
 * into layer ranks (regular fills → light topstitches → dark details) so
 * dark accents like cartoon pupils paint on top of surrounding light fills.
 *
 * Earlier versions of this function re-sorted by stitch count to push
 * small white "highlights" on top of large black outlines, but that
 * heuristic gets it backwards for cartoons whose dark features (pupils,
 * mouth flecks) sit ON TOP of a smaller white sclera. The plan assembler
 * is now the single source of truth for layer ordering.
 *
 * Stitching order (machine sequence) is unchanged — paint order matches
 * machine order.
 */
export function getRenderOrderedBlockIndices(plan: StitchPlan): number[] {
  return plan.blocks.map((_, i) => i);
}

/** Layout info returned after fitting a stitch plan to a canvas. */
export interface StitchLayout {
  /** Transform design X coordinate to canvas pixel X. */
  tx: (x: number) => number;
  /** Transform design Y coordinate to canvas pixel Y. */
  ty: (y: number) => number;
  /** Adaptive line width in canvas pixels. */
  lineWidth: number;
  /** Scale factor (design mm → canvas pixels). */
  scale: number;
}

/**
 * Compute bounds of a stitch plan and fit it to a canvas area.
 * Returns transform functions and adaptive line width.
 */
export function fitPlanToCanvas(
  plan: StitchPlan,
  canvasWidth: number,
  canvasHeight: number,
  padding = 16,
): StitchLayout {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const block of plan.blocks) {
    for (const s of block.stitches) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }
  }

  const designW = (maxX - minX) || 1;
  const designH = (maxY - minY) || 1;
  const availW = canvasWidth - padding * 2;
  const availH = canvasHeight - padding * 2;
  const scale = Math.min(availW / designW, availH / designH);
  const offsetX = padding + (availW - designW * scale) / 2 - minX * scale;
  const offsetY = padding + (availH - designH * scale) / 2 - minY * scale;

  const avgStitchGap = plan.stitchCount > 1
    ? Math.sqrt(designW * designH) / Math.sqrt(plan.stitchCount)
    : 1;
  const lineWidth = Math.max(2, Math.min(6, scale * avgStitchGap * 3.0));

  return {
    tx: (x: number) => x * scale + offsetX,
    ty: (y: number) => y * scale + offsetY,
    lineWidth,
    scale,
  };
}

export interface RenderStitchesOptions {
  /** Show jump stitches as dashed lines. */
  showJumps?: boolean;
  /** Draw tiny dots at each stitch point. */
  showDots?: boolean;
  /** Only render every Nth fill row (stitch run between JUMPs).
   *  1 = render all rows. Values > 1 create visible gaps for dense designs. */
  rowSkip?: number;
}

/**
 * Render stitch plan blocks onto a 2D canvas context.
 * Shared by StitchPreview (plain and fabric modes).
 * Batches draw calls per block for performance with large plans.
 */
export function renderStitches(
  ctx: CanvasRenderingContext2D,
  plan: StitchPlan,
  layout: StitchLayout,
  options: RenderStitchesOptions = {},
): void {
  const { tx, ty, lineWidth } = layout;
  const { showJumps = false, showDots = false, rowSkip = 1 } = options;

  const renderOrder = getRenderOrderedBlockIndices(plan);
  for (const bi of renderOrder) {
    const block = plan.blocks[bi];
    if (block.stitches.length === 0) continue;

    const BATCH_SIZE = 5000;
    ctx.strokeStyle = block.color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Only subsample fill-heavy blocks (many runs); outlines render fully
    let effectiveSkip = 1;
    if (rowSkip > 1) {
      let nonStitchCount = 0;
      for (const s of block.stitches) {
        if (s.cmd !== STITCH) nonStitchCount++;
      }
      effectiveSkip = nonStitchCount > 20 ? rowSkip : 1;
    }

    let lastX = block.stitches[0].x;
    let lastY = block.stitches[0].y;
    let segCount = 0;
    let pathOpen = false;
    let runIndex = 0;
    let rendering = true;

    for (let i = 1; i < block.stitches.length; i++) {
      const s = block.stitches[i];

      if (s.cmd === STITCH) {
        if (rendering) {
          if (!pathOpen) {
            ctx.beginPath();
            ctx.moveTo(tx(lastX), ty(lastY));
            pathOpen = true;
            segCount = 0;
          }
          ctx.lineTo(tx(s.x), ty(s.y));
          segCount++;

          if (segCount >= BATCH_SIZE) {
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(tx(s.x), ty(s.y));
            segCount = 0;
          }
        }
      } else {
        if (pathOpen) {
          ctx.stroke();
          pathOpen = false;
        }
        runIndex++;
        rendering = (runIndex % effectiveSkip === 0);
      }

      lastX = s.x;
      lastY = s.y;
    }
    if (pathOpen) {
      ctx.stroke();
    }

    // Draw jump lines separately if requested
    if (showJumps) {
      ctx.save();
      ctx.strokeStyle = '#d1d5db';
      ctx.setLineDash([2, 3]);
      ctx.lineWidth = 0.5;
      ctx.beginPath();

      lastX = block.stitches[0].x;
      lastY = block.stitches[0].y;
      for (let i = 1; i < block.stitches.length; i++) {
        const s = block.stitches[i];
        if (s.cmd === JUMP) {
          ctx.moveTo(tx(lastX), ty(lastY));
          ctx.lineTo(tx(s.x), ty(s.y));
        }
        lastX = s.x;
        lastY = s.y;
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  if (showDots) {
    for (const bi of renderOrder) {
      const block = plan.blocks[bi];
      ctx.fillStyle = block.color;
      for (const s of block.stitches) {
        if (s.cmd === STITCH) {
          ctx.beginPath();
          ctx.arc(tx(s.x), ty(s.y), 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}
