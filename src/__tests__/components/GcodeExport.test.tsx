/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import GcodeExport from '@/components/GcodeExport';

// Mock fetch
const mockFetch = jest.fn();
global.fetch = mockFetch;

// Mock URL.createObjectURL
global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
global.URL.revokeObjectURL = jest.fn();

describe('GcodeExport', () => {
  beforeEach(() => {
    mockFetch.mockClear();
  });

  it('should render the collapsible header', () => {
    render(<GcodeExport svgContent={null} originalImage={null} />);

    expect(screen.getByText('G-code Export (GRBL)')).toBeInTheDocument();
  });

  it('should be collapsed by default', () => {
    render(<GcodeExport svgContent={null} originalImage={null} />);

    // Settings inputs should not be visible
    expect(screen.queryByText('Feed Rate (mm/min)')).not.toBeInTheDocument();
  });

  it('should expand when header is clicked', () => {
    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));

    expect(screen.getByText('Feed Rate (mm/min)')).toBeInTheDocument();
    expect(screen.getByText('Travel Speed (mm/min)')).toBeInTheDocument();
    expect(screen.getByText('Laser Power Max (S)')).toBeInTheDocument();
    expect(screen.queryByText('Laser Power Min (S)')).not.toBeInTheDocument();
  });

  it('should show raster-only power and scan settings in raster mode', () => {
    render(<GcodeExport svgContent="<svg></svg>" originalImage="data:image/png;base64,abc" />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));
    fireEvent.click(screen.getByText('Raster (Photo)'));

    expect(screen.getByText('Laser Power Min (S)')).toBeInTheDocument();
    expect(screen.getByText('Pixel Size (mm/px)')).toBeInTheDocument();
    expect(screen.getByText('Overscan (mm)')).toBeInTheDocument();
  });

  it('should show Generate button when expanded', () => {
    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));

    expect(screen.getByText('Generate G-code')).toBeInTheDocument();
  });

  it('should disable Generate button when no SVG content', () => {
    render(<GcodeExport svgContent={null} originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));

    const btn = screen.getByText('Generate G-code');
    expect(btn).toBeDisabled();
  });

  it('should call API and show G-code on success', async () => {
    mockFetch.mockResolvedValueOnce({
      json: () => Promise.resolve({
        success: true,
        gcode: '; Generated G-code\nG21\nG90\nG0 X0 Y0',
      }),
    });

    render(<GcodeExport svgContent="<svg><path d='M0 0'/></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));
    fireEvent.click(screen.getByText('Generate G-code'));

    // Wait for async operation
    const gcodePreview = await screen.findByText(/Generated G-code/);
    expect(gcodePreview).toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledWith('/api/gcode', expect.objectContaining({
      method: 'POST',
    }));
  });

  it('should show download button after generation', async () => {
    mockFetch.mockResolvedValueOnce({
      json: () => Promise.resolve({
        success: true,
        gcode: 'G21\nG90',
      }),
    });

    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));
    fireEvent.click(screen.getByText('Generate G-code'));

    const downloadBtn = await screen.findByText('Download .gcode');
    expect(downloadBtn).toBeInTheDocument();
  });

  it('should show error message on API failure', async () => {
    mockFetch.mockResolvedValueOnce({
      json: () => Promise.resolve({
        success: false,
        error: 'Test error message',
      }),
    });

    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));
    fireEvent.click(screen.getByText('Generate G-code'));

    const errorMsg = await screen.findByText('Test error message');
    expect(errorMsg).toBeInTheDocument();
  });

  it('should allow changing feed rate', () => {
    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));

    const inputs = screen.getAllByRole('spinbutton');
    const feedRateInput = inputs[0];
    fireEvent.change(feedRateInput, { target: { value: '2000' } });

    expect(feedRateInput).toHaveValue(2000);
  });

  it('should allow changing travel speed', () => {
    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));

    const inputs = screen.getAllByRole('spinbutton');
    const travelInput = inputs[1];
    fireEvent.change(travelInput, { target: { value: '5000' } });

    expect(travelInput).toHaveValue(5000);
  });

  it('should allow changing laser power max', () => {
    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));

    const inputs = screen.getAllByRole('spinbutton');
    const laserMaxInput = inputs[2];
    fireEvent.change(laserMaxInput, { target: { value: '500' } });

    expect(laserMaxInput).toHaveValue(500);
  });

  it('should allow changing laser power min', () => {
    render(<GcodeExport svgContent="<svg></svg>" originalImage="data:image/png;base64,abc" />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));
    fireEvent.click(screen.getByText('Raster (Photo)'));

    const inputs = screen.getAllByRole('spinbutton');
    const laserMinInput = inputs.find((input) =>
      input.getAttribute('aria-label') === 'Laser Power Min'
    );
    expect(laserMinInput).toBeDefined();
    const laserMinElement = laserMinInput as HTMLElement;
    fireEvent.change(laserMinElement, { target: { value: '100' } });

    expect(laserMinElement).toHaveValue(100);
  });

  it('should download gcode file when download button is clicked', async () => {
    mockFetch.mockResolvedValueOnce({
      json: () => Promise.resolve({ success: true, gcode: 'G21\nG90' }),
    });

    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));
    fireEvent.click(screen.getByText('Generate G-code'));

    const downloadBtn = await screen.findByText('Download .gcode');
    fireEvent.click(downloadBtn);

    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });

  it('should truncate long G-code in preview', async () => {
    const longGcode = 'G1 X0 Y0\n'.repeat(1000); // ~10000 chars
    mockFetch.mockResolvedValueOnce({
      json: () => Promise.resolve({ success: true, gcode: longGcode }),
    });

    render(<GcodeExport svgContent="<svg></svg>" originalImage={null} />);

    fireEvent.click(screen.getByText('G-code Export (GRBL)'));
    fireEvent.click(screen.getByText('Generate G-code'));

    const truncated = await screen.findByText(/truncated/);
    expect(truncated).toBeInTheDocument();
  });
});
