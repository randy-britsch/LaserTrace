/**
 * @jest-environment jsdom
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import LogoFlatBetaHarness from '@/components/embroidery/LogoFlatBetaHarness';
import type { BetaHarnessVerdict } from '@/lib/embroidery/beta-harness-gate';

function makeAnalyze(recommendedPipeline: string, detectedType: string) {
  return {
    success: true,
    analysis: {
      detectedType,
      recommendedPipeline,
      confidence: 0.9,
      image: { width: 100, height: 100, hasAlpha: false, hasTransparentBackground: false },
      color: { estimatedColorCount: 2, dominantColors: [], hasGradients: false, isMostlyMonochrome: true },
      geometry: { edgeDensity: 0.1, tinyDetailScore: 0.1 },
      stitchability: { score: 0.8, recommendedMinWidthMm: 1, warnings: [] },
    },
  };
}

function mockFetchRouter(analyze: ReturnType<typeof makeAnalyze>) {
  return jest.fn(async (url: string) => {
    if (url.endsWith('/analyze')) {
      return { json: async () => analyze } as Response;
    }
    if (url.endsWith('/color-trace')) {
      return {
        json: async () => ({ success: true, svg: '<svg viewBox="0 0 100 100"><path d="M0 0 L10 0 L10 10 Z"/></svg>' }),
      } as Response;
    }
    if (url.endsWith('/compare')) {
      return {
        json: async () => ({
          success: true,
          format: 'dst',
          legacy: { metrics: { stitchCount: 100 } },
          modern: {
            metrics: { stitchCount: 25011 },
            pipelineDebug: { logoStageTrace: { family: 'logo-flat', fidelityLossStage: 'none' } },
          },
        }),
      } as Response;
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

async function loadImageAndRun() {
  const fileInput = screen.getByLabelText('Load image') as HTMLInputElement;
  const file = new File(['x'], 'logo.png', { type: 'image/png' });
  fireEvent.change(fileInput, { target: { files: [file] } });
  await waitFor(() => expect(screen.getByText('Run diagnostics')).not.toBeDisabled());
  fireEvent.click(screen.getByText('Run diagnostics'));
}

function renderHarness(verdict: BetaHarnessVerdict) {
  return render(<LogoFlatBetaHarness logoFlatVerdict={verdict} />);
}

describe('LogoFlatBetaHarness', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('stays opt-in: run is disabled and gate shows opt-in until opted in', () => {
    renderHarness('beta-ready');
    expect(screen.getByText('Run diagnostics')).toBeDisabled();
    expect(screen.getByTestId('gate-status')).toHaveTextContent('opt-in');
    expect(screen.getByTestId('beta-export')).toBeDisabled();
  });

  it('shows a roster making logo-flat the only beta conversion path', () => {
    renderHarness('beta-ready');
    expect(screen.getByTestId('beta-scope-note')).toHaveTextContent('only beta conversion path');
    expect(screen.getByTestId('beta-scope-note')).toHaveTextContent('Floyd is stress evidence');

    const roster = screen.getByTestId('beta-roster');
    const betaPaths = roster.querySelectorAll('[data-role="beta-path"]');
    expect(betaPaths).toHaveLength(1);
    expect(betaPaths[0]).toHaveAttribute('data-family', 'logo-flat');
    expect(roster.querySelector('[data-family="line-art"]')).toHaveAttribute('data-role', 'compare-evidence');
    expect(roster.querySelector('[data-family="patch-illustration"]')).toHaveAttribute('data-role', 'compare-evidence');
    expect(roster.querySelector('[data-family="photo-like-manual-review"]')).toHaveAttribute('data-role', 'blocked-by-design');
  });

  it('runs logo-flat diagnostics end-to-end and unlocks export when beta-ready', async () => {
    const fetchMock = mockFetchRouter(makeAnalyze('logo-fill', 'logo'));
    global.fetch = fetchMock as unknown as typeof fetch;
    renderHarness('beta-ready');
    fireEvent.click(screen.getByLabelText('Opt in to the beta harness'));
    await loadImageAndRun();

    await waitFor(() => expect(screen.getByTestId('compare-summary')).toBeInTheDocument());
    expect(screen.getByTestId('analysis-summary')).toHaveTextContent('logo-flat');
    expect(screen.getByTestId('gate-status')).toHaveTextContent('go');
    expect(screen.getByTestId('beta-export')).not.toBeDisabled();
  });

  it('reads the live fixed logo-flat path: vectorizes then compares in logo-fill mode', async () => {
    const fetchMock = mockFetchRouter(makeAnalyze('logo-fill', 'logo'));
    global.fetch = fetchMock as unknown as typeof fetch;
    renderHarness('beta-ready');
    fireEvent.click(screen.getByLabelText('Opt in to the beta harness'));
    await loadImageAndRun();

    await waitFor(() => expect(screen.getByTestId('compare-summary')).toBeInTheDocument());

    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls.some((url) => url.endsWith('/color-trace'))).toBe(true);

    const compareCall = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/compare'));
    expect(compareCall).toBeDefined();
    const compareBody = JSON.parse(String((compareCall![1] as RequestInit).body));
    expect(compareBody.options?.classificationMode).toBe('logo-fill');
    expect(typeof compareBody.svg).toBe('string');
    expect(compareBody.svg).toContain('<path');

    // Live stitch count from the fixed pipeline, plus a logo stage trace proving the path.
    expect(screen.getByTestId('compare-summary')).toHaveTextContent('25011');
    expect(screen.getByTestId('compare-source')).toHaveTextContent('present (live fixed path)');
  });

  it('clears stale compare state when a new image is loaded', async () => {
    const fetchMock = mockFetchRouter(makeAnalyze('logo-fill', 'logo'));
    global.fetch = fetchMock as unknown as typeof fetch;
    renderHarness('beta-ready');
    fireEvent.click(screen.getByLabelText('Opt in to the beta harness'));
    await loadImageAndRun();
    await waitFor(() => expect(screen.getByTestId('compare-summary')).toBeInTheDocument());

    const fileInput = screen.getByLabelText('Load image') as HTMLInputElement;
    const nextFile = new File(['y'], 'logo-2.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [nextFile] } });

    await waitFor(() => expect(screen.queryByTestId('compare-summary')).not.toBeInTheDocument());
  });

  it('keeps export disabled for logo-flat when the decision matrix verdict is not beta-ready', async () => {
    global.fetch = mockFetchRouter(makeAnalyze('logo-fill', 'logo')) as unknown as typeof fetch;
    renderHarness('not-yet-ready');
    fireEvent.click(screen.getByLabelText('Opt in to the beta harness'));
    await loadImageAndRun();

    await waitFor(() => expect(screen.getByTestId('analysis-summary')).toBeInTheDocument());
    expect(screen.getByTestId('gate-status')).toHaveTextContent('hold');
    expect(screen.getByTestId('beta-export')).toBeDisabled();
  });

  it('keeps photo-like/manual-review blocked by design', async () => {
    global.fetch = mockFetchRouter(makeAnalyze('manual-review', 'photo')) as unknown as typeof fetch;
    renderHarness('beta-ready');
    fireEvent.click(screen.getByLabelText('Opt in to the beta harness'));
    await loadImageAndRun();

    await waitFor(() => expect(screen.getByTestId('analysis-summary')).toBeInTheDocument());
    expect(screen.getByTestId('analysis-summary')).toHaveTextContent('photo-like-manual-review');
    expect(screen.getByTestId('detected-role')).toHaveTextContent('blocked-by-design');
    expect(screen.getByTestId('gate-status')).toHaveTextContent('blocked');
    expect(screen.getByTestId('beta-export')).toBeDisabled();
    expect(screen.getByTestId('compare-only-note')).toHaveTextContent('not a beta conversion candidate');
    expect(screen.queryByTestId('compare-summary')).not.toBeInTheDocument();
  });

  it('does not promote line-art into the harness', async () => {
    global.fetch = mockFetchRouter(makeAnalyze('line-running', 'line-art')) as unknown as typeof fetch;
    renderHarness('beta-ready');
    fireEvent.click(screen.getByLabelText('Opt in to the beta harness'));
    await loadImageAndRun();

    await waitFor(() => expect(screen.getByTestId('analysis-summary')).toBeInTheDocument());
    expect(screen.getByTestId('analysis-summary')).toHaveTextContent('line-art');
    expect(screen.getByTestId('detected-role')).toHaveTextContent('compare-evidence');
    expect(screen.getByTestId('compare-only-note')).toHaveTextContent('compare/manual-review evidence only');
    expect(screen.getByTestId('beta-export')).toBeDisabled();
    expect(screen.queryByTestId('compare-summary')).not.toBeInTheDocument();
  });
});
