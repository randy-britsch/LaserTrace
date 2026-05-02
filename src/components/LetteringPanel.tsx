'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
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

          {/* Interactive position picker */}
          <div>
            <label className="text-[10px] font-medium text-text-secondary block mb-1">
              Position — drag text or click to place ({Math.round(settings.x)}, {Math.round(settings.y)}) mm
            </label>
            <PositionPicker
              svgPath={preview.svgPath}
              hoopWidth={hoopWidth}
              hoopHeight={hoopHeight}
              x={settings.x}
              y={settings.y}
              onPositionChange={(x, y) => setSettings(s => ({ ...s, x, y }))}
            />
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
            <div className="text-[10px] text-text-muted font-mono">
              <span>{preview.stitchCount.toLocaleString()} stitches</span>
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

/** Interactive drag-to-position mini preview showing the hoop and text. */
function PositionPicker({
  svgPath,
  hoopWidth,
  hoopHeight,
  x,
  y,
  onPositionChange,
}: {
  svgPath: string;
  hoopWidth: number;
  hoopHeight: number;
  x: number;
  y: number;
  onPositionChange: (x: number, y: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const toMm = useCallback(
    (clientX: number, clientY: number) => {
      const el = containerRef.current;
      if (!el) return { mx: x, my: y };
      const rect = el.getBoundingClientRect();
      const px = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      return { mx: Math.round(px * hoopWidth), my: Math.round(py * hoopHeight) };
    },
    [hoopWidth, hoopHeight, x, y],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      dragging.current = true;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      const { mx, my } = toMm(e.clientX, e.clientY);
      onPositionChange(mx, my);
    },
    [toMm, onPositionChange],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragging.current) return;
      const { mx, my } = toMm(e.clientX, e.clientY);
      onPositionChange(mx, my);
    },
    [toMm, onPositionChange],
  );

  const handlePointerUp = useCallback(() => {
    dragging.current = false;
  }, []);

  // Crosshair position as percentage
  const pctX = hoopWidth > 0 ? (x / hoopWidth) * 100 : 0;
  const pctY = hoopHeight > 0 ? (y / hoopHeight) * 100 : 0;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="relative w-full border border-border-subtle rounded-lg overflow-hidden bg-white select-none touch-none"
      style={{ aspectRatio: `${hoopWidth} / ${hoopHeight}`, cursor: 'crosshair' }}
      role="application"
      aria-label="Drag to position lettering on the hoop"
    >
      {/* Hoop outline */}
      <svg
        viewBox={`0 0 ${hoopWidth} ${hoopHeight}`}
        className="absolute inset-0 w-full h-full"
        preserveAspectRatio="none"
      >
        {/* Grid lines */}
        <line x1={hoopWidth / 2} y1="0" x2={hoopWidth / 2} y2={hoopHeight} stroke="#e5e7eb" strokeWidth="0.3" strokeDasharray="2,2" />
        <line x1="0" y1={hoopHeight / 2} x2={hoopWidth} y2={hoopHeight / 2} stroke="#e5e7eb" strokeWidth="0.3" strokeDasharray="2,2" />
        {/* Text path preview */}
        {svgPath && (
          <path d={svgPath} fill="none" stroke="#4f46e5" strokeWidth="0.8" strokeLinecap="round" strokeLinejoin="round" />
        )}
      </svg>
      {/* Crosshair indicator */}
      <div
        className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
        style={{ left: `${pctX}%`, top: `${pctY}%` }}
      >
        <div className="absolute inset-0 rounded-full border-2 border-indigo-500 opacity-60" />
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-indigo-500 -translate-x-1/2 opacity-40" />
        <div className="absolute top-1/2 left-0 right-0 h-px bg-indigo-500 -translate-y-1/2 opacity-40" />
      </div>
    </div>
  );
}
