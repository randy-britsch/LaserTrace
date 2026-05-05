'use client';

import { useEffect, useRef } from 'react';
import type { StitchPlan } from '@/lib/processing/stitch';
import { STITCH, JUMP } from '@/lib/processing/stitch';
import { fitPlanToCanvas, renderStitches } from '@/lib/stitch-renderer';

interface StitchPreviewProps {
  plan: StitchPlan | null;
  /** Fabric background hex color. When set, enables embroidery mode with
   *  fabric weave background and satin-stitch thread texture. */
  fabricColor?: string;
  /** Canvas height in CSS pixels. Default 240. */
  height?: number;
  /** Padding around the design in pixels. Default 16 (24 for fabric mode). */
  padding?: number;
  /** Show jump stitches as dashed lines. Default true in plain mode, false in fabric mode. */
  showJumps?: boolean;
  /** Show tiny dots at stitch points. Default true in plain mode, false in fabric mode. */
  showDots?: boolean;
  /** Hide the header row with stats. */
  hideHeader?: boolean;
}

/**
 * Unified canvas-based stitch preview.
 * - Plain mode (no fabricColor): white background, jump lines, stitch dots.
 * - Fabric mode (fabricColor set): woven fabric background, satin-stitch
 *   thread texture overlay with drop shadow.
 */
