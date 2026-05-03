'use client';

import { useEffect, useRef } from 'react';
import type { ConversionResult, ImageQualityLevel, ImageQualityReport } from '@/lib/types';
import type { StitchPlan } from '@/lib/processing/stitch';
import { STITCH, JUMP } from '@/lib/processing/stitch';

interface PreviewPanelProps {
  originalImage: string | null;
  svgContent: string | null;
  isProcessing: boolean;
  stats: ConversionResult | null;
  embroideryPreview?: string | null;
  embroideryStitchPlan?: StitchPlan | null;
  /** Fabric background color for embroidery preview (hex). */
  fabricColor?: string;
}

/**
 * Canvas-based embroidery preview that renders each stitch directly
 * (matching StitchPreview's detail) on a fabric background with
 * thread texture overlay.
 */
function EmbroideryTexturedPreview({ plan, fabricColor = '#ede8df' }: { plan: StitchPlan; fabricColor?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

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

    // ── 1. Fabric background ──
    ctx.fillStyle = fabricColor;
    ctx.fillRect(0, 0, dw, dh);

    // Woven crosshatch — adapt opacity to fabric lightness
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

    // ── 2. Compute stitch bounds and fit to canvas ──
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
    const padding = 24;
    const availW = dw - padding * 2;
    const availH = dh - padding * 2;
    const scale = Math.min(availW / designW, availH / designH);
    const offsetX = padding + (availW - designW * scale) / 2 - minX * scale;
    const offsetY = padding + (availH - designH * scale) / 2 - minY * scale;

    const tx = (x: number) => x * scale + offsetX;
    const ty = (y: number) => y * scale + offsetY;

    // Adaptive line width (same formula as StitchPreview)
    const avgStitchGap = plan.stitchCount > 1
      ? Math.sqrt(designW * designH) / Math.sqrt(plan.stitchCount)
      : 1;
    const baseLineWidth = Math.max(1.2, Math.min(3.5, scale * avgStitchGap * 1.8));

    // ── 3. Draw stitches onto temp canvas for texture compositing ──
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const tc = tmp.getContext('2d')!;
    tc.scale(dpr, dpr);

    // Draw each stitch block
    for (const block of plan.blocks) {
      if (block.stitches.length === 0) continue;

      tc.strokeStyle = block.color;
      tc.lineWidth = baseLineWidth;
      tc.lineCap = 'round';
      tc.lineJoin = 'round';

      let lastX = block.stitches[0].x;
      let lastY = block.stitches[0].y;

      for (let i = 1; i < block.stitches.length; i++) {
        const s = block.stitches[i];
        if (s.cmd === STITCH) {
          tc.beginPath();
          tc.moveTo(tx(lastX), ty(lastY));
          tc.lineTo(tx(s.x), ty(s.y));
          tc.stroke();
        }
        lastX = s.x;
        lastY = s.y;
      }
    }

    // ── 4. Thread texture (source-atop = only on stitched regions) ──
    tc.globalCompositeOperation = 'source-atop';

    const step = 3;
    const diag = dw + dh;
    tc.lineCap = 'butt';

    // Dark groove (shadow side of each thread)
    tc.strokeStyle = 'rgba(0,0,0,0.28)';
    tc.lineWidth = 1.0;
    tc.beginPath();
    for (let d = -diag; d < diag; d += step) {
      tc.moveTo(d, 0);
      tc.lineTo(d + dh * 0.4, dh);
    }
    tc.stroke();

    // Bright highlight (light side of each thread)
    tc.strokeStyle = 'rgba(255,255,255,0.35)';
    tc.lineWidth = 1.2;
    tc.beginPath();
    for (let d = -diag; d < diag; d += step) {
      tc.moveTo(d + 1.5, 0);
      tc.lineTo(d + dh * 0.4 + 1.5, dh);
    }
    tc.stroke();

    tc.globalCompositeOperation = 'source-over';

    // ── 5. Composite onto main canvas with drop shadow ──
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 3;
    ctx.drawImage(tmp, 0, 0, dw, dh);
    ctx.shadowColor = 'transparent';
  }, [plan, fabricColor]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full animate-scale-in"
      style={{ height: 400 }}
      aria-label="Embroidery preview with thread texture"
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
  fabricColor,
}: PreviewPanelProps) {
  const isEmbroideryMode = embroideryStitchPlan !== undefined && embroideryStitchPlan !== null;
  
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
          ) : embroideryPreview ? (
            <div className="text-center">
              <p className="text-sm text-text-muted">Imported embroidery file</p>
              <p className="text-xs text-text-muted mt-1">No source image — previewing stitch data directly</p>
            </div>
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
            {embroideryPreview ? 'Embroidery Preview' : 'SVG Preview'}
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
        <div className={`p-4 flex items-center justify-center min-h-[300px] ${embroideryPreview || (isProcessing && isEmbroideryMode) ? 'bg-[#ede8df]' : 'bg-white'}`}>
          {isProcessing ? (
            <div className="flex flex-col items-center gap-4">
              <div className="relative h-12 w-12">
                {isEmbroideryMode ? (
                  <>
                    <div className="absolute inset-0 rounded-full border-2 border-indigo-400/20" />
                    <div className="absolute inset-0 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
                    <div className="absolute inset-2 rounded-full border-2 border-purple-400 border-b-transparent animate-spin" style={{ animationDirection: 'reverse', animationDuration: '0.8s' }} />
                  </>
                ) : (
                  <>
                    <div className="absolute inset-0 rounded-full border-2 border-accent/20" />
                    <div className="absolute inset-0 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                    <div className="absolute inset-2 rounded-full border-2 border-rose-400 border-b-transparent animate-spin" style={{ animationDirection: 'reverse', animationDuration: '0.8s' }} />
                  </>
                )}
              </div>
              <div className="text-center">
                <p className="text-sm font-semibold text-foreground">{isEmbroideryMode ? 'Processing...' : 'Converting...'}</p>
                <p className="text-xs text-text-muted mt-0.5">{isEmbroideryMode ? 'Detecting colors and tracing embroidery regions' : 'Analyzing image quality and tracing vector paths'}</p>
              </div>
            </div>
          ) : svgContent ? (
            <div
              className="max-w-full max-h-[400px] overflow-auto animate-scale-in"
              dangerouslySetInnerHTML={{ __html: svgContent }}
            />
          ) : embroideryStitchPlan ? (
            <EmbroideryTexturedPreview plan={embroideryStitchPlan} fabricColor={fabricColor} />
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
