'use client';

import { useRef, useState, useEffect } from 'react';
import {
  FONT_OPTIONS,
  getTextSizeOption,
} from '@/lib/text-renderer';
import { getTextOverlayCanvasHeight, getTextRegionEffectiveHeight } from '@/lib/text-overlay-geometry';
import type { EditableTextRegion } from './TextEditor';
import EmbroideryFontPreview from './EmbroideryFontPreview';

interface TextRegionOverlayProps {
  imageData: string;
  regions: EditableTextRegion[];
  onRegionsChange: (regions: EditableTextRegion[]) => void;
  defaultTextColor?: string;
  hoopWidthMm?: number;
}

type DragState = {
  regionId: string;
  startX: number;
  startY: number;
  scale: number;
  imageUnitsPerMm: number;
  origBbox: { x: number; y: number; width: number; height: number };
  captureTarget: HTMLElement;
  latestRegions?: EditableTextRegion[];
};

const MAX_DISPLAY_H = 250;

function fontFamilyForFontId(fontId?: string): string {
  return `"LaserTraceText-${fontId ?? FONT_OPTIONS[0].id}", ${FONT_OPTIONS.find(f => f.id === fontId)?.style ?? 'cursive'}`;
}

function hasEmbroideryFontGeometry(fontId?: string): boolean {
  return Boolean(FONT_OPTIONS.find(font => font.id === fontId)?.embroideryAssetPath);
}

