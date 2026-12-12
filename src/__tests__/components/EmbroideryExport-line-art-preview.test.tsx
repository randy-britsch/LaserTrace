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

const SVG_CONTENT = '<svg viewBox="0 0 100 100"><path d="M0 0 L20 20"/></svg>';
const SOURCE_INK_SVG = '<svg viewBox="0 0 100 100"><path d="M10 40 L45 40" fill="none" stroke="#000000" stroke-width="0.5"/><path d="M55 60 L90 60" fill="none" stroke="#000000" stroke-width="0.5"/></svg>';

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

function makeAnalyzeResponse(
  recommendedPipeline: 'logo-fill' | 'line-running',
  classificationReason?: string,
) {
  return {
    success: true,
    analysis: {
      detectedType: recommendedPipeline === 'logo-fill' ? 'logo' : 'line-art',
      recommendedPipeline,
      confidence: 0.9,
      classificationReason,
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
        source: { kind: 'centerline', sourceId: 'obj-1:subpath:1' },
        role: 'running',
        color: { hex: '#111111' },
        geometry: {
          points: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
          bounds: { x: 0, y: 0, width: 10, height: 0 },
          areaMm2: 0,
          minWidthMm: 0,
          maxWidthMm: 10,
        },
        recovery: { recoveredAs: 'line-art-running', reason: 'test' },
        stitch: {
          density: 1,
          underlay: false,
        },
        warnings: ['Recovered SVG subpath as running stitch candidate.'],
      },
    ],
    summary: {
      objectCount: 1,
      fillCount: 0,
      satinCount: 0,
      runningCount: 1,
      ignoredCount: 0,
      reviewCount: 0,
      warnings: ['Recovered 1 open line-art subpaths as running stitch candidates.'],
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
          type: 'running',
          objectId: 'obj-1',
          colorHex: '#111111',
          geometry: {
            points: [{ x: 0, y: 0 }, { x: 20, y: 0 }],
          },
          stitchSettings: {
            stitchLengthMm: 2.4,
          },
          estimatedStitches: 20,
          warnings: [],
        },
      ],
      summary: {
        operationCount: 1,
        fillCount: 0,
        satinCount: 0,
        runningCount: 1,
        colorChangeCount: 0,
        trimCount: 0,
        estimatedStitchCount: 20,
        estimatedThreadChanges: 0,
        lineArt: {
          recoveredRunningObjectCount: 170,
          removedShortFragmentCount: 24,
          mergedFragmentCount: 18,
          runningObjectCountAfterCleanup: 128,
          suppressedTrimCount: 30,
          jumpWithoutTrimCount: 30,
          actualTrimCount: 17,
        },
      },
      warnings: [],
    },
  };
}

function makeCoordinateResponse(lineArt: boolean) {
  return {
    success: true,
    coordinatePlan: {
      id: lineArt ? 'coord-line' : 'coord-generic',
      units: 'mm',
      widthMm: 100,
      heightMm: 100,
      threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
      commands: [
        { type: 'stitch', x: 1, y: 1, colorHex: '#111111' },
        { type: 'jump', x: 2, y: 2, colorHex: '#111111' },
        { type: 'trim', x: 3, y: 3, colorHex: '#111111' },
      ],
      summary: {
        commandCount: 3,
        stitchCount: 12,
        jumpCount: 1,
        trimCount: 1,
        colorChangeCount: 0,
        stopCount: 0,
        threadChanges: 0,
        ...(lineArt
          ? {
              lineArt: {
                recoveredRunningObjectCount: 170,
                removedShortFragmentCount: 24,
                mergedFragmentCount: 18,
                runningObjectCountAfterCleanup: 128,
                suppressedTrimCount: 30,
                jumpWithoutTrimCount: 30,
                actualTrimCount: 17,
              },
            }
          : {}),
      },
      warnings: [],
    },
  };
}

async function driveToCoordinateSummary() {
  await waitFor(() => expect(screen.getByText(/Recommended pipeline:/)).toBeInTheDocument());

  fireEvent.click(screen.getByText('Prepare Embroidery Objects'));
  await waitFor(() => expect(screen.getByText('Object summary')).toBeInTheDocument());

  fireEvent.click(screen.getByText('Create Stitch Plan'));
  await waitFor(() => expect(screen.getByText('Stitch Plan Summary')).toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: 'Generate Stitch Coordinates' }));
  await waitFor(() => expect(screen.getByText('Coordinate Summary')).toBeInTheDocument());
}

