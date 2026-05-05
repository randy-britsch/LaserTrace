'use client';

import { useEffect, useRef } from 'react';
import type { StitchPlan } from '@/lib/processing/stitch';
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

      // ── Draw stitches with thread texture ──
      const layout = fitPlanToCanvas(plan, dw, dh, pad);
      const rowSpacingPx = 0.4 * layout.scale;

      // Thread width: cover row spacing with overlap for solid fill
      layout.lineWidth = Math.max(1.5, rowSpacingPx * 1.3);

      // Dense designs: subsample rows for performance
      let fillSkip = 1;
      if (plan.stitchCount > 100000 && rowSpacingPx < 2) {
        fillSkip = 2;
        layout.lineWidth = Math.max(layout.lineWidth, rowSpacingPx * fillSkip * 1.15);
      }

      // Offscreen canvas for texture compositing
      const offscreen = document.createElement('canvas');
      offscreen.width = canvas.width;
      offscreen.height = canvas.height;
      const octx = offscreen.getContext('2d')!;
      octx.scale(dpr, dpr);

      renderStitches(octx, plan, layout, { showJumps: false, showDots: false, rowSkip: fillSkip });

      // Thread texture overlay (source-atop restricts to stitch regions)
      octx.globalCompositeOperation = 'source-atop';
      const threadGap = Math.max(2.5, layout.lineWidth * 0.75);

      // Highlight stripe (top of thread)
      octx.strokeStyle = 'rgba(255,255,255,0.25)';
      octx.lineWidth = Math.max(0.6, threadGap * 0.3);
      octx.beginPath();
      for (let y = 0; y < dh; y += threadGap) {
        octx.moveTo(0, y); octx.lineTo(dw, y);
      }
      octx.stroke();

      // Shadow stripe (bottom of thread)
      octx.strokeStyle = 'rgba(0,0,0,0.10)';
      octx.lineWidth = Math.max(0.4, threadGap * 0.18);
      octx.beginPath();
      for (let y = threadGap * 0.6; y < dh; y += threadGap) {
        octx.moveTo(0, y); octx.lineTo(dw, y);
      }
      octx.stroke();

      // Composite textured stitches onto fabric with drop shadow
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.shadowColor = 'rgba(0,0,0,0.15)';
      ctx.shadowBlur = 2 * dpr;
      ctx.shadowOffsetY = 1 * dpr;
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
