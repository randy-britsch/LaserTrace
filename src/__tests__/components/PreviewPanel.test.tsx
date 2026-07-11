/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

const mockStitchPreview = jest.fn(() =>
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
    expect(screen.queryByText('SVG Preview')).not.toBeInTheDocument();
    expect(screen.queryByText('Converting...')).not.toBeInTheDocument();
  });

  it('should render SVG content when available', () => {
    const svg = '<svg><circle cx="10" cy="10" r="5"/></svg>';
    render(
      <PreviewPanel
        originalImage="data:image/png;base64,abc"
        svgContent={svg}
        isProcessing={false}
        stats={{ pathCount: 3, nodeCount: 15, width: 100, height: 100, processingTimeMs: 42 }}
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
        stats={{ pathCount: 12, nodeCount: 456, width: 200, height: 150, processingTimeMs: 99 }}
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
      height: 400,
      hideHeader: true,
    });
    expect(mockStitchPreview.mock.calls[0][0]).not.toHaveProperty('sourceImageUrl');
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