describe('EmbroideryExport line-art preview clarity', () => {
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
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows a compact line-art cleanup summary when line-art debug counts exist', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = normalizeUrl(input);
      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('line-running'));
      if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
      if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
      if (url.endsWith('/api/embroidery/coordinates')) return makeJsonResponse(makeCoordinateResponse(true));
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinateSummary();

    expect(screen.queryByRole('button', { name: 'Analyze for Embroidery' })).not.toBeInTheDocument();
    expect(screen.getByText('Line-art cleanup')).toBeInTheDocument();
    expect(screen.getByText('Recovered paths: 170')).toBeInTheDocument();
    expect(screen.getByText('Removed short fragments: 24')).toBeInTheDocument();
    expect(screen.getByText('Merged fragments: 18')).toBeInTheDocument();
    expect(screen.getByText('Running paths after cleanup: 128')).toBeInTheDocument();
    expect(screen.getByText('Nearby transitions kept as jumps: 30')).toBeInTheDocument();
    expect(screen.getByText('Remaining trims: 17')).toBeInTheDocument();
  });

  it('does not show the line-art cleanup block for non-line-art coordinate summaries', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = normalizeUrl(input);
      if (url.endsWith('/api/color-trace') || url.endsWith('/api/convert')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('logo-fill'));
      if (url.endsWith('/api/embroidery/prepare')) return makeJsonResponse(makePrepareResponse());
      if (url.endsWith('/api/embroidery/digitize')) return makeJsonResponse(makeDigitizeResponse());
      if (url.endsWith('/api/embroidery/coordinates')) return makeJsonResponse(makeCoordinateResponse(false));
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await driveToCoordinateSummary();

    expect(screen.queryByText('Line-art cleanup')).not.toBeInTheDocument();
  });

  it('uses centerline tracing for anti-aliased monochrome line art preview', async () => {
    const onModernPreviewChange = jest.fn();
    const onColorSvgChange = jest.fn();
    const resizedCanvasSizes: number[][] = [];
    const canvasContext = { clearRect: jest.fn(), drawImage: jest.fn() };
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      writable: true,
      value: jest.fn(() => canvasContext),
    });
    Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', {
      writable: true,
      value: jest.fn(function (this: HTMLCanvasElement) {
        resizedCanvasSizes.push([this.width, this.height]);
        return 'data:image/png;base64,resized';
      }),
    });
    jest.spyOn(window, 'Image').mockImplementation(() => {
      const image = {
        width: 2400,
        height: 3000,
        onload: null as ((event: Event) => void) | null,
      } as unknown as HTMLImageElement;
      Object.defineProperty(image, 'src', {
        set: () => image.onload?.(new Event('load')),
      });
      return image;
    });
    const fetchMock = jest.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = normalizeUrl(input);
      if (url.endsWith('/api/color-trace')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/convert')) {
        return makeJsonResponse({ success: true, result: { svg: SOURCE_INK_SVG } });
      }
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('line-running', 'antialiased-monochrome-line-art'));
      if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse({ success: true });
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        defaultOpen
        onModernPreviewChange={onModernPreviewChange}
        onColorSvgChange={onColorSvgChange}
      />,
    );

    await waitFor(() => {
      const convertCall = fetchMock.mock.calls.find(([input]) => normalizeUrl(input).endsWith('/api/convert'));
      expect(convertCall).toBeTruthy();
      const body = JSON.parse((convertCall?.[1] as RequestInit).body as string);
      expect(body.settings.mode).toBe('line');
      expect(body.settings.centerLine).toBe(true);
      expect(body.settings.lineArtFillOverlays).toBe(false);
      expect(body.settings.lineArtStrictOutline).toBe(false);
      expect(resizedCanvasSizes).toContainEqual([280, 350]);
    });

    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/color-trace'))).toBe(false);
    await waitFor(() => {
      expect(onModernPreviewChange).toHaveBeenCalledWith(expect.objectContaining({
        source: 'source-faithful-line-art',
        svg: expect.not.stringContaining('data-line-art-source-ink="true"'),
      }));
      expect(onModernPreviewChange).toHaveBeenCalledWith(expect.objectContaining({
        svg: expect.stringContaining('class="emb-running"'),
      }));
      expect(onModernPreviewChange).toHaveBeenCalledWith(expect.objectContaining({
        svg: expect.stringContaining('class="emb-jump'),
      }));
      expect(onModernPreviewChange).toHaveBeenCalledWith(expect.objectContaining({
        svg: expect.stringContaining('viewBox="0 0'),
      }));
      expect(onColorSvgChange).toHaveBeenCalledWith(expect.not.stringContaining('data-line-art-source-ink="true"'));
    });
  });

  it('keeps source-faithful line-art preview active across settings changes', async () => {
    const onModernPreviewChange = jest.fn();
    const fetchMock = jest.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = normalizeUrl(input);
      if (url.endsWith('/api/color-trace')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/convert')) {
        return makeJsonResponse({ success: true, result: { svg: SOURCE_INK_SVG } });
      }
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('line-running', 'antialiased-monochrome-line-art'));
      if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse({ success: true });
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(
      <EmbroideryExport
        svgContent={SVG_CONTENT}
        imageData="data:image/png;base64,abc"
        defaultOpen
        onModernPreviewChange={onModernPreviewChange}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('embroidery-preview-source')).toHaveAttribute('data-preview-source', 'source-faithful-line-art'));
    fireEvent.click(screen.getByRole('button', { name: 'White on Cream' }));
    await waitFor(() => {
      expect(onModernPreviewChange).toHaveBeenLastCalledWith(expect.objectContaining({
        svg: expect.stringContaining('fill="#f5f0e6"'),
      }));
    });

    fireEvent.click(screen.getByRole('button', { name: 'White on White' }));

    await waitFor(() => {
      expect(screen.getByTestId('embroidery-preview-source')).toHaveAttribute('data-preview-source', 'source-faithful-line-art');
      expect(onModernPreviewChange).toHaveBeenLastCalledWith(expect.objectContaining({
        svg: expect.stringContaining('fill="#ffffff"'),
      }));
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Automatically convert eligible satin regions' }));

    await waitFor(() => expect(screen.getByTestId('embroidery-preview-source')).toHaveAttribute('data-preview-source', 'source-faithful-line-art'));
  });

  it('exports source-faithful line art from the cached plan with auto-satin enabled', async () => {
    let exportedBlob: Blob | null = null;
    jest.mocked(URL.createObjectURL).mockImplementation((blob: Blob | MediaSource) => {
      exportedBlob = blob instanceof Blob ? blob : null;
      return 'blob:mock-url';
    });
    const fetchMock = jest.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = normalizeUrl(input);
      if (url.endsWith('/api/color-trace')) return makeJsonResponse({ success: true, svg: SVG_CONTENT, detectedColors: ['#111111'] });
      if (url.endsWith('/api/convert')) {
        return makeJsonResponse({ success: true, result: { svg: SOURCE_INK_SVG } });
      }
      if (url.endsWith('/api/embroidery/analyze')) return makeJsonResponse(makeAnalyzeResponse('line-running', 'antialiased-monochrome-line-art'));
      if (url.endsWith('/api/embroidery/compare')) return makeJsonResponse({ success: true });
      return makeJsonResponse({ success: true });
    });

    Object.defineProperty(global, 'fetch', { writable: true, value: fetchMock });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" fileName="slc-temple" defaultOpen />);

    expect(screen.getByText(/review the stitch sequence and test-sew under supervision/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('embroidery-preview-source')).toHaveAttribute('data-preview-source', 'source-faithful-line-art'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Automatically convert eligible satin regions' }));
    await waitFor(() => expect(screen.getByTestId('embroidery-preview-source')).toHaveAttribute('data-preview-source', 'source-faithful-line-art'));
    fetchMock.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Download PES file' }));

    await waitFor(() => {
      expect(exportedBlob).not.toBeNull();
    });
    expect(fetchMock.mock.calls.some(([input]) => normalizeUrl(input).endsWith('/api/convert'))).toBe(false);
    expect(URL.createObjectURL).toHaveBeenCalled();
  });
});
