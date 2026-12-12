/**
 * @jest-environment jsdom
 */

import React, { StrictMode } from 'react';
import { TextEncoder } from 'util';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import EmbroideryExport from '@/components/EmbroideryExport';
import { readPes } from '@/lib/processing/embroidery-reader';
import type { BetaHarnessVerdict } from '@/lib/embroidery/beta-harness-gate';

jest.mock('@/lib/text-detection', () => ({
  detectText: jest.fn().mockResolvedValue({ regions: [], imageWidth: 200, imageHeight: 100 }),
}));

jest.mock('@/lib/text-renderer', () => ({
  ...jest.requireActual('@/lib/text-renderer'),
  renderTextToSvgPaths: jest.fn().mockResolvedValue(''),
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
(global as unknown as { TextEncoder: typeof TextEncoder }).TextEncoder = TextEncoder;

const SVG_CONTENT = '<svg viewBox="0 0 100 100"><path d="M0 0 L20 20"/></svg>';
const COMPACT_DIRECT_LOGO_SVG = `<svg viewBox="0 0 100 100"><g fill-rule="evenodd" clip-rule="evenodd">
  <path d="M 10 10 c.5 0 79.5 0 80 0 L 90 90 L 10 90 Z"/>
  <path d="M 30 30 L 70 30 L 70 70 L 30 70 Z" fill="#fff"/>
</g></svg>`;
const PATCH_FILLED_SVG = '<svg viewBox="0 0 100 100"><path d="M10 10 L90 10 L90 90 L10 90 Z" fill="#111111" data-trace-mode="cartoon_render" data-fill-mode="solid"/></svg>';
const MODERN_COMPARE_PREVIEW_SVG = '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g id="coordinate-preview"><path d="M0 0 L20 20"/></g></svg>';

function getTracingModeSelect() {
  const summary = screen.getByText('Advanced tracing options');
  const details = summary.closest('details');
  if (details && !details.open) fireEvent.click(summary);
  return screen.getByLabelText('Tracing mode');
}

type TestPipeline = 'logo-fill' | 'lettering-graphics' | 'line-running' | 'patch-simplified' | 'manual-review' | 'flat-opaque-character' | 'flat-opaque-illustration';

function makeAnalyzeResponse(recommendedPipeline: TestPipeline, recommendedLetteringGraphics = false, transparentBackground = false) {
  const manualReviewWarning = 'This rendered transparent character has too much hair/shadow texture for automatic PES export. Use a simplified embroidery-ready image or manual digitizing.';
  const flatPatchReason = recommendedPipeline === 'flat-opaque-character' || recommendedPipeline === 'flat-opaque-illustration';
  return {
    success: true,
    analysis: {
      detectedType: recommendedPipeline === 'logo-fill'
        ? 'logo'
        : recommendedPipeline === 'lettering-graphics' || recommendedPipeline === 'patch-simplified' || flatPatchReason
          ? 'illustration'
          : recommendedPipeline === 'manual-review'
            ? 'illustration'
            : 'line-art',
      recommendedPipeline: flatPatchReason ? 'patch-simplified' : recommendedPipeline,
      recommendedLetteringGraphics,
      confidence: 0.9,
      image: { width: 100, height: 100, hasAlpha: transparentBackground, hasTransparentBackground: transparentBackground },
      color: { estimatedColorCount: 2, dominantColors: ['#111111'], hasGradients: false, isMostlyMonochrome: true },
      geometry: { edgeDensity: 0.4, tinyDetailScore: 0.2 },
      classificationReason: flatPatchReason ? recommendedPipeline : undefined,
      stitchability: {
        score: recommendedPipeline === 'manual-review' ? 3 : 85,
        recommendedMinWidthMm: recommendedPipeline === 'manual-review' ? 205 : 1.4,
        warnings: recommendedPipeline === 'manual-review' ? [manualReviewWarning] : [],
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
        stitch: { density: 0.45, stitchAngle: 45, underlay: true, pullCompensationMm: 0.2 },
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
            rings: [[{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 }]],
          },
          stitchSettings: { fillSpacingMm: 0.4, fillAngleDeg: 0 },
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

function makeCompareResponse(stitchCount = 25011) {
  return {
    success: true,
    format: 'dst',
    legacy: {
      pipeline: 'legacy',
      success: true,
      metrics: { stitchCount: 170, colorChangeCount: 0, warningCount: 0 },
      warnings: [],
      errors: [],
    },
    modern: {
      pipeline: 'modern',
      success: true,
      filename: 'modern-comparison.pes',
      fileBase64: btoa('modern-pes-bytes'),
      mimeType: 'application/octet-stream',
      metrics: { stitchCount, colorChangeCount: 0, threadChanges: 1, warningCount: 0 },
      warnings: [],
      errors: [],
      previewSvg: MODERN_COMPARE_PREVIEW_SVG,
    },
    comparison: {
      modernWarningsOnly: [],
      legacyWarningsOnly: [],
    },
  };
}

function makeJsonResponse(data: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function normalizeUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return String(input);
}

function installFetchMock(pipeline: TestPipeline, traceSvg = SVG_CONTENT, sourceColorRampTrace = false, recommendedLetteringGraphics = false, transparentBackground = false, detectedColors = ['#111111']) {
  const fetchMock = jest.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = normalizeUrl(input);
    if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) {
      return makeJsonResponse({ success: true, svg: traceSvg, detectedColors, sourceColorRampTrace });
    }
    if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse(pipeline, recommendedLetteringGraphics, transparentBackground));
    if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
    if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
    if (url.endsWith('/api/embroidery/coordinates')) return makeJsonResponse(makeCoordinateResponse(12));
    if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse(makeCompareResponse());
    return makeJsonResponse({ success: true });
  });
  Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });
  return fetchMock;
}

function blobToBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read exported Blob.'));
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });
}

async function driveToCoordinates() {
  await waitFor(() => expect(screen.getByText(/Recommended pipeline:/)).toBeInTheDocument());

  fireEvent.click(screen.getByText('Prepare Embroidery Objects'));
  await waitFor(() => expect(screen.getByText('Object summary')).toBeInTheDocument());

  fireEvent.click(screen.getByText('Create Stitch Plan'));
  await waitFor(() => expect(screen.getByText('Stitch Plan Summary')).toBeInTheDocument());

  fireEvent.click(screen.getByText('Generate Stitch Coordinates'));
  await waitFor(() => expect(screen.getByText('Coordinate Summary')).toBeInTheDocument());
}

function previewSource(): string | null {
  return screen.getByTestId('embroidery-preview-source').getAttribute('data-preview-source');
}

function renderExport(
  verdict: BetaHarnessVerdict,
  onColorSvgChange: (svg: string | null) => void,
  onStitchPlanChange: jest.Mock,
  onModernPreviewChange?: jest.Mock,
  onPreviewDiagnosticsChange?: jest.Mock,
) {
  render(
    <EmbroideryExport
      svgContent={SVG_CONTENT}
      imageData="data:image/png;base64,abc"
      defaultOpen
      logoFlatBetaVerdict={verdict}
      onColorSvgChange={onColorSvgChange}
      onStitchPlanChange={onStitchPlanChange}
      onModernPreviewChange={onModernPreviewChange}
      onPreviewDiagnosticsChange={onPreviewDiagnosticsChange}
    />,
  );
}

function renderExportStrict(
  verdict: BetaHarnessVerdict,
  onColorSvgChange: (svg: string | null) => void,
  onStitchPlanChange: jest.Mock,
  onModernPreviewChange?: jest.Mock,
  onPreviewDiagnosticsChange?: jest.Mock,
) {
  render(
    <StrictMode>
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        defaultOpen
        logoFlatBetaVerdict={verdict}
        onColorSvgChange={onColorSvgChange}
        onStitchPlanChange={onStitchPlanChange}
        onModernPreviewChange={onModernPreviewChange}
        onPreviewDiagnosticsChange={onPreviewDiagnosticsChange}
      />
    </StrictMode>,
  );
}

