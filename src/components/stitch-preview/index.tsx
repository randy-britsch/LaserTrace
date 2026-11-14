'use client';

import { useEffect, useRef } from 'react';
import type { StitchPlan } from '../../lib/processing/stitch-pipeline/types';
import { fitPlanToCanvas, renderStitches } from '../../lib/stitch-renderer';
import { setupCanvas } from './canvas-setup';
import { renderFabricBackground } from './fabric-renderer';
import { renderFabricStitches } from './stitch-renderer';

interface StitchPreviewProps {
  plan: StitchPlan | null;
  fabricColor?: string;
  height?: number;
  padding?: number;
  showJumps?: boolean;
  showDots?: boolean;
  hideHeader?: boolean;
  viewMode?: 'thread' | 'paths';
}

export default function StitchPreview({
  plan,
  fabricColor,
  height = 240,
  padding,
  showJumps,
  showDots,
  hideHeader = false,
  viewMode = 'thread',
}: StitchPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isFabricMode = !!fabricColor && viewMode === 'thread';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !plan || plan.blocks.length === 0) return;

    const dw = canvas.clientWidth;
    const dh = canvas.clientHeight;
    const { ctx } = setupCanvas(canvas, dw, dh);

    const pad = padding ?? (isFabricMode ? 24 : 16);
    const jumps = showJumps ?? !isFabricMode;
    const dots = showDots ?? !isFabricMode;

    if (isFabricMode) {
      renderFabricBackground(ctx, dw, dh, fabricColor);

      const layout = fitPlanToCanvas(plan, dw, dh, pad);
      renderFabricStitches(ctx, plan, layout, fabricColor);
    } else {
      ctx.fillStyle = viewMode === 'paths' ? '#ffffff' : '#e8e8e8';
      ctx.fillRect(0, 0, dw, dh);

      const layout = fitPlanToCanvas(plan, dw, dh, pad);
      renderStitches(ctx, plan, viewMode === 'paths'
        ? { ...layout, lineWidth: 0.85 }
        : layout, {
        showJumps: viewMode === 'paths' ? false : jumps,
        showDots: viewMode === 'paths' ? false : dots,
      });
    }
  }, [plan, fabricColor, isFabricMode, padding, showJumps, showDots, height, viewMode]);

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
        aria-label={viewMode === 'paths' ? 'PES stitch paths preview' : isFabricMode ? 'Embroidery preview with thread texture' : 'Stitch preview canvas'}
      />
    </div>
  );
}
