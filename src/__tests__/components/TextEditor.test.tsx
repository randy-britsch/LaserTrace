/**
 * @jest-environment jsdom
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';
import TextEditor from '@/components/TextEditor';
import type { TextRegion } from '@/lib/text-detection';

// Mock the text-renderer module to avoid opentype.js dependency in tests
jest.mock('@/lib/text-renderer', () => ({
  FONT_OPTIONS: [
    { id: 'dancing-script', label: 'Dancing Script (Cursive)', style: 'cursive', path: '/fonts/DancingScript-Regular.ttf' },
    { id: 'great-vibes', label: 'Great Vibes (Calligraphy)', style: 'script', path: '/fonts/GreatVibes-Regular.ttf' },
    { id: 'parisienne', label: 'Parisienne (Script)', style: 'script', path: '/fonts/Parisienne-Regular.ttf' },
    { id: 'playfair-display', label: 'Playfair Display (Serif)', style: 'serif', path: '/fonts/PlayfairDisplay-Regular.ttf' },
    { id: 'crimson-text', label: 'Crimson Text (Serif)', style: 'serif', path: '/fonts/CrimsonText-Regular.ttf' },
    { id: 'montserrat', label: 'Montserrat (Sans-serif)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf' },
  ],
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

  it('shows a real-font preview for each editable region', () => {
    render(
      <TextEditor
        regions={[{ ...mockRegions[0], fontId: 'dancing-script' }]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(screen.getByTestId('text-editor-font-faces')).toHaveTextContent('/fonts/DancingScript-Regular.ttf');
    const preview = screen.getByTestId('text-preview-text-region-0');
    expect(preview).toHaveTextContent('Laie, Hawaii Temple');
    expect(preview).toHaveStyle({ fontFamily: '"LaserTraceText-dancing-script", cursive' });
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