describe('EmbroideryExport logo-flat preview routing', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', { writable: true, value: jest.fn(() => 'blob:mock-url') });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: jest.fn() });
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { writable: true, value: jest.fn(() => null) });
    Object.defineProperty(HTMLAnchorElement.prototype, 'click', { writable: true, value: jest.fn() });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('routes the logo-flat preview to the modern output when beta-ready without requiring the export opt-in', async () => {
    const fetchMock = installFetchMock('logo-fill');
    let lastPreviewSvg: string | null = null;
    const onColorSvgChange = jest.fn((svg: string | null) => {
      lastPreviewSvg = svg;
    });
    const onStitchPlanChange = jest.fn();
    const onModernPreviewChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange, onModernPreviewChange, onPreviewDiagnosticsChange);

    await waitFor(() => expect(previewSource()).toBe('modern-logo-flat'));
    expect(lastPreviewSvg).toContain('coordinate-preview');
    expect(screen.queryByLabelText('Enable modern pipeline export')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(true);

    // The parent receives the modern preview payload (SVG + stitch/color counts).
    const lastModern = onModernPreviewChange.mock.calls.at(-1)?.[0];
    expect(lastModern).not.toBeNull();
    expect(lastModern.svg).toContain('coordinate-preview');
    expect(lastModern.svg).not.toMatch(/^<\?xml/);
    expect(lastModern.stitchCount).toBe(25011);

    // The diagnostics report modern-logo-flat with the modern count,
    // and the count comes from the same source as the rendered preview.
    const diagnostics = onPreviewDiagnosticsChange.mock.calls.at(-1)?.[0];
    expect(diagnostics.status).toBe('modern-logo-flat');
    expect(diagnostics.actionNeeded).toBeNull();
    expect(diagnostics.modernStitchCount).toBe(25011);
    expect(diagnostics.modernOptIn).toBe(false);

    // The legacy export plan keeps flowing to the parent (export path unchanged).
    await waitFor(() => {
      const lastPlan = onStitchPlanChange.mock.calls.at(-1)?.[0];
      expect(lastPlan).not.toBeNull();
    });
  });

  it('routes compact direct SVG logos to the modern preview without image analysis', async () => {
    const fetchMock = installFetchMock('logo-fill');
    const onModernPreviewChange = jest.fn();

    render(
      <EmbroideryExport
        svgContent={COMPACT_DIRECT_LOGO_SVG}
        defaultOpen
        logoFlatBetaVerdict="beta-ready"
        onModernPreviewChange={onModernPreviewChange}
      />,
    );

    await waitFor(() => expect(previewSource()).toBe('modern-logo-flat'));
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(true);
    expect(onModernPreviewChange.mock.calls.at(-1)?.[0]).toMatchObject({
      stitchCount: 25011,
      colorCount: 2,
      svg: expect.stringContaining('coordinate-preview'),
    });
  });

  it('routes compact direct SVG logos to the modern preview when the beta verdict is unknown', async () => {
    const fetchMock = installFetchMock('logo-fill');
    render(
      <EmbroideryExport
        svgContent={COMPACT_DIRECT_LOGO_SVG}
        defaultOpen
        logoFlatBetaVerdict="unknown"
      />,
    );

    await waitFor(() => expect(previewSource()).toBe('modern-logo-flat'));
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(true);
  });

  it('pins color tracing to logo mode after auto analysis recommends logo-fill', async () => {
    const fetchMock = installFetchMock('logo-fill');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();
    const onModernPreviewChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange, onModernPreviewChange, onPreviewDiagnosticsChange);

    await waitFor(() => {
      const traceCalls = fetchMock.mock.calls.filter(([input]) => normalizeUrl(input).endsWith('/api/color-trace'));
      const logoTraceCall = traceCalls.find(([, init]) => {
        const body = JSON.parse((init as RequestInit).body as string);
        return body.artworkStyle === 'logo';
      });
      expect(logoTraceCall).toBeTruthy();
    });
  });

  it('keeps enclosed white logo thread in the modern PES input on white fabric', async () => {
    const tracedLogo = `<svg viewBox="0 0 100 100">
      <g id="color-0" data-thread-color="#c6ac7d"><path d="M10 10 H90 V90 H10 Z" fill="#c6ac7d"/></g>
      <g id="color-1" data-thread-color="#ffffff"><path d="M30 30 H70 V70 H30 Z" fill="#ffffff"/></g>
    </svg>`;
    const fetchMock = installFetchMock('logo-fill', tracedLogo);
    renderExport('beta-ready', jest.fn(), jest.fn(), jest.fn());

    await waitFor(() => {
      const compareBodies = fetchMock.mock.calls
        .filter(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))
        .map(([, init]) => JSON.parse((init as RequestInit).body as string));
      expect(compareBodies.some((body) => body.svg.includes('data-thread-color="#ffffff"'))).toBe(true);
    });
  });

  it('routes patch-simplified artwork to the cartoon trace preview instead of legacy stitches', async () => {
    const fetchMock = installFetchMock('patch-simplified', PATCH_FILLED_SVG);
    let lastPreviewSvg: string | null = null;
    const onColorSvgChange = jest.fn((svg: string | null) => {
      lastPreviewSvg = svg;
    });
    const onStitchPlanChange = jest.fn();
    const onModernPreviewChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange, onModernPreviewChange, onPreviewDiagnosticsChange);

    await waitFor(() => expect(previewSource()).toBe('modern-patch'));
    expect(lastPreviewSvg).toBe(PATCH_FILLED_SVG);
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(false);

    const lastModern = onModernPreviewChange.mock.calls.at(-1)?.[0];
    expect(lastModern).not.toBeNull();
    expect(lastModern.source).toBe('modern-patch');
    expect(lastModern.svg).toBe(PATCH_FILLED_SVG);

    const diagnostics = onPreviewDiagnosticsChange.mock.calls.at(-1)?.[0];
    expect(diagnostics.status).toBe('modern-patch');
    expect(diagnostics.detectedFamily).toBe('patch-illustration');
    expect(diagnostics.actionNeeded).toBeNull();
    expect(diagnostics.modernPreviewAvailable).toBe(true);
  });

  it('exports patch-simplified machine files through the modern image trace path', async () => {
    const fetchMock = installFetchMock('patch-simplified');
    let exportedBlob: Blob | null = null;
    jest.mocked(URL.createObjectURL).mockImplementation((blob: Blob | MediaSource) => {
      exportedBlob = blob instanceof Blob ? blob : null;
      return 'blob:mock-url';
    });
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();
    const onModernPreviewChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange, onModernPreviewChange, onPreviewDiagnosticsChange);

    await waitFor(() => expect(previewSource()).toBe('modern-patch'));
    await waitFor(() => {
      const lastPlan = onStitchPlanChange.mock.calls.at(-1)?.[0];
      expect(lastPlan).not.toBeNull();
    });

    const previewPlan = onStitchPlanChange.mock.calls.at(-1)?.[0];
    const modernPreview = onModernPreviewChange.mock.calls.at(-1)?.[0];
    expect(previewPlan.stitchCount).toBeGreaterThan(0);
    expect(modernPreview.stitchCount).toBe(previewPlan.stitchCount);
    const traceCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/color-trace'));
    const traceBody = JSON.parse((traceCall?.[1] as RequestInit).body as string);
    expect(traceBody.imageData).toBe('data:image/png;base64,abc');

    fetchMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));

    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
    expect(exportedBlob).not.toBeNull();
    const exportedBytes = await blobToBytes(exportedBlob!);
    const compareCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'));
    const exportTraceCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/color-trace'));
    const exportTraceBody = JSON.parse((exportTraceCall?.[1] as RequestInit).body as string);
    const compareBody = JSON.parse((compareCall?.[1] as RequestInit).body as string);

    expect(exportedBytes.length).toBeGreaterThan(0);
    expect(String.fromCharCode(...exportedBytes)).toBe('modern-pes-bytes');
    expect(compareCall).toBeTruthy();
    expect(exportTraceCall).toBeTruthy();
    expect(exportTraceBody.artworkStyle).toBe('logo');
    expect(exportTraceBody.perceptionCategoryHint).toBe('logo');
    expect(compareBody.format).toBe('pes');
    expect(compareBody.options.classificationMode).toBe('logo-fill');
    expect(compareBody.options.includePreviewSvg).toBe(false);
  });

  it('downloads the modern pipeline file when the visible logo-flat preview is modern', async () => {
    const fetchMock = installFetchMock('logo-fill');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();
    const onModernPreviewChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();
    let exportedBlob: Blob | null = null;
    jest.mocked(URL.createObjectURL).mockImplementation((blob: Blob | MediaSource) => {
      exportedBlob = blob instanceof Blob ? blob : null;
      return 'blob:modern-logo-preview-export';
    });

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange, onModernPreviewChange, onPreviewDiagnosticsChange);

    await waitFor(() => expect(previewSource()).toBe('modern-logo-flat'));
    await waitFor(() => {
      const lastPlan = onStitchPlanChange.mock.calls.at(-1)?.[0];
      expect(lastPlan).not.toBeNull();
    });

    fetchMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));

    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
    expect(exportedBlob).not.toBeNull();
    const exportedBytes = await blobToBytes(exportedBlob!);
    expect(String.fromCharCode(...exportedBytes)).toBe('modern-pes-bytes');
  });

  it.each(['flat-opaque-character', 'flat-opaque-illustration'] as const)(
    'keeps %s PNGs on the detailed legacy preview and uses its expected export route',
    async (classificationReason) => {
      const fetchMock = installFetchMock(classificationReason);
      const onColorSvgChange = jest.fn();
      const onStitchPlanChange = jest.fn();
      const onModernPreviewChange = jest.fn();
      const onPreviewDiagnosticsChange = jest.fn();

      renderExport('beta-ready', onColorSvgChange, onStitchPlanChange, onModernPreviewChange, onPreviewDiagnosticsChange);

      await waitFor(() => {
        const traceCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/color-trace'));
        expect(traceCall).toBeTruthy();
        const body = JSON.parse((traceCall?.[1] as RequestInit).body as string);
        expect(body.artworkStyle).toBe('cartoon_render');
        expect(body.perceptionCategoryHint).toBe('auto');
        expect(body.traceProfile).toBe(classificationReason === 'flat-opaque-illustration' ? 'flat-outlined-illustration' : undefined);
      });
      await waitFor(() => expect(previewSource()).toBe('legacy'));
      expect(onModernPreviewChange.mock.calls.at(-1)?.[0]).toBeNull();
      expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(false);

      fetchMock.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));

      await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
      expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(false);
      if (classificationReason === 'flat-opaque-illustration') {
        const exportTraceCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/color-trace'));
        const exportTraceBody = JSON.parse((exportTraceCall?.[1] as RequestInit).body as string);
        expect(exportTraceBody.artworkStyle).toBe('cartoon_render');
        expect(exportTraceBody.perceptionCategoryHint).toBe('cartoon');
        expect(exportTraceBody.traceProfile).toBe('flat-outlined-illustration');
        const exportedBlob = jest.mocked(URL.createObjectURL).mock.calls.at(-1)?.[0];
        expect(exportedBlob).toBeInstanceOf(Blob);
        expect(String.fromCharCode(...(await blobToBytes(exportedBlob as Blob)).slice(0, 8))).toBe('#PES0060');
      }
    },
  );

  it('honors Logo + Auto-fill when the analyzer initially calls an image a flat illustration', async () => {
    const fetchMock = installFetchMock('flat-opaque-illustration');
    renderExport('beta-ready', jest.fn(), jest.fn(), jest.fn());

    await waitFor(() => expect(previewSource()).toBe('legacy'));
    fireEvent.change(getTracingModeSelect(), { target: { value: 'logo' } });

    await waitFor(() => {
      const traceBodies = fetchMock.mock.calls
        .filter(([input]) => normalizeUrl(input).endsWith('/api/color-trace'))
        .map(([, init]) => JSON.parse((init as RequestInit).body as string));
      expect(traceBodies.some((body) => body.artworkStyle === 'logo' && body.traceProfile === undefined)).toBe(true);
    });
    await waitFor(() => expect(previewSource()).toBe('modern-logo-flat'));

    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(true);
    const exportedBlob = jest.mocked(URL.createObjectURL).mock.calls.at(-1)?.[0];
    expect(exportedBlob).toBeInstanceOf(Blob);
    expect(String.fromCharCode(...(await blobToBytes(exportedBlob as Blob)))).toBe('modern-pes-bytes');
  });

  it('disables direct machine export for manual-review sources', async () => {
    const fetchMock = installFetchMock('manual-review');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/Recommended pipeline:/)).toBeInTheDocument());
    await waitFor(() => expect(previewSource()).toBe('blocked'));

    const downloadButton = screen.getByRole('button', { name: 'Download PES file' });
    expect(downloadButton).toBeDisabled();
    expect(screen.getByText('Automatic machine export is disabled for this source.')).toBeInTheDocument();
    expect(screen.getAllByText(/too much hair\/shadow texture for automatic PES export/i).length).toBeGreaterThanOrEqual(2);

    fetchMock.mockClear();
    fireEvent.click(downloadButton);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it('lets an explicit continue action unblock the current flow for manual-review sources', async () => {
    const fetchMock = installFetchMock('manual-review');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange);

    await waitFor(() => expect(previewSource()).toBe('blocked'));
    expect(screen.getByRole('button', { name: 'Download PES file' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Continue with current flow' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Download PES file' })).toBeEnabled());
    await waitFor(() => expect(previewSource()).toBe('legacy'));
    expect(screen.getByText(/Keeping current settings/i)).toBeInTheDocument();
    expect(screen.queryByText('Automatic machine export is disabled for this source.')).not.toBeInTheDocument();
  });

  it('lets the user manually classify a manual-review source as a logo', async () => {
    const fetchMock = installFetchMock('manual-review');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();
    const onModernPreviewChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange, onModernPreviewChange, onPreviewDiagnosticsChange);

    await waitFor(() => expect(previewSource()).toBe('blocked'));

    fetchMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Logo / brand' }));

    await waitFor(() => expect(previewSource()).toBe('modern-logo-flat'));
    await waitFor(() => {
      const traceCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/color-trace'));
      expect(traceCall).toBeTruthy();
      const body = JSON.parse((traceCall?.[1] as RequestInit).body as string);
      expect(body.artworkStyle).toBe('logo');
      expect(body.perceptionCategoryHint).toBe('logo');
    });
    expect(screen.getByText(/Using your manual classification/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PES file' })).toBeEnabled();
  });

  it('uses the lettering treatment for both the preview and PES after an illustration classification', async () => {
    const traceSvg = `<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <path fill="#000000" fill-rule="evenodd" d="M10 10H90V90H10Z M30 30H70V70H30Z"/>
    </svg>`;
    const fetchMock = installFetchMock('flat-opaque-illustration', traceSvg);
    const onStitchPlanChange = jest.fn();
    renderExport('beta-ready', jest.fn(), onStitchPlanChange);

    await screen.findByText(/Automatic: illustration/i);
    fetchMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Lettering & graphics' }));

    await waitFor(() => {
      const traceCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/color-trace'));
      expect(traceCall).toBeTruthy();
      const body = JSON.parse((traceCall?.[1] as RequestInit).body as string);
      expect(body.artworkStyle).toBe('logo');
      expect(body.traceProfile).toBe('flat-outlined-illustration');
    });
    await waitFor(() => expect(previewSource()).toBe('legacy'));
    await waitFor(() => expect(onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount).toBeGreaterThan(100));
    expect(screen.getByRole('button', { name: 'Lettering & graphics' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Logo / brand' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/Short jumps between shapes may leave visible connecting threads/)).toBeInTheDocument();

    fetchMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
    const exportedBlob = jest.mocked(URL.createObjectURL).mock.calls.at(-1)?.[0] as Blob;
    const exportedPlan = readPes(await blobToBytes(exportedBlob));
    expect(exportedPlan.stitchCount).toBeGreaterThan(100);
    const fillRows = [...new Set(exportedPlan.blocks.flatMap(block => block.stitches
      .filter((stitch, index) => {
        const previous = block.stitches[index - 1];
        return stitch.cmd === 0 && previous?.cmd === 0 && stitch.y === previous.y
          && Math.abs(stitch.x - previous.x) >= 1;
      })
      .map(stitch => Math.round(stitch.y * 10))))].sort((a, b) => a - b);
    expect(fillRows.length).toBeGreaterThan(200);
    expect((fillRows.at(-1)! - fillRows[0]) / (10 * (fillRows.length - 1))).toBeLessThanOrEqual(0.25);
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Automatic' }));
    expect(screen.getByRole('button', { name: 'Lettering & graphics' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps a manual treatment selected when automatic analysis finishes afterward', async () => {
    const traceSvg = '<svg viewBox="0 0 100 100"><path fill="#111111" d="M10 10H90V90H10Z"/></svg>';
    let resolveAnalyze: ((response: ReturnType<typeof makeJsonResponse>) => void) | null = null;
    const fetchMock = jest.fn((input: RequestInfo | URL) => {
      const url = normalizeUrl(input);
      if (url.endsWith('/api/embroidery/analyze')) {
        return new Promise<ReturnType<typeof makeJsonResponse>>((resolve) => { resolveAnalyze = resolve; });
      }
      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) {
        return Promise.resolve(makeJsonResponse({ success: true, svg: traceSvg, detectedColors: ['#111111'] }));
      }
      return Promise.resolve(makeJsonResponse({ success: true }));
    });
    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });
    renderExport('beta-ready', jest.fn(), jest.fn());

    await waitFor(() => expect(resolveAnalyze).toBeInstanceOf(Function));
    fireEvent.click(screen.getByRole('button', { name: 'Lettering & graphics' }));
    expect(screen.getByRole('button', { name: 'Lettering & graphics' })).toHaveAttribute('aria-pressed', 'true');

    await act(async () => {
      resolveAnalyze?.(makeJsonResponse(makeAnalyzeResponse('logo-fill')));
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Lettering & graphics' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('combobox', { name: 'Embroidery stitch plan' })).toHaveValue('auto_fill_outline');
    });
  });

  it('automatically uses lettering-safe preview and PES for a multi-line quote recommendation', async () => {
    const traceSvg = `<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <path fill="#5c000a" fill-rule="evenodd" d="M10 10H90V90H10Z M30 30H70V70H30Z"/>
    </svg>`;
    const fetchMock = installFetchMock('logo-fill', traceSvg, false, true);
    const onStitchPlanChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();
    renderExport('beta-ready', jest.fn(), onStitchPlanChange, undefined, onPreviewDiagnosticsChange);

    await screen.findByText(/Automatic: lettering & graphics/i);
    await waitFor(() => expect(previewSource()).toBe('legacy'));
    await waitFor(() => expect(onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount).toBeGreaterThan(100));
    expect(screen.getByRole('spinbutton', { name: 'Row Spacing (mm)' })).toHaveValue(0.25);
    expect(screen.getByRole('combobox', { name: 'Embroidery fill method' })).toHaveValue('tatami');
    expect(screen.getByRole('combobox', { name: 'Embroidery fill method' })).toBeEnabled();
    expect(onPreviewDiagnosticsChange.mock.calls.at(-1)?.[0]?.detectedFamily).toBe('lettering-graphics');

    fireEvent.click(screen.getByLabelText('Automatically select a hoop that fits the design'));
    const colorTraceCalls = fetchMock.mock.calls.filter(([input]) => normalizeUrl(input).endsWith('/api/color-trace')).length;
    const previewCalls = onStitchPlanChange.mock.calls.length;
    const widthField = screen.getByLabelText('Original design width (mm)');
    fireEvent.focus(widthField);
    fireEvent.change(widthField, { target: { value: '80' } });
    fireEvent.blur(widthField);
    await waitFor(() => expect(onStitchPlanChange.mock.calls.length).toBeGreaterThan(previewCalls));
    expect(widthField).toHaveValue(80);
    expect(fetchMock.mock.calls.filter(([input]) => normalizeUrl(input).endsWith('/api/color-trace'))).toHaveLength(colorTraceCalls);

    fetchMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
    const exportedBlob = jest.mocked(URL.createObjectURL).mock.calls.at(-1)?.[0] as Blob;
    expect(readPes(await blobToBytes(exportedBlob)).stitchCount).toBeGreaterThan(100);
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/compare'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Logo / brand' }));
    await waitFor(() => expect(previewSource()).toBe('modern-logo-flat'));
    expect(screen.getByRole('combobox', { name: 'Embroidery fill method' })).toHaveValue('tatami_underlay');
    fireEvent.click(screen.getByRole('button', { name: 'Automatic' }));
    await waitFor(() => expect(previewSource()).toBe('legacy'));
    expect(screen.getByRole('combobox', { name: 'Embroidery fill method' })).toHaveValue('tatami');
  });

  it('defaults transparent lettering to supported tatami and keeps top fill selectable', async () => {
    const traceSvg = `<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <path fill="#996633" fill-rule="evenodd" d="M10 10H40V30H10Z M60 10H90V30H60Z"/>
    </svg>`;
    installFetchMock('patch-simplified', traceSvg, false, false, true);
    const onStitchPlanChange = jest.fn();
    renderExport('beta-ready', jest.fn(), onStitchPlanChange);

    await screen.findByText(/Automatic: illustration/i);
    fireEvent.click(screen.getByRole('button', { name: 'Lettering & graphics' }));
    expect(screen.getByRole('combobox', { name: 'Embroidery stitch plan' })).toHaveValue('auto_fill_outline');
    const fillMethod = screen.getByRole('combobox', { name: 'Embroidery fill method' });
    expect(fillMethod).toHaveValue('tatami_underlay');
    await waitFor(() => expect(onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount).toBeGreaterThan(100));
    const supportedCount = onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount;

    const previousPlans = onStitchPlanChange.mock.calls.length;
    fireEvent.change(fillMethod, { target: { value: 'tatami' } });
    await waitFor(() => expect(onStitchPlanChange.mock.calls.length).toBeGreaterThan(previousPlans));
    expect(onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount).toBeLessThan(supportedCount);
    expect(fillMethod).toHaveValue('tatami');
  });

  it('uses supporting tatami for an automatic transparent lettering recommendation', async () => {
    const traceSvg = `<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <path fill="#996633" d="M10 10H40V30H10Z"/>
    </svg>`;
    installFetchMock('logo-fill', traceSvg, false, true, true);
    renderExport('beta-ready', jest.fn(), jest.fn());

    await screen.findByText(/Automatic: lettering & graphics/i);
    expect(screen.getByRole('combobox', { name: 'Embroidery stitch plan' })).toHaveValue('auto_fill_outline');
    expect(screen.getByRole('combobox', { name: 'Embroidery fill method' }))
      .toHaveValue('tatami_underlay');
  });

  it('automatically shows transparent multicolor lettering as lettering, with a legacy four-color fill', async () => {
    const traceSvg = `<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <path fill="#cd8b05" d="M10 10H40V30H10Z"/>
      <path fill="#850120" d="M60 10H90V30H60Z"/>
      <path fill="#b38d57" d="M10 60H40V80H10Z"/>
      <path fill="#647c12" d="M60 60H90V80H60Z"/>
    </svg>`;
    installFetchMock('lettering-graphics', traceSvg, false, true, true,
      ['#cd8b05', '#850120', '#b38d57', '#647c12']);
    const onStitchPlanChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();
    renderExport('beta-ready', jest.fn(), onStitchPlanChange, undefined, onPreviewDiagnosticsChange);

    await screen.findByText(/Automatic: lettering & graphics/i);
    expect(screen.getByText(/Detected type:/).textContent).toContain('lettering & graphics');
    expect(screen.getByText(/Recommended pipeline:/).textContent).toContain('Lettering & graphics');
    expect(screen.getByRole('combobox', { name: 'Embroidery fill method' }))
      .toHaveValue('tatami_underlay');
    expect(getTracingModeSelect())
      .toHaveDisplayValue('Lettering & graphics (crisp color regions)');
    await waitFor(() => expect(previewSource()).toBe('legacy'));
    await waitFor(() => expect(onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount).toBeGreaterThan(100));
    expect(new Set(onStitchPlanChange.mock.calls.at(-1)?.[0]?.blocks.map((block: { color: string }) => block.color)).size)
      .toBe(4);
    expect(onPreviewDiagnosticsChange.mock.calls.at(-1)?.[0]?.detectedFamily).toBe('lettering-graphics');
    expect(onPreviewDiagnosticsChange.mock.calls.at(-1)?.[0]?.recommendedPipeline).toBe('lettering-graphics');
  });

  it('keeps narrow lettering evenly filled when dense tatami is selected', async () => {
    const traceSvg = `<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <path fill="#5c000a" d="M20 20H32V28H20Z"/>
    </svg>`;
    installFetchMock('logo-fill', traceSvg, false, true);
    const onStitchPlanChange = jest.fn();
    renderExport('beta-ready', jest.fn(), onStitchPlanChange);

    await screen.findByText(/Automatic: lettering & graphics/i);
    const fillMethod = screen.getByRole('combobox', { name: 'Embroidery fill method' });
    expect(fillMethod).toHaveValue('tatami');
    await waitFor(() => expect(onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount).toBeGreaterThan(100));
    const topOnlyCount = onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount;
    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    const topOnlyBlob = jest.mocked(URL.createObjectURL).mock.calls.at(-1)?.[0] as Blob;
    const topOnlyPesCount = readPes(await blobToBytes(topOnlyBlob)).stitchCount;

    const previousPlans = onStitchPlanChange.mock.calls.length;
    fireEvent.change(fillMethod, { target: { value: 'tatami_underlay' } });
    await waitFor(() => expect(onStitchPlanChange.mock.calls.length).toBeGreaterThan(previousPlans));
    expect(onStitchPlanChange.mock.calls.at(-1)?.[0]?.stitchCount).toBe(topOnlyCount);
    expect(fillMethod).toHaveValue('tatami_underlay');
    const previousExports = jest.mocked(URL.createObjectURL).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(previousExports + 1));
    const withUnderlayBlob = jest.mocked(URL.createObjectURL).mock.calls.at(-1)?.[0] as Blob;
    expect(readPes(await blobToBytes(withUnderlayBlob)).stitchCount).toBe(topOnlyPesCount);
  });

  it('uses dense fill rows for tinted-paper lettering and keeps a later manual spacing edit', async () => {
    const traceSvg = `<svg viewBox="0 0 100 100" data-thread-order="#b6c0a8 #eadecd #d8ba92 #4f7050" data-source-color-ramp="true">
      <path fill="#4f7050" d="M10 60H90V80H10Z"/>
      <path fill="#d8ba92" d="M72 12H82V22H72Z"/>
      <path fill="#eadecd" d="M55 8H90V43H55Z"/>
      <path fill="#b6c0a8" d="M10 10H40V40H10Z"/>
    </svg>`;
    const fetchMock = installFetchMock('logo-fill', traceSvg, true);
    renderExport('beta-ready', jest.fn(), jest.fn());

    await screen.findByText(/Automatic: logo/i);
    fireEvent.click(screen.getByRole('button', { name: 'Lettering & graphics' }));
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Row Spacing (mm)' })).toHaveValue(0.2));

    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
    const exportedBlob = jest.mocked(URL.createObjectURL).mock.calls.at(-1)?.[0] as Blob;
    const exportedPlan = readPes(await blobToBytes(exportedBlob));
    expect(exportedPlan.blocks.map(block => block.color)).toEqual([
      '#b6c0a8', '#eadecd', '#d8ba92', '#4f7050',
    ]);
    const darkBlock = exportedPlan.blocks.at(-1)!;
    const fillRows = [...new Set(darkBlock.stitches.filter((stitch, index) => {
      const previous = darkBlock.stitches[index - 1];
      return stitch.cmd === 0 && previous?.cmd === 0 && stitch.y === previous.y
        && Math.abs(stitch.x - previous.x) >= 1;
    }).map(stitch => Math.round(stitch.y * 10)))].sort((a, b) => a - b);
    expect(fillRows.length).toBeGreaterThan(20);
    expect((fillRows.at(-1)! - fillRows[0]) / (10 * (fillRows.length - 1))).toBeCloseTo(0.2, 1);

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Row Spacing (mm)' }), { target: { value: '0.3' } });
    expect(screen.getByRole('spinbutton', { name: 'Row Spacing (mm)' })).toHaveValue(0.3);
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/color-trace'))).toBe(true);
  });

  it('lets the user override automatic treatment and then restore it', async () => {
    const fetchMock = installFetchMock('logo-fill');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange);

    const automaticButton = await screen.findByRole('button', { name: 'Automatic' });
    await waitFor(() => expect(automaticButton).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByText(/Automatic: logo/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cartoon' }));
    expect(screen.getByRole('button', { name: 'Cartoon' })).toHaveAttribute('aria-pressed', 'true');
    expect(automaticButton).toHaveAttribute('aria-pressed', 'false');

    fetchMock.mockClear();
    fireEvent.click(automaticButton);

    await waitFor(() => expect(automaticButton).toHaveAttribute('aria-pressed', 'true'));
    await waitFor(() => {
      const traceCalls = fetchMock.mock.calls.filter(([input]) => normalizeUrl(input).endsWith('/api/color-trace'));
      const traceCall = traceCalls.at(-1);
      expect(traceCall).toBeTruthy();
      const body = JSON.parse((traceCall?.[1] as RequestInit).body as string);
      expect(body.artworkStyle).toBe('logo');
      expect(body.perceptionCategoryHint).toBe('logo');
    });
  });

  it('still auto-analyzes and routes the modern preview under React Strict Mode', async () => {
    const fetchMock = installFetchMock('logo-fill');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();
    const onModernPreviewChange = jest.fn();
    const onPreviewDiagnosticsChange = jest.fn();

    renderExportStrict('beta-ready', onColorSvgChange, onStitchPlanChange, onModernPreviewChange, onPreviewDiagnosticsChange);

    await waitFor(() => expect(previewSource()).toBe('modern-logo-flat'));
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/embroidery/analyze'))).toBe(true);
    expect(onModernPreviewChange.mock.calls.at(-1)?.[0]?.svg).toContain('coordinate-preview');
  });

  it('keeps the logo-flat preview on the legacy output when the decision matrix is not beta-ready', async () => {
    const fetchMock = installFetchMock('logo-fill');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();

    renderExport('not-yet-ready', onColorSvgChange, onStitchPlanChange);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinates();

    fireEvent.click(screen.getByLabelText('Enable modern pipeline export'));

    expect(previewSource()).toBe('legacy');
  });

  it('uses dense fill spacing for logo-fill coordinate generation', async () => {
    const fetchMock = installFetchMock('logo-fill');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();

    renderExport('not-yet-ready', onColorSvgChange, onStitchPlanChange);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    await driveToCoordinates();

    const coordinateCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/embroidery/coordinates'));
    expect(coordinateCall).toBeTruthy();
    expect(JSON.parse((coordinateCall?.[1] as RequestInit).body as string).options.defaultFillSpacingMm).toBe(0.4);
  });

  it('uses sparse fill spacing for patch-simplified coordinate generation', async () => {
    const fetchMock = installFetchMock('patch-simplified', PATCH_FILLED_SVG);
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();

    renderExport('not-yet-ready', onColorSvgChange, onStitchPlanChange);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    await driveToCoordinates();

    const coordinateCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/embroidery/coordinates'));
    expect(coordinateCall).toBeTruthy();
    expect(JSON.parse((coordinateCall?.[1] as RequestInit).body as string).options.defaultFillSpacingMm).toBe(1.0);
  });

  it('keeps non-logo families on the legacy preview even when logo-flat is beta-ready', async () => {
    const fetchMock = installFetchMock('line-running');
    const onColorSvgChange = jest.fn();
    const onStitchPlanChange = jest.fn();

    renderExport('beta-ready', onColorSvgChange, onStitchPlanChange);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinates();

    // The modern toggle is disabled for non-logo-fill pipelines; preview stays legacy.
    expect(previewSource()).toBe('legacy');
  });
});
