'use client';

import { useState, useCallback } from 'react';
import ImageUpload from '@/components/ImageUpload';
import SettingsPanel from '@/components/SettingsPanel';
import PreviewPanel from '@/components/PreviewPanel';
import GcodeExport from '@/components/GcodeExport';
import type { ConversionResult } from '@/lib/types';
import { DEFAULT_SETTINGS } from '@/lib/types';
import type { ConversionSettings } from '@/lib/types';

export default function Home() {
  const [originalImage, setOriginalImage] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [settings, setSettings] = useState<ConversionSettings>(DEFAULT_SETTINGS);
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [stats, setStats] = useState<ConversionResult | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBeginnerGuide, setShowBeginnerGuide] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const handleImageSelected = useCallback((dataUrl: string, file: File) => {
    setOriginalImage(dataUrl);
    setFileName(file.name.replace(/\.[^.]+$/, ''));
    setSvgContent(null);
    setStats(null);
    setError(null);
  }, []);

  const handleConvert = async () => {
    if (!originalImage) return;

    setIsProcessing(true);
    setError(null);

    try {
      const response = await fetch('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageData: originalImage,
          settings,
        }),
      });

      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'Conversion failed');
      }

      setSvgContent(data.result.svg);
      setStats(data.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unknown error occurred');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownloadSvg = () => {
    if (!svgContent) return;
    const blob = new Blob([svgContent], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName || 'engraving'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReset = () => {
    setOriginalImage(null);
    setFileName('');
    setSvgContent(null);
    setStats(null);
    setError(null);
    setSettings(DEFAULT_SETTINGS);
  };

  const handleOptimizeForLaser = async () => {
    if (!originalImage || !stats) return;

    // Calculate optimized settings based on current conversion results
    const optimized = { ...settings };

    if (stats.nodeCount > 20000) {
      // Very complex — aggressive simplification
      optimized.pathSimplification = 9;
      optimized.detailLevel = 2;
      optimized.minFeatureSize = 15;
      optimized.despeckle = 12;
      optimized.smoothing = 3;
    } else if (stats.nodeCount > 10000) {
      // Complex — moderate simplification
      optimized.pathSimplification = 8;
      optimized.detailLevel = 3;
      optimized.minFeatureSize = 10;
      optimized.despeckle = 8;
      optimized.smoothing = 2;
    } else if (stats.nodeCount > 5000) {
      // Somewhat complex — light simplification
      optimized.pathSimplification = 7;
      optimized.detailLevel = 4;
      optimized.minFeatureSize = 8;
      optimized.despeckle = 5;
      optimized.smoothing = 2;
    }

    if (stats.pathCount > 500) {
      optimized.minFeatureSize = Math.max(optimized.minFeatureSize, 12);
      optimized.despeckle = Math.max(optimized.despeckle, 10);
    }

    setSettings(optimized);

    // Auto-reconvert with optimized settings
    setIsProcessing(true);
    setError(null);
    try {
      const response = await fetch('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageData: originalImage, settings: optimized }),
      });
      const data = await response.json();
      if (!data.success) throw new Error(data.error || 'Conversion failed');
      setSvgContent(data.result.svg);
      setStats(data.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unknown error occurred');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleEngraveWithShading = async () => {
    if (!originalImage) return;

    // Configure for multi-scan photo engraving that preserves shading
    const shaded: ConversionSettings = {
      ...settings,
      traceType: 'brightness_multi',
      multiScanColors: 12,
      multiScanStack: true,
      multiScanRemoveBackground: false,
      mode: 'fill',
      centerLine: false,
      thresholdMode: 'adaptive',
      smoothing: 1,
      detailLevel: 6,
      pathSimplification: 4,
      minFeatureSize: 2,
      despeckle: 1,
    };

    setSettings(shaded);

    setIsProcessing(true);
    setError(null);
    try {
      const response = await fetch('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageData: originalImage, settings: shaded }),
      });
      const data = await response.json();
      if (!data.success) throw new Error(data.error || 'Conversion failed');
      setSvgContent(data.result.svg);
      setStats(data.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unknown error occurred');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeepRelief = async () => {
    if (!originalImage) return;

    // Configure for 4-layer deep relief engraving (Atomm pattern)
    const relief: ConversionSettings = {
      ...settings,
      traceType: 'deep_relief',
      mode: 'fill',
      centerLine: false,
      smoothing: 1,
      detailLevel: 5,
      pathSimplification: 5,
      minFeatureSize: 4,
      despeckle: 2,
    };

    setSettings(relief);

    setIsProcessing(true);
    setError(null);
    try {
      const response = await fetch('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageData: originalImage, settings: relief }),
      });
      const data = await response.json();
      if (!data.success) throw new Error(data.error || 'Conversion failed');
      setSvgContent(data.result.svg);
      setStats(data.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unknown error occurred');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      {/* Header */}
      <header className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg className="w-8 h-8 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5" />
            </svg>
            <div>
              <h1 className="text-lg font-bold text-gray-900 dark:text-white">
                SVG Engraver Converter
              </h1>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Convert PNG images into clean, simplified, laser-ready SVG
              </p>
            </div>
          </div>
          {originalImage && (
            <button
              onClick={handleReset}
              className="text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            >
              Reset
            </button>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6">
        {!originalImage ? (
          /* ── Upload State ──────────────────────────────────── */
          <div className="max-w-xl mx-auto mt-16">
            <ImageUpload onImageSelected={handleImageSelected} />
            <div className="mt-8 p-4 bg-blue-50 dark:bg-blue-950 rounded-lg">
              <h3 className="text-sm font-medium text-blue-800 dark:text-blue-300 mb-2">
                How it works
              </h3>
              <ol className="text-xs text-blue-700 dark:text-blue-400 space-y-1 list-decimal list-inside">
                <li>Upload a raster image (PNG, JPG, BMP, WebP — max 10 MB)</li>
                <li>Choose a conversion mode — see the four options below</li>
                <li>Review the SVG preview and stats (paths, nodes, processing time)</li>
                <li>If the result is too complex, click <strong>Optimize for Laser</strong> to auto-simplify</li>
                <li>Download SVG for LightBurn, LaserGRBL, Inkscape, or xTool</li>
                <li>For advanced users: expand <strong>Advanced</strong> to fine-tune settings or export G-code</li>
              </ol>
            </div>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3 bg-white dark:bg-gray-900 border border-blue-200 dark:border-blue-800 rounded-lg">
                <h4 className="text-xs font-semibold text-blue-700 dark:text-blue-300 mb-1">
                  Convert to SVG
                </h4>
                <p className="text-[10px] text-gray-500 dark:text-gray-400">
                  Single-pass black &amp; white trace. Best for <strong>logos, text, clipart, and line art</strong>. Produces clean outlines or filled silhouettes ready for cutting or engraving.
                </p>
              </div>
              <div className="p-3 bg-white dark:bg-gray-900 border border-purple-200 dark:border-purple-800 rounded-lg">
                <h4 className="text-xs font-semibold text-purple-700 dark:text-purple-300 mb-1">
                  Engrave with Shading
                </h4>
                <p className="text-[10px] text-gray-500 dark:text-gray-400">
                  Multi-scan brightness trace producing <strong>12 grayscale layers</strong>. Vary laser power per layer to simulate continuous tone. Best for <strong>photo engraving</strong> — portraits, landscapes, detailed artwork.
                </p>
              </div>
              <div className="p-3 bg-white dark:bg-gray-900 border border-rose-200 dark:border-rose-800 rounded-lg">
                <h4 className="text-xs font-semibold text-rose-700 dark:text-rose-300 mb-1">
                  Deep Relief
                </h4>
                <p className="text-[10px] text-gray-500 dark:text-gray-400">
                  4 color-coded depth layers with preset power/speed values. Each layer carves progressively deeper. Best for <strong>3D relief carving</strong> in wood, acrylic, or MDF.
                </p>
              </div>
              <div className="p-3 bg-white dark:bg-gray-900 border border-amber-200 dark:border-amber-800 rounded-lg">
                <h4 className="text-xs font-semibold text-amber-700 dark:text-amber-300 mb-1">
                  Optimize for Laser
                </h4>
                <p className="text-[10px] text-gray-500 dark:text-gray-400">
                  Appears after any conversion if the result is complex (&gt;5,000 nodes or &gt;200 paths). <strong>Auto-reduces complexity</strong> by increasing simplification and despeckle — fewer nodes means faster, cleaner cuts.
                </p>
              </div>
            </div>

            {/* ── Complete Novice Guide ──────────────────────── */}
            <div className="mt-6">
              <button
                onClick={() => setShowBeginnerGuide(!showBeginnerGuide)}
                className="w-full flex items-center justify-between p-3 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg hover:bg-green-100 dark:hover:bg-green-900 transition-colors"
              >
                <span className="text-sm font-medium text-green-800 dark:text-green-300">
                  New to laser engraving? Start here
                </span>
                <svg
                  className={`w-4 h-4 text-green-600 transition-transform ${showBeginnerGuide ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {showBeginnerGuide && (
                <div className="mt-2 p-5 bg-white dark:bg-gray-900 border border-green-200 dark:border-green-800 rounded-lg space-y-5">
                  {/* What is SVG? */}
                  <div>
                    <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-1">
                      What is an SVG?
                    </h4>
                    <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                      SVG (Scalable Vector Graphics) is a file format that describes images using mathematical lines and curves instead of pixels. Unlike a photo (PNG/JPG), an SVG can be scaled to any size without getting blurry. Laser cutters and engravers need vector files like SVG because they follow <strong>paths</strong> — the laser traces along these paths to cut or engrave your material.
                    </p>
                  </div>

                  {/* Why can't I just use a photo? */}
                  <div>
                    <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-1">
                      Why can&apos;t I just use a photo directly?
                    </h4>
                    <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                      Photos are made of millions of colored dots (pixels). A laser doesn&apos;t know how to &ldquo;follow&rdquo; pixels — it needs clean lines and shapes. This tool <strong>traces</strong> your photo into simple black-and-white vector paths that the laser can follow. Think of it like tracing a coloring book outline over a photograph.
                    </p>
                  </div>

                  {/* Key terms */}
                  <div>
                    <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-2">
                      Key terms you&apos;ll see
                    </h4>
                    <dl className="text-xs text-gray-600 dark:text-gray-400 space-y-2">
                      <div>
                        <dt className="font-medium text-gray-700 dark:text-gray-300">Threshold</dt>
                        <dd className="ml-3">The brightness cutoff that decides what becomes black (engraved) vs. white (skipped). Slide it left to engrave more area, right to engrave less.</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-gray-700 dark:text-gray-300">Paths &amp; Nodes</dt>
                        <dd className="ml-3">A path is one continuous line or shape. Nodes are the points along that path. Fewer nodes = cleaner, faster engraving. Too many nodes can make the laser stutter.</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-gray-700 dark:text-gray-300">Outline vs. Filled</dt>
                        <dd className="ml-3"><strong>Outline</strong> traces just the edges — good for cutting shapes out. <strong>Filled</strong> makes solid black areas — good for engraving logos and artwork onto surfaces.</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-gray-700 dark:text-gray-300">Despeckle</dt>
                        <dd className="ml-3">Removes tiny dots and noise from the trace. Photos often have speckles that would cause the laser to make tiny, useless burns. Crank this up for cleaner results.</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-gray-700 dark:text-gray-300">DPI (Dots Per Inch)</dt>
                        <dd className="ml-3">Controls how detailed the conversion is. 96 is fine for most work. You rarely need to change this unless your laser software specifies a different value.</dd>
                      </div>
                    </dl>
                  </div>

                  {/* Your first engraving */}
                  <div>
                    <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-1">
                      Your first engraving — step by step
                    </h4>
                    <ol className="text-xs text-gray-600 dark:text-gray-400 space-y-1.5 list-decimal list-inside leading-relaxed">
                      <li><strong>Pick a simple image.</strong> Start with a high-contrast logo or black-and-white clipart. Photos are harder — save those for later.</li>
                      <li><strong>Upload it above.</strong> Drag it onto the upload area or click to browse.</li>
                      <li><strong>Leave settings at defaults.</strong> The defaults work well for simple images. You can always tweak later.</li>
                      <li><strong>Click &ldquo;Convert to SVG.&rdquo;</strong> Check the preview — the right panel shows what the laser will actually trace.</li>
                      <li><strong>Look at the stats.</strong> Under 500 paths and 5,000 nodes is ideal. If the numbers are higher, increase Path Simplification or Despeckle.</li>
                      <li><strong>Download the SVG.</strong> Open it in your laser software (LightBurn, LaserGRBL, xTool Creative Space, etc.).</li>
                      <li><strong>Set power and speed in your laser software.</strong> This tool makes the SVG — your laser software controls the machine settings like power, speed, and material type.</li>
                      <li><strong>Do a test run.</strong> Always test on scrap material first. Adjust the threshold or simplification if the result isn&apos;t right, then re-convert.</li>
                    </ol>
                  </div>

                  {/* Common mistakes */}
                  <div>
                    <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-1">
                      Common beginner mistakes
                    </h4>
                    <ul className="text-xs text-gray-600 dark:text-gray-400 space-y-1 leading-relaxed">
                      <li>&bull; <strong>Using a low-quality image.</strong> Blurry or tiny images produce messy traces. Use the highest resolution you have.</li>
                      <li>&bull; <strong>Skipping the preview.</strong> Always check the SVG preview before downloading. If it looks messy here, it&apos;ll look messy on your material.</li>
                      <li>&bull; <strong>Too many nodes.</strong> If the stats show thousands of nodes, the laser will be slow and may stutter. Increase Path Simplification.</li>
                      <li>&bull; <strong>Wrong output size.</strong> Measure your workpiece and set the width/height to match. You can use mm or inches.</li>
                      <li>&bull; <strong>Setting laser power here.</strong> This tool only creates the SVG file. Power, speed, and material settings are configured in your laser software, not here.</li>
                    </ul>
                  </div>

                  {/* What this tool does NOT do */}
                  <div className="p-3 bg-gray-50 dark:bg-gray-800 rounded-md">
                    <h4 className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                      What this tool does vs. what your laser software does
                    </h4>
                    <div className="grid grid-cols-2 gap-3 text-[10px] text-gray-500 dark:text-gray-400">
                      <div>
                        <p className="font-medium text-gray-700 dark:text-gray-300 mb-0.5">This tool (SVG Engraver Converter)</p>
                        <ul className="space-y-0.5">
                          <li>&#10003; Convert image to clean vector paths</li>
                          <li>&#10003; Remove noise and simplify shapes</li>
                          <li>&#10003; Set physical dimensions (mm/in)</li>
                          <li>&#10003; Choose outline vs. filled mode</li>
                          <li>&#10003; Download laser-ready SVG</li>
                        </ul>
                      </div>
                      <div>
                        <p className="font-medium text-gray-700 dark:text-gray-300 mb-0.5">Your laser software (LightBurn, etc.)</p>
                        <ul className="space-y-0.5">
                          <li>&#10003; Set laser power and speed</li>
                          <li>&#10003; Choose material presets</li>
                          <li>&#10003; Position design on the bed</li>
                          <li>&#10003; Configure cut vs. engrave layers</li>
                          <li>&#10003; Send job to the machine</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ── Editor State ──────────────────────────────────── */
          <div className="space-y-6">
            {/* ── Basic Section ──────────────────────────────── */}
            <section>
              <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-3">Basic</h2>

              {/* Action Buttons */}
              <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-3 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={handleConvert}
                    disabled={isProcessing}
                    className="px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 rounded-lg transition-colors"
                    aria-label={isProcessing ? 'Converting image' : 'Convert to SVG'}
                    title="Single-pass trace — best for logos, text, and line art"
                  >
                    {isProcessing ? 'Converting...' : 'Convert to SVG'}
                  </button>

                  <button
                    onClick={handleEngraveWithShading}
                    disabled={isProcessing}
                    className="px-5 py-2 text-sm font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 dark:text-purple-400 dark:bg-purple-900/30 dark:hover:bg-purple-900/50 border border-purple-300 dark:border-purple-700 rounded-lg transition-colors"
                    aria-label="Engrave with shading preserved"
                    title="12 grayscale layers — best for photo engraving with tonal depth"
                  >
                    Engrave with Shading
                  </button>

                  <button
                    onClick={handleDeepRelief}
                    disabled={isProcessing}
                    className="px-5 py-2 text-sm font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 dark:text-rose-400 dark:bg-rose-900/30 dark:hover:bg-rose-900/50 border border-rose-300 dark:border-rose-700 rounded-lg transition-colors"
                    aria-label="Deep relief 3D engraving with 4 layers"
                    title="4 depth layers with power/speed presets — best for 3D carving in wood or acrylic"
                  >
                    Deep Relief
                  </button>

                  {svgContent && stats && (stats.nodeCount > 5000 || stats.pathCount > 200) && (
                    <button
                      onClick={handleOptimizeForLaser}
                      disabled={isProcessing}
                      className="px-5 py-2 text-sm font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 dark:text-amber-400 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 border border-amber-300 dark:border-amber-700 rounded-lg transition-colors"
                      aria-label="Optimize for laser engraving"
                      title="Auto-simplify complex results — reduces nodes and paths for faster engraving"
                    >
                      Optimize for Laser
                    </button>
                  )}

                  {svgContent && (
                    <button
                      onClick={handleDownloadSvg}
                      className="px-5 py-2 text-sm font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 dark:text-blue-400 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 rounded-lg transition-colors"
                      aria-label="Download SVG file"
                    >
                      Download SVG
                    </button>
                  )}

                  {stats && (
                    <span className="ml-auto text-xs text-gray-500 dark:text-gray-400 hidden sm:inline">
                      {stats.pathCount} paths &bull; {stats.nodeCount.toLocaleString()} nodes &bull; {stats.processingTimeMs}ms
                    </span>
                  )}
                </div>

                {/* Inline help — which button to choose */}
                {!svgContent && (
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    <strong>Which to choose?</strong>
                    {' '}<span className="text-blue-600 dark:text-blue-400">Convert to SVG</span> for logos &amp; line art.
                    {' '}<span className="text-purple-600 dark:text-purple-400">Engrave with Shading</span> for photos with tonal gradients.
                    {' '}<span className="text-rose-600 dark:text-rose-400">Deep Relief</span> for 3D carving with depth layers.
                  </p>
                )}
              </div>

              {/* Error */}
              {error && (
                <div className="mt-4 p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg">
                  <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
                </div>
              )}

              {/* Preview */}
              <div className="mt-4">
                <PreviewPanel
                  originalImage={originalImage}
                  svgContent={svgContent}
                  isProcessing={isProcessing}
                  stats={stats}
                />
              </div>

              {/* Deep Relief Layer Legend */}
              {svgContent && settings.traceType === 'deep_relief' && (
                <div className="mt-4 p-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg">
                  <h3 className="text-sm font-medium text-gray-800 dark:text-gray-200 mb-3">
                    Deep Relief Layers — Engrave in order 1 → 4
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                    Each layer targets a different brightness band. Darkest areas accumulate the most passes, creating 3D depth. Adjust power/speed in your laser software to match your material.
                  </p>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {[
                      { label: '1 — Light Pass', color: '#3b82f6', range: '16–245', power: 25, speed: 550 },
                      { label: '2 — Mid Tones', color: '#ef4444', range: '16–130', power: 25, speed: 450 },
                      { label: '3 — Dark Areas', color: '#22c55e', range: '0–65', power: 30, speed: 450 },
                      { label: '4 — Deepest Cut', color: '#a855f7', range: '0–25', power: 50, speed: 175 },
                    ].map((l) => (
                      <div key={l.label} className="flex items-start gap-2 p-2 bg-gray-50 dark:bg-gray-800 rounded-md">
                        <span className="w-3 h-3 rounded-sm mt-0.5 shrink-0" style={{ backgroundColor: l.color }} />
                        <div className="text-xs">
                          <p className="font-medium text-gray-700 dark:text-gray-300">{l.label}</p>
                          <p className="text-gray-500 dark:text-gray-400">Gray {l.range}</p>
                          <p className="text-gray-500 dark:text-gray-400">Power {l.power} · Speed {l.speed}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick Tips — contextual based on trace type */}
              {svgContent && stats && (
                <div className="mt-4 p-4 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg">
                  <h3 className="text-sm font-medium text-amber-800 dark:text-amber-300 mb-2">
                    {settings.traceType === 'deep_relief' ? 'Deep Relief Tips' : settings.traceType === 'brightness_multi' ? 'Shading Tips' : 'Optimization Tips'}
                  </h3>
                  <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1">
                    {/* Standard trace tips */}
                    {settings.traceType === 'brightness' && (
                      <>
                        {stats.nodeCount > 5000 && (
                          <li>&bull; High node count ({stats.nodeCount.toLocaleString()}). Click <strong>Optimize for Laser</strong> or expand Advanced to increase Path Simplification.</li>
                        )}
                        {stats.pathCount > 500 && (
                          <li>&bull; Many paths ({stats.pathCount.toLocaleString()}). Increase Min Feature Size in Advanced settings to remove tiny details the laser can&apos;t reproduce.</li>
                        )}
                        {stats.nodeCount <= 5000 && stats.pathCount <= 500 && (
                          <li>&bull; Good complexity — {stats.pathCount} paths, {stats.nodeCount.toLocaleString()} nodes. Should engrave efficiently.</li>
                        )}
                        <li>&bull; Want tonal depth? Try <strong>Engrave with Shading</strong> for photo-quality grayscale layers.</li>
                        <li>&bull; Need 3D carving? Try <strong>Deep Relief</strong> for multi-pass depth layers with preset laser settings.</li>
                      </>
                    )}
                    {/* Shading trace tips */}
                    {settings.traceType === 'brightness_multi' && (
                      <>
                        <li>&bull; This SVG contains <strong>12 grayscale layers</strong>. Each layer should be engraved at a different power level in your laser software.</li>
                        <li>&bull; Lightest layers (near white) need very low power. Darkest layers need higher power.</li>
                        <li>&bull; In LightBurn: import the SVG, then assign each gray fill a different power/speed in the Cuts/Layers panel.</li>
                        <li>&bull; Start with a test piece — adjust power per layer until the tonal range looks right on your material.</li>
                        <li>&bull; Hardwood and leather show the most contrast. Light-colored materials work best.</li>
                      </>
                    )}
                    {/* Deep relief tips */}
                    {settings.traceType === 'deep_relief' && (
                      <>
                        <li>&bull; This SVG contains <strong>4 depth layers</strong> (see legend above). Engrave them in order: Layer 1 first, Layer 4 last.</li>
                        <li>&bull; Each layer includes suggested <strong>Power</strong> and <strong>Speed</strong> values — adjust for your specific machine and material.</li>
                        <li>&bull; The color coding (blue → red → green → purple) helps you identify layers in your laser software.</li>
                        <li>&bull; For deeper relief, run Layers 3–4 with multiple passes. Increase power gradually to avoid charring.</li>
                        <li>&bull; Best materials: softwood (basswood, pine), MDF, thick acrylic. Avoid thin or brittle materials.</li>
                      </>
                    )}
                    <li>&bull; Always test on scrap material before your final piece.</li>
                  </ul>
                </div>
              )}
            </section>

            {/* ── Advanced Section (collapsible) ─────────────── */}
            <section>
              <button
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="w-full flex items-center justify-between mb-3"
              >
                <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Advanced</h2>
                <svg
                  className={`w-4 h-4 text-gray-400 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {showAdvanced && (
                <div className="space-y-4">
                  {/* Settings */}
                  <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">Settings</h3>
                      <button
                        onClick={() => setSettings(DEFAULT_SETTINGS)}
                        className="text-xs text-blue-600 hover:text-blue-800"
                      >
                        Reset defaults
                      </button>
                    </div>
                    <SettingsPanel settings={settings} onChange={setSettings} />
                  </div>

                  {/* G-code Export */}
                  <GcodeExport svgContent={svgContent} />
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
