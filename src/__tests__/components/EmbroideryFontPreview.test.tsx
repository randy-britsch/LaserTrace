/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import EmbroideryFontPreview from '@/components/EmbroideryFontPreview';
import {
  FONT_OPTIONS,
  TEXT_SIZE_OPTIONS,
  renderTextToSvgPaths,
} from '@/lib/text-renderer';

jest.mock('@/lib/text-renderer', () => ({
  ...jest.requireActual('@/lib/text-renderer'),
  renderTextToSvgPaths: jest.fn().mockResolvedValue('<path d="M0 0 L10 10"/>'),
}));

const renderTextToSvgPathsMock = renderTextToSvgPaths as jest.MockedFunction<typeof renderTextToSvgPaths>;

describe('EmbroideryFontPreview', () => {
  beforeEach(() => {
    renderTextToSvgPathsMock.mockClear();
  });

  it.each(FONT_OPTIONS)('uses the exported geometry for %s at a physical size', async (font) => {
    render(
      <EmbroideryFontPreview
        text="Laie Temple"
        fontId={font.id}
        color="#ffffff"
        sizeMode="showcase"
        fontSizeMm={42}
      />,
    );

    await waitFor(() => expect(renderTextToSvgPathsMock).toHaveBeenCalledWith(expect.objectContaining({
      fontId: font.id,
      fontSize: 85,
      sizeMode: 'showcase',
    })));
  });

  it.each(TEXT_SIZE_OPTIONS)('passes the %s size mode to the shared renderer', async (size) => {
    render(
      <EmbroideryFontPreview
        text="Text"
        fontId="auberge-small-satin"
        color="#ffffff"
        sizeMode={size.value}
      />,
    );

    await waitFor(() => expect(renderTextToSvgPathsMock).toHaveBeenCalledWith(expect.objectContaining({
      fontId: 'auberge-small-satin',
      sizeMode: size.value,
    })));
  });

  it('uses a high-contrast stroke for readable picker samples', async () => {
    render(
      <EmbroideryFontPreview
        text="Aa Bb"
        fontId="magnolia-kor-satin"
        color="#ffffff"
        testId="font-preview"
      />,
    );

    await waitFor(() => expect(screen.getByTestId('font-preview').querySelector('g'))
      .toHaveAttribute('stroke-width', '2.2'));
  });
});
