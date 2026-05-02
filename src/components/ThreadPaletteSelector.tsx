'use client';

import { useState } from 'react';
import {
  ALL_PALETTES,
  findNearestThread,
  getPaletteOptions,
  type ThreadColor,
  type ThreadPalette,
} from '@/lib/processing/thread-palettes';

interface ThreadPaletteSelectorProps {
  currentColors: string[];
  onColorSelect: (index: number, hex: string, thread: ThreadColor) => void;
  onClose: () => void;
}

/**
 * Thread palette picker — lets users browse manufacturer palettes
 * and select specific threads by catalog number and name.
 */
export default function ThreadPaletteSelector({
  currentColors,
  onColorSelect,
  onClose,
}: ThreadPaletteSelectorProps) {
  const [selectedPalette, setSelectedPalette] = useState<string>(ALL_PALETTES[0].id);
  const [selectedColorIndex, setSelectedColorIndex] = useState(0);
  const [search, setSearch] = useState('');

  const palette = ALL_PALETTES.find(p => p.id === selectedPalette) || ALL_PALETTES[0];
  const paletteOptions = getPaletteOptions();

  const filteredColors = search.trim()
    ? palette.colors.filter(c =>
        c.name.toLowerCase().includes(search.toLowerCase()) ||
        c.catalog.toLowerCase().includes(search.toLowerCase())
      )
    : palette.colors;

  // Find nearest threads in current palette for each design color
  const nearestThreads = currentColors.map(hex => findNearestThread(hex, palette));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border-subtle">
          <h3 className="text-sm font-bold text-foreground">Thread Palette</h3>
          <button
            onClick={onClose}
            className="text-text-muted hover:text-foreground transition-colors text-lg"
            aria-label="Close palette selector"
          >
            &times;
          </button>
        </div>

        {/* Palette selector + search */}
        <div className="px-4 py-2 border-b border-border-subtle space-y-2">
          <div className="flex gap-2">
            <select
              value={selectedPalette}
              onChange={(e) => setSelectedPalette(e.target.value)}
              className="flex-1 text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground"
              aria-label="Select thread manufacturer"
            >
              {paletteOptions.map(p => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <select
              value={selectedColorIndex}
              onChange={(e) => setSelectedColorIndex(parseInt(e.target.value, 10))}
              className="text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground"
              aria-label="Select color slot to assign"
            >
              {currentColors.map((color, i) => (
                <option key={i} value={i}>Slot {i + 1}</option>
              ))}
            </select>
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or catalog #..."
            className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground"
            aria-label="Search threads"
          />
        </div>

        {/* Suggested matches */}
        <div className="px-4 py-2 border-b border-border-subtle bg-gray-50 dark:bg-gray-800/50">
          <p className="text-[10px] text-text-muted mb-1 font-medium uppercase tracking-wider">Nearest Matches for Your Colors</p>
          <div className="flex flex-wrap gap-2">
            {nearestThreads.map((thread, i) => (
              <button
                key={i}
                onClick={() => onColorSelect(i, thread.hex, thread)}
                className="flex items-center gap-1.5 px-2 py-1 rounded border border-border-subtle hover:bg-accent-soft/30 transition-colors text-[10px]"
                title={`${thread.name} (${thread.catalog})`}
              >
                <span
                  className="w-3 h-3 rounded-sm border border-gray-300"
                  style={{ backgroundColor: thread.hex }}
                />
                <span className="font-mono text-text-muted">{thread.catalog}</span>
                <span className="text-text-secondary truncate max-w-[80px]">{thread.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Color grid */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
            {filteredColors.map((tc) => (
              <button
                key={tc.catalog}
                onClick={() => onColorSelect(selectedColorIndex, tc.hex, tc)}
                className="flex flex-col items-center gap-1 p-2 rounded-lg border border-border-subtle hover:border-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                title={`${tc.catalog} — ${tc.name}`}
              >
                <span
                  className="w-8 h-8 rounded-md border border-gray-300 shadow-sm"
                  style={{ backgroundColor: tc.hex }}
                />
                <span className="text-[9px] font-mono text-text-muted leading-tight">{tc.catalog}</span>
                <span className="text-[9px] text-text-secondary leading-tight text-center truncate w-full">{tc.name}</span>
              </button>
            ))}
          </div>
          {filteredColors.length === 0 && (
            <p className="text-sm text-text-muted text-center py-8">No threads match &ldquo;{search}&rdquo;</p>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-border-subtle flex justify-between items-center">
          <span className="text-[10px] text-text-muted">
            {palette.colors.length} colors in {palette.manufacturer} {palette.line}
          </span>
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
