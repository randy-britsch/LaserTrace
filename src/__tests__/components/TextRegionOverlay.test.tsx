/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TextRegionOverlay from '@/components/TextRegionOverlay';
import type { EditableTextRegion } from '@/components/TextEditor';

jest.mock('@/components/EmbroideryFontPreview', () => ({
  __esModule: true,
  default: ({ text, fontId, fontSizeMm, testId }: { text: string; fontId?: string; fontSizeMm?: number; testId?: string }) => (
    <svg data-testid={testId} data-font-id={fontId} data-font-size-mm={fontSizeMm}>
      <text>{text}</text>
    </svg>
  ),
}));

class ResizeObserverMock {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe() { this.callback([], this as unknown as ResizeObserver); }
  unobserve() {}
  disconnect() {}
}

describe('TextRegionOverlay', () => {
  const originalImage = global.Image;
  const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 200 });
    (global as unknown as { ResizeObserver: typeof ResizeObserverMock }).ResizeObserver = ResizeObserverMock;
    global.Image = class {
      onload: (() => void) | null = null;
      naturalWidth = 200;
      naturalHeight = 100;
      set src(_value: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    } as unknown as typeof Image;
  });

  afterEach(() => {
    global.Image = originalImage;
    if (originalClientWidth) {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
    }
  });

  function renderOverlay(sizeMode: EditableTextRegion['sizeMode']) {
    const regions: EditableTextRegion[] = [{
      id: 'region-1',
      text: 'Lindon, Utah Temple',
      confidence: 100,
      bbox: { x: 20, y: 70, width: 160, height: 20 },
      baseline: { x0: 20, y0: 87, x1: 180, y1: 87 },
      fontSize: 17,
      fontId: 'unknown-browser-font',
      sizeMode,
      textColor: '#111827',
    }];

    return render(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={regions}
        onRegionsChange={() => {}}
      />,
    );
  }

  it('scales the on-image preview text with the selected size mode', async () => {
    const { rerender } = renderOverlay('small');

    await screen.findAllByText('Lindon, Utah Temple');
    const smallPreview = document.querySelector('.pointer-events-none') as HTMLElement;
    expect(parseFloat(smallPreview.style.fontSize)).toBeCloseTo(11.48);

    const jumboRegion: EditableTextRegion = {
      id: 'region-1',
      text: 'Lindon, Utah Temple',
      confidence: 100,
      bbox: { x: 20, y: 70, width: 160, height: 20 },
      baseline: { x0: 20, y0: 87, x1: 180, y1: 87 },
      fontSize: 17,
      fontId: 'dancing-script',
      sizeMode: 'xxlarge',
      textColor: '#111827',
    };

    rerender(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={[jumboRegion]}
        onRegionsChange={() => {}}
      />,
    );

    await waitFor(() => {
      const jumboPreview = document.querySelector('.pointer-events-none') as HTMLElement;
      expect(parseFloat(jumboPreview.style.fontSize)).toBeCloseTo(34.44);
    });
  });

  it('uses authored embroidery geometry for the on-image preview when available', async () => {
    const regions: EditableTextRegion[] = [{
      id: 'region-1',
      text: 'Your text',
      confidence: 100,
      bbox: { x: 20, y: 20, width: 160, height: 20 },
      baseline: { x0: 20, y0: 37, x1: 180, y1: 37 },
      fontSize: 17,
      fontId: 'amitaclo-satin',
      sizeMode: 'large',
      textColor: '#111827',
      fontSizeMm: 26,
    }];

    render(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={regions}
        onRegionsChange={() => {}}
        hoopWidthMm={100}
      />,
    );

    const preview = await screen.findByTestId('text-region-preview-region-1');
    expect(preview).toHaveAttribute('data-font-id', 'amitaclo-satin');
    expect(preview).toHaveAttribute('data-font-size-mm', '26');
    expect(preview).toHaveTextContent('Your text');
  });

  it('draws the region box from physical embroidery height when present', async () => {
    const regions: EditableTextRegion[] = [{
      id: 'region-1',
      text: 'Lindon Temple',
      confidence: 100,
      bbox: { x: 20, y: 20, width: 160, height: 20 },
      baseline: { x0: 20, y0: 37, x1: 180, y1: 37 },
      fontSize: 17,
      fontId: 'amitaclo-satin',
      sizeMode: 'large',
      textColor: '#111827',
      fontSizeMm: 26,
    }];

    render(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={regions}
        onRegionsChange={() => {}}
        hoopWidthMm={100}
      />,
    );

    const box = await screen.findByTestId('text-region-box-region-1');
    expect(parseFloat(box.style.height)).toBeCloseTo(61.18);
  });
});
