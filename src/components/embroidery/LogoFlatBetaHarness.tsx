'use client';

import React, { useMemo, useState } from 'react';
import {
  BETA_HARNESS_FAMILY,
  betaHarnessFamilyRoster,
  evaluateBetaHarnessGate,
  familyFromAnalysis,
  type BetaHarnessVerdict,
} from '@/lib/embroidery/beta-harness-gate';
import type { EmbroideryFixtureFamily } from '@/__tests__/fixtures/embroidery-family-fixtures';
import type { EmbroideryAnalysis } from '@/lib/embroidery/types';

interface CompareSummary {
  format: string;
  legacyStitches?: number;
  modernStitches?: number;
  /** Whether the modern logo-flat pipeline returned a logo stage trace (proves the live fixed path ran). */
  modernHasStageTrace?: boolean;
}

interface LogoFlatBetaHarnessProps {
  /** Canonical logo-flat verdict sourced from the family readiness decision matrix. */
  logoFlatVerdict: BetaHarnessVerdict;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export default function LogoFlatBetaHarness({ logoFlatVerdict }: LogoFlatBetaHarnessProps) {
  const [optedIn, setOptedIn] = useState(false);
  const [imageData, setImageData] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<EmbroideryAnalysis | null>(null);
  const [compare, setCompare] = useState<CompareSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detectedFamily: EmbroideryFixtureFamily | null = useMemo(() => {
    if (!analysis) return null;
    return familyFromAnalysis({
      recommendedPipeline: analysis.recommendedPipeline,
      detectedType: analysis.detectedType,
    });
  }, [analysis]);

  const gate = useMemo(
    () =>
      evaluateBetaHarnessGate({
        optedIn,
        detectedFamily: detectedFamily ?? BETA_HARNESS_FAMILY,
        logoFlatVerdict,
      }),
    [optedIn, detectedFamily, logoFlatVerdict],
  );

  const roster = useMemo(() => betaHarnessFamilyRoster(), []);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setError(null);
    setAnalysis(null);
    setCompare(null);
    if (!file) {
      setImageData(null);
      return;
    }
    try {
      setImageData(await readFileAsDataUrl(file));
    } catch {
      setError('Could not read the selected image.');
    }
  }

  async function runDiagnostics() {
    if (!imageData) {
      setError('Load an image first.');
      return;
    }
    setBusy(true);
    setError(null);
    setCompare(null);
    try {
      const analyzeRes = await fetch('/api/embroidery/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageData }),
      });
      const analyzeJson = await analyzeRes.json();
      if (!analyzeJson.success) throw new Error(analyzeJson.error ?? 'Analyze failed.');
      const nextAnalysis: EmbroideryAnalysis = analyzeJson.analysis;
      setAnalysis(nextAnalysis);

      const family = familyFromAnalysis({
        recommendedPipeline: nextAnalysis.recommendedPipeline,
        detectedType: nextAnalysis.detectedType,
      });
      const access = evaluateBetaHarnessGate({ optedIn, detectedFamily: family, logoFlatVerdict });
      if (!access.harnessEnabled) {
        // Family-gated: stop after analyze for non-logo-flat images.
        return;
      }

      // Vectorize the artwork exactly as the main converter / live sanity path does.
      // The harness previously fed prepare's prepared-object outline into compare in
      // generic mode, which is not the fixed logo-flat output path. Vectorizing here and
      // running compare in 'logo-fill' mode makes the harness read the same pipeline the
      // sanity script verified.
      const traceRes = await fetch('/api/color-trace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageData,
          hoopWidth: 100,
          hoopHeight: 100,
          artworkStyle: 'auto',
          perceptionCategoryHint: 'auto',
        }),
      });
      const traceJson = await traceRes.json();
      const artworkSvg: string | undefined = traceJson?.svg;
      if (!artworkSvg) throw new Error(traceJson?.error ?? 'Vectorization did not return an SVG.');

      const compareRes = await fetch('/api/embroidery/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          svg: artworkSvg,
          format: 'dst',
          options: { classificationMode: 'logo-fill' },
        }),
      });
      const compareJson = await compareRes.json();
      if (!compareJson.success) throw new Error(compareJson.error ?? 'Compare failed.');
      setCompare({
        format: compareJson.format,
        legacyStitches: compareJson.legacy?.metrics?.stitchCount,
        modernStitches: compareJson.modern?.metrics?.stitchCount,
        modernHasStageTrace: Boolean(compareJson.modern?.pipelineDebug?.logoStageTrace),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostics failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Logo-flat beta harness" className="beta-harness">
      <header>
        <h2>Logo-flat beta harness</h2>
        <p>
          Opt-in, diagnostic-first beta harness for the <strong>{BETA_HARNESS_FAMILY}</strong> family. The
          default export path is unchanged; the canonical family readiness decision matrix remains the
          go/no-go checkpoint.
        </p>
        <p data-testid="beta-scope-note">
          <strong>{BETA_HARNESS_FAMILY}</strong> is the only beta conversion path. Line-art,
          patch-illustration, and photo-like/manual-review are <strong>not beta-ready</strong> and are
          shown only as compare/manual-review evidence (for example, Floyd is stress evidence, not a beta
          candidate).
        </p>
      </header>

      <ul data-testid="beta-roster" aria-label="Beta eligibility by family">
        {roster.map((entry) => (
          <li key={entry.family} data-family={entry.family} data-role={entry.role}>
            <strong>{entry.family}</strong>: {entry.label}
          </li>
        ))}
      </ul>

      <label>
        <input
          type="checkbox"
          checked={optedIn}
          onChange={(event) => setOptedIn(event.target.checked)}
        />
        Opt in to the beta harness
      </label>

      <div>
        <input type="file" accept="image/*" aria-label="Load image" onChange={handleFileChange} />
        <button type="button" onClick={runDiagnostics} disabled={!optedIn || !imageData || busy}>
          {busy ? 'Running…' : 'Run diagnostics'}
        </button>
      </div>

      <p role="status" data-testid="gate-status">
        Beta gate: {gate.status}
      </p>
      <ul aria-label="Gate reasons">
        {gate.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>

      {analysis && (
        <dl data-testid="analysis-summary">
          <dt>Detected family</dt>
          <dd>{detectedFamily}</dd>
          <dt>Recommended pipeline</dt>
          <dd>{analysis.recommendedPipeline}</dd>
          <dt>Beta role</dt>
          <dd data-testid="detected-role">{gate.familyRole}</dd>
        </dl>
      )}

      {analysis && gate.familyRole !== 'beta-path' && (
        <p role="note" data-testid="compare-only-note">
          {detectedFamily} is not a beta conversion candidate. It is available as
          compare/manual-review evidence only; only {BETA_HARNESS_FAMILY} can use the beta conversion path.
        </p>
      )}

      {compare && (
        <dl data-testid="compare-summary">
          <dt>Format</dt>
          <dd>{compare.format}</dd>
          <dt>Legacy stitches</dt>
          <dd>{compare.legacyStitches ?? '—'}</dd>
          <dt>Modern stitches</dt>
          <dd>{compare.modernStitches ?? '—'}</dd>
          <dt>Live logo-flat stage trace</dt>
          <dd data-testid="compare-source">{compare.modernHasStageTrace ? 'present (live fixed path)' : 'absent'}</dd>
        </dl>
      )}

      <button type="button" disabled={!gate.exportAllowed} data-testid="beta-export">
        Export (beta, opt-in)
      </button>

      {error && (
        <p role="alert" data-testid="harness-error">
          {error}
        </p>
      )}
    </section>
  );
}
