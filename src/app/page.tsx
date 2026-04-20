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
                Convert raster images to laser-ready SVG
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
                <li>Upload a raster image (PNG, JPG, BMP)</li>
                <li>Adjust threshold, detail, and smoothing settings</li>
                <li>Convert to optimized SVG for laser engraving</li>
                <li>Download SVG for LightBurn, LaserGRBL, etc.</li>
                <li>Optionally export G-code for GRBL machines</li>
              </ol>
            </div>
          </div>
        ) : (
          /* ── Editor State ──────────────────────────────────── */
          <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr] gap-6">
            {/* Settings Sidebar */}
            <aside className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4 h-fit xl:sticky xl:top-4 max-h-[calc(100vh-120px)] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">Settings</h2>
                <button
                  onClick={() => setSettings(DEFAULT_SETTINGS)}
                  className="text-xs text-blue-600 hover:text-blue-800"
                >
                  Reset defaults
                </button>
              </div>
              <SettingsPanel settings={settings} onChange={setSettings} />

              {/* Convert Button */}
              <div className="mt-6 space-y-3">
                <button
                  onClick={handleConvert}
                  disabled={isProcessing}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 rounded-lg transition-colors"
                >
                  {isProcessing ? 'Converting...' : 'Convert to SVG'}
                </button>

                {svgContent && (
                  <button
                    onClick={handleDownloadSvg}
                    className="w-full py-2.5 px-4 text-sm font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 dark:text-blue-400 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 rounded-lg transition-colors"
                  >
                    Download SVG
                  </button>
                )}
              </div>
            </aside>

            {/* Main Content */}
            <div className="space-y-4">
              {error && (
                <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg">
                  <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
                </div>
              )}

              <PreviewPanel
                originalImage={originalImage}
                svgContent={svgContent}
                isProcessing={isProcessing}
                stats={stats}
              />

              {/* G-code Export */}
              <GcodeExport svgContent={svgContent} />

              {/* Quick Tips */}
              {svgContent && stats && (
                <div className="p-4 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg">
                  <h3 className="text-sm font-medium text-amber-800 dark:text-amber-300 mb-2">
                    Optimization Tips
                  </h3>
                  <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1">
                    {stats.nodeCount > 5000 && (
                      <li>High node count ({stats.nodeCount}). Increase Path Simplification or reduce Detail Level.</li>
                    )}
                    {stats.pathCount > 500 && (
                      <li>Many paths ({stats.pathCount}). Increase Min Feature Size to remove tiny details.</li>
                    )}
                    <li>Use &ldquo;Line&rdquo; mode for cutting, &ldquo;Fill&rdquo; mode for engraving.</li>
                    <li>Test with your laser software before sending to machine.</li>
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
