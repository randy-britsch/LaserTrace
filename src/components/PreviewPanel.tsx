'use client';

import { useEffect, useState } from 'react';
import type { ConversionResult, ImageQualityLevel, ImageQualityReport } from '@/lib/types';
import type { StitchPlan } from '@/lib/processing/stitch';
import type { EmbroideryTraceProgress } from '@/lib/embroidery/trace-progress';
import { parseSvgGeometry } from '@/lib/processing/stitch-pipeline/svg-parser';
import StitchPreview from './StitchPreview';

/**
 * The modern logo-flat preview payload. When present, the panel renders this SVG
 * (and its stitch/color counts) instead of the legacy stitch-plan preview. This is
 * only populated when the canonical beta gate routes logo-flat to the modern output.
 */
export interface EmbroideryModernPreview {
  /** Which non-legacy preview source produced this payload. Defaults to logo-flat for older callers. */
  source?: EmbroideryPreviewSource;
  /** The modern preview SVG markup (XML declaration already stripped for HTML injection). */
  svg: string;
  /** Stitch count from the modern coordinate plan. */
  stitchCount: number;
  /** Distinct thread-color count from the modern coordinate plan. */
  colorCount: number;
}

export type EmbroideryPreviewSource = 'modern-logo-flat' | 'modern-patch' | 'source-faithful-line-art' | 'text-svg' | 'legacy' | 'blocked' | 'none';

/**
 * Operator-facing diagnosis of the embroidery preview routing decision. Drives the
 * visible "preview source" indicator and the small debug panel near the preview
 * header so the UI explains exactly what it is rendering and why. This is display
 * metadata only — it changes no embroidery behavior, writer, or default export.
 */
export interface PreviewDiagnostics {
  /** The decided preview status from the canonical gate. */
  status: 'modern-logo-flat' | 'modern-patch' | 'source-faithful-line-art' | 'legacy' | 'blocked' | 'unknown';
  /** Why this status was chosen. */
  reason: string;
  /** The exact operator action needed to reach modern-logo-flat, or null. */
  actionNeeded: string | null;
  /** Pipeline or lettering treatment used for the current preview. */
  recommendedPipeline: string;
  /** Family or lettering treatment used for the current preview. */
  detectedFamily: string;
  /** Canonical logo-flat beta verdict. */
  betaVerdict: string;
  /** Whether the modern pipeline opt-in toggle is enabled. */
  modernOptIn: boolean;
  /** Whether a modern preview payload has been generated. */
  modernPreviewAvailable: boolean;
  /** Whether an updated modern preview is being generated for the current settings. */
  isUpdating?: boolean;
  /** Legacy stitch-plan stitch count, if any. */
  legacyStitchCount: number | null;
  /** Modern coordinate-plan stitch count, if any. */
  modernStitchCount: number | null;
}

interface PreviewPanelProps {
  originalImage: string | null;
  svgContent: string | null;
  isProcessing: boolean;
  traceProgress?: EmbroideryTraceProgress | null;
  stats: ConversionResult | null;
  embroideryPreview?: string | null;
  embroideryStitchPlan?: StitchPlan | null;
  /** Modern logo-flat preview. When set, it overrides the legacy stitch-plan preview. */
  embroideryModernPreview?: EmbroideryModernPreview | null;
  /** Routing diagnosis backing the visible preview-source indicator / debug panel. */
  previewDiagnostics?: PreviewDiagnostics | null;
  embroideryError?: string | null;
  isEmbroideryMode?: boolean;
  importedEmbroideryName?: string | null;
  isTextOnlyEmbroidery?: boolean;
  /** Fabric background color for embroidery preview (hex). */
  fabricColor?: string;
}

