'use client';

import { useState, useCallback, useMemo, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import ImageUpload from '@/components/ImageUpload';
import SettingsPanel from '@/components/SettingsPanel';
import PreviewPanel from '@/components/PreviewPanel';
import type { EmbroideryModernPreview, PreviewDiagnostics } from '@/components/PreviewPanel';
import type { EmbroideryTraceProgress } from '@/lib/embroidery/trace-progress';
import GcodeExport from '@/components/GcodeExport';
import EmbroideryExport from '@/components/EmbroideryExport';
import LaserSetupWizard from '@/components/LaserSetupWizard';
import LightBurnExport from '@/components/LightBurnExport';
import { readPes, readDst } from '@/lib/processing/embroidery-reader';
import { stitchPlanToSvg } from '@/lib/processing/stitch';
import type { StitchPlan } from '@/lib/processing/stitch';
import type { BetaHarnessVerdict } from '@/lib/embroidery/beta-harness-gate';
import type { ConversionResult } from '@/lib/types';
import { DEFAULT_SETTINGS, DEFAULT_LASER_SETUP, generateDeepReliefLayers } from '@/lib/types';
import type { ConversionSettings, LaserSetupInputs, RefinedRecommendation } from '@/lib/types';
import { generateLayerRecommendations, generateRecommendation } from '@/lib/laser-recommender';
import { resolveSvgUpload } from '@/lib/svg-upload';

const EMBROIDERY_SAMPLE_IMAGES: Array<{ src: string; label: string; artworkHint?: 'logo' }> = [
  { src: '/samples/wildflower.png', label: 'Wildflower' },
  { src: '/samples/mountain-badge.png', label: 'Mountain Badge', artworkHint: 'logo' },
  { src: '/samples/sailboat.png', label: 'Sailboat' },
];

export default function Home() {
  const [originalImage, setOriginalImage] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [sampleArtworkHint, setSampleArtworkHint] = useState<'logo' | null>(null);
  const [settings, setSettings] = useState<ConversionSettings>(DEFAULT_SETTINGS);
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [stats, setStats] = useState<ConversionResult | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);
  const [embroideryOutputWarning, setEmbroideryOutputWarning] = useState<string | null>(null);
  const [showBeginnerGuide, setShowBeginnerGuide] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [workflowMode, setWorkflowMode] = useState<'laser' | 'embroidery'>('embroidery');
  const [deepReliefLayerCount, setDeepReliefLayerCount] = useState(4);
  const [lastUsedTraceType, setLastUsedTraceType] = useState<ConversionSettings['traceType']>(DEFAULT_SETTINGS.traceType);
  const [lastUsedLayerCount, setLastUsedLayerCount] = useState(4);
  const [embroideryPreview, setEmbroideryPreview] = useState<string | null>(null);
  const [embroideryStitchPlan, setEmbroideryStitchPlan] = useState<StitchPlan | null>(null);
  const [embroideryProcessing, setEmbroideryProcessing] = useState(false);
  const [embroideryTraceProgress, setEmbroideryTraceProgress] = useState<EmbroideryTraceProgress | null>(null);
  const [embroideryTraceError, setEmbroideryTraceError] = useState<string | null>(null);
  const [embroideryFabricColor, setEmbroideryFabricColor] = useState('#ede8df');
  // Modern logo-flat preview payload. When set, the preview panel renders the modern
  // filled preview (and its stitch count) instead of the legacy stitch-plan preview.
  const [embroideryModernPreview, setEmbroideryModernPreview] = useState<EmbroideryModernPreview | null>(null);
  // Operator-facing preview-routing diagnosis (status/reason/action + inputs) shown in
  // the preview panel's source indicator and debug panel.
  const [embroideryPreviewDiagnostics, setEmbroideryPreviewDiagnostics] = useState<PreviewDiagnostics | null>(null);
  // Canonical logo-flat beta verdict (decision matrix). Drives whether the logo-flat
  // preview may route to the modern output. Defaults to 'unknown' (legacy preview).
  const [logoFlatBetaVerdict, setLogoFlatBetaVerdict] = useState<BetaHarnessVerdict>('unknown');
  const [directImportPlan, setDirectImportPlan] = useState<StitchPlan | null>(null);
  const [directImportName, setDirectImportName] = useState<string>('');
  const [directImportStatus, setDirectImportStatus] = useState<string | null>(null);
  const [textOnlyEmbroidery, setTextOnlyEmbroidery] = useState(false);
  const [laserInputs, setLaserInputs] = useState<LaserSetupInputs>(DEFAULT_LASER_SETUP);

  const handleEmbroideryStitchPlanChange = useCallback((plan: StitchPlan | null) => {
    setEmbroideryStitchPlan(plan);
    setEmbroideryOutputWarning(plan && plan.stitchCount <= 0
      ? 'Embroidery conversion produced no stitches. Export is blocked; simplify or flatten the source artwork and upload it again.'
      : null);
  }, []);

  const handleEmbroideryModernPreviewChange = useCallback((preview: EmbroideryModernPreview | null) => {
    setEmbroideryModernPreview(preview);
    setEmbroideryOutputWarning(preview && preview.stitchCount <= 0
      ? 'Embroidery conversion produced no stitches. Export is blocked; simplify or flatten the source artwork and upload it again.'
      : null);
  }, []);

  const embroideryExportPanel = workflowMode === 'embroidery' ? (
    <div className="mt-4">
      <EmbroideryExport svgContent={textOnlyEmbroidery ? null : svgContent} imageData={textOnlyEmbroidery ? null : originalImage} fileName={directImportName || fileName} defaultOpen startWithText={textOnlyEmbroidery} initialPlan={textOnlyEmbroidery ? null : directImportPlan} onColorSvgChange={setEmbroideryPreview} onStitchPlanChange={handleEmbroideryStitchPlanChange} onProcessingChange={setEmbroideryProcessing} onTraceProgressChange={setEmbroideryTraceProgress} onTraceErrorChange={setEmbroideryTraceError} onFabricColorChange={setEmbroideryFabricColor} onModernPreviewChange={handleEmbroideryModernPreviewChange} onPreviewDiagnosticsChange={setEmbroideryPreviewDiagnostics} logoFlatBetaVerdict={logoFlatBetaVerdict} sampleArtworkHint={sampleArtworkHint} />
    </div>
  ) : null;
  const showTextOnlyEditorFirst = workflowMode === 'embroidery' && textOnlyEmbroidery;

  // Fetch the canonical logo-flat beta verdict once so the embroidery preview can
  // route logo-flat to the modern output when the decision matrix says beta-ready.
  useEffect(() => {
    let cancelled = false;
    fetch('/api/embroidery/beta-verdict')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { verdict?: BetaHarnessVerdict } | null) => {
        if (!cancelled && data?.verdict) setLogoFlatBetaVerdict(data.verdict);
      })
      .catch(() => {
        /* keep default 'unknown' (legacy preview) on failure */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!textOnlyEmbroidery) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById('text-only-embroidery-editor')?.scrollIntoView({
        block: 'center',
        behavior: 'auto',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [textOnlyEmbroidery]);

  // Refined per-layer recommendations based on wizard inputs
  const layerRecs = useMemo(() => {
    return generateLayerRecommendations(laserInputs, lastUsedLayerCount);
  }, [laserInputs, lastUsedLayerCount]);

  // Overall recommendation for G-code export pre-fill
  const overallRec = useMemo(() => {
    const hasInput = laserInputs.material !== 'unknown' || laserInputs.laserType !== 'unknown';
    if (!hasInput) return null;
    return generateRecommendation(laserInputs);
  }, [laserInputs]);

  const laserProfile: 'falcon' | 'general' = (
    laserInputs.laserType === 'falcon' || laserInputs.laserType === 'falcon2' || laserInputs.laserType === 'falcon2pro'
  ) ? 'falcon' : 'general';
  /** Handle embroidery file import from the upload page (no image required). */
  const handleEmbroideryImport = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDirectImportStatus(null);
    const ext = file.name.split('.').pop()?.toLowerCase();
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = new Uint8Array(reader.result as ArrayBuffer);
        let plan: StitchPlan | null = null;
        if (ext === 'pes') plan = readPes(data);
        else if (ext === 'dst') plan = readDst(data);
        if (plan && plan.stitchCount > 0) {
          setDirectImportPlan(plan);
          setDirectImportName(file.name.replace(/\.[^.]+$/, ''));
          setEmbroideryPreview(stitchPlanToSvg(plan));
          setEmbroideryStitchPlan(plan);
          setEmbroideryModernPreview(null);
          setEmbroideryPreviewDiagnostics(null);
          setDirectImportStatus(`Imported ${file.name}: ${plan.stitchCount.toLocaleString()} stitches, ${plan.blocks.length} color(s)`);
          setTextOnlyEmbroidery(false);
          setWorkflowMode('embroidery');
        } else {
          setDirectImportStatus(plan ? 'Failed to import: this file contains no stitches.' : 'Unsupported file format.');
        }
      } catch {
        setDirectImportStatus('Failed to read file — it may be corrupted or in an unsupported format.');
      }
    };
    reader.onerror = () => {
      setDirectImportStatus('Failed to read file — it may be corrupted or in an unsupported format.');
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  }, []);

  const handleImageSelected = useCallback((imageData: string, file: File, artworkHint?: 'logo') => {
    const isSvg = file.type === 'image/svg+xml'
      || file.name.toLowerCase().endsWith('.svg')
      || imageData.startsWith('data:image/svg+xml')
      || imageData.trimStart().startsWith('<svg');
    const resolvedSvg = isSvg
      ? resolveSvgUpload(imageData)
      : { svgText: null, rasterImageData: null, warning: null };

    setOriginalImage(resolvedSvg.warning ? null : (resolvedSvg.rasterImageData ?? (resolvedSvg.svgText ? null : imageData)));
    setFileName(file.name.replace(/\.[^.]+$/, ''));
    setSampleArtworkHint(artworkHint ?? null);
    setSvgContent(resolvedSvg.svgText);
    setUploadWarning(resolvedSvg.warning);
    setStats(null);
    setError(null);
    setDirectImportPlan(null);
    setDirectImportName('');
    setDirectImportStatus(null);
    setEmbroideryPreview(null);
    setEmbroideryTraceError(null);
    setEmbroideryStitchPlan(null);
    setEmbroideryModernPreview(null);
    setEmbroideryPreviewDiagnostics(null);
    setEmbroideryOutputWarning(null);
    setTextOnlyEmbroidery(false);
  }, []);

  const handleConvert = async () => {
    if (!originalImage) return;

    // Preserve advanced settings so the Algorithm selector in Fine-Tune
    // controls what the Trace Image button actually runs.
    const traceSettings = {
      ...settings,
      deepReliefLayers: settings.traceType === 'deep_relief'
        ? deepReliefLayerCount
        : DEFAULT_SETTINGS.deepReliefLayers,
    };
    setSettings(traceSettings);
    setLastUsedTraceType(traceSettings.traceType);
    setLastUsedLayerCount(traceSettings.deepReliefLayers ?? deepReliefLayerCount);

    setIsProcessing(true);
    setError(null);

    try {
      const response = await fetch('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageData: originalImage,
          settings: traceSettings,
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
    setSampleArtworkHint(null);
    setSvgContent(null);
    setStats(null);
    setError(null);
    setUploadWarning(null);
    setSettings(DEFAULT_SETTINGS);
    setDirectImportPlan(null);
    setDirectImportName('');
    setEmbroideryPreview(null);
    setEmbroideryTraceError(null);
    setEmbroideryStitchPlan(null);
    setEmbroideryModernPreview(null);
    setEmbroideryPreviewDiagnostics(null);
    setEmbroideryOutputWarning(null);
    setTextOnlyEmbroidery(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  };

  const handleStartTextOnlyEmbroidery = () => {
    setTextOnlyEmbroidery(true);
    setWorkflowMode('embroidery');
    setFileName('text-embroidery');
    setOriginalImage(null);
    setSvgContent(null);
    setStats(null);
    setError(null);
    setDirectImportPlan(null);
    setDirectImportName('');
    setDirectImportStatus(null);
    setEmbroideryPreview(null);
    setEmbroideryTraceError(null);
    setEmbroideryStitchPlan(null);
    setEmbroideryModernPreview(null);
    setEmbroideryPreviewDiagnostics(null);
  };

  const handleOptimizeForLaser = async () => {
    if (!originalImage || !stats) return;

    // Calculate optimized settings based on current conversion results
    const optimized = { ...settings };

    // Keep the current trace type — simplify within whatever mode is active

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

  const handleDeepRelief = async () => {
    if (!originalImage) return;

    // Configure for N-layer deep relief engraving
    const relief: ConversionSettings = {
      ...DEFAULT_SETTINGS,
      traceType: 'deep_relief',
      deepReliefLayers: deepReliefLayerCount,
      mode: 'fill',
      centerLine: false,
      smoothing: 1,
      detailLevel: 5,
      pathSimplification: 5,
      minFeatureSize: 4,
      despeckle: 2,
    };

    setLastUsedTraceType('deep_relief');
    setLastUsedLayerCount(deepReliefLayerCount);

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
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="bg-surface/80 backdrop-blur-md border-b border-border-subtle sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleReset();
            }}
            className="flex items-center gap-3 rounded-lg transition-opacity hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-accent/40 focus:ring-offset-2 focus:ring-offset-surface"
            aria-label="Reset to upload screen"
            prefetch={false}
          >
            <div className="relative">
              <div className="absolute inset-0 bg-accent/20 rounded-lg blur-md" />
              <svg className="relative w-8 h-8 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
                {/* Laser emitter */}
                <rect x="9" y="1" width="6" height="4" rx="1" fill="currentColor" stroke="none" opacity={0.85} />
                {/* Focused beam */}
                <path strokeLinecap="round" d="M10.5 5L12 12M13.5 5L12 12" strokeWidth={1.2} />
                {/* Impact point glow */}
                <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
                {/* Trace path on surface */}
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 18c2-3 4-4 7-6m0 0c3 2 5 3 7 6" strokeWidth={1.5} />
                {/* Surface/workpiece */}
                <path strokeLinecap="round" d="M3 22h18" strokeWidth={1.8} />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-foreground" style={{ fontFamily: 'var(--font-display)' }}>
                LaserTrace
              </h1>
              <p className="text-[11px] text-text-muted tracking-wide uppercase">
                Image → Laser + Embroidery SVG
              </p>
            </div>
          </Link>
          {(originalImage || svgContent || directImportPlan || textOnlyEmbroidery) && (
            <button
              onClick={handleReset}
              className="text-sm text-text-muted hover:text-accent transition-colors"
            >
              Reset
            </button>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6">
        {!originalImage && !svgContent && !directImportPlan && !textOnlyEmbroidery ? (
          /* ── Upload State ──────────────────────────────────── */
          <div className="max-w-xl mx-auto mt-8 sm:mt-16 px-2 sm:px-0">
            <div className="animate-fade-up">
              <ImageUpload onImageSelected={handleImageSelected} />
            </div>

            {uploadWarning && (
              <div role="alert" className="mt-4 p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800/60 rounded-lg">
                <p className="text-sm font-medium text-amber-900 dark:text-amber-200">Upload needs attention</p>
                <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{uploadWarning}</p>
              </div>
            )}

            {/* ── Try a Sample ────────────────────────────────── */}
            <div className="mt-4 text-center animate-fade-up delay-1">
              <p className="text-xs text-text-muted mb-2">Or try a sample image:</p>
              <div className="flex flex-wrap justify-center gap-3">
                {EMBROIDERY_SAMPLE_IMAGES.map((sample) => (
                  <button
                    key={sample.label}
                    onClick={async () => {
                      const res = await fetch(sample.src);
                      const blob = await res.blob();
                      const reader = new FileReader();
                      reader.onload = () => {
                        const dataUrl = reader.result as string;
                        const file = new File([blob], sample.label.toLowerCase().replace(/ /g, '-') + '.png', { type: 'image/png' });
                        handleImageSelected(dataUrl, file, sample.artworkHint);
                      };
                      reader.readAsDataURL(blob);
                    }}
                    className="card-hover group flex flex-col items-center gap-1 p-2 rounded-lg border border-border-subtle bg-surface hover:border-accent/50 transition-colors"
                  >
                    <Image src={sample.src} alt={sample.label} width={48} height={48} className="w-12 h-12 object-contain rounded" />
                    <span className="text-[10px] text-text-muted group-hover:text-accent">{sample.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Direct embroidery file import */}
            <div className="mt-4 text-center animate-fade-up delay-1">
              <p className="text-xs text-text-muted mb-2">Have an embroidery file? Import it directly:</p>
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border-subtle bg-surface hover:border-accent/50 cursor-pointer transition-colors card-hover">
                <svg className="w-4 h-4 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"/></svg>
                <span className="text-xs text-text-muted">Import .pes or .dst</span>
                <input type="file" accept=".pes,.dst" onChange={handleEmbroideryImport} className="hidden" />
              </label>
              {directImportStatus && (
                <p role="status" aria-live="polite" className={`text-[10px] mt-2 ${directImportStatus.startsWith('Failed') || directImportStatus.startsWith('Unsupported') ? 'text-red-500' : 'text-emerald-600'}`}>
                  {directImportStatus}
                </p>
              )}
            </div>

            <div className="mt-4 text-center animate-fade-up delay-1">
              <p className="text-xs text-text-muted mb-2">No image? Create embroidery from lettering:</p>
              <button
                type="button"
                onClick={handleStartTextOnlyEmbroidery}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:border-indigo-400 transition-colors card-hover"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M8 7v10m8-10v10M6 17h4m4 0h4" /></svg>
                <span className="text-xs font-semibold">Create text embroidery</span>
              </button>
            </div>

            <div className="mt-8 p-4 bg-accent-soft rounded-xl border border-accent/10 animate-fade-up delay-2">
              <h3 className="text-sm font-semibold text-accent mb-2" style={{ fontFamily: 'var(--font-display)' }}>
                How it works
              </h3>
              <ol className="text-xs text-text-secondary space-y-1 list-decimal list-inside">
                <li>Upload an image (PNG, JPEG, WebP, BMP, or SVG — max 10 MB)</li>
                <li>Choose a conversion mode for raster images — SVG uploads are ready to preview and download</li>
                <li>LaserTrace checks image quality and auto-upscales low-resolution sources before tracing</li>
                <li>Review the SVG preview, quality report, and stats (paths, nodes, processing time)</li>
                <li>If the result is too complex, click <strong>Optimize for Laser</strong> to auto-simplify</li>
                <li>Download SVG — compatible with Inkscape, LightBurn, LaserGRBL, and xTool</li>
                <li>For embroidery: export an Ink/Stitch SVG, open it in Inkscape, run Params, then save PES, DST, JEF, VP3, or another machine format</li>
                <li>For advanced users: expand <strong>Fine-Tune &amp; Export</strong> to adjust settings, export G-code, or prepare embroidery files</li>
              </ol>
            </div>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
              <div className="card-hover p-3 bg-surface border border-blue-200 dark:border-blue-800/50 rounded-xl shadow-sm animate-fade-up delay-3">
                <h4 className="text-xs font-bold text-blue-600 dark:text-blue-400 mb-1 tracking-wide uppercase" style={{ fontFamily: 'var(--font-display)', fontSize: '10px' }}>
                  Trace Image
                </h4>
                <p className="text-[10px] text-text-muted leading-relaxed">
                  Default single-pass black &amp; white trace. Best for <strong>logos, text, clipart, and line art</strong>. Fine-Tune can switch this button to brightness multi-scan or Canny edge tracing.
                </p>
              </div>
              <div className="card-hover p-3 bg-surface border border-rose-200 dark:border-rose-800/50 rounded-xl shadow-sm animate-fade-up delay-4">
                <h4 className="text-xs font-bold text-rose-600 dark:text-rose-400 mb-1 tracking-wide uppercase" style={{ fontFamily: 'var(--font-display)', fontSize: '10px' }}>
                  Deep Relief
                </h4>
                <p className="text-[10px] text-text-muted leading-relaxed">
                  4–12 color-coded depth layers with preset power/speed values. Use the slider to control detail: <strong>4 layers</strong> for fast 3D carving, <strong>12 layers</strong> for smooth photo-quality gradients. Deep Relief SVGs open as named layers in Inkscape&apos;s Layers panel.
                </p>
              </div>
              <div className="card-hover p-3 bg-surface border border-amber-200 dark:border-amber-800/50 rounded-xl shadow-sm animate-fade-up delay-5">
                <h4 className="text-xs font-bold text-amber-600 dark:text-amber-400 mb-1 tracking-wide uppercase" style={{ fontFamily: 'var(--font-display)', fontSize: '10px' }}>
                  Optimize for Laser
                </h4>
                <p className="text-[10px] text-text-muted leading-relaxed">
                  Appears after a Trace Image if the result is complex (&gt;5,000 nodes or &gt;200 paths). <strong>Auto-reduces complexity</strong> by increasing simplification and despeckle — fewer nodes means faster, cleaner cuts.
                </p>
              </div>
              <div className="card-hover p-3 bg-surface border border-indigo-200 dark:border-indigo-800/50 rounded-xl shadow-sm animate-fade-up delay-6">
                <h4 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mb-1 tracking-wide uppercase" style={{ fontFamily: 'var(--font-display)', fontSize: '10px' }}>
                  Embroidery
                </h4>
                <p className="text-[10px] text-text-muted leading-relaxed">
                  Prepare an <strong>Ink/Stitch handoff SVG</strong> with hoop size, thread colors, stitch intent, and target machine format. Use Ink/Stitch in Inkscape to preview and export PES, DST, JEF, VP3, EXP, and more.
                </p>
              </div>
            </div>

            {/* ── Complete Novice Guide ──────────────────────── */}
            <div className="mt-6 animate-fade-up delay-6">
              <button
                onClick={() => setShowBeginnerGuide(!showBeginnerGuide)}
                className="w-full flex items-center justify-between p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/50 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
              >
                <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-300" style={{ fontFamily: 'var(--font-display)' }}>
                  New to laser engraving? Start here
                </span>
                <svg
                  className={`w-4 h-4 text-emerald-500 transition-transform duration-300 ${showBeginnerGuide ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {showBeginnerGuide && (
                <div className="animate-slide-down mt-2 p-4 bg-surface border border-emerald-200 dark:border-emerald-800/50 rounded-xl space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold text-foreground mb-1">The basics</h4>
                    <p className="text-xs text-text-secondary leading-relaxed">
                      Laser cutters follow <strong>vector paths</strong>, not pixels. This tool checks source quality, improves low-resolution images when useful, then traces your image into SVG paths the laser can follow. The SVG scales to any size without losing quality.
                    </p>
                  </div>

                  <div>
                    <h4 className="text-sm font-semibold text-foreground mb-1">Quick-start steps</h4>
                    <ol className="text-xs text-text-secondary space-y-1 list-decimal list-inside leading-relaxed">
                      <li>Upload a high-contrast image (logo or clipart works best to start)</li>
                      <li>For raster images, click <strong>Trace Image</strong> — SVG uploads open directly in the preview</li>
                      <li>Aim for under 500 paths / 5,000 nodes — use <strong>Optimize for Laser</strong> if too complex</li>
                      <li>Download the SVG and open it in your laser software (Inkscape, LightBurn, LaserGRBL, xTool, etc.)</li>
                      <li>Set power &amp; speed in your laser software, then test on scrap material first</li>
                    </ol>
                  </div>

                  <div>
                    <h4 className="text-sm font-semibold text-foreground mb-1">Key terms</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-text-secondary">
                      <div><strong className="text-foreground">Threshold</strong> — brightness cutoff for black vs. white</div>
                      <div><strong className="text-foreground">Paths/Nodes</strong> — fewer = cleaner, faster engraving</div>
                      <div><strong className="text-foreground">Despeckle</strong> — removes tiny noise dots</div>
                      <div><strong className="text-foreground">Outline</strong> — traces edges only (for cutting)</div>
                      <div><strong className="text-foreground">Filled</strong> — solid areas (for engraving)</div>
                      <div><strong className="text-foreground">DPI</strong> — metadata for pixel-to-size context</div>
                    </div>
                  </div>

                  <div className="p-3 bg-amber-50 dark:bg-amber-950/50 rounded-lg border border-amber-200/50 dark:border-amber-800/30">
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      <strong>Remember:</strong> LaserTrace creates SVG files compatible with Inkscape, LightBurn, LaserGRBL, and xTool. Power, speed, and material settings are configured in your laser software — not here.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ── Editor State ──────────────────────────────────── */
          <div className="space-y-6 animate-fade-in">
            {/* ── Basic Section ──────────────────────────────── */}
            <section>
              {/* ── Mode Selector Tabs ── */}
              <div className="flex gap-1 mb-4 bg-surface border border-border-subtle rounded-xl p-1 shadow-sm">
                <button
                  onClick={() => setWorkflowMode('laser')}
                  className={`flex-1 px-4 py-2.5 text-sm font-semibold rounded-lg transition-all ${
                    workflowMode === 'laser'
                      ? 'bg-accent text-white shadow-sm'
                      : 'text-text-muted hover:text-foreground hover:bg-background'
                  }`}
                >
                  <span className="flex items-center justify-center gap-2">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
                      <rect x="9" y="1" width="6" height="4" rx="1" fill="currentColor" stroke="none" opacity={0.85} />
                      <path strokeLinecap="round" d="M10.5 5L12 12M13.5 5L12 12" strokeWidth={1.2} />
                      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
                      <path strokeLinecap="round" d="M3 22h18" strokeWidth={1.8} />
                    </svg>
                    Laser Engraving
                  </span>
                </button>
                <button
                  onClick={() => setWorkflowMode('embroidery')}
                  className={`flex-1 px-4 py-2.5 text-sm font-semibold rounded-lg transition-all ${
                    workflowMode === 'embroidery'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-text-muted hover:text-foreground hover:bg-background'
                  }`}
                >
                  <span className="flex items-center justify-center gap-2">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" d="M12 2v6M12 8c-3 2-5 4-7 8M12 8c3 2 5 4 7 8" />
                      <path strokeLinecap="round" d="M5 16c2 2 4.5 4 7 4s5-2 7-4" />
                      <circle cx="12" cy="2" r="1" fill="currentColor" stroke="none" />
                    </svg>
                    Embroidery
                  </span>
                </button>
              </div>

              {/* ── Laser Engraving Options ── */}
              {workflowMode === 'laser' && (
                <div className="bg-surface border border-border-subtle rounded-xl px-4 py-3 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-start gap-2 sm:gap-3">
                    {originalImage && (
                      <>
                        <div className="flex flex-col items-center gap-1">
                          <button
                            onClick={handleConvert}
                            disabled={isProcessing}
                            className="btn-lift w-full px-3 sm:px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-accent hover:bg-accent-hover disabled:bg-gray-400 rounded-lg"
                            aria-label={isProcessing ? 'Converting image' : 'Trace Image'}
                            title="Trace with the current Fine-Tune settings; default is single-pass brightness"
                          >
                            {isProcessing ? 'Converting...' : 'Trace Image'}
                          </button>
                          <span className="text-[10px] text-text-muted text-center leading-tight">Logos, text,<br />line art</span>
                        </div>

                        <div className="flex flex-col items-center gap-1">
                          <button
                            onClick={handleDeepRelief}
                            disabled={isProcessing}
                            className="btn-lift w-full px-3 sm:px-5 py-2 text-xs sm:text-sm font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 dark:text-rose-400 dark:bg-rose-900/30 dark:hover:bg-rose-900/50 border border-rose-300 dark:border-rose-700 rounded-lg"
                            aria-label={`Deep relief engraving with ${deepReliefLayerCount} layers`}
                            title={`${deepReliefLayerCount} depth layers with power/speed presets`}
                          >
                            Deep Relief ({deepReliefLayerCount} layers)
                          </button>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-[10px] text-text-muted">Fast</span>
                            <input
                              type="range"
                              min={4}
                              max={12}
                              step={1}
                              value={deepReliefLayerCount}
                              onChange={(e) => setDeepReliefLayerCount(parseInt(e.target.value))}
                              className="w-20 h-1 accent-rose-500"
                              aria-label="Number of depth layers"
                            />
                            <span className="text-[10px] text-text-muted">Smooth</span>
                          </div>
                        </div>
                      </>
                    )}

                    {svgContent && stats && (stats.nodeCount > 5000 || stats.pathCount > 200) && lastUsedTraceType === 'brightness' && (
                      <div className="flex flex-col items-center gap-1">
                        <button
                          onClick={handleOptimizeForLaser}
                          disabled={isProcessing}
                          className="btn-lift w-full px-3 sm:px-5 py-2 text-xs sm:text-sm font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 dark:text-amber-400 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 border border-amber-300 dark:border-amber-700 rounded-lg"
                          aria-label="Optimize for laser engraving"
                          title="Auto-simplify complex results — reduces nodes and paths for faster engraving"
                        >
                          Optimize for Laser
                        </button>
                        <span className="text-[10px] text-text-muted text-center leading-tight">Too complex?<br />Auto-simplify</span>
                      </div>
                    )}

                    {svgContent && (
                      <>
                        <span className="hidden sm:block w-px h-6 bg-text-muted/30 mt-2" />
                        <div className="flex flex-col items-center gap-1">
                          <button
                            onClick={handleDownloadSvg}
                            className="btn-lift w-full px-3 sm:px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm"
                            aria-label="Download SVG file"
                          >
                            ⬇ Download SVG
                          </button>
                          <span className="text-[10px] text-text-muted text-center leading-tight">Save for Inkscape,<br />LightBurn, etc.</span>
                        </div>

                        {/* LightBurn Export */}
                        {workflowMode === 'laser' && (
                          <>
                            <span className="hidden sm:block w-px h-6 bg-text-muted/30 mt-2" />
                            <LightBurnExport
                              svgContent={svgContent}
                              laserInputs={laserInputs}
                              layerCount={lastUsedLayerCount}
                              fileName={fileName}
                            />
                          </>
                        )}
                      </>
                    )}

                    {stats && (
                      <span className="ml-auto text-xs text-text-muted hidden sm:inline font-mono mt-2">
                        {stats.pathCount} paths &bull; {stats.nodeCount.toLocaleString()} nodes &bull; {stats.processingTimeMs}ms
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Error */}
              {error && workflowMode === 'laser' && (
                <div className="mt-4 p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/50 rounded-xl">
                  <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
                </div>
              )}

              {embroideryOutputWarning && (
                <div role="alert" className="mt-4 p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800/60 rounded-lg">
                  <p className="text-sm font-medium text-amber-900 dark:text-amber-200">Conversion needs attention</p>
                  <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{embroideryOutputWarning}</p>
                </div>
              )}

              {showTextOnlyEditorFirst && embroideryExportPanel}

              {/* Preview */}
              <div className="mt-4">
                {workflowMode === 'embroidery' && !textOnlyEmbroidery && (
                  <div className="mb-2 flex justify-end">
                    <a
                      href="#embroidery-image-size"
                      onClick={(event) => {
                        event.preventDefault();
                        if (!document.getElementById('embroidery-design-width')) {
                          document.getElementById('embroidery-export-toggle')?.click();
                        }
                        window.setTimeout(() => {
                          const field = document.getElementById('embroidery-design-width');
                          field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          field?.focus({ preventScroll: true });
                        }, 0);
                      }}
                      className="rounded-lg border border-accent/40 bg-accent-soft/20 px-3 py-2 text-sm font-semibold text-accent hover:bg-accent-soft/40"
                    >
                      Change embroidery image size (mm) ↓
                    </a>
                  </div>
                )}
                <PreviewPanel
                  originalImage={originalImage}
                  svgContent={svgContent}
                  isProcessing={workflowMode === 'laser' ? isProcessing : embroideryProcessing}
                  traceProgress={workflowMode === 'embroidery' ? embroideryTraceProgress : null}
                  stats={workflowMode === 'laser' ? stats : null}
                  embroideryPreview={workflowMode === 'embroidery' ? embroideryPreview : null}
                  embroideryStitchPlan={workflowMode === 'embroidery' && !textOnlyEmbroidery ? embroideryStitchPlan : null}
                  embroideryModernPreview={workflowMode === 'embroidery' ? embroideryModernPreview : null}
                  previewDiagnostics={workflowMode === 'embroidery' ? embroideryPreviewDiagnostics : null}
                  embroideryError={workflowMode === 'embroidery' ? embroideryTraceError : null}
                  isEmbroideryMode={workflowMode === 'embroidery'}
                  importedEmbroideryName={workflowMode === 'embroidery' ? directImportName : null}
                  isTextOnlyEmbroidery={workflowMode === 'embroidery' && textOnlyEmbroidery}
                  fabricColor={workflowMode === 'embroidery' ? embroideryFabricColor : undefined}
                />
                {workflowMode === 'embroidery' && directImportStatus && (
                  <p role="status" aria-live="polite" className={`mt-2 text-xs ${directImportStatus.startsWith('Failed') || directImportStatus.startsWith('Unsupported') ? 'text-red-500' : 'text-emerald-600'}`}>
                    {directImportStatus}
                  </p>
                )}
              </div>

              {/* ── Embroidery mode content ── */}
              {workflowMode === 'embroidery' && !showTextOnlyEditorFirst && embroideryExportPanel}

              {/* ── Laser mode content ── */}
              {workflowMode === 'laser' && (
                <>
                  {/* Laser Setup Assistant */}
                  <div className="mt-4">
                    <LaserSetupWizard onRecommendation={(rec: RefinedRecommendation) => setLaserInputs(rec.inputs)} />
                  </div>

                  {/* Deep Relief Layer Legend */}
                  {svgContent && lastUsedTraceType === 'deep_relief' && (
                <div className="mt-4 p-4 bg-surface border border-border-subtle rounded-xl animate-scale-in">
                  <h3 className="text-sm font-semibold text-foreground mb-3" style={{ fontFamily: 'var(--font-display)' }}>
                    Deep Relief Layers — Engrave in order 1 → {lastUsedLayerCount}
                  </h3>
                  <p className="text-xs text-text-muted mb-3">
                    Each layer targets a different brightness band. Darkest areas accumulate the most passes, creating 3D depth. Layers appear as named layers in Inkscape&apos;s Layers panel. Both Falcon and general starting ranges are shown — adjust in your laser software to match your material.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {generateDeepReliefLayers(lastUsedLayerCount).map((l, i) => {
                      // Use refined per-layer recommendations from the wizard when available
                      const hasWizardInput = laserInputs.material !== 'unknown' || laserInputs.laserType !== 'unknown';
                      const rec = hasWizardInput && layerRecs[i] ? layerRecs[i] : undefined;
                      const falconRec = rec ? rec.falcon : l.falcon;
                      const generalRec = rec ? rec.general : l.general;

                      const isCalibrated = falconRec.confidence === 'calibrated';
                      const falconConfLabel = isCalibrated ? 'Calibrated' : falconRec.confidence === 'estimated' ? 'Estimated' : 'Reference only';
                      const generalConfLabel = generalRec.confidence === 'calibrated' ? 'Calibrated' : generalRec.confidence === 'estimated' ? 'Estimated' : 'Reference only';
                      const confBadgeClass = isCalibrated
                        ? 'bg-green-100 dark:bg-green-900/60 text-green-600 dark:text-green-400'
                        : falconRec.confidence === 'estimated'
                          ? 'bg-blue-100 dark:bg-blue-900/60 text-blue-500 dark:text-blue-400'
                          : 'bg-gray-100 dark:bg-gray-800/60 text-gray-500 dark:text-gray-400';
                      const gConfBadgeClass = generalRec.confidence === 'calibrated'
                        ? 'bg-green-100 dark:bg-green-900/60 text-green-600 dark:text-green-400'
                        : generalRec.confidence === 'estimated'
                          ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-500 dark:text-emerald-400'
                          : 'bg-gray-100 dark:bg-gray-800/60 text-gray-500 dark:text-gray-400';

                      // Format: calibrated shows exact value (±range), others show range
                      const formatVal = (value: number, range?: [number, number], unit?: string) => {
                        const u = unit || '';
                        if (range && range[0] !== range[1]) {
                          const spread = range[1] - range[0];
                          const midpoint = Math.round((range[0] + range[1]) / 2);
                          // If spread is ≤15% of midpoint, show "value (±X)" format
                          if (isCalibrated && spread <= midpoint * 0.20) {
                            const half = Math.round(spread / 2);
                            return <><strong>{value.toLocaleString()}{u}</strong> <span className="opacity-60">(±{half}{u})</span></>;
                          }
                          return <>{range[0].toLocaleString()}–{range[1].toLocaleString()}{u}</>;
                        }
                        return <><strong>{value.toLocaleString()}{u}</strong></>;
                      };
                      const formatGenVal = (value: number, range?: [number, number], unit?: string) => {
                        const u = unit || '';
                        if (range && range[0] !== range[1]) {
                          const spread = range[1] - range[0];
                          const midpoint = Math.round((range[0] + range[1]) / 2);
                          if (generalRec.confidence === 'calibrated' && spread <= midpoint * 0.20) {
                            const half = Math.round(spread / 2);
                            return <><strong>{value.toLocaleString()}{u}</strong> <span className="opacity-60">(±{half}{u})</span></>;
                          }
                          return <>{range[0].toLocaleString()}–{range[1].toLocaleString()}{u}</>;
                        }
                        return <><strong>{value.toLocaleString()}{u}</strong></>;
                      };

                      return (
                      <div key={i} className="flex items-start gap-2 p-3 bg-background rounded-lg border border-border-subtle">
                        <span className="w-3 h-3 rounded-sm mt-0.5 shrink-0" style={{ backgroundColor: l.color }} />
                        <div className="text-xs flex-1 min-w-0">
                          <p className="font-medium text-foreground mb-1">{i + 1} — {l.label}</p>
                          <p className="text-text-muted text-[10px] mb-2 italic">{l.purpose}</p>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="p-1.5 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/50">
                              <div className="flex items-center gap-1 mb-0.5">
                                <p className="font-semibold text-blue-700 dark:text-blue-300 text-[10px]">{isCalibrated ? 'Falcon recommended' : 'Falcon starting range'}</p>
                                <span className={`text-[9px] px-1 py-px rounded ${confBadgeClass}`}>{falconConfLabel}</span>
                              </div>
                              <p className="text-blue-600 dark:text-blue-400">
                                Power {formatVal(falconRec.power_percent, falconRec.power_range, '%')} · Speed {formatVal(falconRec.speed_mm_min, falconRec.speed_range, ' mm/min')} · {falconRec.passes === 1 && !falconRec.passes_range ? '1 pass' : falconRec.passes_range ? `${falconRec.passes_range[0]}–${falconRec.passes_range[1]} passes` : `${falconRec.passes} passes`}
                              </p>
                            </div>
                            <div className="p-1.5 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50">
                              <div className="flex items-center gap-1 mb-0.5">
                                <p className="font-semibold text-emerald-700 dark:text-emerald-300 text-[10px]">{generalRec.confidence === 'calibrated' ? 'General recommended' : 'General laser starting range'}</p>
                                <span className={`text-[9px] px-1 py-px rounded ${gConfBadgeClass}`}>{generalConfLabel}</span>
                              </div>
                              <p className="text-emerald-600 dark:text-emerald-400">
                                Power {formatGenVal(generalRec.power_percent, generalRec.power_range, '%')} · Speed {formatGenVal(generalRec.speed_mm_min, generalRec.speed_range, ' mm/min')} · {generalRec.passes === 1 && !generalRec.passes_range ? '1 pass' : generalRec.passes_range ? `${generalRec.passes_range[0]}–${generalRec.passes_range[1]} passes` : `${generalRec.passes} passes`}
                              </p>
                            </div>
                          </div>
                          {falconRec.notes && (
                            <p className="text-[10px] text-text-muted mt-1">{falconRec.notes}</p>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-text-muted mt-3 italic">
                    All values are starting ranges — not guaranteed final settings. Units: power in %, speed in mm/min. Falcon ranges are based on Creality Falcon diode laser references; general ranges work in LightBurn, LaserGRBL, and other laser software. Always test on scrap material first.
                  </p>
                </div>
              )}

              {/* Quick Tips — contextual based on trace type */}
              {svgContent && stats && (
                <div className="mt-4 p-4 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/50 rounded-xl animate-fade-in">
                  <h3 className="text-sm font-semibold text-amber-700 dark:text-amber-300 mb-2" style={{ fontFamily: 'var(--font-display)' }}>
                    {lastUsedTraceType === 'deep_relief'
                      ? 'Deep Relief Tips'
                      : lastUsedTraceType === 'brightness_multi'
                        ? 'Multi-Scan Tips'
                        : lastUsedTraceType === 'canny'
                          ? 'Canny Tips'
                          : 'Optimization Tips'}
                  </h3>
                  <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1">
                    {/* Standard trace tips */}
                    {lastUsedTraceType === 'brightness' && (
                      <>
                        {stats.nodeCount > 5000 && (
                          <li>&bull; High node count ({stats.nodeCount.toLocaleString()}). Click <strong>Optimize for Laser</strong> or expand Fine-Tune &amp; Export to increase Path Simplification.</li>
                        )}
                        {stats.pathCount > 500 && (
                          <li>&bull; Many paths ({stats.pathCount.toLocaleString()}). Increase Min Feature Size in Fine-Tune &amp; Export to remove tiny details the laser can&apos;t reproduce.</li>
                        )}
                        {stats.nodeCount <= 5000 && stats.pathCount <= 500 && (
                          <li>&bull; Good complexity — {stats.pathCount} paths, {stats.nodeCount.toLocaleString()} nodes. Should engrave efficiently.</li>
                        )}
                        <li>&bull; Want tonal depth or 3D carving? Try <strong>Deep Relief</strong> — use the slider to choose 4–12 layers.</li>
                      </>
                    )}
                    {lastUsedTraceType === 'brightness_multi' && (
                      <>
                        <li>&bull; Brightness Multi-Scan creates stacked grayscale layers from multiple brightness thresholds.</li>
                        <li>&bull; More scans give smoother tonal bands but create more paths and longer engrave jobs.</li>
                      </>
                    )}
                    {lastUsedTraceType === 'canny' && (
                      <>
                        <li>&bull; Canny tracing emphasizes detected edges and outlines rather than filled regions.</li>
                        <li>&bull; Adjust Canny thresholds in Fine-Tune if faint edges are missing or noise is being traced.</li>
                      </>
                    )}
                    {/* Deep relief tips */}
                    {lastUsedTraceType === 'deep_relief' && (
                      <>
                        <li>&bull; This SVG contains <strong>{lastUsedLayerCount} depth layers</strong> (see legend above). Engrave them in order: Layer 1 first, Layer {lastUsedLayerCount} last.</li>
                        <li>&bull; Each layer includes suggested <strong>Power</strong> and <strong>Speed</strong> values — adjust for your specific machine and material.</li>
                        <li>&bull; The color coding helps you identify layers in your laser software. In Inkscape, each layer appears in the Layers panel with its name and power/speed preset.</li>
                        {lastUsedLayerCount <= 6 && (
                          <li>&bull; For deeper relief, run the last layers with multiple passes. Increase power gradually to avoid charring.</li>
                        )}
                        {lastUsedLayerCount >= 8 && (
                          <li>&bull; With {lastUsedLayerCount} layers, lightest layers need very low power. Darkest need higher power. Start with a test piece.</li>
                        )}
                        <li>&bull; Best materials: softwood (basswood, pine), MDF, thick acrylic. Avoid thin or brittle materials.</li>
                      </>
                    )}
                    <li>&bull; Always test on scrap material before your final piece.</li>
                  </ul>
                </div>
              )}
                </>
              )}
            </section>

            {/* ── Advanced Section (collapsible) — laser mode only ── */}
            {workflowMode === 'laser' && (
            <section>
              <button
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="w-full flex items-center justify-between mb-3"
              >
                <h2 className="text-xs font-bold text-text-muted uppercase tracking-[0.15em]" style={{ fontFamily: 'var(--font-display)' }}>Fine-Tune &amp; Export</h2>
                <svg
                  className={`w-4 h-4 text-text-muted transition-transform duration-300 ${showAdvanced ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {showAdvanced && (
                <div className="space-y-4 animate-slide-down">
                  {/* Settings */}
                  <div className="bg-surface rounded-xl border border-border-subtle p-4">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-bold text-foreground" style={{ fontFamily: 'var(--font-display)' }}>Settings</h3>
                      <button
                        onClick={() => setSettings(DEFAULT_SETTINGS)}
                        className="text-xs text-accent hover:text-accent-hover transition-colors"
                      >
                        Reset defaults
                      </button>
                    </div>
                    <SettingsPanel settings={settings} onChange={setSettings} />
                  </div>

                  {/* G-code Export */}
                  <GcodeExport svgContent={svgContent} originalImage={originalImage} recommendation={overallRec} profile={laserProfile} />
                </div>
              )}
            </section>
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-border-subtle mt-12">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-text-muted">
          <span style={{ fontFamily: 'var(--font-display)' }}>LaserTrace v0.1.0</span>
          <a
            href="https://github.com/randybritsch/LaserTrace"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-accent transition-colors"
          >
            GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}
