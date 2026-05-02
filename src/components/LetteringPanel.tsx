'use client';

import { useMemo, useState } from 'react';
import { digitizeText, textToSvgPath, DEFAULT_LETTERING_SETTINGS, type LetteringSettings, type EmbroideryFont } from '@/lib/processing/lettering';
import type { Stitch } from '@/lib/processing/stitch';

interface LetteringPanelProps {
  onStitchesGenerated: (stitches: Stitch[], svgPath: string) => void;
  hoopWidth: number;
  hoopHeight: number;
}

const FONT_OPTIONS: { value: EmbroideryFont; label: string }[] = [
  { value: 'block', label: 'Block' },
  { value: 'script', label: 'Script' },
  { value: 'serif', label: 'Serif' },
];

/**
 * Lettering panel — allows users to add embroidery text to their design.
 * Converts text to stitch data using built-in embroidery fonts.
 */
export default function LetteringPanel({ onStitchesGenerated, hoopWidth, hoopHeight }: LetteringPanelProps) {
  const [settings, setSettings] = useState<LetteringSettings>({
    ...DEFAULT_LETTERING_SETTINGS,
    x: 10,
    y: 40,
  });
  const [isOpen, setIsOpen] = useState(false);

  const preview = useMemo(() => {
    if (!settings.text.trim()) return { svgPath: '', stitchCount: 0 };
    const stitches = digitizeText(settings);
    const svgPath = textToSvgPath(settings);
    return { svgPath, stitchCount: stitches.length };
  }, [settings]);

  const handleGenerate = () => {
    if (!settings.text.trim()) return;
    const stitches = digitizeText(settings);
    const svgPath = textToSvgPath(settings);
    onStitchesGenerated(stitches, svgPath);
  };

  return (
    <div className="border border-border-subtle rounded-lg overflow-hidden">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-3 py-2 bg-background flex items-center justify-between hover:bg-accent-soft/30 transition-colors"
      >
        <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
          Lettering
        </span>
        <svg
          className={`w-3.5 h-3.5 text-text-muted transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="p-3 space-y-3 animate-slide-down">
          {/* Text input */}
          <div>
            <label className="text-[10px] font-medium text-text-secondary block mb-1">Text</label>
            <textarea
              value={settings.text}
              onChange={(e) => setSettings(s => ({ ...s, text: e.target.value }))}
              placeholder="Enter text..."
              rows={2}
              className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground resize-none"
              aria-label="Embroidery text"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            {/* Font */}
            <div>
              <label className="text-[10px] font-medium text-text-secondary block mb-1">Font</label>
              <select
                value={settings.font}
                onChange={(e) => setSettings(s => ({ ...s, font: e.target.value as EmbroideryFont }))}
                className="w-full text-xs border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground"
                aria-label="Embroidery font"
              >
                {FONT_OPTIONS.map(f => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </select>
            </div>

            {/* Height */}
            <div>
              <label className="text-[10px] font-medium text-text-secondary block mb-1">Height (mm)</label>
              <input
                type="number"
                value={settings.heightMm}
                min={3}
                max={Math.min(hoopHeight, 80)}
                step={1}
                onChange={(e) => setSettings(s => ({ ...s, heightMm: parseFloat(e.target.value) || 10 }))}
                className="w-full text-xs border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground"
                aria-label="Letter height"
              />
            </div>

            {/* Spacing */}
            <div>
              <label className="text-[10px] font-medium text-text-secondary block mb-1">Spacing</label>
              <input
                type="number"
                value={settings.letterSpacing}
                min={0.5}
                max={3}
                step={0.1}
                onChange={(e) => setSettings(s => ({ ...s, letterSpacing: parseFloat(e.target.value) || 1 }))}
                className="w-full text-xs border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground"
                aria-label="Letter spacing"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {/* Position X */}
            <div>
              <label className="text-[10px] font-medium text-text-secondary block mb-1">Position X (mm)</label>
              <input
                type="number"
                value={settings.x}
                min={0}
                max={hoopWidth}
                step={1}
                onChange={(e) => setSettings(s => ({ ...s, x: parseFloat(e.target.value) || 0 }))}
                className="w-full text-xs border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground"
                aria-label="Text X position"
              />
            </div>
            {/* Position Y */}
            <div>
              <label className="text-[10px] font-medium text-text-secondary block mb-1">Position Y (mm)</label>
              <input
                type="number"
                value={settings.y}
                min={0}
                max={hoopHeight}
                step={1}
                onChange={(e) => setSettings(s => ({ ...s, y: parseFloat(e.target.value) || 0 }))}
                className="w-full text-xs border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground"
                aria-label="Text Y position"
              />
            </div>
          </div>

          {/* Bean stitch toggle */}
          <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={settings.useBeanStitch}
              onChange={(e) => setSettings(s => ({ ...s, useBeanStitch: e.target.checked }))}
              className="rounded border-border-subtle"
            />
            <span>Bean stitch (bold lettering)</span>
          </label>

          {/* Preview info */}
          {settings.text.trim() && (
            <div className="flex items-center justify-between text-[10px] text-text-muted font-mono">
              <span>{preview.stitchCount.toLocaleString()} stitches</span>
              {preview.svgPath && (
                <svg
                  viewBox={`0 0 ${hoopWidth} ${hoopHeight}`}
                  className="w-20 h-12 border border-border-subtle rounded bg-white"
                >
                  <path
                    d={preview.svgPath}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="0.5"
                  />
                </svg>
              )}
            </div>
          )}

          <button
            onClick={handleGenerate}
            disabled={!settings.text.trim()}
            className="w-full px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-gray-400 transition-colors"
          >
            Add Text to Design
          </button>
        </div>
      )}
    </div>
  );
}
