'use client';

import { useEffect, useRef } from 'react';
import type { ConversionResult, ImageQualityLevel, ImageQualityReport } from '@/lib/types';
import type { StitchPlan } from '@/lib/processing/stitch';
import { STITCH } from '@/lib/processing/stitch';

interface PreviewPanelProps {
  originalImage: string | null;
  svgContent: string | null;
  isProcessing: boolean;
  stats: ConversionResult | null;
  embroideryPreview?: string | null;
  embroideryStitchPlan?: StitchPlan | null;
}

/**
 * Renders a realistic embroidery stitch preview on a canvas.
 * Draws a subtle fabric texture background, then renders each stitch
 * as a thread-like line with highlight and shadow for a 3D effect.
 */
function RealisticStitchCanvas({ plan }: { plan: StitchPlan }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || plan.blocks.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const displayWidth = canvas.clientWidth;
    const displayHeight = canvas.clientHeight;

    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    ctx.scale(dpr, dpr);

    // ── Fabric background ──
    ctx.fillStyle = '#f5f0e8';
    ctx.fillRect(0, 0, displayWidth, displayHeight);

    // Draw subtle woven texture
    ctx.strokeStyle = 'rgba(0,0,0,0.04)';
    ctx.lineWidth = 0.5;
    const weaveGap = 4;
    for (let x = 0; x < displayWidth; x += weaveGap) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, displayHeight);
      ctx.stroke();
    }
    for (let y = 0; y < displayHeight; y += weaveGap) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(displayWidth, y);
      ctx.stroke();
    }

    // ── Compute bounds ──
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

    const padding = 20;
    const availW = displayWidth - padding * 2;
    const availH = displayHeight - padding * 2;
    const scale = Math.min(availW / designW, availH / designH);
    const offsetX = padding + (availW - designW * scale) / 2 - minX * scale;
    const offsetY = padding + (availH - designH * scale) / 2 - minY * scale;

    const tx = (x: number) => x * scale + offsetX;
    const ty = (y: number) => y * scale + offsetY;

    // Thread width scales with the design density
    const avgGap = plan.stitchCount > 1
      ? Math.sqrt(designW * designH) / Math.sqrt(plan.stitchCount)
      : 1;
    const threadWidth = Math.max(1.5, Math.min(5, scale * avgGap * 2.2));

    // Helper: parse hex to RGB
    const hexToRgb = (hex: string): [number, number, number] => {
      const h = hex.replace('#', '');
      return [
        parseInt(h.substring(0, 2), 16),
        parseInt(h.substring(2, 4), 16),
        parseInt(h.substring(4, 6), 16),
      ];
    };

    // ── Pass 1: Shadow layer (dark offset behind each stitch) ──
    for (const block of plan.blocks) {
      if (block.stitches.length < 2) continue;

      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.lineWidth = threadWidth + 0.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      let lastX = block.stitches[0].x;
      let lastY = block.stitches[0].y;

      for (let i = 1; i < block.stitches.length; i++) {
        const s = block.stitches[i];
        if (s.cmd === STITCH) {
          ctx.beginPath();
          ctx.moveTo(tx(lastX) + 0.6, ty(lastY) + 0.8);
          ctx.lineTo(tx(s.x) + 0.6, ty(s.y) + 0.8);
          ctx.stroke();
        }
        lastX = s.x;
        lastY = s.y;
      }
    }

    // ── Pass 2: Main thread color ──
    for (const block of plan.blocks) {
      if (block.stitches.length < 2) continue;

      ctx.strokeStyle = block.color;
      ctx.lineWidth = threadWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      let lastX = block.stitches[0].x;
      let lastY = block.stitches[0].y;

      for (let i = 1; i < block.stitches.length; i++) {
        const s = block.stitches[i];
        if (s.cmd === STITCH) {
          ctx.beginPath();
          ctx.moveTo(tx(lastX), ty(lastY));
          ctx.lineTo(tx(s.x), ty(s.y));
          ctx.stroke();
        }
        lastX = s.x;
        lastY = s.y;
      }
    }

    // ── Pass 3: Highlight (lighter stripe along each stitch) ──
    for (const block of plan.blocks) {
      if (block.stitches.length < 2) continue;

      const [r, g, b] = hexToRgb(block.color);
      // Lighten the color for the highlight
      const lr = Math.min(255, r + 70);
      const lg = Math.min(255, g + 70);
      const lb = Math.min(255, b + 70);
      ctx.strokeStyle = `rgba(${lr},${lg},${lb},0.5)`;
      ctx.lineWidth = Math.max(0.5, threadWidth * 0.3);
      ctx.lineCap = 'round';

      let lastX = block.stitches[0].x;
      let lastY = block.stitches[0].y;

      for (let i = 1; i < block.stitches.length; i++) {
        const s = block.stitches[i];
        if (s.cmd === STITCH) {
          ctx.beginPath();
          ctx.moveTo(tx(lastX) - 0.3, ty(lastY) - 0.4);
          ctx.lineTo(tx(s.x) - 0.3, ty(s.y) - 0.4);
          ctx.stroke();
        }
        lastX = s.x;
        lastY = s.y;
      }
    }

    // ── Pass 4: Outline / border stitches (dark edge for definition) ──
    // Only for blocks with enough contrast against the fabric
    for (const block of plan.blocks) {
      if (block.stitches.length < 2) continue;

      const [r, g, b] = hexToRgb(block.color);
      // Skip dark outlines for very light colors (white/cream would look odd)
      const brightness = r * 0.299 + g * 0.587 + b * 0.114;
      if (brightness > 200) continue;

      const dr = Math.max(0, r - 50);
      const dg = Math.max(0, g - 50);
      const db = Math.max(0, b - 50);
      ctx.strokeStyle = `rgba(${dr},${dg},${db},0.25)`;
      ctx.lineWidth = threadWidth + 0.4;
      ctx.lineCap = 'round';

      let lastX = block.stitches[0].x;
      let lastY = block.stitches[0].y;

      for (let i = 1; i < block.stitches.length; i++) {
        const s = block.stitches[i];
        if (s.cmd === STITCH) {
          ctx.beginPath();
          ctx.moveTo(tx(lastX), ty(lastY));
          ctx.lineTo(tx(s.x), ty(s.y));
          ctx.stroke();
        }
        lastX = s.x;
        lastY = s.y;
      }
    }
  }, [plan]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full animate-scale-in"
      style={{ height: 400 }}
      aria-label="Realistic embroidery stitch preview"
    />
  );
}

