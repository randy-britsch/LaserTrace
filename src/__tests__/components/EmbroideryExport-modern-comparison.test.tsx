/**
 * @jest-environment jsdom
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import EmbroideryExport from '@/components/EmbroideryExport';

jest.mock('@/lib/text-detection', () => ({
  detectText: jest.fn().mockResolvedValue({
    regions: [],
    imageWidth: 200,
    imageHeight: 100,
  }),
}));

jest.mock('@/lib/text-renderer', () => ({
  FONT_OPTIONS: [
    { id: 'dancing-script', label: 'Dancing Script (Cursive)', style: 'cursive', path: '/fonts/DancingScript-Regular.ttf' },
  ],
  renderTextToSvgPaths: jest.fn().mockResolvedValue(''),
  defaultFontForText: jest.fn().mockReturnValue('dancing-script'),
}));

jest.mock('@/lib/svg-merge', () => ({
  mergeSvgWithTextPaths: jest.fn((svg: string) => svg),
}));

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

(global as unknown as { ResizeObserver: typeof ResizeObserverMock }).ResizeObserver = ResizeObserverMock;

const SVG_CONTENT = '<svg viewBox="0 0 100 100"><path d="M0 0 L20 20"/></svg>';

function makeAnalyzeResponse(recommendedPipeline: 'logo-fill' | 'line-running') {
  return {
    success: true,
    analysis: {
      detectedType: recommendedPipeline === 'logo-fill' ? 'logo' : 'line-art',
      recommendedPipeline,
      confidence: 0.9,
      image: {
        width: 100,
        height: 100,
        hasAlpha: false,
        hasTransparentBackground: false,
      },
      color: {
        estimatedColorCount: 2,
        dominantColors: ['#111111'],
        hasGradients: false,
        isMostlyMonochrome: true,
      },
      geometry: {
        edgeDensity: 0.4,
        tinyDetailScore: 0.2,
      },
      stitchability: {
        score: 85,
        recommendedMinWidthMm: 1.4,
        warnings: [],
      },
    },
  };
}

function makePrepareResponse() {
  return {
    success: true,
    objects: [
      {
        id: 'obj-1',
        source: { kind: 'svg-path' },
        role: 'fill',
        color: { hex: '#111111' },
        geometry: {
          pathData: 'M 0 0 L 10 0 L 10 10 L 0 10 Z',
          bounds: { x: 0, y: 0, width: 10, height: 10 },
          areaMm2: 100,
          minWidthMm: 10,
          maxWidthMm: 10,
        },
        stitch: {
          density: 0.45,
          stitchAngle: 45,
          underlay: true,
          pullCompensationMm: 0.2,
        },
        warnings: [],
      },
    ],
    summary: {
      objectCount: 1,
      fillCount: 1,
      satinCount: 0,
      runningCount: 0,
      ignoredCount: 0,
      reviewCount: 0,
      warnings: [],
    },
  };
}

function makeDigitizeResponse() {
  return {
    success: true,
    plan: {
      id: 'plan-1',
      sourceObjectIds: ['obj-1'],
      widthMm: 100,
      heightMm: 100,
      units: 'mm',
      threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
      operations: [
        {
          id: 'op-1',
          type: 'fill',
          objectId: 'obj-1',
          colorHex: '#111111',
          geometry: {
            rings: [
              [
                { x: 0, y: 0 },
                { x: 20, y: 0 },
                { x: 20, y: 20 },
                { x: 0, y: 20 },
                { x: 0, y: 0 },
              ],
            ],
          },
          stitchSettings: {
            fillSpacingMm: 0.4,
            fillAngleDeg: 0,
          },
          estimatedStitches: 20,
          warnings: [],
        },
      ],
      summary: {
        operationCount: 1,
        fillCount: 1,
        satinCount: 0,
        runningCount: 0,
        colorChangeCount: 0,
        trimCount: 0,
        estimatedStitchCount: 20,
        estimatedThreadChanges: 0,
      },
      warnings: [],
    },
  };
}

function makeCoordinateResponse(stitchCount = 12, id = 'coord-1') {
  return {
    success: true,
    coordinatePlan: {
      id,
      units: 'mm',
      widthMm: 100,
      heightMm: 100,
      threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
      commands: [
        { type: 'jump', x: 0, y: 0 },
        { type: 'stitch', x: 1, y: 1, colorHex: '#111111' },
        { type: 'stitch', x: 2, y: 2, colorHex: '#111111' },
      ],
      summary: {
        commandCount: 3,
        stitchCount,
        jumpCount: 1,
        trimCount: 0,
        colorChangeCount: 0,
        stopCount: 0,
        threadChanges: 0,
      },
      warnings: [],
    },
  };
}

function makeComparisonResponse(params: { legacySuccess: boolean; modernSuccess: boolean }) {
  return {
    success: true,
    format: 'dst',
    legacy: {
      pipeline: 'legacy',
      success: params.legacySuccess,
      metrics: {
        fileSizeBytes: params.legacySuccess ? 12400 : undefined,
        stitchCount: params.legacySuccess ? 18920 : undefined,
        trimCount: params.legacySuccess ? 22 : undefined,
        colorChangeCount: params.legacySuccess ? 3 : undefined,
        warningCount: 3,
      },
      warnings: [],
      errors: params.legacySuccess ? [] : ['legacy failed'],
    },
    modern: {
      pipeline: 'modern',
      success: params.modernSuccess,
      metrics: {
        fileSizeBytes: params.modernSuccess ? 10800 : undefined,
        stitchCount: params.modernSuccess ? 17460 : undefined,
        trimCount: params.modernSuccess ? 14 : undefined,
        colorChangeCount: params.modernSuccess ? 3 : undefined,
        warningCount: 7,
      },
      warnings: [],
      errors: params.modernSuccess ? [] : ['modern failed'],
    },
    comparison: {
      stitchCountDelta: -1460,
      commandCountDelta: -1200,
      trimCountDelta: -8,
      colorChangeDelta: 0,
      fileSizeDeltaBytes: -1600,
      modernWarningsOnly: ['a'],
      legacyWarningsOnly: ['b'],
    },
  };
}

function makeJsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

function normalizeUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return String(input);
}

async function driveToCoordinateSummary() {
  fireEvent.click(screen.getByRole('button', { name: 'Analyze for Embroidery' }));
  await waitFor(() => expect(screen.getByText(/Recommended pipeline:/)).toBeInTheDocument());

  fireEvent.click(screen.getByText('Prepare Embroidery Objects'));
  await waitFor(() => expect(screen.getByText('Object summary')).toBeInTheDocument());

  fireEvent.click(screen.getByText('Create Stitch Plan'));
  await waitFor(() => expect(screen.getByText('Stitch Plan Summary')).toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: 'Generate Stitch Coordinates' }));
  await waitFor(() => expect(screen.getByText('Coordinate Summary')).toBeInTheDocument());
}

describe('EmbroideryExport modern comparison gating (10B)', () => {
  const clipboardWriteText = jest.fn<Promise<void>, [string]>(() => Promise.resolve());

  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: jest.fn(() => 'blob:mock-url'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: jest.fn(),
    });

    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      writable: true,
      value: jest.fn(() => null),
    });

    Object.defineProperty(global.navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: {
        writeText: clipboardWriteText,
      },
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('requires fresh comparison before modern export and enables after modern-success comparison', async () => {
    const exportBodies: Array<Record<string, unknown>> = [];

    const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = normalizeUrl(input);

      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('logo-fill'));
      if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
      if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
      if (url.endsWith('/api/embroidery/coordinates')) return makeJsonResponse(makeCoordinateResponse(24));
      if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse(makeComparisonResponse({ legacySuccess: true, modernSuccess: true }));
      if (url.endsWith('/api/embroidery/export-debug')) {
        if (init?.body) exportBodies.push(JSON.parse(init.body as string) as Record<string, unknown>);
        return makeJsonResponse({
          success: true,
          fileBase64: btoa('mock'),
          filename: 'modern-logo.dst',
          mimeType: 'application/octet-stream',
          warnings: [],
        });
      }
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinateSummary();

    fireEvent.click(screen.getByLabelText('Enable modern pipeline export'));

    const exportButton = screen.getByRole('button', { name: 'Export with Modern Pipeline' });
    expect(exportButton).toBeDisabled();
    expect(screen.getByText('Run a fresh comparison before exporting with the modern pipeline.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run Comparison' }));

    await waitFor(() => expect(screen.getByText('Metric')).toBeInTheDocument());
    await waitFor(() => expect(exportButton).toBeEnabled());

    fireEvent.click(exportButton);
    await waitFor(() => expect(screen.getAllByText('Generated modern-logo.dst').length).toBeGreaterThan(0));
    expect(exportBodies).toHaveLength(1);

    await waitFor(() => expect(screen.getByText('Modern export completed')).toBeInTheDocument());
    expect(screen.getByText('File: modern-logo.dst')).toBeInTheDocument();
    expect(screen.getByText('Comparison reviewed: yes')).toBeInTheDocument();
    expect(screen.getByText('Modern warnings: 0')).toBeInTheDocument();
    expect(screen.getByText('Stitch delta vs legacy: -1,460')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Copy export summary' }));
    await waitFor(() => expect(clipboardWriteText).toHaveBeenCalledTimes(1));
    expect(clipboardWriteText).toHaveBeenCalledWith(
      [
        'Modern export completed',
        'File: modern-logo.dst',
        'Comparison reviewed: yes',
        'Modern warnings: 0',
        'Stitch delta vs legacy: -1,460',
      ].join('\n'),
    );
    await waitFor(() => expect(screen.getByText('Copied export summary.')).toBeInTheDocument());
  }, 20000);

  it('disables modern export when modern comparison fails', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = normalizeUrl(input);

      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('logo-fill'));
      if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
      if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
      if (url.endsWith('/api/embroidery/coordinates')) return makeJsonResponse(makeCoordinateResponse(24));
      if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse(makeComparisonResponse({ legacySuccess: true, modernSuccess: false }));
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinateSummary();
    fireEvent.click(screen.getByLabelText('Enable modern pipeline export'));
    fireEvent.click(screen.getByRole('button', { name: 'Run Comparison' }));

    await waitFor(() => expect(screen.getAllByText('Modern comparison failed. Modern export is disabled.').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: 'Export with Modern Pipeline' })).toBeDisabled();
  });

  it('shows legacy-failure warning and still allows export when modern comparison succeeds', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = normalizeUrl(input);

      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('logo-fill'));
      if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
      if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
      if (url.endsWith('/api/embroidery/coordinates')) return makeJsonResponse(makeCoordinateResponse(24));
      if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse(makeComparisonResponse({ legacySuccess: false, modernSuccess: true }));
      if (url.endsWith('/api/embroidery/export-debug')) {
        return makeJsonResponse({
          success: true,
          fileBase64: btoa('mock'),
          filename: 'modern-logo.dst',
          mimeType: 'application/octet-stream',
          warnings: [],
        });
      }
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinateSummary();
    fireEvent.click(screen.getByLabelText('Enable modern pipeline export'));
    fireEvent.click(screen.getByRole('button', { name: 'Run Comparison' }));

    await waitFor(() => expect(screen.getByText('Legacy comparison failed, but modern pipeline produced a file. Review carefully before exporting.')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Export with Modern Pipeline' })).toBeEnabled();
  }, 20000);

  it('marks comparison stale when coordinate options change or format changes', async () => {
    const coordinateBodies: Array<Record<string, unknown>> = [];
    let coordinateCall = 0;

    const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = normalizeUrl(input);

      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('logo-fill'));
      if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
      if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
      if (url.endsWith('/api/embroidery/coordinates')) {
        coordinateCall += 1;
        if (init?.body) coordinateBodies.push(JSON.parse(init.body as string) as Record<string, unknown>);
        return makeJsonResponse(makeCoordinateResponse(24, `coord-${coordinateCall}`));
      }
      if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse(makeComparisonResponse({ legacySuccess: true, modernSuccess: true }));
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinateSummary();
    fireEvent.click(screen.getByLabelText('Enable modern pipeline export'));
    fireEvent.click(screen.getByRole('button', { name: 'Run Comparison' }));

    const exportButton = screen.getByRole('button', { name: 'Export with Modern Pipeline' });
    await waitFor(() => expect(exportButton).toBeEnabled());

    fireEvent.change(screen.getByLabelText('Modern export fill angle'), { target: { value: '30' } });
    expect(exportButton).toBeDisabled();
    expect(screen.getAllByText('Coordinate options changed. Regenerate stitch coordinates before exporting with the modern pipeline.').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Generate Stitch Coordinates' }));
    await waitFor(() => expect(coordinateBodies.length).toBeGreaterThanOrEqual(2));
    expect(exportButton).toBeDisabled();

    const rerunComparisonButton = screen.getByRole('button', { name: 'Run Comparison' });
    await waitFor(() => expect(rerunComparisonButton).toBeEnabled());
    fireEvent.click(rerunComparisonButton);
    await waitFor(() => expect(exportButton).toBeEnabled());

    fireEvent.change(screen.getByLabelText('Experimental debug export format'), { target: { value: 'pes' } });
    expect(exportButton).toBeDisabled();
    expect(screen.getAllByText('Run a fresh comparison before exporting with the modern pipeline.').length).toBeGreaterThan(0);
  }, 20000);

  it('clears prior modern export audit when modern pipeline inputs become stale', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = normalizeUrl(input);

      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('logo-fill'));
      if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
      if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
      if (url.endsWith('/api/embroidery/coordinates')) return makeJsonResponse(makeCoordinateResponse(24));
      if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse(makeComparisonResponse({ legacySuccess: true, modernSuccess: true }));
      if (url.endsWith('/api/embroidery/export-debug')) {
        return makeJsonResponse({
          success: true,
          fileBase64: btoa('mock'),
          filename: 'modern-logo.dst',
          mimeType: 'application/octet-stream',
          warnings: ['a', 'b'],
        });
      }
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinateSummary();
    fireEvent.click(screen.getByLabelText('Enable modern pipeline export'));
    fireEvent.click(screen.getByRole('button', { name: 'Run Comparison' }));

    const exportButton = screen.getByRole('button', { name: 'Export with Modern Pipeline' });
    await waitFor(() => expect(exportButton).toBeEnabled());

    fireEvent.click(exportButton);
    await waitFor(() => expect(screen.getByText('Modern export completed')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Modern export fill angle'), { target: { value: '18' } });
    await waitFor(() => expect(screen.queryByText('Modern export completed')).not.toBeInTheDocument());
  }, 20000);

  it('blocks non-logo flow for comparison and modern export while legacy export button remains available', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = normalizeUrl(input);

      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('line-running'));
      if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
      if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
      if (url.endsWith('/api/embroidery/coordinates')) return makeJsonResponse(makeCoordinateResponse(12));
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinateSummary();

    expect(screen.getByText('Comparison and modern export are available only for logo-fill designs.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run Comparison' })).not.toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Export with Modern Pipeline' })).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Download PES file' })).toBeInTheDocument();
    expect(screen.queryByText('Modern export completed')).not.toBeInTheDocument();
  });
});
