/**
 * @jest-environment jsdom
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';
import TextEditor from '@/components/TextEditor';
import type { TextRegion } from '@/lib/text-detection';

// Mock the text-renderer module to avoid opentype.js dependency in tests
jest.mock('@/lib/text-renderer', () => ({
  FONT_OPTIONS: [
    { id: 'inkstitch-medium-satin', label: 'Ink/Stitch Medium (Satin)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/inkstitch-medium-satin.json', minSizeMm: 11.43, maxSizeMm: 22.86 },
    { id: 'auberge-small-satin', label: 'Auberge Small (Thin-thread Satin)', style: 'script', path: '/fonts/Parisienne-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/auberge-small-satin.json', minSizeMm: 6.8, maxSizeMm: 18.7 },
    { id: 'venezia-satin', label: 'Venezia (Satin)', style: 'serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/venezia-satin.json', minSizeMm: 11.9, maxSizeMm: 30.6 },
  ],
  TEXT_SIZE_OPTIONS: [
    { value: 'auto', label: 'Auto (match original)', scale: 1.0, previewFontSizePx: 25 },
    { value: 'tiny', label: 'Tiny - 8 mm', scale: 0.55, previewFontSizePx: 16, textOnlyFontSizeMm: 8 },
    { value: 'small', label: 'Small - 12 mm', scale: 0.7, previewFontSizePx: 20, textOnlyFontSizeMm: 12 },
    { value: 'medium', label: 'Medium - 18 mm', scale: 1.0, previewFontSizePx: 25, textOnlyFontSizeMm: 18 },
    { value: 'large', label: 'Large - 26 mm', scale: 1.3, previewFontSizePx: 30, textOnlyFontSizeMm: 26 },
    { value: 'xlarge', label: 'Extra large - 36 mm', scale: 1.65, previewFontSizePx: 38, textOnlyFontSizeMm: 36 },
    { value: 'xxlarge', label: 'Jumbo - 50 mm', scale: 2.1, previewFontSizePx: 46, textOnlyFontSizeMm: 50 },
  ],
  getTextSizeOption: (sizeMode: string | undefined) => ([
    { value: 'auto', label: 'Auto (match original)', scale: 1.0, previewFontSizePx: 25 },
    { value: 'tiny', label: 'Tiny - 8 mm', scale: 0.55, previewFontSizePx: 16, textOnlyFontSizeMm: 8 },
    { value: 'small', label: 'Small - 12 mm', scale: 0.7, previewFontSizePx: 20, textOnlyFontSizeMm: 12 },
    { value: 'medium', label: 'Medium - 18 mm', scale: 1.0, previewFontSizePx: 25, textOnlyFontSizeMm: 18 },
    { value: 'large', label: 'Large - 26 mm', scale: 1.3, previewFontSizePx: 30, textOnlyFontSizeMm: 26 },
    { value: 'xlarge', label: 'Extra large - 36 mm', scale: 1.65, previewFontSizePx: 38, textOnlyFontSizeMm: 36 },
    { value: 'xxlarge', label: 'Jumbo - 50 mm', scale: 2.1, previewFontSizePx: 46, textOnlyFontSizeMm: 50 },
  ].find(option => option.value === sizeMode) ?? { value: 'auto', label: 'Auto (match original)', scale: 1.0, previewFontSizePx: 25 }),
  getFontOption: (fontId: string | undefined) => ({
    'inkstitch-medium-satin': { minSizeMm: 11.43, maxSizeMm: 22.86 },
    'auberge-small-satin': { minSizeMm: 6.8, maxSizeMm: 18.7 },
    'venezia-satin': { minSizeMm: 11.9, maxSizeMm: 30.6 },
  }[fontId ?? 'inkstitch-medium-satin'] ?? { minSizeMm: 11.43, maxSizeMm: 22.86 }),
  getSupportedTextSizeOptions: (fontId: string | undefined) => {
    const ranges = {
      'inkstitch-medium-satin': [11.43, 22.86],
      'auberge-small-satin': [6.8, 18.7],
      'venezia-satin': [11.9, 30.6],
    } as Record<string, [number, number]>;
    const [min, max] = ranges[fontId ?? 'inkstitch-medium-satin'] ?? ranges['inkstitch-medium-satin'];
    return [
      { value: 'tiny', label: 'Tiny - 8 mm', textOnlyFontSizeMm: 8 },
      { value: 'small', label: 'Small - 12 mm', textOnlyFontSizeMm: 12 },
      { value: 'medium', label: 'Medium - 18 mm', textOnlyFontSizeMm: 18 },
      { value: 'large', label: 'Large - 26 mm', textOnlyFontSizeMm: 26 },
    ].filter(option => option.textOnlyFontSizeMm >= min && option.textOnlyFontSizeMm <= max);
  },
  clampFontSizeMm: (fontId: string | undefined, sizeMm: number) => {
    const ranges = {
      'inkstitch-medium-satin': [11.43, 22.86],
      'auberge-small-satin': [6.8, 18.7],
      'venezia-satin': [11.9, 30.6],
    } as Record<string, [number, number]>;
    const [min, max] = ranges[fontId ?? 'inkstitch-medium-satin'] ?? ranges['inkstitch-medium-satin'];
    return Math.max(min, Math.min(max, sizeMm));
  },
  renderTextToSvgPaths: jest.fn().mockResolvedValue('<path d="M0 0 L10 10"/>'),
}));

const mockRegions: TextRegion[] = [
  {
    id: 'text-region-0',
    text: 'Laie, Hawaii Temple',
    confidence: 90,
    bbox: { x: 20, y: 70, width: 160, height: 20 },
    baseline: { x0: 20, y0: 88, x1: 180, y1: 88 },
    fontSize: 17,
  },
  {
    id: 'text-region-1',
    text: 'EST. 1919',
    confidence: 85,
    bbox: { x: 40, y: 10, width: 80, height: 15 },
    baseline: { x0: 40, y0: 23, x1: 120, y1: 23 },
    fontSize: 13,
  },
];

describe('TextEditor', () => {
  it('keeps an available authored satin font', () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'auberge-small-satin' }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );

    expect(onRegionsChange).not.toHaveBeenCalled();
  });

  it('migrates an unavailable font to Ink/Stitch Medium', () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'dancing-script' }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );

    expect(onRegionsChange).toHaveBeenCalledWith([
      expect.objectContaining({ fontId: 'inkstitch-medium-satin' }),
    ]);
  });

  it('renders detected regions with text inputs', () => {
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );
    expect(screen.getByDisplayValue('Laie, Hawaii Temple')).toBeInTheDocument();
    expect(screen.getByDisplayValue('EST. 1919')).toBeInTheDocument();
  });

  it('shows region count badge', () => {
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );
    expect(screen.getByText('2 regions')).toBeInTheDocument();
  });

  it('calls onEnabledChange when toggle is clicked', async () => {
    const onEnabledChange = jest.fn();
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={onEnabledChange}
      />,
    );
    const toggle = screen.getByRole('checkbox');
    await userEvent.click(toggle);
    expect(onEnabledChange).toHaveBeenCalledWith(false);
  });

  it('calls onRegionsChange when text is edited', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );
    const input = screen.getByDisplayValue('Laie, Hawaii Temple');
    await userEvent.clear(input);
    await userEvent.type(input, 'Laie Hawaii');
    expect(onRegionsChange).toHaveBeenCalled();
  });

  it('calls onRegionsChange when Remove is clicked (removes the region)', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );
    const removeButtons = screen.getAllByText('Remove');
    await userEvent.click(removeButtons[0]);
    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall).toHaveLength(1);
    expect(lastCall[0].text).toBe('EST. 1919');
  });

  it('renders empty-state with Add Text buttons when regions is empty', () => {
    render(
      <TextEditor
        regions={[]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );
    expect(screen.getByText(/Add text to overlay/i)).toBeInTheDocument();
    expect(screen.getByText('+ Replace Text')).toBeInTheDocument();
    expect(screen.getByText('+ Add Below')).toBeInTheDocument();
  });

  it('automatically adds generic text when text-only embroidery starts', () => {
    const onRegionsChange = jest.fn();
    const onEnabledChange = jest.fn();

    render(
      <TextEditor
        regions={[]}
        enabled={false}
        onRegionsChange={onRegionsChange}
        onEnabledChange={onEnabledChange}
        imageDims={{ w: 100, h: 100 }}
        textOnlyMode
        autoAdd
      />,
    );

    expect(onRegionsChange).toHaveBeenCalledWith([
      expect.objectContaining({ text: 'Text', placement: 'image' }),
    ]);
    expect(onEnabledChange).toHaveBeenCalledWith(true);
    expect(screen.getByText('Embroidery Text')).toBeInTheDocument();
  });

  it('marks manually added below-image text with below placement', async () => {
    const onRegionsChange = jest.fn();
    const onEnabledChange = jest.fn();
    render(
      <TextEditor
        regions={[]}
        enabled={false}
        onRegionsChange={onRegionsChange}
        onEnabledChange={onEnabledChange}
        imageDims={{ w: 200, h: 100 }}
      />,
    );

    await userEvent.click(screen.getByText('+ Add Below'));

    expect(onEnabledChange).toHaveBeenCalledWith(true);
    const lastCall = onRegionsChange.mock.calls.at(-1)?.[0];
    expect(lastCall).toHaveLength(1);
    expect(lastCall[0]).toMatchObject({ placement: 'below' });
    expect(lastCall[0].bbox.y).toBeGreaterThanOrEqual(100);
  });

  it('renders font and size dropdowns for each region', () => {
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );
    const selects = screen.getAllByRole('combobox');
    // 2 regions × 2 selects each (font + size) = 4
    expect(selects.length).toBeGreaterThanOrEqual(4);
  });

  it('offers expanded text size choices', () => {
    render(
      <TextEditor
        regions={[mockRegions[0]]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(screen.getByRole('option', { name: 'Tiny' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Extra large' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Jumbo' })).toBeInTheDocument();
  });

  it('limits embroidery font overlay sizes to supported millimeter heights', () => {
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'auberge-small-satin', sizeMode: 'auto' }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(screen.getByRole('option', { name: '8 mm' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '12 mm' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '18 mm' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Auto (match original)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: '26 mm' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: '50 mm' })).not.toBeInTheDocument();
  });

  it('maps text-only dropdown sizes to actual millimeter height', () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], sizeMode: 'medium', fontSizeMm: 18 }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        imageDims={{ w: 100, h: 100 }}
        textOnlyMode={true}
      />,
    );

    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'small' } });

    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall[0]).toMatchObject({ sizeMode: 'small', fontSizeMm: 12 });
    expect(lastCall[0].bbox.height).toBe(14);
    expect(lastCall[0].baseline.y0).toBe(82);
  });

  it('keeps normal overlay dropdown sizes relative instead of text-only millimeter sizing', () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], sizeMode: 'medium', fontSizeMm: 18 }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        imageDims={{ w: 200, h: 100 }}
      />,
    );

    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'xlarge' } });

    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall[0]).toMatchObject({ sizeMode: 'xlarge' });
    expect(lastCall[0].fontSizeMm).toBeUndefined();
    expect(lastCall[0].bbox.height).toBe(mockRegions[0].bbox.height);
  });

  it('loads the preview fallback face for a retained embroidery font', () => {
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'auberge-small-satin' }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(screen.getByTestId('text-editor-font-faces')).toHaveTextContent('/fonts/Parisienne-Regular.ttf');
    expect(screen.getByLabelText('Auberge Small (Thin-thread Satin) preview: Laie, Hawaii Temple'))
      .toBeInTheDocument();
  });

  it('previews embroidery fonts using their exported glyph geometry', async () => {
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'inkstitch-medium-satin' }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    const preview = screen.getByTestId('text-preview-text-region-0');
    expect(preview.tagName).toBe('svg');
    await waitFor(() => expect(preview.querySelector('path')).not.toBeNull());
  });

  it('renders a color picker using the default text color', () => {
    render(
      <TextEditor
        regions={[mockRegions[0]]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
        defaultTextColor="#ffffff"
      />,
    );

    expect(screen.getByLabelText('Text color for region 1')).toHaveValue('#ffffff');
    expect(screen.getByTestId('text-preview-text-region-0')).toHaveStyle({ color: '#ffffff' });
  });

  it('calls onRegionsChange when text color is changed', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[mockRegions[0]]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );

    fireEvent.change(screen.getByLabelText('Text color for region 1'), { target: { value: '#123456' } });

    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall[0]).toMatchObject({ textColor: '#123456' });
  });
});
