'use client';

import { useState, useEffect, useRef } from 'react';
import type { GcodeSettings, GcodeMode, RefinedRecommendation } from '@/lib/types';
import { DEFAULT_GCODE_SETTINGS } from '@/lib/types';

interface GcodeExportProps {
  svgContent: string | null;
  originalImage: string | null;
  /** Recommendation from the laser setup wizard (optional) */
  recommendation?: RefinedRecommendation | null;
  /** Which profile to use for pre-fill: 'falcon' or 'general' */
  profile?: 'falcon' | 'general';
}

export default function GcodeExport({ svgContent, originalImage, recommendation, profile = 'general' }: GcodeExportProps) {
  const [settings, setSettings] = useState<GcodeSettings>(DEFAULT_GCODE_SETTINGS);
  const appliedRecRef = useRef<string | null>(null);

  // Pre-fill settings from wizard recommendation when it changes
  useEffect(() => {
    if (!recommendation) return;
    const rec = profile === 'falcon' ? recommendation.falcon : recommendation.general;
    // Build a key so we only apply once per distinct recommendation
    const key = `${rec.power_percent}-${rec.speed_mm_min}-${rec.passes}-${profile}`;
    if (appliedRecRef.current === key) return;
    appliedRecRef.current = key;

    setSettings(prev => ({
      ...prev,
      feedRate: Math.round(rec.speed_mm_min),
      laserPowerMax: Math.round(rec.power_percent * 10), // Convert 0-100% → 0-1000 S-value
    }));
  }, [recommendation, profile]);
  const [gcode, setGcode] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const generateGcode = async () => {
    if (settings.mode === 'raster' && !originalImage) return;
    if (settings.mode === 'vector' && !svgContent) return;
    setIsGenerating(true);
    setError(null);

    try {
      const body: Record<string, unknown> = { settings };
      if (settings.mode === 'raster') {
        body.imageData = originalImage;
      } else {
        body.svg = svgContent;
      }

      const response = await fetch('/api/gcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'G-code generation failed');
      }

      setGcode(data.gcode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadGcode = () => {
    if (!gcode) return;
    const blob = new Blob([gcode], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'engraving.gcode';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="border border-border-subtle rounded-xl overflow-hidden">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3 bg-background flex items-center justify-between hover:bg-accent-soft/30 transition-colors"
      >
        <h3 className="text-xs font-bold text-text-muted uppercase tracking-[0.12em]" style={{ fontFamily: 'var(--font-display)' }}>
          G-code Export (GRBL)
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
          {/* Mode Toggle */}
          <div className="flex items-center gap-2 p-1 bg-gray-100 dark:bg-gray-800 rounded-lg">
            {(['vector', 'raster'] as GcodeMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => { setSettings({ ...settings, mode }); setGcode(null); }}
                className={`flex-1 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                  settings.mode === mode
                    ? 'bg-white dark:bg-gray-700 text-foreground shadow-sm'
                    : 'text-text-muted hover:text-text-secondary'
                }`}
                aria-label={`${mode} mode`}
              >
                {mode === 'vector' ? 'Vector (Paths)' : 'Raster (Photo)'}
              </button>
            ))}
          </div>
          <p className="text-xs text-text-muted">
            {settings.mode === 'vector'
              ? 'Traces SVG path outlines with G0/G1 moves. Best for cutting and line art engraving.'
              : 'Scans the original image line by line, varying laser power by pixel brightness. Best for photo engraving.'}
          </p>

          {recommendation && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-800/50 rounded-lg">
              <span className="text-green-600 dark:text-green-400 text-xs">✓</span>
              <span className="text-xs text-green-700 dark:text-green-300 font-medium">
                Feed rate &amp; power pre-filled from Laser Setup Assistant ({profile === 'falcon' ? 'Falcon' : 'General'} profile)
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                Feed Rate (mm/min)
              </label>
              <input
                type="number"
                value={settings.feedRate}
                min={1}
                max={10000}
                onChange={(e) => setSettings({ ...settings, feedRate: parseInt(e.target.value) || 1000 })}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
                aria-label="Feed Rate"
              />
              <p className="text-[10px] text-text-muted mt-0.5">Speed while engraving/cutting. Lower = deeper/darker burn.</p>
            </div>
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                Travel Speed (mm/min)
              </label>
              <input
                type="number"
                value={settings.travelFeedRate}
                min={1}
                max={10000}
                onChange={(e) => setSettings({ ...settings, travelFeedRate: parseInt(e.target.value) || 3000 })}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
                aria-label="Travel Speed"
              />
              <p className="text-[10px] text-text-muted mt-0.5">Speed for non-cutting moves (laser off).</p>
            </div>
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                Laser Power Max (S)
              </label>
              <input
                type="number"
                value={settings.laserPowerMax}
                min={0}
                max={1000}
                onChange={(e) => setSettings({ ...settings, laserPowerMax: parseInt(e.target.value) || 1000 })}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
                aria-label="Laser Power Max"
              />
              <p className="text-[10px] text-text-muted mt-0.5">
                {settings.mode === 'vector'
                  ? 'GRBL S-value while following SVG paths. Travel moves turn the laser off.'
                  : 'GRBL S-value for black raster pixels. Start low when testing a material.'}
              </p>
            </div>

            {/* Raster-specific settings */}
            {settings.mode === 'raster' && (
              <>
                <div>
                  <label className="text-xs font-medium text-text-secondary block mb-1">
                    Laser Power Min (S)
                  </label>
                  <input
                    type="number"
                    value={settings.laserPowerMin}
                    min={0}
                    max={1000}
                    onChange={(e) => setSettings({ ...settings, laserPowerMin: parseInt(e.target.value) || 0 })}
                    className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
                    aria-label="Laser Power Min"
                  />
                  <p className="text-[10px] text-text-muted mt-0.5">Minimum burn power for non-white raster pixels. White pixels and travel moves stay off.</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-text-secondary block mb-1">
                    Pixel Size (mm/px)
                  </label>
                  <input
                    type="number"
                    value={settings.pixelSize}
                    min={0.01}
                    max={1}
                    step={0.01}
                    onChange={(e) => setSettings({ ...settings, pixelSize: parseFloat(e.target.value) || 0.1 })}
                    className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
                    aria-label="Pixel Size"
                  />
                  <p className="text-[10px] text-text-muted mt-0.5">Resolution: mm per pixel. 0.1 = fine detail, 0.5 = faster/coarser.</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-text-secondary block mb-1">
                    Overscan (mm)
                  </label>
                  <input
                    type="number"
                    value={settings.overscan}
                    min={0}
                    max={10}
                    step={0.5}
                    onChange={(e) => setSettings({ ...settings, overscan: parseFloat(e.target.value) || 0 })}
                    className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
                    aria-label="Overscan"
                  />
                  <p className="text-[10px] text-text-muted mt-0.5">Extra travel past edges for smoother deceleration.</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-text-secondary block mb-1">
                    Scan Direction
                  </label>
                  <select
                    value={settings.scanDirection}
                    onChange={(e) => setSettings({ ...settings, scanDirection: e.target.value as 'horizontal' | 'vertical' })}
                    className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
                    aria-label="Scan Direction"
                  >
                    <option value="horizontal">Horizontal (left–right)</option>
                    <option value="vertical">Vertical (top–down)</option>
                  </select>
                  <p className="text-[10px] text-text-muted mt-0.5">Axis along which the laser scans each line.</p>
                </div>
                <div className="flex items-center gap-2 self-center">
                  <input
                    type="checkbox"
                    id="biDirectional"
                    checked={settings.biDirectional}
                    onChange={(e) => setSettings({ ...settings, biDirectional: e.target.checked })}
                    className="rounded border-border-subtle"
                    aria-label="Bi-directional scanning"
                  />
                  <label htmlFor="biDirectional" className="text-xs font-medium text-text-secondary">
                    Bi-directional
                  </label>
                  <p className="text-[10px] text-text-muted">Alternate scan direction. Faster but may show banding.</p>
                </div>
              </>
            )}
          </div>

          <div className="flex gap-2">
            <button
              onClick={generateGcode}
              disabled={isGenerating || (settings.mode === 'vector' ? !svgContent : !originalImage)}
              className="btn-lift flex-1 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 rounded-lg"
              aria-label={isGenerating ? 'Generating G-code' : 'Generate G-code'}
            >
              {isGenerating ? 'Generating...' : 'Generate G-code'}
            </button>
            {gcode && (
              <button
                onClick={downloadGcode}
                className="btn-lift px-4 py-2 text-sm font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:text-emerald-400 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 rounded-lg"
                aria-label="Download G-code file"
              >
                Download .gcode
              </button>
            )}
          </div>
          {!gcode && !error && (
            <p className="text-[10px] text-text-muted">
              {settings.mode === 'vector'
                ? 'Vector mode: absolute positioning (G90), mm units (G21), M4/M5 laser control. Compatible with GRBL 1.1+.'
                : 'Raster mode: scans the original image pixel by pixel with variable laser power (M4 dynamic mode). Compatible with GRBL 1.1+.'}
            </p>
          )}

          {error && (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          )}

          {gcode && (
            <div className="mt-2">
              <pre className="text-xs bg-gray-950 text-emerald-400 p-3 rounded-xl max-h-48 overflow-auto font-mono border border-border-subtle">
                {gcode.slice(0, 2000)}{gcode.length > 2000 ? '\n... (truncated)' : ''}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
