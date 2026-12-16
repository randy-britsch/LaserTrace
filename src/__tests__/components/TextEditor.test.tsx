/**
 * @jest-environment jsdom
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';
import TextEditor from '@/components/TextEditor';
import type { TextRegion } from '@/lib/text-detection';

const mockMeasureEmbroideryText = jest.fn(async (text: string) => (
  text === 'APRON' ? { width: 3.87, height: 1 } : { width: 1, height: 1 }
));

jest.mock('@/lib/embroidery-font-renderer', () => ({
  ...jest.requireActual('@/lib/embroidery-font-renderer'),
  measureEmbroideryText: (text: string) => mockMeasureEmbroideryText(text),
}));

// Mock the text-renderer module to avoid opentype.js dependency in tests
jest.mock('@/lib/text-renderer', () => ({
  ...jest.requireActual('@/lib/text-renderer'),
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
  it('shows the estimated finished dimensions for text-only lettering', async () => {
    render(
      <TextEditor
        regions={[{
          ...mockRegions[0],
          text: 'APRON',
          fontId: 'inkstitch-medium-satin',
          fontSizeMm: 12,
          sizeMode: 'medium',
        }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
        textOnlyMode
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('text-physical-size-text-region-0'))
        .toHaveTextContent('Target lettering: about 12 mm (0.47 in) high × 46.4 mm wide');
    });
  });

  it('shows the selected stitched height when font geometry is unavailable', async () => {
    mockMeasureEmbroideryText.mockRejectedValueOnce(new Error('Font measurement unavailable'));
    render(
      <TextEditor
        regions={[{
          ...mockRegions[0],
          text: 'APRON',
          fontId: 'inkstitch-medium-satin',
          fontSizeMm: 12,
          sizeMode: 'medium',
        }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
        textOnlyMode
      />,
    );

    expect(await screen.findByTestId('text-physical-size-text-region-0'))
      .toHaveTextContent('Target lettering: about 12 mm (0.47 in) high');
  });

  it('shows exact PES stitch bounds when the machine preview is available', () => {
    render(
      <TextEditor
        regions={[{
          ...mockRegions[0],
          text: 'Randy Britsch',
          fontId: 'allegria-55-satin',
          fontSizeMm: 16,
          sizeMode: 'petite',
        }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
        textOnlyMode
        pesStitchBoundsMm={{ widthMm: 73, heightMm: 14.2 }}
      />,
    );

    expect(screen.getByTestId('text-physical-size-text-region-0'))
      .toHaveTextContent('PES stitch bounds: 73.0 mm wide × 14.2 mm high');
  });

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

  it('keeps typing immediate and commits edited text when the input blurs', async () => {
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
    fireEvent.change(input, { target: { value: 'Laie Hawaii' } });
    expect(input).toHaveValue('Laie Hawaii');
    expect(onRegionsChange).not.toHaveBeenCalled();

    fireEvent.blur(input);

    expect(onRegionsChange).toHaveBeenCalledWith([
      { ...mockRegions[0], text: 'Laie Hawaii' },
      mockRegions[1],
    ]);
  });

  it('commits edited text after a brief pause while the input stays focused', async () => {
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
    input.focus();
    fireEvent.change(input, { target: { value: 'Laie Hawaii' } });

    expect(onRegionsChange).not.toHaveBeenCalled();
    await waitFor(() => expect(onRegionsChange).toHaveBeenCalledWith([
      { ...mockRegions[0], text: 'Laie Hawaii' },
      mockRegions[1],
    ]));
    expect(input).toHaveFocus();
  });

  it('waits for typing to pause before committing and preserves newer input during a parent echo', () => {
    jest.useFakeTimers();
    const onRegionsChange = jest.fn();

    function DelayedTextEditor() {
      const [regions, setRegions] = React.useState([mockRegions[0]]);
      return (
        <TextEditor
          regions={regions}
          enabled={true}
          onRegionsChange={nextRegions => {
            onRegionsChange(nextRegions);
            window.setTimeout(() => setRegions(nextRegions), 50);
          }}
          onEnabledChange={() => {}}
        />
      );
    }

    try {
      render(<DelayedTextEditor />);
      const input = screen.getByDisplayValue('Laie, Hawaii Temple');
      fireEvent.change(input, { target: { value: 'Lindon' } });

      act(() => jest.advanceTimersByTime(400));
      expect(onRegionsChange).not.toHaveBeenCalled();
      expect(input).toHaveValue('Lindon');

      fireEvent.change(input, { target: { value: 'Lindon Temple' } });
      act(() => jest.advanceTimersByTime(600));
      expect(onRegionsChange).toHaveBeenCalledTimes(1);
      expect(input).toHaveValue('Lindon Temple');

      fireEvent.change(input, { target: { value: 'Lindon Temple!' } });
      act(() => jest.advanceTimersByTime(50));
      expect(input).toHaveValue('Lindon Temple!');

      act(() => jest.advanceTimersByTime(600));
      act(() => jest.advanceTimersByTime(50));
      expect(onRegionsChange).toHaveBeenCalledTimes(2);
      expect(input).toHaveValue('Lindon Temple!');
    } finally {
      jest.useRealTimers();
    }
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

  it('renders separate manual add actions when regions is empty', () => {
    render(
      <TextEditor
        regions={[]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );
    expect(screen.getByText(/Add text to overlay/i)).toBeInTheDocument();
    expect(screen.getByText('+ Add Text Region')).toBeInTheDocument();
    expect(screen.queryByText('+ Replace Text')).not.toBeInTheDocument();
    expect(screen.getByText('+ Add Below')).toBeInTheDocument();
  });

  it('keeps the overlay heading and add actions readable on the light panel', () => {
    render(
      <TextEditor
        regions={[]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(screen.getByText('Text Overlay')).toHaveClass('text-purple-950');
    expect(screen.getByText('+ Add Text Region')).toHaveClass('font-semibold', 'text-purple-950');
    expect(screen.getByText('+ Add Below')).toHaveClass('font-semibold', 'text-purple-950');
  });

  it('adds one clearly labeled manual region when text is missing from OCR', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: '+ Add Text Region' }));

    expect(onRegionsChange).toHaveBeenCalledTimes(1);
    expect(onRegionsChange.mock.calls[0][0]).toHaveLength(3);
    expect(onRegionsChange.mock.calls[0][0][2]).toEqual(expect.objectContaining({
      origin: 'manual',
      text: 'Your text here',
    }));
  });

  it('shows Replace Text only after OCR has found editable regions', async () => {
    const onEnabledChange = jest.fn();
    render(
      <TextEditor
        regions={mockRegions}
        enabled={false}
        onRegionsChange={() => {}}
        onEnabledChange={onEnabledChange}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Replace Text' }));

    expect(onEnabledChange).toHaveBeenCalledWith(true);
  });

  it('activates replacement when detected wording is edited', () => {
    const onTextEdited = jest.fn();
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[mockRegions[1]]}
        enabled={false}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        onTextEdited={onTextEdited}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'Region 1 text' });
    fireEvent.change(input, { target: { value: 'WIFE' } });
    fireEvent.blur(input);

    expect(onTextEdited).toHaveBeenCalledTimes(1);
    expect(onRegionsChange).toHaveBeenCalledWith([
      { ...mockRegions[1], text: 'WIFE' },
    ]);
  });

  it('retries text detection without inserting a blank manual region', async () => {
    const onDetectText = jest.fn();
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[]}
        enabled={false}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        onDetectText={onDetectText}
        textDetectionStatus="error"
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Retry Text Detection' }));

    expect(onDetectText).toHaveBeenCalledTimes(1);
    expect(onRegionsChange).not.toHaveBeenCalled();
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

    function ControlledTextEditor() {
      const [regions, setRegions] = React.useState<typeof mockRegions>([]);
      return (
        <TextEditor
          regions={regions}
          enabled={false}
          onRegionsChange={nextRegions => {
            onRegionsChange(nextRegions);
            setRegions(nextRegions);
          }}
          onEnabledChange={onEnabledChange}
          imageDims={{ w: 200, h: 100 }}
        />
      );
    }

    render(<ControlledTextEditor />);

    await userEvent.click(screen.getByText('+ Add Below'));

    expect(onEnabledChange).toHaveBeenCalledWith(true);
    const lastCall = onRegionsChange.mock.calls.at(-1)?.[0];
    expect(lastCall).toHaveLength(1);
    expect(lastCall[0]).toMatchObject({ placement: 'below' });
    expect(lastCall[0].bbox.y).toBeGreaterThanOrEqual(100);
    expect(screen.getByRole('textbox', { name: 'Region 1 text' })).toHaveFocus();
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

  it('keeps each font option styled with its matching preview face', () => {
    render(
      <TextEditor
        regions={[mockRegions[0]]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    const fontSelect = screen.getByRole('combobox', { name: 'Font for region 1' });
    for (const option of Array.from(fontSelect.querySelectorAll('option'))) {
      expect(option.style.fontFamily).toContain(`LaserTraceText-${option.value}`);
    }
  });

  it('shows compiled embroidery samples for every font in the picker', async () => {
    render(
      <TextEditor
        regions={[mockRegions[0]]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Choose font for region 1' }));

    for (const fontId of [
      'inkstitch-medium-satin',
      'pacificlo-tiny-satin',
      'pacificlo-satin',
      'auberge-small-satin',
      'magnolia-kor-satin',
      'magnolia-small-satin',
      'mam-script-satin',
      'amitaclo-satin',
      'auberge-marif-satin',
      'venezia-satin',
    ]) {
      expect(screen.getByTestId(`font-sample-1-${fontId}`)).toBeInTheDocument();
    }
  });

  it('selects a font from the sampled picker without changing the text', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[mockRegions[0]]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Choose font for region 1' }));
    await userEvent.click(screen.getByTestId('font-picker-option-magnolia-kor-satin'));

    expect(onRegionsChange).toHaveBeenLastCalledWith([
      expect.objectContaining({
        fontId: 'magnolia-kor-satin',
        text: 'Laie, Hawaii Temple',
      }),
    ]);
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
    expect(screen.getByRole('option', { name: 'Showcase' })).toBeInTheDocument();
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

  it('offers the larger catalog-supported sizes for large script fonts', async () => {
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'auberge-marif-satin' }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
        imageDims={{ w: 100, h: 100 }}
        textOnlyMode
      />,
    );

    await screen.findByRole('option', { name: '22 mm' });
    for (const size of [22, 24, 26, 30, 34, 36, 40, 42, 46]) {
      expect(screen.getByRole('option', { name: `${size} mm` })).toBeInTheDocument();
    }
    expect(screen.queryByRole('option', { name: '50 mm' })).not.toBeInTheDocument();
  });

  it('offers apron-scale physical sizes for Allegria 55 when the hoop supports them', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'allegria-55-satin', sizeMode: 'large', fontSizeMm: 26 }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        imageDims={{ w: 300, h: 300 }}
        textOnlyMode
      />,
    );

    await screen.findByRole('option', { name: '70 mm' });
    for (const size of [16, 18, 20, 22, 24, 26, 30, 34, 36, 40, 42, 46, 50, 60, 70]) {
      expect(screen.getByRole('option', { name: `${size} mm` })).toBeInTheDocument();
    }
    expect(screen.queryByRole('option', { name: '14 mm' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Text height in millimeters for region 1')).toHaveAttribute('max', '77');

    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'xxxlarge' } });

    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall[0]).toMatchObject({ sizeMode: 'xxxlarge', fontSizeMm: 70 });
  });

  it('limits text sizes to the selected 4x4 hoop using the lettering geometry', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{
          ...mockRegions[0],
          text: 'APRON',
          fontId: 'allegria-55-satin',
          sizeMode: 'xxxlarge',
          fontSizeMm: 70,
          bbox: { x: -111, y: 43, width: 323, height: 82 },
        }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        imageDims={{ w: 101.6, h: 101.6 }}
        textOnlyMode
      />,
    );

    await screen.findByRole('option', { name: '24 mm' });
    expect(screen.queryByRole('option', { name: '26 mm' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: '70 mm' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('4 x 4 in');
    expect(screen.getByRole('status')).toHaveTextContent('24 mm tall');
    expect(screen.getByRole('status')).toHaveTextContent('larger hoop');
    await waitFor(() => {
      const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
      expect(lastCall[0]).toMatchObject({ sizeMode: 'largeSmall', fontSizeMm: 24 });
    });

    const heightInput = screen.getByLabelText('Text height in millimeters for region 1');
    expect(Number(heightInput.getAttribute('max'))).toBeCloseTo(24.7, 1);
    fireEvent.change(heightInput, { target: { value: '70' } });
    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall[0].fontSizeMm).toBeLessThanOrEqual(24.71);
  });

  it('limits image-backed overlay sizes to the physical hoop dimensions', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{
          ...mockRegions[0],
          text: 'APRON',
          fontId: 'allegria-55-satin',
          sizeMode: 'xxxlarge',
          fontSizeMm: 70,
        }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        imageDims={{ w: 400, h: 600 }}
        hoopWidthMm={40}
        hoopHeightMm={60}
      />,
    );

    await screen.findByRole('option', { name: 'No size fits this hoop' });
    expect(screen.queryByRole('option', { name: '70 mm' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('40 x 60 mm');
    expect(screen.getByRole('status')).toHaveTextContent('below this font');
    await waitFor(() => {
      const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
      expect(lastCall[0].fontSizeMm).toBeCloseTo(34 / 3.87, 1);
    });
  });

  it('keeps light-colored lettering visible in the text preview sample', () => {
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'inkstitch-medium-satin', textColor: '#ffffff' }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(screen.getByTestId('text-preview-text-region-0')).toHaveStyle({
      filter: 'drop-shadow(0 0 1px #111827) drop-shadow(0 0 2px #111827)',
    });
  });

  it('maps text-only dropdown sizes to actual millimeter height', async () => {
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

    await screen.findByRole('option', { name: '12 mm' });
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'small' } });

    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall[0]).toMatchObject({ sizeMode: 'small', fontSizeMm: 12 });
    expect(lastCall[0].bbox.height).toBe(14);
    expect(lastCall[0].baseline.y0).toBe(82);
  });

  it('sizes a text-only region from the selected font geometry instead of shrinking it to the old box', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{
          ...mockRegions[0],
          text: 'APRON',
          fontId: 'allegria-55-satin',
          sizeMode: 'medium',
          fontSizeMm: 18,
          bbox: { x: 9, y: 42, width: 82, height: 21 },
        }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        imageDims={{ w: 100, h: 100 }}
        textOnlyMode
      />,
    );

    await screen.findByRole('option', { name: '24 mm' });
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'petite' } });

    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall[0]).toMatchObject({ fontSizeMm: 16, bbox: { width: 62 } });
  });

  it('maps overlay embroidery font sizes through the design hoop width', () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={[{
          ...mockRegions[0],
          bbox: { ...mockRegions[0].bbox, x: 80 },
          baseline: { ...mockRegions[0].baseline, x0: 80, x1: 240 },
          fontId: 'amitaclo-satin',
          sizeMode: 'medium',
          fontSizeMm: 18,
        }]}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
        imageDims={{ w: 200, h: 100 }}
        hoopWidthMm={100}
      />,
    );

    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'large' } });

    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall[0]).toMatchObject({ sizeMode: 'large', fontSizeMm: 26 });
    expect(lastCall[0].bbox.height).toBe(61);
    expect(lastCall[0].baseline.y0).toBe(122);
    expect(lastCall[0].bbox.width).toBe(231);
    expect(lastCall[0].bbox.x).toBe(0);
    expect(lastCall[0].baseline).toMatchObject({ x0: 0, x1: 231 });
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
