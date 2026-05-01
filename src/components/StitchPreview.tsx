'use client';

import { useEffect, useRef } from 'react';
import type { StitchPlan } from '@/lib/processing/stitch';
import { STITCH, JUMP } from '@/lib/processing/stitch';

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

    // Clear
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, 0, displayWidth, displayHeight);

    // Compute bounds of all stitches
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

    // Fit to canvas with padding
    const padding = 16;
    const availW = displayWidth - padding * 2;
    const availH = displayHeight - padding * 2;
    const scale = Math.min(availW / designW, availH / designH);
    const offsetX = padding + (availW - designW * scale) / 2 - minX * scale;
    const offsetY = padding + (availH - designH * scale) / 2 - minY * scale;

    const tx = (x: number) => x * scale + offsetX;
    const ty = (y: number) => y * scale + offsetY;

    // Determine if this looks like a fill stitch (dense parallel lines)
    // by checking average stitch spacing relative to design size
    const avgStitchGap = plan.stitchCount > 1
      ? Math.sqrt(designW * designH) / Math.sqrt(plan.stitchCount)
      : 1;
    // Scale line width: thicker for fill stitches to visually cover the area
    const baseLineWidth = Math.max(1.2, Math.min(3.5, scale * avgStitchGap * 1.8));

    // Draw each block
    for (const block of plan.blocks) {
      if (block.stitches.length === 0) continue;

      ctx.strokeStyle = block.color;
      ctx.lineWidth = baseLineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      let lastX = block.stitches[0].x;
      let lastY = block.stitches[0].y;

      for (let i = 1; i < block.stitches.length; i++) {
        const s = block.stitches[i];

        if (s.cmd === JUMP) {
          // Draw jump as light dashed line
          ctx.save();
          ctx.strokeStyle = '#d1d5db';
          ctx.setLineDash([2, 3]);
          ctx.lineWidth = 0.5;
          ctx.beginPath();
          ctx.moveTo(tx(lastX), ty(lastY));
          ctx.lineTo(tx(s.x), ty(s.y));
          ctx.stroke();
          ctx.restore();
        } else if (s.cmd === STITCH) {
          ctx.beginPath();
          ctx.moveTo(tx(lastX), ty(lastY));
          ctx.lineTo(tx(s.x), ty(s.y));
          ctx.stroke();
        }

        lastX = s.x;
        lastY = s.y;
      }
    }

    // Draw stitch points as tiny dots (use block color)
    for (const block of plan.blocks) {
      ctx.fillStyle = block.color;
      for (const s of block.stitches) {
        if (s.cmd === STITCH) {
          ctx.beginPath();
          ctx.arc(tx(s.x), ty(s.y), 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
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
