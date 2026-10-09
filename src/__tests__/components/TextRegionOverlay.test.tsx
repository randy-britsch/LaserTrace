/**
 * @jest-environment jsdom
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TextRegionOverlay from '@/components/TextRegionOverlay';
import type { EditableTextRegion } from '@/components/TextEditor';

jest.mock('@/components/EmbroideryFontPreview', () => ({
  __esModule: true,
  default: ({ text, fontId, fontSizeMm, previewBox, style, testId }: {
    text: string;
    fontId?: string;
    fontSizeMm?: number;
    previewBox?: { width: number; height: number; fontSize: number };
    style?: React.CSSProperties;
    testId?: string;
  }) => (
    <svg
      data-testid={testId}
      data-font-id={fontId}
      data-font-size-mm={fontSizeMm}
      data-preview-width={previewBox?.width}
      data-preview-height={previewBox?.height}
      data-preview-font-size={previewBox?.fontSize}
      style={style}
    >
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
  let mockImageSize = { w: 200, h: 100 };

  beforeEach(() => {
    mockImageSize = { w: 200, h: 100 };
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 200 });
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: jest.fn() });
    Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', { configurable: true, value: jest.fn() });
    Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', { configurable: true, value: jest.fn(() => false) });
    (global as unknown as { ResizeObserver: typeof ResizeObserverMock }).ResizeObserver = ResizeObserverMock;
    global.Image = class {
      onload: (() => void) | null = null;
      get naturalWidth() { return mockImageSize.w; }
      get naturalHeight() { return mockImageSize.h; }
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

  function dispatchPointer(
    element: Element,
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    values: { pointerId: number; clientX: number; clientY: number },
  ) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, {
      pointerId: { value: values.pointerId },
      clientX: { value: values.clientX },
      clientY: { value: values.clientY },
    });
    fireEvent(element, event);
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
    expect(preview).toHaveAttribute('data-preview-width', '160');
    expect(preview).toHaveAttribute('data-preview-font-size', '52');
    expect(preview).toHaveTextContent('Your text');
  });

  it('sizes the text drag target from physical embroidery height when present', async () => {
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

    const dragTarget = await screen.findByTestId('text-region-drag-region-1');
    expect(parseFloat(dragTarget.style.height)).toBeCloseTo(61.18);
    expect(dragTarget).not.toHaveClass('border-2');
    expect(dragTarget).not.toHaveClass('bg-purple-500/20');
  });

  it('drags the visible text in image coordinates and expands the canvas below the image', async () => {
    const initialRegion: EditableTextRegion = {
      id: 'region-1',
      text: 'Move me',
      confidence: 100,
      bbox: { x: 20, y: 70, width: 80, height: 20 },
      baseline: { x0: 20, y0: 87, x1: 100, y1: 87 },
      fontSize: 17,
      textColor: '#111827',
    };
    let currentRegions = [initialRegion];
    const onRegionsChange = jest.fn((next: EditableTextRegion[]) => {
      currentRegions = next;
      rerenderOverlay(next);
    });
    let rerenderOverlay: (next: EditableTextRegion[]) => void = () => {};
    const view = render(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={currentRegions}
        onRegionsChange={onRegionsChange}
      />,
    );
    rerenderOverlay = (next) => view.rerender(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={next}
        onRegionsChange={onRegionsChange}
      />,
    );

    const dragTarget = await screen.findByTestId('text-region-drag-region-1');
    dispatchPointer(dragTarget, 'pointerdown', { pointerId: 1, clientX: 20, clientY: 70 });
    dispatchPointer(dragTarget, 'pointermove', { pointerId: 1, clientX: 55, clientY: 105 });
    expect(onRegionsChange).not.toHaveBeenCalled();
    expect((await screen.findByTestId('text-region-drag-region-1')).style.left).toBe('55px');
    dispatchPointer(dragTarget, 'pointerup', { pointerId: 1, clientX: 55, clientY: 105 });

    expect(currentRegions[0]).toMatchObject({ bbox: { x: 55, y: 105 } });
    expect((await screen.findByTestId('text-region-drag-region-1')).style.left).toBe('55px');
    expect(screen.getByTestId('text-overlay-canvas')).toHaveStyle({ height: '128px' });
  });

  it('keeps light-colored text visible when moved from below the image onto it', async () => {
    const region: EditableTextRegion = {
      id: 'region-1',
      text: 'Lindon Temple',
      confidence: 100,
      bbox: { x: 20, y: 105, width: 160, height: 30 },
      baseline: { x0: 20, y0: 131, x1: 180, y1: 131 },
      fontSize: 26,
      fontId: 'inkstitch-medium-satin',
      textColor: '#ffffff',
      placement: 'below',
    };

    const view = render(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={[region]}
        onRegionsChange={() => {}}
      />,
    );

    const preview = await screen.findByTestId('text-region-preview-region-1');
    expect(preview).toHaveStyle({
      filter: 'drop-shadow(0 0 1px #111827) drop-shadow(0 0 2px white)',
    });

    view.rerender(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={[{ ...region, bbox: { ...region.bbox, y: 70 } }]}
        onRegionsChange={() => {}}
      />,
    );

    expect(screen.getByTestId('text-region-preview-region-1')).toHaveStyle({
      filter: 'drop-shadow(0 0 1px #111827) drop-shadow(0 0 2px white)',
    });
  });

  it('keeps pointer-to-image movement stable while a below-image canvas grows', async () => {
    mockImageSize = { w: 800, h: 400 };
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 400 });
    const initialRegion: EditableTextRegion = {
      id: 'region-1',
      text: 'Below',
      confidence: 100,
      bbox: { x: 200, y: 380, width: 200, height: 30 },
      baseline: { x0: 200, y0: 406, x1: 400, y1: 406 },
      fontSize: 26,
      textColor: '#111827',
    };
    let currentRegions = [initialRegion];
    let rerenderOverlay: (next: EditableTextRegion[]) => void = () => {};
    const onRegionsChange = jest.fn((next: EditableTextRegion[]) => {
      currentRegions = next;
      rerenderOverlay(next);
    });
    const view = render(
      <TextRegionOverlay imageData="data:image/png;base64,test" regions={currentRegions} onRegionsChange={onRegionsChange} />,
    );
    rerenderOverlay = (next) => view.rerender(
      <TextRegionOverlay imageData="data:image/png;base64,test" regions={next} onRegionsChange={onRegionsChange} />,
    );

    const dragTarget = await screen.findByTestId('text-region-drag-region-1');
    dispatchPointer(dragTarget, 'pointerdown', { pointerId: 2, clientX: 100, clientY: 190 });
    dispatchPointer(dragTarget, 'pointermove', { pointerId: 2, clientX: 150, clientY: 240 });
    dispatchPointer(dragTarget, 'pointermove', { pointerId: 2, clientX: 200, clientY: 290 });

    expect(currentRegions[0].bbox.y).toBe(380);
    dispatchPointer(dragTarget, 'pointerup', { pointerId: 2, clientX: 200, clientY: 290 });
    expect(currentRegions[0].bbox.y).toBe(580);
  });

  it('drags the visible embroidery text without changing its font size', async () => {
    const onRegionsChange = jest.fn();
    const regions: EditableTextRegion[] = [{
      id: 'region-1',
      text: 'Resize me',
      confidence: 100,
      bbox: { x: 20, y: 20, width: 160, height: 20 },
      baseline: { x0: 20, y0: 37, x1: 180, y1: 37 },
      fontSize: 26,
      fontId: 'amitaclo-satin',
      sizeMode: 'large',
      fontSizeMm: 26,
      textColor: '#111827',
    }];

    render(
      <TextRegionOverlay
        imageData="data:image/png;base64,test"
        regions={regions}
        onRegionsChange={onRegionsChange}
        hoopWidthMm={100}
      />,
    );

    const preview = await screen.findByTestId('text-region-preview-region-1');
    const dragTarget = await screen.findByLabelText('Drag text Resize me');
    expect(dragTarget).toHaveClass('cursor-grab');
    dispatchPointer(preview, 'pointerdown', { pointerId: 3, clientX: 80, clientY: 80 });
    dispatchPointer(preview, 'pointermove', { pointerId: 3, clientX: 90, clientY: 90 });
    expect(onRegionsChange).not.toHaveBeenCalled();
    dispatchPointer(preview, 'pointerup', { pointerId: 3, clientX: 90, clientY: 90 });

    const next = onRegionsChange.mock.calls.at(-1)?.[0] as EditableTextRegion[];
    expect(next[0]).toMatchObject({
      fontSizeMm: 26,
      bbox: { x: 30, y: 30, width: 160, height: 20 },
    });
  });
});