export default function TextRegionOverlay({
  imageData,
  regions,
  onRegionsChange,
  defaultTextColor = '#000000',
  hoopWidthMm,
}: TextRegionOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [containerW, setContainerW] = useState(0);
  const [draftRegions, setDraftRegions] = useState<EditableTextRegion[] | null>(null);
  const dragRef = useRef<DragState | null>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = imageData;
  }, [imageData]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setContainerW(el.clientWidth));
    observer.observe(el);
    setContainerW(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  if (!imgSize || containerW === 0) {
    return <div ref={containerRef} className="w-full h-4" />;
  }

  const imageUnitsPerMm = hoopWidthMm ? imgSize.w / Math.max(1, hoopWidthMm) : 1;
  const visibleRegions = draftRegions ?? regions;
  const canvasH = getTextOverlayCanvasHeight(visibleRegions, imgSize.h, imageUnitsPerMm);
  const canvasW = Math.max(
    imgSize.w,
    ...visibleRegions.map(region => region.bbox.x + region.bbox.width),
  );

  const fitScaleW = containerW / canvasW;
  const fitScaleH = MAX_DISPLAY_H / canvasH;
  const scale = Math.min(fitScaleW, fitScaleH);

  const displayW = canvasW * scale;
  const displayImageW = imgSize.w * scale;
  const displayImgH = imgSize.h * scale;
  const displayCanvasH = canvasH * scale;
  const extensionBelow = canvasH - imgSize.h;
  const extensionRight = canvasW - imgSize.w;

  function toDisplay(region: EditableTextRegion) {
    const bbox = region.bbox;
    return {
      left: bbox.x * scale,
      top: bbox.y * scale,
      width: bbox.width * scale,
      height: getTextRegionEffectiveHeight(region, imageUnitsPerMm) * scale,
    };
  }

  function handlePointerDown(e: React.PointerEvent, regionId: string) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const region = regions.find(r => r.id === regionId);
    if (!region) return;
    dragRef.current = {
      regionId,
      startX: e.clientX,
      startY: e.clientY,
      scale,
      imageUnitsPerMm,
      origBbox: { ...region.bbox },
      captureTarget: e.currentTarget as HTMLElement,
    };
  }

  function handlePointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    e.preventDefault();
    // The overlay canvas can grow while text is dragged. Keep the pointer scale
    // from pointer-down so it stays attached as the layout reflows.
    const dx = (e.clientX - drag.startX) / drag.scale;
    const dy = (e.clientY - drag.startY) / drag.scale;

    const updated = regions.map(r => {
      if (r.id !== drag.regionId) return r;
      const maxX = drag.origBbox.width > imgSize!.w
        ? imgSize!.w
        : imgSize!.w - drag.origBbox.width;
      const newX = Math.max(0, Math.min(maxX, drag.origBbox.x + dx));
      const newY = Math.max(0, drag.origBbox.y + dy);
      const baselineHeight = getTextRegionEffectiveHeight(r, drag.imageUnitsPerMm);
      return {
        ...r,
        bbox: { ...r.bbox, x: Math.round(newX), y: Math.round(newY) },
        baseline: {
          x0: Math.round(newX),
          y0: Math.round(newY + baselineHeight * 0.85),
          x1: Math.round(newX + r.bbox.width),
          y1: Math.round(newY + baselineHeight * 0.85),
        },
      };
    });
    drag.latestRegions = updated;
    setDraftRegions(updated);
  }

  function handlePointerUp(e: React.PointerEvent) {
    const drag = dragRef.current;
    const captureTarget = drag?.captureTarget;
    if (captureTarget?.hasPointerCapture(e.pointerId)) {
      captureTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setDraftRegions(null);
    if (drag?.latestRegions) onRegionsChange(drag.latestRegions);
  }

  return (
    <div ref={containerRef} className="w-full flex justify-center">
      <div
        className="relative select-none mx-auto rounded border border-gray-700/30 overflow-hidden"
        data-testid="text-overlay-canvas"
        style={{ width: displayW, height: displayCanvasH, touchAction: 'none' }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageData}
          alt="Position text regions"
          className="absolute top-0 left-0"
          style={{ width: displayImageW, height: displayImgH }}
          draggable={false}
        />

        {extensionBelow > 0 && (
          <div
            className="absolute left-0 w-full bg-white border-t border-dashed border-gray-300"
            style={{ top: displayImgH, height: extensionBelow * scale }}
          />
        )}

        {extensionRight > 0 && (
          <div
            data-testid="text-overlay-extension-right"
            className="absolute top-0 bg-white border-l border-dashed border-gray-300"
            style={{ left: displayImageW, width: extensionRight * scale, height: displayCanvasH }}
          />
        )}

        {visibleRegions.map((region) => {
          const box = toDisplay(region);
          const textSizeScale = region.sizeMode === 'auto' ? 1 : getTextSizeOption(region.sizeMode).scale;
          const previewFontSize = Math.max(8, Math.min(48, box.height * 0.82 * textSizeScale));
          const embroideryPreviewFontSize = region.fontSizeMm !== undefined
            ? region.fontSizeMm * imageUnitsPerMm * scale
            : box.height * 0.85 * textSizeScale;
          return (
            <div key={region.id}>
              <div
                onPointerDown={e => handlePointerDown(e, region.id)}
                data-testid={`text-region-drag-${region.id}`}
                aria-label={`Drag text ${region.text || region.id}`}
                className="absolute cursor-grab touch-none active:cursor-grabbing"
                style={{
                  left: box.left,
                  top: box.top,
                  width: box.width,
                  height: box.height,
                }}
              >
                {hasEmbroideryFontGeometry(region.fontId) ? (
                  <EmbroideryFontPreview
                    testId={`text-region-preview-${region.id}`}
                    text={region.text}
                    fontId={region.fontId}
                    color={region.textColor ?? defaultTextColor}
                    fontSizeMm={region.fontSizeMm}
                    sizeMode={region.sizeMode}
                    previewBox={{
                      width: box.width,
                      height: box.height,
                      fontSize: embroideryPreviewFontSize,
                    }}
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      width: box.width,
                      height: box.height,
                      overflow: 'visible',
                      color: region.textColor ?? defaultTextColor,
                      filter: 'drop-shadow(0 0 1px #111827) drop-shadow(0 0 2px white)',
                    }}
                    strokeWidth={0.7}
                  />
                ) : (
                  <span
                    className="absolute inset-x-1 top-1/2 -translate-y-1/2 overflow-hidden text-center whitespace-nowrap pointer-events-none"
                    style={{
                      width: 'calc(100% - 0.5rem)',
                      fontFamily: fontFamilyForFontId(region.fontId),
                      fontSize: previewFontSize,
                      lineHeight: 1,
                      color: region.textColor ?? defaultTextColor,
                      textShadow: '0 0 2px #111827, 0 0 4px white',
                    }}
                  >
                    {region.text}
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {visibleRegions.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span className="text-[10px] text-gray-400 bg-black/50 px-2 py-1 rounded">
              Use the buttons above to place text
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
