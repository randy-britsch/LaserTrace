/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TextRegionOverlay from '@/components/TextRegionOverlay';
import type { EditableTextRegion } from '@/components/TextEditor';

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ alt, src, unoptimized: _unoptimized, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { unoptimized?: boolean }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} {...props} />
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
      fontId: 'dancing-script',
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
});