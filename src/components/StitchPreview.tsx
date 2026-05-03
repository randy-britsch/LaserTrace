'use client';

import { useEffect, useRef } from 'react';
import type { StitchPlan } from '@/lib/processing/stitch';
import { fitPlanToCanvas, renderStitches } from '@/lib/stitch-renderer';

interface StitchPreviewProps {
  plan: StitchPlan | null;
}

/**
 * Canvas-based stitch preview.
 * Renders stitch plan with colored thread blocks, jump lines (dashed),
 * and stitch points. Provides a visual preview before downloading
 * the machine file.
 */
export default function StitchPreview({ plan }: StitchPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !plan || plan.blocks.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const displayWidth = canvas.clientWidth;
    const displayHeight = canvas.clientHeight;

    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, 0, displayWidth, displayHeight);

    const layout = fitPlanToCanvas(plan, displayWidth, displayHeight, 16);
    renderStitches(ctx, plan, layout, { showJumps: true, showDots: true });
  }, [plan]);

  if (!plan || plan.blocks.length === 0) return null;

  return (
    <div className="space-y-2">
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
      <canvas
        ref={canvasRef}
        className="w-full rounded-lg border border-border-subtle bg-white"
        style={{ height: 240 }}
        aria-label="Stitch preview canvas"
      />
    </div>
  );
}