export default function StitchPreview({
  plan,
  fabricColor,
  height = 240,
  padding,
  showJumps,
  showDots,
  hideHeader = false,
}: StitchPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isFabricMode = !!fabricColor;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !plan || plan.blocks.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const dw = canvas.clientWidth;
    const dh = canvas.clientHeight;
    canvas.width = dw * dpr;
    canvas.height = dh * dpr;
    ctx.scale(dpr, dpr);

    const pad = padding ?? (isFabricMode ? 24 : 16);
    const jumps = showJumps ?? !isFabricMode;
    const dots = showDots ?? !isFabricMode;

    if (isFabricMode) {
      // ── Fabric background ──
      ctx.fillStyle = fabricColor;
      ctx.fillRect(0, 0, dw, dh);

      const r = parseInt(fabricColor.slice(1, 3), 16);
      const g = parseInt(fabricColor.slice(3, 5), 16);
      const b = parseInt(fabricColor.slice(5, 7), 16);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const weaveColor = lum > 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.strokeStyle = weaveColor;
      ctx.lineWidth = 0.5;
      for (let i = 0; i < Math.max(dw, dh); i += 4) {
        if (i < dw) { ctx.moveTo(i, 0); ctx.lineTo(i, dh); }
        if (i < dh) { ctx.moveTo(0, i); ctx.lineTo(dw, i); }
      }
      ctx.stroke();

      // ── Draw stitches as solid filled regions ──
      const layout = fitPlanToCanvas(plan, dw, dh, pad);
      const rowSpacingPx = Math.max(1, 0.4 * layout.scale);

      const offscreen = document.createElement('canvas');
      offscreen.width = canvas.width;
      offscreen.height = canvas.height;
      const octx = offscreen.getContext('2d')!;
      octx.scale(dpr, dpr);

      // Draw blocks smallest-first with destination-over compositing.
      // Each block can only fill transparent areas, so the most specific
      // (smallest) block wins everywhere it has coverage.
      const blocksReversed = [...plan.blocks].reverse();
      for (let bi = 0; bi < blocksReversed.length; bi++) {
        const block = blocksReversed[bi];
        if (bi > 0) octx.globalCompositeOperation = 'destination-over';
        octx.fillStyle = block.color;
        const sts = block.stitches;
        let rowMinX = Infinity, rowMaxX = -Infinity;
        let rowY = -1e9;
        const halfRow = rowSpacingPx / 2;

        for (let i = 0; i < sts.length; i++) {
          const s = sts[i];
          if (s.cmd === STITCH) {
            if (Math.abs(s.y - rowY) < 0.01) {
              // Same row — extend X range
              const sx = layout.tx(s.x);
              if (sx < rowMinX) rowMinX = sx;
              if (sx > rowMaxX) rowMaxX = sx;
            } else {
              // Flush previous row
              if (rowMinX < rowMaxX) {
                const py = layout.ty(rowY);
                octx.fillRect(rowMinX, py - halfRow, rowMaxX - rowMinX, rowSpacingPx);
              }
              // Start new row
              rowY = s.y;
              const sx = layout.tx(s.x);
              rowMinX = sx;
              rowMaxX = sx;
            }
          } else if (s.cmd === JUMP) {
            // Flush row before jump
            if (rowMinX < rowMaxX) {
              const py = layout.ty(rowY);
              octx.fillRect(rowMinX, py - halfRow, rowMaxX - rowMinX, rowSpacingPx);
            }
            rowMinX = Infinity;
            rowMaxX = -Infinity;
            rowY = -1e9;
          }
        }
        // Flush final row
        if (rowMinX < rowMaxX) {
          const py = layout.ty(rowY);
          octx.fillRect(rowMinX, py - halfRow, rowMaxX - rowMinX, rowSpacingPx);
        }
      }

      // Cut gap lines between stitch rows so fabric shows through
      const threadGap = Math.max(2.5, rowSpacingPx * 0.9);
      const gapWidth = Math.max(0.5, threadGap * 0.2);
      octx.globalCompositeOperation = 'destination-out';
      octx.fillStyle = 'rgba(0,0,0,1)';
      for (let y = gapWidth; y < dh; y += threadGap) {
        octx.fillRect(0, y - gapWidth / 2, dw, gapWidth);
      }

      // Thread texture overlay (source-atop restricts to stitch regions)
      octx.globalCompositeOperation = 'source-atop';

      // Highlight stripe (top of thread)
      octx.strokeStyle = 'rgba(255,255,255,0.22)';
      octx.lineWidth = Math.max(0.5, threadGap * 0.25);
      octx.beginPath();
      for (let y = 0; y < dh; y += threadGap) {
        octx.moveTo(0, y); octx.lineTo(dw, y);
      }
      octx.stroke();

      // Shadow stripe (bottom of thread)
      octx.strokeStyle = 'rgba(0,0,0,0.08)';
      octx.lineWidth = Math.max(0.4, threadGap * 0.15);
      octx.beginPath();
      for (let y = threadGap * 0.6; y < dh; y += threadGap) {
        octx.moveTo(0, y); octx.lineTo(dw, y);
      }
      octx.stroke();

      // Composite textured stitches onto fabric
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(offscreen, 0, 0);
      ctx.restore();
    } else {
      // ── Plain white background ──
      ctx.fillStyle = '#fafafa';
      ctx.fillRect(0, 0, dw, dh);

      const layout = fitPlanToCanvas(plan, dw, dh, pad);
      renderStitches(ctx, plan, layout, { showJumps: jumps, showDots: dots });
    }
  }, [plan, fabricColor, isFabricMode, padding, showJumps, showDots]);

  if (!plan || plan.blocks.length === 0) return null;

  return (
    <div className="space-y-2">
      {!hideHeader && (
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
            Stitch Preview
          </h4>
          <div className="flex gap-3 text-[10px] text-text-muted font-mono">
            <span>{plan.stitchCount.toLocaleString()} stitches</span>
            <span>{plan.colorChanges} color changes</span>
            <span>{plan.width.toFixed(1)} &times; {plan.height.toFixed(1)} mm</span>
          </div>
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={`w-full ${isFabricMode ? 'animate-scale-in' : 'rounded-lg border border-border-subtle bg-white'}`}
        style={{ height }}
        aria-label={isFabricMode ? 'Embroidery preview with thread texture' : 'Stitch preview canvas'}
      />
    </div>
  );
}
