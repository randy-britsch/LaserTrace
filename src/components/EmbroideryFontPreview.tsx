'use client';

import { useEffect, useState } from 'react';
import { FONT_OPTIONS, renderTextToSvgPaths, type TextSizeMode } from '@/lib/text-renderer';

interface EmbroideryFontPreviewProps {
  text: string;
  fontId?: string;
  color: string;
  sizeMode?: TextSizeMode;
  fontSizeMm?: number;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
  strokeWidth?: number;
}

const PREVIEW_WIDTH = 700;
const PREVIEW_HEIGHT = 100;

export default function EmbroideryFontPreview({
  text,
  fontId = FONT_OPTIONS[0].id,
  color,
  sizeMode = 'auto',
  fontSizeMm,
  className,
  style,
  testId,
  strokeWidth = 2.2,
}: EmbroideryFontPreviewProps) {
  const option = FONT_OPTIONS.find(font => font.id === fontId);
  const [paths, setPaths] = useState('');
  const renderedPaths = option?.embroideryAssetPath && text ? paths : '';

  useEffect(() => {
    if (!option?.embroideryAssetPath || !text) {
      return;
    }

    let cancelled = false;
    void renderTextToSvgPaths({
      text,
      fontId,
      color,
      bbox: { x: 0, y: 0, width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT },
      baseline: { x0: 0, y0: 85, x1: PREVIEW_WIDTH, y1: 85 },
      sizeMode,
      // The surrounding element carries the physical-size scaling. Keep the
      // geometry normalized inside this preview viewport so large sizes do not
      // overflow the fixed viewBox while using the same renderer as export.
      fontSize: typeof fontSizeMm === 'number'
        ? 85
        : sizeMode === 'auto' ? 85 : undefined,
      imageWidth: PREVIEW_WIDTH,
      imageHeight: PREVIEW_HEIGHT,
    }).then(markup => {
      if (!cancelled) setPaths(markup);
    });

    return () => {
      cancelled = true;
    };
  }, [color, fontId, fontSizeMm, option?.embroideryAssetPath, sizeMode, text]);

  if (!option?.embroideryAssetPath) {
    return (
      <span data-testid={testId} className={className} style={style}>
        {text}
      </span>
    );
  }

  return (
    <svg
      data-testid={testId}
      aria-label={`${option.label} preview: ${text}`}
      className={className}
      style={style}
      viewBox={`0 0 ${PREVIEW_WIDTH} ${PREVIEW_HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <g strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: renderedPaths }} />
    </svg>
  );
}
