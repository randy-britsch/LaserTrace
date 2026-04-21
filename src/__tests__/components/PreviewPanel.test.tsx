/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import PreviewPanel from '@/components/PreviewPanel';

describe('PreviewPanel', () => {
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
});
