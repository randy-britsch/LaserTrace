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

      // ── Draw stitches with per-stitch radial gradient (embroidery-viewer technique) ──
      const layout = fitPlanToCanvas(plan, dw, dh, pad);
      const threadW = Math.max(2, Math.min(4, 0.5 * layout.scale));

      const shadeHex = (hex: string, pct: number): string => {
        const num = parseInt(hex.slice(1), 16);
        const amt = Math.round(2.55 * pct);
        const R = Math.max(0, Math.min(255, (num >> 16) + amt));
        const G = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amt));
        const B = Math.max(0, Math.min(255, (num & 0xff) + amt));
        return '#' + ((1 << 24) + (R << 16) + (G << 8) + B).toString(16).slice(1);
      };

      const hexLum = (hex: string): number => {
        const num = parseInt(hex.slice(1), 16);
        return (0.299 * ((num >> 16) & 0xff) + 0.587 * ((num >> 8) & 0xff) + 0.114 * (num & 0xff)) / 255;
      };
      const fabricLum = hexLum(fabricColor);

      const offscreen = document.createElement('canvas');
      offscreen.width = canvas.width;
      offscreen.height = canvas.height;
      const octx = offscreen.getContext('2d')!;
      octx.scale(dpr, dpr);
      octx.lineWidth = threadW;
      octx.lineJoin = 'round';
      octx.lineCap = 'round';

      // Draw blocks in stitch order (bottom first, top last) with source-over
      for (const block of plan.blocks) {
        const sts = block.stitches;
        if (sts.length === 0) continue;

        const threadLum = hexLum(block.color);
        const contrast = Math.abs(threadLum - fabricLum);
        const lowContrast = contrast < 0.2;

        const dark = shadeHex(block.color, lowContrast ? -150 : -60);
        const light = shadeHex(block.color, lowContrast ? 15 : 60);

        if (lowContrast) {
          // Batched rendering: single draw call with shadow for the whole
          // block instead of per-stitch gradient+shadow (19k draw calls → 1).
          const t = 1 - contrast / 0.2;
          const shadowStrength = 0.25 + 0.35 * t;
          octx.shadowColor = fabricLum > 0.5
            ? `rgba(0, 0, 0, ${shadowStrength})`
            : `rgba(255, 255, 255, ${shadowStrength})`;
          octx.shadowBlur = threadW * 2.0;
          octx.shadowOffsetX = threadW * 0.6;
          octx.shadowOffsetY = threadW * 0.6;
          octx.strokeStyle = dark;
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

          // Second pass: thread color on top without shadow
          octx.shadowColor = 'transparent';
          octx.shadowBlur = 0;
          octx.shadowOffsetX = 0;
          octx.shadowOffsetY = 0;
          octx.strokeStyle = block.color;
          octx.lineWidth = threadW * 0.7;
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
                lastX, lastY, gLen * 1.4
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

      // Composite stitches onto fabric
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