export default function PreviewPanel({
  originalImage,
  svgContent,
  isProcessing,
  stats,
  embroideryPreview,
  embroideryStitchPlan,
}: PreviewPanelProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Original Image */}
      <div className="border border-border-subtle rounded-xl overflow-hidden bg-surface shadow-sm">
        <div className="px-4 py-2 border-b border-border-subtle bg-background flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-text-muted uppercase tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>Original Image</h3>
          {stats?.quality && (
            <QualityBadge level={stats.quality.level} score={stats.quality.score} />
          )}
        </div>
        <div className="p-4 flex items-center justify-center min-h-[300px] bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiBmaWxsPSIjZjBmMGYwIi8+PHJlY3QgeD0iMTAiIHk9IjEwIiB3aWR0aD0iMTAiIGhlaWdodD0iMTAiIGZpbGw9IiNmMGYwZjAiLz48L3N2Zz4=')]">
          {originalImage ? (
            <img
              src={originalImage}
              alt="Original"
              className="max-w-full max-h-[400px] object-contain animate-scale-in"
            />
          ) : (
            <p className="text-sm text-text-muted">No image loaded</p>
          )}
        </div>
        {stats?.quality && (
          <QualitySummary quality={stats.quality} />
        )}
      </div>

      {/* SVG Preview */}
      <div className="border border-border-subtle rounded-xl overflow-hidden bg-surface shadow-sm">
        <div className="px-4 py-2 border-b border-border-subtle bg-background flex items-center justify-between">
          <h3 className="text-xs font-bold text-text-muted uppercase tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>
            {embroideryStitchPlan ? 'Embroidery Preview' : !svgContent && embroideryPreview ? 'Embroidery Preview' : 'SVG Preview'}
          </h3>
          {embroideryStitchPlan && (
            <span className="text-[10px] text-text-muted font-mono">
              {embroideryStitchPlan.stitchCount.toLocaleString()} stitches &bull; {embroideryStitchPlan.colorChanges} colors
            </span>
          )}
          {stats && (
            <span className="text-[10px] text-text-muted font-mono">
              {stats.pathCount} paths &bull; {stats.nodeCount} nodes &bull; {stats.processingTimeMs}ms
            </span>
          )}
        </div>
        <div className={`p-4 flex items-center justify-center min-h-[300px] ${embroideryStitchPlan ? 'bg-[#f5f0e8]' : 'bg-white'}`}>
          {isProcessing ? (
            <div className="flex flex-col items-center gap-4">
              <div className="relative h-12 w-12">
                <div className="absolute inset-0 rounded-full border-2 border-accent/20" />
                <div className="absolute inset-0 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                <div className="absolute inset-2 rounded-full border-2 border-rose-400 border-b-transparent animate-spin" style={{ animationDirection: 'reverse', animationDuration: '0.8s' }} />
              </div>
              <div className="text-center">
                <p className="text-sm font-semibold text-foreground">Converting...</p>
                <p className="text-xs text-text-muted mt-0.5">Analyzing image quality and tracing vector paths</p>
              </div>
            </div>
          ) : svgContent ? (
            <div
              className="max-w-full max-h-[400px] overflow-auto animate-scale-in"
              dangerouslySetInnerHTML={{ __html: svgContent }}
            />
          ) : embroideryStitchPlan ? (
            <RealisticStitchCanvas plan={embroideryStitchPlan} />
          ) : embroideryPreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`data:image/svg+xml;base64,${btoa(embroideryPreview)}`}
              alt="Embroidery color preview"
              className="max-h-[400px] max-w-full object-contain animate-scale-in"
            />
          ) : (
            <div className="text-center">
              <p className="text-sm text-text-muted">
                {originalImage ? 'Choose a conversion mode above to generate the vector preview' : 'Upload an image to start'}
              </p>
              {originalImage && (
                <p className="text-xs text-text-muted mt-1">
                  Or expand Fine-Tune &amp; Export for manual settings
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function QualityBadge({ level, score }: { level: ImageQualityLevel; score: number }) {
  const classes = {
    good: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/50',
    fair: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/50',
    poor: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/50',
  };

  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${classes[level]}`}>
      Quality: {level} {score}/100
    </span>
  );
}

function QualitySummary({ quality }: { quality: ImageQualityReport }) {
  const visibleReasons = quality.reasons.slice(0, 2);

  return (
    <div className="border-t border-border-subtle bg-background px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center gap-2 text-text-secondary">
        <span className="font-mono">
          Source {quality.originalWidth}x{quality.originalHeight}
        </span>
        {quality.upscaled && (
          <span className="rounded-full border border-accent/25 bg-accent-soft px-2 py-0.5 font-semibold text-accent">
            Auto-upscaled {quality.upscaleFactor}x to {quality.effectiveWidth}x{quality.effectiveHeight}
          </span>
        )}
      </div>
      <p className="mt-1 text-text-muted">{quality.recommendation}</p>
      {visibleReasons.length > 0 && (
        <ul className="mt-2 space-y-1 text-text-muted">
          {visibleReasons.map((reason) => (
            <li key={reason}>&bull; {reason}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
