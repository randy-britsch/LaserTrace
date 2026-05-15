/**
 * @jest-environment jsdom
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import EmbroideryExport from '@/components/EmbroideryExport';

const SVG_CONTENT = '<svg viewBox="0 0 100 100"><path d="M0 0 L20 20"/></svg>';
const MULTI_COLOR_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
    <path d="M 10 10 L 40 10 L 40 40 L 10 40 Z" fill="#ff0000"/>
    <path d="M 60 60 L 90 60 L 90 90 L 60 90 Z" fill="#0000ff"/>
  </svg>
`;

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

  afterEach(() => {
    jest.resetAllMocks();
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
    expect(screen.getByText('Hoop Size')).toBeInTheDocument();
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

  it('toggles preset pressed state and restores previous settings when pressed again', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    const whiteOnWhite = screen.getByRole('button', { name: 'White on White' });
    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(whiteOnWhite);

    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'true');
    let threadInputs = screen.getAllByLabelText(/Thread color \d+/);
    expect(threadInputs).toHaveLength(1);
    expect(threadInputs[0]).toHaveValue('#ffffff');

    fireEvent.click(whiteOnWhite);

    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'false');
    threadInputs = screen.getAllByLabelText(/Thread color \d+/);
    expect(threadInputs).toHaveLength(4);
    expect(threadInputs[0]).toHaveValue('#111827');
  });

  it('moves pressed state between presets and clears it after manual edits', () => {
    render(<EmbroideryExport svgContent={SVG_CONTENT} defaultOpen />);

    const whiteOnWhite = screen.getByRole('button', { name: 'White on White' });
    const goldOnWhite = screen.getByRole('button', { name: 'Gold on White' });

    fireEvent.click(whiteOnWhite);
    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'true');
    expect(goldOnWhite).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(goldOnWhite);
    expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'false');
    expect(goldOnWhite).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: 'auto_fill' },
    });

    expect(goldOnWhite).toHaveAttribute('aria-pressed', 'false');
  });

  it('White on White uses balanced line tracing instead of color-traced fills', async () => {
    const fetchMock = jest.fn((url: string) => Promise.resolve({
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: SVG_CONTENT,
              pathCount: 1,
              nodeCount: 12,
              width: 100,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: MULTI_COLOR_SVG,
            detectedColors: ['#ff0000', '#0000ff'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.click(screen.getByText('White on White'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const requestBody = JSON.parse(fetchMock.mock.calls.at(-1)?.[1]?.body as string);
    const requestUrl = fetchMock.mock.calls.at(-1)?.[0];
    const threadInputs = screen.getAllByLabelText(/Thread color \d+/);

    expect(requestUrl).toBe('/api/convert');
    expect(requestBody.threadColors).toBeUndefined();
    expect(requestBody.settings.mode).toBe('line');
    expect(requestBody.settings.centerLine).toBe(true);
    expect(requestBody.settings.pathSimplification).toBeGreaterThanOrEqual(3);
    expect(requestBody.settings.pathSimplification).toBeLessThanOrEqual(7);
    expect(requestBody.settings.minFeatureSize).toBeGreaterThanOrEqual(1);
    expect(requestBody.settings.minFeatureSize).toBeLessThanOrEqual(20);
    expect(requestBody.settings.despeckle).toBeGreaterThanOrEqual(0);
    expect(requestBody.settings.despeckle).toBeLessThanOrEqual(10);
    expect(screen.getByLabelText('Highlights only')).not.toBeChecked();
    expect(threadInputs).toHaveLength(1);
    expect(threadInputs[0]).toHaveValue('#ffffff');
  });

  it('reverts auto-detected auto_fill to outline_light_fill when selecting line art', async () => {
    const fetchMock = jest.fn((url: string) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: SVG_CONTENT,
              pathCount: 1,
              nodeCount: 12,
              width: 100,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: MULTI_COLOR_SVG,
            detectedColors: ['#111827'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(screen.getByLabelText('Artwork style'), {
      target: { value: 'line_art' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const requestUrl = fetchMock.mock.calls.at(-1)?.[0];

    expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('outline_light_fill');
    expect(requestUrl).toBe('/api/convert');
  });

  it('keeps user-chosen fill type when selecting line art', async () => {
    const fetchMock = jest.fn((url: string) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: SVG_CONTENT,
              pathCount: 1,
              nodeCount: 12,
              width: 100,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: MULTI_COLOR_SVG,
            detectedColors: ['#111827'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    // User manually selects contour_fill (different from auto-detected auto_fill)
    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: 'contour_fill' },
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(screen.getByLabelText('Artwork style'), {
      target: { value: 'line_art' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const requestUrl = fetchMock.mock.calls.at(-1)?.[0];

    expect(screen.getByLabelText('Embroidery stitch plan')).toHaveValue('contour_fill');
    expect(requestUrl).toBe('/api/color-trace');
  });

  it('uses centerline tracing for line-art satin_column', async () => {
    const fetchMock = jest.fn((url: string) => Promise.resolve({
      ok: true,
      json: jest.fn().mockResolvedValue(
        url === '/api/convert'
          ? {
            success: true,
            result: {
              svg: SVG_CONTENT,
              pathCount: 1,
              nodeCount: 12,
              width: 100,
              height: 100,
              processingTimeMs: 5,
            },
          }
          : {
            success: true,
            svg: MULTI_COLOR_SVG,
            detectedColors: ['#111827'],
          },
      ),
    }));
    Object.defineProperty(global, 'fetch', {
      writable: true,
      value: fetchMock,
    });

    render(<EmbroideryExport svgContent={SVG_CONTENT} imageData="data:image/png;base64,abc" defaultOpen />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(screen.getByLabelText('Artwork style'), {
      target: { value: 'line_art' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockClear();

    fireEvent.change(screen.getByLabelText('Embroidery stitch plan'), {
      target: { value: 'satin_column' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const requestUrl = fetchMock.mock.calls.at(-1)?.[0];
    const requestBody = JSON.parse(fetchMock.mock.calls.at(-1)?.[1]?.body as string);

    expect(requestUrl).toBe('/api/convert');
    expect(requestBody.settings.centerLine).toBe(true);
  });

  it('White on White remaps every generated block to white thread', async () => {
    const onStitchPlanChange = jest.fn();

    render(
      <EmbroideryExport
        svgContent={MULTI_COLOR_SVG}
        defaultOpen
        onStitchPlanChange={onStitchPlanChange}
      />,
    );

    fireEvent.click(screen.getByText('White on White'));

    await waitFor(() => {
      const latestPlan = onStitchPlanChange.mock.calls.at(-1)?.[0];
      expect(latestPlan?.stitchCount).toBeGreaterThan(0);
      expect(new Set(latestPlan.blocks.map((block: { color: string }) => block.color.toLowerCase()))).toEqual(
        new Set(['#ffffff']),
      );
    });
  });
});
