/**
 * @jest-environment jsdom
 */

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

const mockStitchPreview = jest.fn((_props: unknown) =>
  React.createElement('canvas', { 'aria-label': 'Embroidery preview with thread texture' }),
);

jest.mock('@/components/StitchPreview', () => ({
  __esModule: true,
  default: mockStitchPreview,
}));

import PreviewPanel from '@/components/PreviewPanel';

describe('PreviewPanel', () => {
  afterEach(() => {
    mockStitchPreview.mockClear();
    jest.useRealTimers();
  });

  it('should show "No image loaded" when no original image', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
      />,
    );

    expect(screen.getByText('No image loaded')).toBeInTheDocument();
  });

  it('should show "Upload an image to start" when no image and no SVG', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
      />,
    );

    expect(screen.getByText('Upload an image to start')).toBeInTheDocument();
  });

  it('should show "Convert" prompt when image loaded but no SVG', () => {
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent={null}
        isProcessing={false}
        stats={null}
      />,
    );

    expect(screen.getByText(/Choose a conversion mode above to generate the vector preview/)).toBeInTheDocument();
  });

  it('should display original image when provided', () => {
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent={null}
        isProcessing={false}
        stats={null}
      />,
    );

    const img = screen.getByAltText('Original');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'data:image/png;base64,abc');
    expect(img).toHaveStyle({ width: 'auto', height: 'auto' });
  });

  it('should display SVG content as the original image when no raster source is provided', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent='<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" /></svg>'
        isProcessing={false}
        stats={null}
      />,
    );

    const preview = screen.getByTestId('original-svg-preview');
    expect(preview).toHaveAttribute('src', expect.stringContaining('data:image/svg+xml'));
    expect(screen.queryByText('No image loaded')).not.toBeInTheDocument();
  });

  it('should display SVG content as the original image in embroidery mode', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent='<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" /></svg>'
        isProcessing={false}
        stats={null}
        isEmbroideryMode
        embroideryStitchPlan={{
          blocks: [{ color: '#013ea5', stitches: [{ x: 0, y: 0, cmd: 0 }] }],
          width: 10,
          height: 10,
          stitchCount: 1,
          colorChanges: 0,
        }}
      />,
    );

    const preview = screen.getByTestId('original-svg-preview');
    expect(preview).toHaveAttribute('src', expect.stringContaining('data:image/svg+xml'));
    expect(screen.queryByText('Imported embroidery file')).not.toBeInTheDocument();
    expect(screen.queryByText('No source image')).not.toBeInTheDocument();
  });

  it('should preserve neutral edge-cover paths in the displayed SVG source preview', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={`<svg viewBox="0 0 100 100">
          <path d="M 0 0 L 100 0 L 100 45 L 0 45 Z" fill="#000000"/>
          <path d="M 25 25 L 75 25 L 75 75 L 25 75 Z" fill="#013EA5"/>
          <path d="M 35 35 L 65 35 L 65 65 L 35 65 Z" fill="#FDFDFE"/>
        </svg>`}
        isProcessing={false}
        stats={null}
      />,
    );

    const src = screen.getByTestId('original-svg-preview').getAttribute('src') ?? '';
    const decoded = decodeURIComponent(src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));

    expect(decoded).toContain('#000000');
    expect(decoded).toContain('#013EA5');
    expect(decoded).toContain('#FDFDFE');
  });

  it('should preserve the original SVG viewBox in the displayed SVG source preview', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={`<svg viewBox="0 0 300 300">
          <path d="M 0 0 L 300 0 L 300 120 L 0 120 Z" fill="#000000"/>
          <path d="M 100 100 L 140 100 L 140 160 L 100 160 Z" fill="#013EA5"/>
        </svg>`}
        isProcessing={false}
        stats={null}
      />,
    );

    const src = screen.getByTestId('original-svg-preview').getAttribute('src') ?? '';
    const decoded = decodeURIComponent(src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));

    expect(decoded).toContain('viewBox="0 0 300 300"');
    expect(decoded).toContain('fill="#000000"');
    expect(decoded).toContain('fill="#013EA5"');
  });

  it('should show loading spinner when processing', () => {
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent={null}
        isProcessing={true}
        stats={null}
      />,
    );

    expect(screen.getByText('Converting...')).toBeInTheDocument();
  });

  it('shows embroidery preview status while embroidery processing is pending', () => {
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent="<svg></svg>"
        isProcessing={true}
        stats={null}
        isEmbroideryMode={true}
      />,
    );

    expect(screen.getByText('Embroidery Preview')).toBeInTheDocument();
    expect(screen.getByText('Processing...')).toBeInTheDocument();
    expect(screen.getByText('Detecting colors and tracing embroidery regions')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: 'Embroidery preview conversion progress' })).not.toBeInTheDocument();
    expect(screen.queryByText('SVG Preview')).not.toBeInTheDocument();
    expect(screen.queryByText('Converting...')).not.toBeInTheDocument();
  });

  it('shows completed conversion work and current tracing units', () => {
    jest.useFakeTimers();
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent={null}
        isProcessing
        stats={null}
        isEmbroideryMode
        traceProgress={{ startedAt: Date.now() - 60_000, stage: 'vectorize', completed: 1, total: 2, detail: 'Thinning pass 3', overallCompleted: 6, overallTotal: 11 }}
      />,
    );

    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByRole('progressbar', { name: 'Embroidery preview conversion progress' }))
      .toHaveAttribute('aria-valuenow', '55');
    expect(screen.getByRole('progressbar', { name: 'Current tracing step progress' })).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByText(/1 of 2 parts of this step/)).toBeInTheDocument();
    expect(screen.getByText('Thinning pass 3')).toBeInTheDocument();
  });

  it('should render SVG content when available', () => {
    const svg = '<svg><circle cx="10" cy="10" r="5"/></svg>';
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent={svg}
        isProcessing={false}
        stats={{ svg, pathCount: 3, nodeCount: 15, width: 100, height: 100, processingTimeMs: 42 }}
      />,
    );

    // SVG is rendered via dangerouslySetInnerHTML
    expect(screen.queryByText('Converting...')).not.toBeInTheDocument();
    expect(screen.queryByText(/Click "Convert"/)).not.toBeInTheDocument();
  });

  it('should display stats when available', () => {
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent="<svg></svg>"
        isProcessing={false}
        stats={{ svg: '<svg></svg>', pathCount: 12, nodeCount: 456, width: 200, height: 150, processingTimeMs: 99 }}
      />,
    );

    expect(screen.getByText(/12 paths/)).toBeInTheDocument();
    expect(screen.getByText(/456 nodes/)).toBeInTheDocument();
    expect(screen.getByText(/99ms/)).toBeInTheDocument();
  });

  it('should display image quality analysis when available', () => {
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent="<svg></svg>"
        isProcessing={false}
        stats={{
          svg: '<svg></svg>',
          pathCount: 12,
          nodeCount: 456,
          width: 160,
          height: 120,
          processingTimeMs: 99,
          quality: {
            originalWidth: 40,
            originalHeight: 30,
            effectiveWidth: 160,
            effectiveHeight: 120,
            megapixels: 0.001,
            score: 42,
            level: 'poor',
            needsUpscale: true,
            upscaled: true,
            upscaleFactor: 4,
            contrastScore: 80,
            sharpnessScore: 55,
            edgeDensity: 0.04,
            reasons: ['Low source resolution (40x30) limits trace detail.'],
            recommendation: 'Auto-upscaled 4x before tracing to give the vectorizer cleaner edges.',
          },
        }}
      />,
    );

    expect(screen.getByText(/Quality: poor 42\/100/i)).toBeInTheDocument();
    expect(screen.getByText(/Auto-upscaled 4x to 160x120/)).toBeInTheDocument();
    expect(screen.getByText(/Low source resolution/)).toBeInTheDocument();
  });

  it('should show panel headers', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
      />,
    );

    expect(screen.getByText('Original Image')).toBeInTheDocument();
    expect(screen.getByText('SVG Preview')).toBeInTheDocument();
  });

  it('does not pass the source image into embroidery stitch preview', () => {
    const embroideryStitchPlan = {
      blocks: [
        {
          color: '#ffffff',
          stitches: [
            { x: 0, y: 0, cmd: 0 },
            { x: 10, y: 0, cmd: 0 },
          ],
        },
      ],
      width: 10,
      height: 10,
      stitchCount: 2,
      colorChanges: 0,
    };

    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent={null}
        isProcessing={false}
        stats={null}
        embroideryStitchPlan={embroideryStitchPlan}
        fabricColor="#ffffff"
      />,
    );

    expect(mockStitchPreview).toHaveBeenCalledTimes(1);
    expect(mockStitchPreview.mock.calls[0][0]).toMatchObject({
      plan: embroideryStitchPlan,
      fabricColor: '#ffffff',
      height: 560,
      hideHeader: true,
    });
    expect(mockStitchPreview.mock.calls[0][0]).not.toHaveProperty('sourceImageUrl');
    fireEvent.click(screen.getByRole('button', { name: 'Stitch paths' }));
    expect(screen.getByRole('button', { name: 'Stitch paths' })).toHaveAttribute('aria-pressed', 'true');
    expect(mockStitchPreview.mock.calls.at(-1)?.[0]).toMatchObject({
      plan: embroideryStitchPlan,
      viewMode: 'paths',
      fabricColor: undefined,
    });
    expect(screen.getByText(/needle route that PES viewers display/)).toBeInTheDocument();
  });

  it('keeps white text SVG previews visible on white fabric', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        isEmbroideryMode
        isTextOnlyEmbroidery
        fabricColor="#ffffff"
        embroideryPreview={'<svg viewBox="0 0 100 40"><path fill="#ffffff" d="M 10 10 L 90 10 L 90 30 L 10 30 Z" /></svg>'}
      />,
    );

    const preview = screen.getByTestId('embroidery-text-svg-preview');
    expect(screen.getByTestId('preview-source-indicator')).toHaveAttribute('data-preview-source', 'text-svg');
    expect(screen.getByTestId('preview-source-indicator')).not.toBeVisible();
    expect(preview).toHaveTextContent('Text SVG preview');

    const canvas = preview.querySelector('div[style]') as HTMLElement;
    expect(canvas).toHaveStyle({ backgroundColor: '#ffffff' });

    const svgWrapper = canvas.firstElementChild as HTMLElement;
    expect(svgWrapper.style.filter).toContain('drop-shadow');
  });
});