export default function PreviewPanel({
  originalImage,
  svgContent,
  isProcessing,
  traceProgress,
  stats,
  embroideryPreview,
  embroideryStitchPlan,
  embroideryModernPreview,
  previewDiagnostics,
  embroideryError,
  isEmbroideryMode = false,
  importedEmbroideryName,
  isTextOnlyEmbroidery = false,
  fabricColor,
}: PreviewPanelProps) {
  const [stitchView, setStitchView] = useState<'thread' | 'paths'>('thread');
  const [previewCanvasView, setPreviewCanvasView] = useState<'image' | 'output'>('output');
  const showEmbroideryPreview = isEmbroideryMode || Boolean(embroideryStitchPlan || embroideryPreview || embroideryModernPreview);
  const isUpdatingEmbroideryPreview = previewDiagnostics?.isUpdating === true;
  const svgImageUrl = svgContent ? svgToImageDataUrl(buildSourcePreviewSvg(svgContent)) : null;
  const textSvgPreviewNeedsContrast = Boolean(embroideryPreview)
    && isLightHexColor(fabricColor)
    && /fill="\s*#(?:fff|ffffff|f5f0e6)\s*"/i.test(embroideryPreview ?? '');

  // The source the panel ACTUALLY renders below, derived from the same branch order
  // used in the preview body. This is the single source of truth for the visible
  // indicator and the stitch-count badge, so they can never disagree with the image.
  const isBlockedPreview = previewDiagnostics?.status === 'blocked' && previewDiagnostics.recommendedPipeline === 'manual-review';
  const renderedSource: EmbroideryPreviewSource = isBlockedPreview
    ? 'blocked'
    : embroideryModernPreview
    ? (embroideryModernPreview.source ?? 'modern-logo-flat')
    : embroideryPreview && !embroideryStitchPlan
      ? 'text-svg'
    : embroideryStitchPlan
      ? 'legacy'
      : 'none';
  const showWhiteThreadContrast = isNearWhiteHexColor(fabricColor)
    && Boolean(embroideryModernPreview?.svg.match(/stroke=["']#ffffff["']/i));
  const modernPreviewSvg = showWhiteThreadContrast
    ? embroideryModernPreview?.svg.replace(/(stroke=["'])#ffffff(["'])/gi, '$1#c8c1b6$2')
    : embroideryModernPreview?.svg;

  return (
    <div className="workspace-preview-canvas">
      <div className="workspace-preview-tabs" role="group" aria-label="Preview canvas view">
        <button type="button" onClick={() => setPreviewCanvasView('image')} aria-pressed={previewCanvasView === 'image'}>Image</button>
        <button type="button" onClick={() => setPreviewCanvasView('output')} aria-pressed={previewCanvasView === 'output'}>
          {showEmbroideryPreview ? 'Stitches' : 'Engraving'}
        </button>
      </div>
      {/* Original Image */}
      <div className={`border border-border-subtle rounded-xl overflow-hidden bg-surface shadow-sm ${previewCanvasView === 'image' ? '' : 'hidden'}`}>
        <div className="px-4 py-2 border-b border-border-subtle bg-background flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-text-muted uppercase tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>Original Image</h3>
          {stats?.quality && (
            <QualityBadge level={stats.quality.level} score={stats.quality.score} />
          )}
        </div>
        <div className="p-4 flex items-center justify-center min-h-[300px] bg-white">
          {originalImage ? (
            // Data URLs do not benefit from Next image optimization, and its
            // aspect-ratio warning serializes the entire upload into dev logs.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={originalImage}
              alt="Original"
              style={{ width: 'auto', height: 'auto' }}
              className="max-w-full max-h-[400px] object-contain w-auto h-auto animate-scale-in"
            />
          ) : svgImageUrl && !importedEmbroideryName && !isTextOnlyEmbroidery ? (
            // Use an image URL for uploaded SVG sources so files with width="100%"
            // and no explicit height still render from their viewBox.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={svgImageUrl}
              alt="Original SVG"
              data-testid="original-svg-preview"
              className="max-w-full max-h-[400px] object-contain w-auto h-auto animate-scale-in"
            />
          ) : embroideryPreview ? (
            <div className="text-center">
              <p className="text-sm text-text-muted">
                {isTextOnlyEmbroidery ? 'Text embroidery design' : importedEmbroideryName ? `Imported ${importedEmbroideryName}` : 'Imported embroidery file'}
              </p>
              <p className="text-xs text-text-muted mt-1">
                {isTextOnlyEmbroidery ? 'No source image — generated from lettering' : 'No source image — previewing stitch data directly'}
              </p>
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
      <div className={`border border-border-subtle rounded-xl overflow-hidden bg-surface shadow-sm ${previewCanvasView === 'output' ? '' : 'hidden'}`}>
        <div className="px-4 py-2 border-b border-border-subtle bg-background flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-xs font-bold text-text-muted uppercase tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>
              {showEmbroideryPreview ? 'Embroidery Preview' : 'SVG Preview'}
            </h3>
          </div>
          {isUpdatingEmbroideryPreview ? (
            <span
              role="status"
              aria-live="polite"
              className="text-[10px] text-accent font-mono whitespace-nowrap"
              data-testid="embroidery-preview-updating"
            >
              Updating stitches…
            </span>
          ) : embroideryModernPreview ? (
            <span className="text-[10px] text-text-muted font-mono" data-testid="embroidery-preview-stats" data-preview-source={renderedSource}>
              {embroideryModernPreview.stitchCount.toLocaleString()} stitches &bull; {embroideryModernPreview.colorCount} {embroideryModernPreview.colorCount === 1 ? 'color' : 'colors'}
            </span>
          ) : embroideryStitchPlan && !isBlockedPreview && (
            <span className="text-[10px] text-text-muted font-mono" data-testid="embroidery-preview-stats" data-preview-source="legacy">
              {embroideryStitchPlan.stitchCount.toLocaleString()} stitches &bull; {new Set(embroideryStitchPlan.blocks.map(b => b.color)).size} {new Set(embroideryStitchPlan.blocks.map(b => b.color)).size === 1 ? 'color' : 'colors'}
            </span>
          )}
          {stats && (
            <span className="text-[10px] text-text-muted font-mono">
              {stats.pathCount} paths &bull; {stats.nodeCount} nodes &bull; {stats.processingTimeMs}ms
            </span>
          )}
        </div>
        {showEmbroideryPreview && (
          <PreviewSourceMetadata source={renderedSource} />
        )}
        {showEmbroideryPreview && previewDiagnostics && (
          <PreviewSourceDebugPanel diagnostics={previewDiagnostics} renderedSource={renderedSource} />
        )}
        <div className={`workspace-preview-stage p-4 flex items-center justify-center ${showEmbroideryPreview || (isProcessing && isEmbroideryMode) ? '' : 'bg-white'}`}>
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
                <p className="text-xs text-text-muted mt-0.5">{traceProgress?.detail ?? (isEmbroideryMode ? 'Detecting colors and tracing embroidery regions' : 'Analyzing image quality and tracing vector paths')}</p>
              </div>
              <ConversionProgress
                key={traceProgress?.startedAt ?? 'general'}
                isEmbroideryMode={isEmbroideryMode}
                traceProgress={traceProgress}
              />
            </div>
          ) : isBlockedPreview ? (
            <div className="w-full max-w-md rounded-lg border border-amber-300/70 bg-amber-50 px-5 py-4 text-center text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100" data-testid="embroidery-blocked-preview">
              <p className="text-sm font-semibold">Automatic embroidery preview is disabled for this source.</p>
              <p className="mt-2 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
                {previewDiagnostics?.reason || 'This image needs cleanup or manual digitizing before a machine preview would be meaningful.'}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-amber-800/80 dark:text-amber-200/80">
                Use a simplified embroidery-ready image, clean up the artwork first, or switch to Ink/Stitch Handoff for manual digitizing.
              </p>
            </div>
          ) : embroideryModernPreview ? (
            <div className={`w-full ${showWhiteThreadContrast ? 'white-thread-preview-contrast' : ''}`} data-testid="embroidery-modern-preview" data-preview-source={renderedSource}>
              <div
                className={`max-w-full max-h-[min(45vh,440px)] overflow-auto animate-scale-in mx-auto flex items-center justify-center [&_svg]:max-h-[min(45vh,440px)] [&_svg]:max-w-full [&_svg]:h-auto [&_svg]:w-auto ${renderedSource === 'source-faithful-line-art' || showWhiteThreadContrast ? 'bg-white' : ''}`}
                data-testid="embroidery-modern-preview-canvas"
                dangerouslySetInnerHTML={{ __html: modernPreviewSvg ?? embroideryModernPreview.svg }}
              />
              <p className="text-[10px] text-text-muted text-center mt-2 opacity-70">
                {renderedSource === 'modern-patch'
                  ? 'Cartoon trace preview — legacy export remains unchanged.'
                  : renderedSource === 'source-faithful-line-art'
                    ? 'Line-art stitch preview — PES export uses this same no-trim source-ink plan.'
                  : 'Modern logo stitch preview — machine export uses this logo trace.'}
              </p>
              {showWhiteThreadContrast && (
                <p className="text-[10px] text-text-muted text-center mt-1">
                  White stitches are shown in warm ivory for visibility; export uses your selected thread colors.
                </p>
              )}
            </div>
          ) : embroideryPreview && !embroideryStitchPlan ? (
            <div className="w-full" data-testid="embroidery-text-svg-preview" data-preview-source={renderedSource}>
              <div
                className="max-w-full max-h-[400px] overflow-auto animate-scale-in mx-auto flex items-center justify-center [&_svg]:max-h-[400px] [&_svg]:max-w-full [&_svg]:h-auto [&_svg]:w-auto"
                style={{ backgroundColor: fabricColor ?? '#ede8df' }}
              >
                <div
                  style={{
                    filter: textSvgPreviewNeedsContrast
                      ? 'drop-shadow(0 0 0.65px rgba(15, 23, 42, 0.9)) drop-shadow(0 1px 1px rgba(15, 23, 42, 0.45))'
                      : undefined,
                  }}
                  dangerouslySetInnerHTML={{ __html: embroideryPreview }}
                />
              </div>
              <p className="text-[10px] text-text-muted text-center mt-2 opacity-70">
                Text SVG preview — use Ink/Stitch handoff or review direct machine export before stitching.
              </p>
            </div>
          ) : embroideryStitchPlan ? (
            <div className="w-full">
              <div className="mb-2 flex justify-center gap-1" role="group" aria-label="Embroidery preview view">
                <button
                  type="button"
                  onClick={() => setStitchView('thread')}
                  aria-pressed={stitchView === 'thread'}
                  className={`rounded px-2 py-1 text-xs ${stitchView === 'thread' ? 'bg-accent text-white' : 'text-text-secondary hover:bg-surface'}`}
                >
                  Thread view
                </button>
                <button
                  type="button"
                  onClick={() => setStitchView('paths')}
                  aria-pressed={stitchView === 'paths'}
                  className={`rounded px-2 py-1 text-xs ${stitchView === 'paths' ? 'bg-accent text-white' : 'text-text-secondary hover:bg-surface'}`}
                >
                  Stitch paths
                </button>
              </div>
              <StitchPreview
                plan={embroideryStitchPlan}
                fabricColor={stitchView === 'thread' ? fabricColor ?? '#ede8df' : undefined}
                height={400}
                hideHeader
                viewMode={stitchView}
              />
              <p className="text-[10px] text-text-muted text-center mt-2 opacity-70">
                {stitchView === 'paths'
                  ? 'Stitch paths show the needle route that PES viewers display; line thickness does not represent sewn thread.'
                  : 'Thread view estimates the sewn appearance. Switch to Stitch paths to compare with a PES opened in Inkscape.'}
              </p>
            </div>
          ) : svgContent ? (
            <div
              className="max-w-full max-h-[400px] overflow-auto animate-scale-in [&_svg]:max-h-[400px] [&_svg]:max-w-full [&_svg]:h-auto [&_svg]:w-auto"
              dangerouslySetInnerHTML={{ __html: svgContent }}
            />
          ) : embroideryError && showEmbroideryPreview ? (
            <div role="alert" className="max-w-md rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-center text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
              {embroideryError}
            </div>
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

function svgToImageDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildSourcePreviewSvg(svg: string): string {
  try {
    const geometry = parseSvgGeometry(svg);
    const rootMatch = svg.match(/<svg\b([^>]*)>/i);
    if (!rootMatch) return svg;

    let attrs = rootMatch[1] ?? '';
    if (!/\sxmlns\s*=/i.test(attrs)) {
      attrs += ' xmlns="http://www.w3.org/2000/svg"';
    }
    if (!/\sviewBox\s*=/i.test(attrs)) {
      attrs += ` viewBox="${geometry.offsetX} ${geometry.offsetY} ${geometry.viewBoxWidth} ${geometry.viewBoxHeight}"`;
    }

    attrs = replaceOrAppendDimension(attrs, 'width', formatSvgNumber(geometry.viewBoxWidth));
    attrs = replaceOrAppendDimension(attrs, 'height', formatSvgNumber(geometry.viewBoxHeight));

    return svg.replace(rootMatch[0], `<svg${attrs}>`);
  } catch {
    return svg;
  }
}

function replaceOrAppendDimension(attrs: string, name: 'width' | 'height', value: string): string {
  const dimensionPattern = new RegExp(`\\s${name}\\s*=\\s*(["'])[^"']*\\1`, 'i');
  if (dimensionPattern.test(attrs)) {
    return attrs.replace(dimensionPattern, ` ${name}="${value}"`);
  }
  return `${attrs} ${name}="${value}"`;
}

function formatSvgNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/\.?0+$/, '');
}

function isLightHexColor(color?: string): boolean {
  const match = /^#([0-9a-f]{6})$/i.exec(color ?? '');
  if (!match) return true;
  const r = Number.parseInt(match[1].slice(0, 2), 16);
  const g = Number.parseInt(match[1].slice(2, 4), 16);
  const b = Number.parseInt(match[1].slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) >= 190;
}

function isNearWhiteHexColor(color?: string): boolean {
  const match = /^#([0-9a-f]{6})$/i.exec(color ?? '');
  if (!match) return false;
  const r = Number.parseInt(match[1].slice(0, 2), 16);
  const g = Number.parseInt(match[1].slice(2, 4), 16);
  const b = Number.parseInt(match[1].slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) >= 225
    && Math.max(r, g, b) - Math.min(r, g, b) <= 35;
}

function ConversionProgress({
  isEmbroideryMode,
  traceProgress,
}: {
  isEmbroideryMode: boolean;
  traceProgress?: EmbroideryTraceProgress | null;
}) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  useEffect(() => {
    const startedAt = traceProgress?.startedAt ?? Date.now();
    const interval = window.setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [traceProgress?.startedAt]);

  const percent = traceProgress
    ? Math.max(0, Math.min(100, Math.round((traceProgress.overallCompleted ?? traceProgress.completed) / Math.max(1, traceProgress.overallTotal ?? traceProgress.total) * 100)))
    : null;
  const stepPercent = traceProgress
    ? Math.max(0, Math.min(100, Math.round(traceProgress.completed / Math.max(1, traceProgress.total) * 100)))
    : null;
  const elapsedLabel = formatProgressTime(elapsedSeconds);

  return (
    <div className="w-72 max-w-full space-y-2" data-testid="conversion-progress">
      {traceProgress && <div
        role="progressbar"
        aria-label={isEmbroideryMode ? 'Embroidery preview conversion progress' : 'Conversion progress'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? 0}
        aria-valuetext={`${(traceProgress.overallCompleted ?? traceProgress.completed).toFixed(1)} of ${traceProgress.overallTotal ?? traceProgress.total} trace steps complete: ${traceProgress.detail}`}
        className="relative h-2 overflow-hidden rounded-full bg-accent/15"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-150 ease-linear"
          style={{ width: `${percent}%` }}
        />
      </div>}
      {traceProgress && traceProgress.total > 1 && <div className="space-y-1">
        <div className="h-1 overflow-hidden rounded-full bg-accent/10" role="progressbar" aria-label="Current tracing step progress" aria-valuemin={0} aria-valuemax={traceProgress.total} aria-valuenow={traceProgress.completed}>
          <div className="h-full rounded-full bg-purple-400 transition-[width] duration-150" style={{ width: `${stepPercent}%` }} />
        </div>
        <p className="text-center text-[10px] text-text-muted">{traceProgress.completed} of {traceProgress.total} parts of this step</p>
      </div>}
      <p className="text-center text-xs text-text-secondary" aria-live="off">
        {traceProgress ? `${percent}% of trace steps complete · ${elapsedLabel} elapsed` : `${elapsedLabel} elapsed`}
      </p>
    </div>
  );
}

function formatProgressTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function PreviewSourceMetadata({ source }: { source: EmbroideryPreviewSource }) {
  return (
    <span
      hidden
      data-testid="preview-source-indicator"
      data-preview-source={source}
      title="The output currently rendered in the preview panel"
    />
  );
}

function PreviewSourceDebugPanel({
  diagnostics,
  renderedSource,
}: {
  diagnostics: PreviewDiagnostics;
  renderedSource: EmbroideryPreviewSource;
}) {
  const rows: Array<[string, string]> = [
    ['rendered', renderedSource],
    ['decision', diagnostics.status],
    ['pipeline', diagnostics.recommendedPipeline],
    ['family', diagnostics.detectedFamily],
    ['beta verdict', diagnostics.betaVerdict],
    ['modern opt-in', diagnostics.modernOptIn ? 'on' : 'off'],
    ['modern payload', diagnostics.modernPreviewAvailable ? 'present' : 'none'],
    ['legacy stitches', diagnostics.legacyStitchCount?.toLocaleString() ?? '—'],
    ['modern stitches', diagnostics.modernStitchCount?.toLocaleString() ?? '—'],
  ];
  return (
    <details
      className="border-b border-border-subtle bg-background px-4 py-2 text-[10px] text-text-muted"
      data-testid="preview-source-debug"
      data-decision={diagnostics.status}
      data-rendered={renderedSource}
    >
      <summary className="w-fit cursor-pointer select-none font-semibold text-text-secondary hover:text-foreground">
        Debug details
      </summary>
      <div className="mt-2">
        <p className="font-mono text-text-secondary" data-testid="preview-source-reason">
          {diagnostics.reason}
        </p>
        {diagnostics.actionNeeded && (
          <p className="mt-1 font-semibold text-accent" data-testid="preview-source-action">
            Action: {diagnostics.actionNeeded}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 font-mono">
          {rows.map(([key, value]) => (
            <span key={key}>
              <span className="opacity-60">{key}:</span> {value}
            </span>
          ))}
        </div>
      </div>
    </details>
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
