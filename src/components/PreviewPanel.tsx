'use client';

interface PreviewPanelProps {
  originalImage: string | null;
  svgContent: string | null;
  isProcessing: boolean;
  stats: {
    pathCount: number;
    nodeCount: number;
    width: number;
    height: number;
    processingTimeMs: number;
  } | null;
}

export default function PreviewPanel({
  originalImage,
  svgContent,
  isProcessing,
  stats,
}: PreviewPanelProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Original Image */}
      <div className="border border-border-subtle rounded-xl overflow-hidden bg-surface shadow-sm">
        <div className="px-4 py-2 border-b border-border-subtle bg-background">
          <h3 className="text-xs font-bold text-text-muted uppercase tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>Original Image</h3>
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
      </div>

      {/* SVG Preview */}
      <div className="border border-border-subtle rounded-xl overflow-hidden bg-surface shadow-sm">
        <div className="px-4 py-2 border-b border-border-subtle bg-background flex items-center justify-between">
          <h3 className="text-xs font-bold text-text-muted uppercase tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>SVG Preview</h3>
          {stats && (
            <span className="text-[10px] text-text-muted font-mono">
              {stats.pathCount} paths &bull; {stats.nodeCount} nodes &bull; {stats.processingTimeMs}ms
            </span>
          )}
        </div>
        <div className="p-4 flex items-center justify-center min-h-[300px] bg-white">
          {isProcessing ? (
            <div className="flex flex-col items-center gap-4">
              <div className="relative h-12 w-12">
                <div className="absolute inset-0 rounded-full border-2 border-accent/20" />
                <div className="absolute inset-0 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                <div className="absolute inset-2 rounded-full border-2 border-rose-400 border-b-transparent animate-spin" style={{ animationDirection: 'reverse', animationDuration: '0.8s' }} />
              </div>
              <div className="text-center">
                <p className="text-sm font-semibold text-foreground">Converting...</p>
                <p className="text-xs text-text-muted mt-0.5">Tracing vector paths from your image</p>
              </div>
            </div>
          ) : svgContent ? (
            <div
              className="max-w-full max-h-[400px] overflow-auto animate-scale-in"
              dangerouslySetInnerHTML={{ __html: svgContent }}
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
