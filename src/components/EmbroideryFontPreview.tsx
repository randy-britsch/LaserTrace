'use client';

import { useEffect, useState } from 'react';
import { FONT_OPTIONS, renderTextToSvgPaths, type TextSizeMode } from '@/lib/text-renderer';

interface EmbroideryFontPreviewProps {
  text: string;
  fontId?: string;
  color: string;
  sizeMode?: TextSizeMode;
  fontSizeMm?: number;
  physicalPreview?: { widthMm: number; heightMm: number };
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
  physicalPreview,
  previewBox,
  className,
  style,
  testId,
  strokeWidth = 2.2,
}: EmbroideryFontPreviewProps) {
  const option = FONT_OPTIONS.find(font => font.id === fontId);
  const referenceWidthMm = 10;
  const previewWidth = physicalPreview
    ? Math.max(physicalPreview.widthMm, referenceWidthMm)
    : previewBox?.width ?? PREVIEW_WIDTH;
  const previewHeight = physicalPreview
    ? physicalPreview.heightMm + 4
    : previewBox?.height ?? PREVIEW_HEIGHT;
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
      bbox: {
        x: 0,
        y: 0,
        width: physicalPreview?.widthMm ?? previewWidth,
        height: physicalPreview?.heightMm ?? previewHeight,
      },
      baseline: {
        x0: 0,
        y0: (physicalPreview?.heightMm ?? previewHeight) * 0.85,
        x1: physicalPreview?.widthMm ?? previewWidth,
        y1: (physicalPreview?.heightMm ?? previewHeight) * 0.85,
      },
      sizeMode,
      fontSize: physicalPreview?.heightMm ?? previewFontSize,
      imageWidth: previewWidth,
      imageHeight: previewHeight,
    }).then(markup => {
      if (!cancelled) setPaths(markup);
    });

    return () => {
      cancelled = true;
    };
  }, [color, fontId, fontSizeMm, option?.embroideryAssetPath, physicalPreview?.heightMm, physicalPreview?.widthMm, previewFontSize, previewHeight, previewWidth, sizeMode, text]);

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
      preserveAspectRatio="xMinYMin meet"
    >
      <g
        strokeWidth={physicalPreview ? physicalPreview.heightMm * 0.026 : strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        dangerouslySetInnerHTML={{ __html: renderedPaths }}
      />
      {physicalPreview && (
        <g aria-hidden="true" stroke="#374151" strokeWidth={0.22}>
          <line x1={0} y1={physicalPreview.heightMm + 1.5} x2={referenceWidthMm} y2={physicalPreview.heightMm + 1.5} />
          <line x1={0} y1={physicalPreview.heightMm + 0.8} x2={0} y2={physicalPreview.heightMm + 2.2} />
          <line x1={referenceWidthMm} y1={physicalPreview.heightMm + 0.8} x2={referenceWidthMm} y2={physicalPreview.heightMm + 2.2} />
        </g>
      )}
      {physicalPreview && (
        <text
          x={0}
          y={physicalPreview.heightMm + 3.8}
          fill="#374151"
          fontSize={1.7}
          fontFamily="sans-serif"
          aria-hidden="true"
        >
          10 mm
        </text>
      )}
    </svg>
  );
}
