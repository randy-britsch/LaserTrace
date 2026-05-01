/**
 * @jest-environment jsdom
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import EmbroideryExport from '@/components/EmbroideryExport';

const SVG_CONTENT = '<svg viewBox="0 0 100 100"><path d="M0 0 L20 20"/></svg>';

describe('EmbroideryExport', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: jest.fn(() => 'blob:mock-url'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: jest.fn(),
    });
  });

  it('renders collapsed by default', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    expect(screen.getByText('Embroidery Export (Ink/Stitch)')).toBeInTheDocument();
    expect(screen.queryByText('Target Format')).not.toBeInTheDocument();
  });

  it('renders expanded when defaultOpen is true', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    expect(screen.getByText('Target Format')).toBeInTheDocument();
    expect(screen.getByText('Stitch Plan')).toBeInTheDocument();
  });

  it('expands to show embroidery controls', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    expect(screen.getByText('Target Format')).toBeInTheDocument();
    expect(screen.getByText('Stitch Plan')).toBeInTheDocument();
    expect(screen.getByText('Hoop Width (mm)')).toBeInTheDocument();
    expect(screen.getByText('Thread Colors')).toBeInTheDocument();
    expect(screen.getByText('Direct Export')).toBeInTheDocument();
  });

  it('disables download when no SVG exists', () => {
    render(<EmbroideryExport svgContent={null} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.click(screen.getByText('Ink/Stitch Handoff'));

    expect(screen.getByText('Download Ink/Stitch SVG')).toBeDisabled();
  });

  it('updates target machine format hints', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.change(screen.getByLabelText('Target embroidery format'), {
      target: { value: 'dst' },
    });

    expect(screen.getByText(/Tajima and many commercial machines/)).toBeInTheDocument();
  });

  it('shows fill controls when auto-fill is selected', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: 'auto_fill' },
    });

    expect(screen.getByText('Max Stitch (mm)')).toBeInTheDocument();
    expect(screen.getByText('Row Spacing (mm)')).toBeInTheDocument();
    expect(screen.getByText('Pull Comp. (mm)')).toBeInTheDocument();
  });

  it('downloads an Ink/Stitch handoff SVG', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} fileName="sample-logo" />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));
    fireEvent.click(screen.getByText('Ink/Stitch Handoff'));
    fireEvent.click(screen.getByText('Download Ink/Stitch SVG'));

    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    expect(screen.getByText('Ink/Stitch handoff SVG generated with 1 paths.')).toBeInTheDocument();
  });

  it('adds a thread color', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    // Default has 4 colors
    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(4);

    fireEvent.click(screen.getByLabelText('Add thread color'));

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(5);
  });

  it('removes a thread color', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(4);

    fireEvent.click(screen.getByLabelText('Remove thread color 1'));

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(3);
  });

  it('does not show remove button when only one color remains', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    // Remove 3 of the 4 default colors
    fireEvent.click(screen.getByLabelText('Remove thread color 4'));
    fireEvent.click(screen.getByLabelText('Remove thread color 3'));
    fireEvent.click(screen.getByLabelText('Remove thread color 2'));

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(1);
    expect(screen.queryByLabelText(/Remove thread color/)).not.toBeInTheDocument();
  });

  it('hides add button at 12 colors', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} />);

    fireEvent.click(screen.getByText('Embroidery Export (Ink/Stitch)'));

    // Add 8 colors to reach 12 total
    for (let i = 0; i < 8; i++) {
      fireEvent.click(screen.getByLabelText('Add thread color'));
    }

    expect(screen.getAllByLabelText(/Thread color \d+/)).toHaveLength(12);
    expect(screen.queryByLabelText('Add thread color')).not.toBeInTheDocument();
  });
});
