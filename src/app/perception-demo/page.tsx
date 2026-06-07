'use client';

/**
 * Perception-demo page: upload an image, run the perception → bridge
 * pipeline server-side, and interact with the resulting LayeredSVG —
 * recolor layers, reorder them, toggle visibility, and download the
 * adjusted SVG.
 *
 * Intentionally isolated from the main page/UI (which is heavy WIP).
 * Use this as a reference when wiring the perception pipeline into the
 * primary export flow.
 */

import { useCallback, useMemo, useState } from 'react';
import type { LayeredSVG, InterpretationResult } from '@/lib/perception';
import {
  applyOverrides,
  type OverrideMap,
} from '@/components/perception/applyOverrides';
import { LayerOverridePanel } from '@/components/perception/LayerOverridePanel';
import { LayeredSvgPreview } from '@/components/perception/LayeredSvgPreview';

interface DemoResponse {
  layered: LayeredSVG;
  interpretation: InterpretationResult;
  candidates: Array<{ category: string; confidence: number; score: number; featureCount: number }>;
  finalCategory: string;
  durationMs: number;
}

export default function PerceptionDemoPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<DemoResponse | null>(null);
  const [overrides, setOverrides] = useState<OverrideMap>({});

  const onUpload = useCallback(async (file: File) => {
    setBusy(true);
    setError(null);
    setResponse(null);
    setOverrides({});
    try {
      const body = new FormData();
      body.append('image', file);
      const res = await fetch('/api/perception-demo', { method: 'POST', body });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      const data = (await res.json()) as DemoResponse;
      setResponse(data);
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setBusy(false);
    }
  }, []);

  const adjusted = useMemo(
    () => (response ? applyOverrides(response.layered, overrides) : null),
    [response, overrides],
  );

  const downloadAdjusted = useCallback(() => {
    if (!adjusted) return;
    const blob = new Blob([adjusted.svgXml], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `perception-${adjusted.category}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }, [adjusted]);

  return (
    <main className="max-w-6xl mx-auto p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold mb-1">Perception Demo</h1>
        <p className="text-sm text-gray-600">
          Upload an image to run the perception pipeline (deterministic CV detector → LLM interpreter →
          per-category SVG builder) and override per-layer thread colors, stitch order, or visibility
          before downloading.
        </p>
      </header>

      <section className="mb-6">
        <label className="block">
          <span className="text-sm font-medium text-gray-700">Upload image (PNG / JPEG / WebP, max 10MB)</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onUpload(f);
            }}
            className="mt-1 block text-sm"
          />
        </label>
        {busy && <p className="mt-2 text-sm text-gray-500">Running pipeline… (5–15s for one Gemini call)</p>}
        {error && (
          <p className="mt-2 text-sm text-red-600" data-testid="demo-error">
            {error}
          </p>
        )}
      </section>

      {response && adjusted && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-lg font-medium">Preview</h2>
              <button
                type="button"
                onClick={downloadAdjusted}
                className="text-sm px-3 py-1 border border-gray-300 rounded hover:bg-gray-50"
              >
                Download adjusted SVG
              </button>
            </div>
            <LayeredSvgPreview layered={response.layered} overrides={overrides} maxHeight={420} />
          </div>

          <div>
            <h2 className="text-lg font-medium mb-2">Interpreter verdict</h2>
            <div className="border border-gray-200 rounded p-3 bg-white text-sm space-y-1">
              <div>
                <span className="font-semibold">Final category:</span> {response.finalCategory}
              </div>
              <div>
                <span className="font-semibold">Interpreter:</span> {response.interpretation.interpreterId}
              </div>
              <div>
                <span className="font-semibold">Accepted:</span>{' '}
                {response.interpretation.accepted ? 'yes' : 'no'}
              </div>
              <div>
                <span className="font-semibold">Confidence:</span>{' '}
                {response.interpretation.confidence.toFixed(3)}
              </div>
              {response.interpretation.suggestedRedirect && (
                <div>
                  <span className="font-semibold">Redirected to:</span>{' '}
                  {response.interpretation.suggestedRedirect}
                </div>
              )}
              <div className="pt-1">
                <span className="font-semibold">Rationale:</span>{' '}
                <span className="text-gray-700">{response.interpretation.rationale}</span>
              </div>
              <div className="pt-1 text-xs text-gray-500">
                Pipeline time: {response.durationMs}ms
              </div>
            </div>

            <h2 className="text-lg font-medium mt-4 mb-2">Layers</h2>
            <LayerOverridePanel
              layered={response.layered}
              overrides={overrides}
              onChange={setOverrides}
            />

            <details className="mt-4 text-xs">
              <summary className="cursor-pointer text-gray-600">Detector candidates</summary>
              <ul className="font-mono mt-2 space-y-1">
                {response.candidates.map((c) => (
                  <li key={c.category}>
                    {c.category.padEnd(14)} score={c.score.toFixed(3)} conf={c.confidence.toFixed(3)} features={c.featureCount}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </section>
      )}
    </main>
  );
}
