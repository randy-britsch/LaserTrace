'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { prepareEmbroiderySvg } from '@/lib/embroidery';
import { digitize, type StitchPlan } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { writePes } from '@/lib/processing/pes-writer';
import { writeDst } from '@/lib/processing/dst-writer';
import StitchPreview from './StitchPreview';
import {
  DEFAULT_EMBROIDERY_SETTINGS,
  EMBROIDERY_FORMAT_OPTIONS,
} from '@/lib/types';
import type {
  EmbroideryFormat,
  EmbroiderySettings,
  EmbroideryStitchType,
} from '@/lib/types';

interface EmbroideryExportProps {
  svgContent: string | null;
  imageData?: string | null;
  fileName?: string;
  defaultOpen?: boolean;
  onColorSvgChange?: (svg: string | null) => void;
}

// Standard thread color names mapped to reference RGB values
const THREAD_COLOR_NAMES: [string, number, number, number][] = [
  // Neutrals
  ['White', 255, 255, 255],
  ['Off-White', 250, 249, 240],
  ['Cream', 255, 253, 208],
  ['Ecru', 194, 178, 128],
  ['Beige', 210, 194, 160],
  ['Khaki', 189, 183, 107],
  ['Tan', 210, 180, 140],
  ['Camel', 193, 154, 107],
  ['Brown', 139, 90, 43],
  ['Chocolate', 93, 55, 23],
  // Grays & Black
  ['Light Grey', 192, 192, 192],
  ['Grey', 128, 128, 128],
  ['Dark Grey', 80, 80, 80],
  ['Charcoal', 54, 54, 54],
  ['Black', 20, 20, 20],
  ['Silver', 180, 180, 192],
  // Blues
  ['Light Blue', 173, 216, 230],
  ['Baby Blue', 137, 207, 240],
  ['Sky Blue', 100, 180, 235],
  ['Royal Blue', 50, 90, 220],
  ['Navy Blue', 20, 30, 100],
  ['Midnight', 15, 15, 55],
  ['Teal', 0, 128, 128],
  // Reds / Pinks
  ['Bright Red', 230, 30, 30],
  ['Cardinal Red', 180, 20, 30],
  ['Maroon', 110, 20, 30],
  ['Burgundy', 128, 0, 32],
  ['Salmon', 250, 128, 114],
  ['Dusty Rose', 194, 134, 140],
  ['Hot Pink', 255, 60, 140],
  ['Light Pink', 255, 182, 193],
  // Yellows / Oranges
  ['Lemon Yellow', 255, 240, 50],
  ['Gold', 218, 175, 32],
  ['Old Gold', 185, 150, 50],
  ['Orange', 250, 140, 20],
  ['Burnt Orange', 200, 90, 15],
  ['Rust', 170, 65, 10],
  // Greens
  ['Lime', 135, 215, 45],
  ['Kelly Green', 0, 160, 50],
  ['Forest Green', 34, 100, 34],
  ['Sage', 145, 163, 115],
  ['Olive', 110, 117, 50],
  ['Emerald', 40, 180, 100],
  // Purples
  ['Lavender', 180, 150, 220],
  ['Lilac', 200, 160, 210],
  ['Purple', 128, 40, 160],
  ['Deep Purple', 72, 20, 110],
  ['Magenta', 200, 30, 130],
];

function hexToThreadName(hex: string): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);

  let bestName = 'Custom';
  let bestDist = Infinity;
  for (const [name, cr, cg, cb] of THREAD_COLOR_NAMES) {
    const dist = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestName = name;
    }
  }
  return bestName;
}

const STITCH_TYPE_OPTIONS: { value: EmbroideryStitchType; label: string; hint: string }[] = [
  {
    value: 'running_stitch',
    label: 'Running stitch outlines',
    hint: 'Best for line art, sketch artwork, redwork, and simple outlines.',
  },
  {
    value: 'auto_fill',
    label: 'Auto-fill shapes',
    hint: 'Best for closed logo shapes and filled patches after tracing in Filled mode.',
  },
];

