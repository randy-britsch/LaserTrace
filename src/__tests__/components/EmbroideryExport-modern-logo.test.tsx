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

function makePrepareResponse(includeLogoPrep = false) {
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
    logoPrep: includeLogoPrep
      ? {
          promotedFillCount: 2,
          promotedSatinCount: 0,
          recoveredFillCount: 1,
          recoveredSatinCount: 2,
          keptReviewCount: 2,
          keptBackgroundLikeCount: 2,
          overBudgetReviewCount: 0,
          remainingReviewObjects: [
            {
              id: 'obj-1',
              areaMm2: 9300.291,
              areaRatio: 0.9291,
              minWidthMm: 95.244,
              maxWidthMm: 97.647,
              reason: 'background-like',
            },
            {
              id: 'obj-16',
              areaMm2: 9975.605,
              areaRatio: 0.9965,
              minWidthMm: 99.778,
              maxWidthMm: 99.978,
              reason: 'background-like',
            },
          ],
        }
      : undefined,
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

function makeCoordinateResponse(stitchCount = 12) {
  return {
    success: true,
    coordinatePlan: {
      id: 'coord-1',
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

async function driveToStitchPlanSummary() {
  fireEvent.click(screen.getByRole('button', { name: 'Analyze for Embroidery' }));
  await waitFor(() => expect(screen.getByText(/Recommended pipeline:/)).toBeInTheDocument());

  fireEvent.click(screen.getByText('Prepare Embroidery Objects'));
  await waitFor(() => expect(screen.getByText('Object summary')).toBeInTheDocument());

  fireEvent.click(screen.getByText('Create Stitch Plan'));
  await waitFor(() => expect(screen.getByText('Stitch Plan Summary')).toBeInTheDocument());
}

describe('EmbroideryExport modern logo export gating', () => {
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
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('keeps modern export disabled for non-logo pipelines', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = normalizeUrl(input);
      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) {
        return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      }
      if (url.endsWith('/api/embroidery/analyze')) {
        return makeJsonResponse(makeAnalyzeResponse('line-running'));
      }
      if (url.endsWith('/api/embroidery/prepare')) {
        return makeJsonResponse(makePrepareResponse());
      }
      if (url.endsWith('/api/embroidery/digitize')) {
        return makeJsonResponse(makeDigitizeResponse());
      }
      if (url.endsWith('/api/embroidery/coordinates')) {
        return makeJsonResponse(makeCoordinateResponse(12));
      }
      if (url.endsWith('/api/embroidery/export-debug')) {
        return makeJsonResponse({
          success: true,
          fileBase64: btoa('mock'),
          filename: 'blocked.dst',
          mimeType: 'application/octet-stream',
          warnings: [],
        });
      }
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToStitchPlanSummary();
    fireEvent.click(screen.getByText('Generate Stitch Coordinates'));
    await waitFor(() => expect(screen.getByText('Coordinate Summary')).toBeInTheDocument());

    expect(screen.getByText('Comparison and modern export are available only for logo-fill designs.')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Enable modern pipeline export'));

    expect(screen.queryByRole('button', { name: 'Run Comparison' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export with Modern Pipeline' })).not.toBeInTheDocument();
    const exportCalls = fetchMock.mock.calls.filter(([input]) => normalizeUrl(input as RequestInfo | URL).endsWith('/api/embroidery/export-debug'));
    expect(exportCalls).toHaveLength(0);
  });

  it('applies coordinate options before generation and enforces stale-regenerate flow for modern export', async () => {
    const coordinateBodies: Array<Record<string, unknown>> = [];
    const exportBodies: Array<Record<string, unknown>> = [];

    const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = normalizeUrl(input);
      const body = init?.body ? JSON.parse(init.body as string) as Record<string, unknown> : undefined;

      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) {
        return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      }
      if (url.endsWith('/api/embroidery/analyze')) {
        return makeJsonResponse(makeAnalyzeResponse('logo-fill'));
      }
      if (url.endsWith('/api/embroidery/prepare')) {
        return makeJsonResponse(makePrepareResponse());
      }
      if (url.endsWith('/api/embroidery/digitize')) {
        return makeJsonResponse(makeDigitizeResponse());
      }
      if (url.endsWith('/api/embroidery/coordinates')) {
        if (body) coordinateBodies.push(body);
        return makeJsonResponse(makeCoordinateResponse(24));
      }
      if (url.endsWith('/api/embroidery/export-debug')) {
        if (body) exportBodies.push(body);
        return makeJsonResponse({
          success: true,
          fileBase64: btoa('mock'),
          filename: 'modern-logo.dst',
          mimeType: 'application/octet-stream',
          warnings: [],
        });
      }
      if (url.endsWith('/api/embroidery/compare')) {
        return makeJsonResponse({
          success: true,
          format: 'dst',
          legacy: {
            pipeline: 'legacy',
            success: true,
            metrics: {
              fileSizeBytes: 12400,
              stitchCount: 18920,
              trimCount: 22,
              colorChangeCount: 3,
              warningCount: 3,
            },
            warnings: [],
            errors: [],
          },
          modern: {
            pipeline: 'modern',
            success: true,
            metrics: {
              fileSizeBytes: 10800,
              stitchCount: 17460,
              trimCount: 14,
              colorChangeCount: 3,
              warningCount: 7,
            },
            warnings: [],
            errors: [],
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
        });
      }
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToStitchPlanSummary();

    const pathAwareCheckbox = screen.getByLabelText('Modern export path-aware fill');
    const fillAngleInput = screen.getByLabelText('Modern export fill angle');
    const generateCoordinatesButton = screen.getByRole('button', { name: 'Generate Stitch Coordinates' });

    expect(pathAwareCheckbox).toBeInTheDocument();
    expect(fillAngleInput).toBeInTheDocument();
    expect(pathAwareCheckbox.compareDocumentPosition(generateCoordinatesButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(pathAwareCheckbox);
    fireEvent.change(fillAngleInput, { target: { value: '45' } });
    fireEvent.click(generateCoordinatesButton);

    await waitFor(() => expect(screen.getByText('Coordinate Summary')).toBeInTheDocument());
    await waitFor(() => expect(coordinateBodies.length).toBeGreaterThanOrEqual(1));

    const firstCoordinateRequest = coordinateBodies[0];
    const firstCoordinateOptions = firstCoordinateRequest.options as Record<string, unknown>;
    expect(firstCoordinateOptions.pathAwareFill).toBe(true);
    expect(firstCoordinateOptions.defaultFillAngleDeg).toBe(45);

    const exportButton = screen.getByRole('button', { name: 'Export with Modern Pipeline' });
    expect(exportButton).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Enable modern pipeline export'));
    expect(exportButton).toBeDisabled();
    expect(screen.getByText('Run a fresh comparison before exporting with the modern pipeline.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run Comparison' }));
    await waitFor(() => expect(exportButton).toBeEnabled());

    fireEvent.change(fillAngleInput, { target: { value: '30' } });
    expect(screen.getAllByText('Coordinate options changed. Regenerate stitch coordinates before exporting with the modern pipeline.').length).toBeGreaterThan(0);
    expect(exportButton).toBeDisabled();

    fireEvent.click(generateCoordinatesButton);
    await waitFor(() => expect(coordinateBodies.length).toBeGreaterThanOrEqual(2));

    const lastCoordinateRequest = coordinateBodies[coordinateBodies.length - 1];
    const lastCoordinateOptions = lastCoordinateRequest.options as Record<string, unknown>;
    expect(lastCoordinateOptions.pathAwareFill).toBe(true);
    expect(lastCoordinateOptions.defaultFillAngleDeg).toBe(30);
    expect(exportButton).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Run Comparison' }));
    await waitFor(() => expect(exportButton).toBeEnabled());

    fireEvent.click(exportButton);

    await waitFor(() => expect(screen.getAllByText('Generated modern-logo.dst').length).toBeGreaterThan(0));
    expect(exportBodies).toHaveLength(1);
    expect(exportBodies[0]).toMatchObject({ format: 'dst' });
  }, 20000);

  it('shows logo prep cleanup summary and background-like safety note for logo-fill', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = normalizeUrl(input);
      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) {
        return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      }
      if (url.endsWith('/api/embroidery/analyze')) {
        return makeJsonResponse(makeAnalyzeResponse('logo-fill'));
      }
      if (url.endsWith('/api/embroidery/prepare')) {
        return makeJsonResponse(makePrepareResponse(true));
      }
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Analyze for Embroidery' }));
    await waitFor(() => expect(screen.getByText(/Recommended pipeline:/)).toBeInTheDocument());

    fireEvent.click(screen.getByText('Prepare Embroidery Objects'));
    await waitFor(() => expect(screen.getByText('Logo cleanup')).toBeInTheDocument());

    expect(screen.getByText('Recovered fills: 1')).toBeInTheDocument();
    expect(screen.getByText('Recovered satins: 2')).toBeInTheDocument();
    expect(screen.getByText('Safety note: 2 large background-like region(s) were left unsewn for review.')).toBeInTheDocument();
    expect(screen.getByText('• obj-1: background-like (93% of design area)')).toBeInTheDocument();
  });
});
