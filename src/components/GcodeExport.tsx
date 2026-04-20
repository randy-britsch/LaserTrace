'use client';

import { useState } from 'react';
import type { GcodeSettings } from '@/lib/types';
import { DEFAULT_GCODE_SETTINGS } from '@/lib/types';

interface GcodeExportProps {
  svgContent: string | null;
}

export default function GcodeExport({ svgContent }: GcodeExportProps) {
  const [settings, setSettings] = useState<GcodeSettings>(DEFAULT_GCODE_SETTINGS);
  const [gcode, setGcode] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const generateGcode = async () => {
    if (!svgContent) return;
    setIsGenerating(true);
    setError(null);

    try {
      const response = await fetch('/api/gcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ svg: svgContent, settings }),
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
    <div className="border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-800 flex items-center justify-between hover:bg-gray-100 dark:hover:bg-gray-750 transition-colors"
      >
        <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300">
          G-code Export (GRBL)
        </h3>
        <svg
          className={`w-4 h-4 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="p-4 space-y-4">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Generate GRBL-compatible G-code for direct machine control. SVG paths are converted to linear moves (G0/G1) with laser on/off commands (M4/M5).
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1">
                Feed Rate (mm/min)
              </label>
              <input
                type="number"
                value={settings.feedRate}
                min={1}
                max={10000}
                onChange={(e) => setSettings({ ...settings, feedRate: parseInt(e.target.value) || 1000 })}
                className="w-full text-sm border border-gray-300 dark:border-gray-600 rounded-md px-2 py-1.5 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200"
                aria-label="Feed Rate"
              />
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">Speed while engraving/cutting. Lower = deeper/darker burn.</p>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1">
                Travel Speed (mm/min)
              </label>
              <input
                type="number"
                value={settings.travelFeedRate}
                min={1}
                max={10000}
                onChange={(e) => setSettings({ ...settings, travelFeedRate: parseInt(e.target.value) || 3000 })}
                className="w-full text-sm border border-gray-300 dark:border-gray-600 rounded-md px-2 py-1.5 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200"
                aria-label="Travel Speed"
              />
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">Speed for non-cutting moves (laser off). Can be much faster than feed rate.</p>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1">
                Laser Power Max (S)
              </label>
              <input
                type="number"
                value={settings.laserPowerMax}
                min={0}
                max={1000}
                onChange={(e) => setSettings({ ...settings, laserPowerMax: parseInt(e.target.value) || 1000 })}
                className="w-full text-sm border border-gray-300 dark:border-gray-600 rounded-md px-2 py-1.5 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200"
                aria-label="Laser Power Max"
              />
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">GRBL S-value (0–1000). Start at 300 for testing, increase for deeper cuts.</p>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1">
                Laser Power Min (S)
              </label>
              <input
                type="number"
                value={settings.laserPowerMin}
                min={0}
                max={1000}
                onChange={(e) => setSettings({ ...settings, laserPowerMin: parseInt(e.target.value) || 0 })}
                className="w-full text-sm border border-gray-300 dark:border-gray-600 rounded-md px-2 py-1.5 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200"
                aria-label="Laser Power Min"
              />
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">Power during travel moves. Usually 0 (laser off while moving).</p>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={generateGcode}
              disabled={!svgContent || isGenerating}
              className="flex-1 px-4 py-2 text-sm font-medium text-white bg-green-600 hover:bg-green-700 disabled:bg-gray-400 rounded-lg transition-colors"
              aria-label={isGenerating ? 'Generating G-code' : 'Generate G-code'}
            >
              {isGenerating ? 'Generating...' : 'Generate G-code'}
            </button>
            {gcode && (
              <button
                onClick={downloadGcode}
                className="px-4 py-2 text-sm font-medium text-green-700 bg-green-50 hover:bg-green-100 dark:text-green-400 dark:bg-green-900/30 dark:hover:bg-green-900/50 rounded-lg transition-colors"
                aria-label="Download G-code file"
              >
                Download .gcode
              </button>
            )}
          </div>
          {!gcode && !error && (
            <p className="text-[10px] text-gray-400 dark:text-gray-500">
              G-code output uses absolute positioning (G90), mm units (G21), and M4/M5 for laser control. Compatible with GRBL 1.1+.
            </p>
          )}

          {error && (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          )}

          {gcode && (
            <div className="mt-2">
              <pre className="text-xs bg-gray-900 text-green-400 p-3 rounded-lg max-h-48 overflow-auto font-mono">
                {gcode.slice(0, 2000)}{gcode.length > 2000 ? '\n... (truncated)' : ''}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