export default function EmbroideryExport({ svgContent, imageData, fileName = 'design', defaultOpen = false, onColorSvgChange }: EmbroideryExportProps) {
  const [settings, setSettings] = useState<EmbroiderySettings>(DEFAULT_EMBROIDERY_SETTINGS);
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [lastResult, setLastResult] = useState<ReturnType<typeof prepareEmbroiderySvg> | null>(null);
  const [prevDefaultOpen, setPrevDefaultOpen] = useState(defaultOpen);
  const [exportMode, setExportMode] = useState<'direct' | 'handoff'>('direct');
  const [colorSvg, _setColorSvg] = useState<string | null>(null);
  const [isColorTracing, setIsColorTracing] = useState(false);

  // Wrap setColorSvg to notify parent
  const setColorSvg = (svg: string | null) => {
    _setColorSvg(svg);
    onColorSvgChange?.(svg);
  };
  const userEditedColors = useRef(false);
  const traceCounter = useRef(0);
  // Serialize threadColors for stable dependency
  const threadColorsKey = settings.threadColors.join(',');

  // Fetch color-traced SVG — auto-detects colors on first call for a new image
  useEffect(() => {
    if (!imageData || !isOpen) {
      setColorSvg(null);
      return;
    }

    const currentTrace = ++traceCounter.current;
    setIsColorTracing(true);

    // Only send threadColors if user has manually adjusted them
    const body: Record<string, unknown> = {
      imageData,
      hoopWidth: settings.hoopWidth,
      hoopHeight: settings.hoopHeight,
    };
    if (userEditedColors.current) {
      body.threadColors = settings.threadColors;
    }

    fetch('/api/color-trace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
      .then(res => res.json())
      .then(data => {
        if (currentTrace !== traceCounter.current) return;
        if (data.success) {
          setColorSvg(data.svg);
          if (data.detectedColors?.length > 0 && !userEditedColors.current) {
            setSettings(current => ({ ...current, threadColors: data.detectedColors }));
          }
        }
      })
      .catch(() => { /* fall back to monochrome */ })
      .finally(() => {
        if (currentTrace === traceCounter.current) setIsColorTracing(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageData, threadColorsKey, settings.hoopWidth, settings.hoopHeight, isOpen]);

  if (defaultOpen && !prevDefaultOpen) {
    setIsOpen(true);
    setPrevDefaultOpen(defaultOpen);
  }

  const selectedFormat = EMBROIDERY_FORMAT_OPTIONS.find((option) => option.value === settings.targetFormat)
    ?? EMBROIDERY_FORMAT_OPTIONS[0];
  const selectedStitchType = STITCH_TYPE_OPTIONS.find((option) => option.value === settings.stitchType)
    ?? STITCH_TYPE_OPTIONS[0];

  const previewResult = useMemo(() => {
    if (!svgContent) return null;
    return prepareEmbroiderySvg(svgContent, settings, fileName);
  }, [fileName, settings, svgContent]);

  const stitchPlan: StitchPlan | null = useMemo(() => {
    // Prefer color-traced SVG for multi-color stitch preview
    const svgForDigitize = colorSvg ?? svgContent;
    if (!svgForDigitize) return null;
    return digitize(svgForDigitize, settings);
  }, [colorSvg, svgContent, settings]);

  const update = <K extends keyof EmbroiderySettings>(
    key: K,
    value: EmbroiderySettings[K],
  ) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setLastResult(null);
  };

  const updateThreadColor = (index: number, color: string) => {
    userEditedColors.current = true;
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map((threadColor, i) => (i === index ? color : threadColor)),
    }));
    setLastResult(null);
  };

  const addThreadColor = () => {
    userEditedColors.current = true;
    setSettings((current) => ({
      ...current,
      threadColors: [...current.threadColors, '#6b7280'],
    }));
    setLastResult(null);
  };

  const removeThreadColor = (index: number) => {
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.filter((_, i) => i !== index),
    }));
    setLastResult(null);
  };

  const downloadInkstitchSvg = () => {
    if (!svgContent) return;

    const result = prepareEmbroiderySvg(svgContent, settings, fileName);
    const blob = new Blob([result.svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeFileName(fileName)}-inkstitch.svg`;
    anchor.click();
    URL.revokeObjectURL(url);
    setLastResult(result);
  };

  const downloadMachineFile = () => {
    if (!stitchPlan) return;

    const encoded = encode(stitchPlan);
    let data: Uint8Array;
    let ext: string;
    let mimeType: string;

    if (settings.targetFormat === 'dst') {
      data = writeDst(encoded);
      ext = 'dst';
      mimeType = 'application/octet-stream';
    } else {
      // Default to PES for all other formats (PES is the most universal home format)
      data = writePes(encoded);
      ext = 'pes';
      mimeType = 'application/octet-stream';
    }

    const blob = new Blob([data.buffer as ArrayBuffer], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeFileName(fileName)}.${ext}`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="border border-border-subtle rounded-xl overflow-hidden">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3 bg-background flex items-center justify-between hover:bg-accent-soft/30 transition-colors"
      >
        <h3 className="text-xs font-bold text-text-muted uppercase tracking-[0.12em]" style={{ fontFamily: 'var(--font-display)' }}>
          Embroidery Export (Ink/Stitch)
        </h3>
        <svg
          className={`w-4 h-4 text-text-muted transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="p-4 space-y-4 animate-slide-down">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-4">
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Target Format
                </label>
                <select
                  value={settings.targetFormat}
                  onChange={(e) => update('targetFormat', e.target.value as EmbroideryFormat)}
                  className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                  aria-label="Target embroidery format"
                >
                  {EMBROIDERY_FORMAT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-text-muted mt-0.5">
                  {selectedFormat.machineHint}. Export the final .{settings.targetFormat} from Inkscape with Ink/Stitch.
                </p>
              </div>

              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Stitch Plan
                </label>
                <select
                  value={settings.stitchType}
                  onChange={(e) => update('stitchType', e.target.value as EmbroideryStitchType)}
                  className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                  aria-label="Embroidery stitch plan"
                >
                  {STITCH_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-text-muted mt-0.5">{selectedStitchType.hint}</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Hoop Width (mm)"
                  value={settings.hoopWidth}
                  min={10}
                  max={400}
                  onChange={(value) => update('hoopWidth', value)}
                />
                <NumberField
                  label="Hoop Height (mm)"
                  value={settings.hoopHeight}
                  min={10}
                  max={400}
                  onChange={(value) => update('hoopHeight', value)}
                />
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <span className="text-xs font-medium text-text-secondary block mb-2">Thread Colors</span>
                <div className="grid grid-cols-4 gap-2">
                  {settings.threadColors.map((color, index) => (
                    <div key={index} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-text-muted truncate" title={hexToThreadName(color)}>{hexToThreadName(color)}</span>
                        {settings.threadColors.length > 1 && (
                          <button
                            onClick={() => removeThreadColor(index)}
                            className="text-[10px] text-red-400 hover:text-red-600 transition-colors"
                            aria-label={`Remove thread color ${index + 1}`}
                          >
                            &times;
                          </button>
                        )}
                      </div>
                      <input
                        type="color"
                        value={color}
                        onChange={(e) => updateThreadColor(index, e.target.value)}
                        className="h-9 w-full rounded-lg border border-border-subtle bg-surface p-1"
                        aria-label={`Thread color ${index + 1}`}
                      />
                    </div>
                  ))}
                </div>
                {settings.threadColors.length < 12 && (
                  <button
                    onClick={addThreadColor}
                    className="mt-2 text-xs text-accent hover:text-accent-hover transition-colors"
                    aria-label="Add thread color"
                  >
                    + Add color
                  </button>
                )}
              </div>

              {settings.stitchType === 'running_stitch' ? (
                <NumberField
                  label="Running Stitch Length (mm)"
                  value={settings.runningStitchLength}
                  min={0.5}
                  max={8}
                  step={0.1}
                  onChange={(value) => update('runningStitchLength', value)}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <NumberField
                    label="Max Stitch (mm)"
                    value={settings.fillStitchLength}
                    min={0.5}
                    max={8}
                    step={0.1}
                    onChange={(value) => update('fillStitchLength', value)}
                  />
                  <NumberField
                    label="Row Spacing (mm)"
                    value={settings.rowSpacing}
                    min={0.1}
                    max={3}
                    step={0.05}
                    onChange={(value) => update('rowSpacing', value)}
                  />
                  <NumberField
                    label="Pull Comp. (mm)"
                    value={settings.pullCompensation}
                    min={0}
                    max={2}
                    step={0.05}
                    onChange={(value) => update('pullCompensation', value)}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border-subtle bg-background p-3 text-xs text-text-secondary">
            <div className="flex items-center gap-3 mb-2">
              <button
                onClick={() => setExportMode('direct')}
                className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${exportMode === 'direct' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300' : 'text-text-muted hover:text-foreground'}`}
              >
                Direct Export
              </button>
              <button
                onClick={() => setExportMode('handoff')}
                className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${exportMode === 'handoff' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300' : 'text-text-muted hover:text-foreground'}`}
              >
                Ink/Stitch Handoff
              </button>
            </div>
            {exportMode === 'direct' ? (
              <p className="text-text-muted">
                Download a machine-ready .{settings.targetFormat === 'dst' ? 'dst' : 'pes'} file directly.
                {settings.targetFormat !== 'pes' && settings.targetFormat !== 'dst' && (
                  <span className="block mt-1 text-amber-600 dark:text-amber-400">
                    Direct export currently supports PES and DST. For .{settings.targetFormat}, use Ink/Stitch Handoff mode or select PES/DST.
                  </span>
                )}
              </p>
            ) : (
              <>
                <p className="font-semibold text-foreground">Ink/Stitch handoff</p>
                <ol className="mt-2 list-decimal list-inside space-y-1">
                  <li>Download the Ink/Stitch SVG from this panel.</li>
                  <li>Open it in Inkscape with Ink/Stitch installed.</li>
                  <li>Run Extensions &gt; Ink/Stitch &gt; Params, preview, then save a copy as .{settings.targetFormat}.</li>
                </ol>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-text-muted">
                  <a
                    href="https://github.com/inkstitch/inkstitch/releases/tag/v3.2.2"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-accent transition-colors"
                  >
                    Ink/Stitch v3.2.2
                  </a>
                  <a
                    href="https://inkstitch.org/docs/file-formats/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-accent transition-colors"
                  >
                    Supported formats
                  </a>
                </div>
              </>
            )}
          </div>

          {exportMode === 'direct' && (
            isColorTracing ? (
              <div className="flex items-center justify-center h-[300px] rounded-lg border border-border-subtle bg-white">
                <p className="text-sm text-text-muted animate-pulse">Tracing colors…</p>
              </div>
            ) : colorSvg ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
                    Embroidery Preview
                  </h4>
                  {stitchPlan && (
                    <div className="flex gap-3 text-[10px] text-text-muted font-mono">
                      <span>{stitchPlan.stitchCount.toLocaleString()} stitches</span>
                      <span>{stitchPlan.colorChanges} color changes</span>
                      <span>{stitchPlan.width.toFixed(1)} &times; {stitchPlan.height.toFixed(1)} mm</span>
                    </div>
                  )}
                </div>
                <div
                  className="w-full rounded-lg border border-border-subtle bg-white p-4 flex items-center justify-center"
                  style={{ minHeight: 300 }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`data:image/svg+xml;base64,${btoa(colorSvg)}`}
                    alt="Embroidery color preview"
                    className="max-h-[400px] max-w-full object-contain"
                  />
                </div>
                {stitchPlan && (
                  <div className="flex flex-wrap gap-2 mt-1">
                    {stitchPlan.blocks.map((block, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-[10px] text-text-muted">
                        <span className="w-3 h-3 rounded-sm border border-border-subtle" style={{ backgroundColor: block.color }} />
                        <span>{block.stitches.length.toLocaleString()} stitches</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <StitchPreview plan={stitchPlan} />
            )
          )}

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            {exportMode === 'direct' ? (
              <button
                onClick={downloadMachineFile}
                disabled={!stitchPlan}
                className="btn-lift px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 rounded-lg"
                aria-label={`Download ${settings.targetFormat === 'dst' ? 'DST' : 'PES'} file`}
              >
                Download .{settings.targetFormat === 'dst' ? 'dst' : 'pes'}
              </button>
            ) : (
              <button
                onClick={downloadInkstitchSvg}
                disabled={!svgContent}
                className="btn-lift px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-400 rounded-lg"
                aria-label="Download Ink/Stitch SVG"
              >
                Download Ink/Stitch SVG
              </button>
            )}
            {previewResult && (
              <span className="text-xs text-text-muted font-mono">
                {previewResult.pathCount} embroidery paths &rarr; .{settings.targetFormat}
              </span>
            )}
          </div>

          {lastResult && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">
              Ink/Stitch handoff SVG generated with {lastResult.pathCount} paths.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-text-secondary block mb-1">
        {label}
      </label>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const nextValue = Number.parseFloat(e.target.value);
          if (Number.isFinite(nextValue)) {
            onChange(Math.max(min, Math.min(max, nextValue)));
          }
        }}
        className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
        aria-label={label}
      />
    </div>
  );
}

function safeFileName(fileName: string): string {
  const cleaned = fileName.trim().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'embroidery-design';
}
