'use client';

import { useEffect, useState } from 'react';
import { FONT_OPTIONS, renderTextToSvgPaths, type TextSizeMode } from '@/lib/text-renderer';

interface EmbroideryFontPreviewProps {
  text: string;
  fontId?: string;
  color: string;
  sizeMode?: TextSizeMode;
  fontSizeMm?: number;
  previewBox?: { width: number; height: number; fontSize: number };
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
  previewBox,
  className,
  style,
  testId,
  strokeWidth = 2.2,
}: EmbroideryFontPreviewProps) {
  const option = FONT_OPTIONS.find(font => font.id === fontId);
  const previewWidth = previewBox?.width ?? PREVIEW_WIDTH;
  const previewHeight = previewBox?.height ?? PREVIEW_HEIGHT;
  const previewFontSize = previewBox?.fontSize
    ?? (typeof fontSizeMm === 'number' ? 85 : sizeMode === 'auto' ? 85 : undefined);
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
      bbox: { x: 0, y: 0, width: previewWidth, height: previewHeight },
      baseline: { x0: 0, y0: previewHeight * 0.85, x1: previewWidth, y1: previewHeight * 0.85 },
      sizeMode,
      fontSize: previewFontSize,
      imageWidth: previewWidth,
      imageHeight: previewHeight,
    }).then(markup => {
      if (!cancelled) setPaths(markup);
    });

    return () => {
      cancelled = true;
    };
  }, [color, fontId, fontSizeMm, option?.embroideryAssetPath, previewFontSize, previewHeight, previewWidth, sizeMode, text]);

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
      viewBox={`0 0 ${previewWidth} ${previewHeight}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <g strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: renderedPaths }} />
    </svg>
  );
}
