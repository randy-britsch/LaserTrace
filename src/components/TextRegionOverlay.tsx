'use client';

import { useRef, useState, useEffect } from 'react';
import {
  FONT_OPTIONS,
  clampFontSizeMm,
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
  mode: 'move' | 'resize-br';
  startX: number;
  startY: number;
  scale: number;
  imageUnitsPerMm: number;
  origBbox: { x: number; y: number; width: number; height: number };
  origDisplayHeight: number;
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

  const fitScaleW = containerW / imgSize.w;
  const fitScaleH = MAX_DISPLAY_H / canvasH;
  const scale = Math.min(fitScaleW, fitScaleH);

  const displayW = imgSize.w * scale;
  const displayImgH = imgSize.h * scale;
  const displayCanvasH = canvasH * scale;
  const extensionBelow = canvasH - imgSize.h;

  function toDisplay(region: EditableTextRegion) {
    const bbox = region.bbox;
    return {
      left: bbox.x * scale,
      top: bbox.y * scale,
      width: bbox.width * scale,
      height: getTextRegionEffectiveHeight(region, imageUnitsPerMm) * scale,
    };
  }

  function handlePointerDown(e: React.PointerEvent, regionId: string, mode: DragState['mode']) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const region = regions.find(r => r.id === regionId);
    if (!region) return;
    dragRef.current = {
      regionId,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      scale,
      imageUnitsPerMm,
      origBbox: { ...region.bbox },
      origDisplayHeight: getTextRegionEffectiveHeight(region, imageUnitsPerMm),
      captureTarget: e.currentTarget as HTMLElement,
    };
  }

  function handlePointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    e.preventDefault();
    // The overlay canvas can grow while a below-image region is dragged. Use
    // the scale from pointer-down so the pointer remains attached to the box
    // instead of changing speed as the layout reflows.
    const dx = (e.clientX - drag.startX) / drag.scale;
    const dy = (e.clientY - drag.startY) / drag.scale;

    const updated = regions.map(r => {
      if (r.id !== drag.regionId) return r;
      if (drag.mode === 'move') {
        const newX = Math.max(0, Math.min(imgSize!.w - drag.origBbox.width, drag.origBbox.x + dx));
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
      }
      if (drag.mode === 'resize-br') {
        const newW = Math.max(30, drag.origBbox.width + dx);
        const requestedH = Math.max(10, drag.origDisplayHeight + dy);
        const fontSizeMm = typeof r.fontSizeMm === 'number' && Number.isFinite(r.fontSizeMm)
          ? clampFontSizeMm(
            r.fontId,
            (requestedH * 0.85) / Math.max(0.001, drag.imageUnitsPerMm),
          )
          : undefined;
        const newH = fontSizeMm === undefined
          ? requestedH
          : Math.max(6, Math.round((fontSizeMm * drag.imageUnitsPerMm) / 0.85));
        const nextFontSize = fontSizeMm === undefined ? r.fontSize : Math.round(fontSizeMm);
        return {
          ...r,
          bbox: { ...r.bbox, width: Math.round(newW), height: Math.round(newH) },
          baseline: {
            x0: r.bbox.x,
            y0: Math.round(r.bbox.y + newH * 0.85),
            x1: Math.round(r.bbox.x + newW),
            y1: Math.round(r.bbox.y + newH * 0.85),
          },
          fontSize: nextFontSize,
          ...(fontSizeMm === undefined ? {} : { fontSizeMm }),
        };
      }
      return r;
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
          style={{ width: displayW, height: displayImgH }}
          draggable={false}
        />

        {extensionBelow > 0 && (
          <div
            className="absolute left-0 w-full bg-white border-t border-dashed border-gray-300"
            style={{ top: displayImgH, height: extensionBelow * scale }}
          />
        )}

        {visibleRegions.map((region) => {
          const box = toDisplay(region);
          const isBelow = region.bbox.y >= imgSize.h;
          const textSizeScale = region.sizeMode === 'auto' ? 1 : getTextSizeOption(region.sizeMode).scale;
          const previewFontSize = Math.max(8, Math.min(48, box.height * 0.82 * textSizeScale));
          return (
            <div key={region.id}>
              <div
                onPointerDown={e => handlePointerDown(e, region.id, 'move')}
                data-testid={`text-region-box-${region.id}`}
                aria-label={`Move text region ${region.text || region.id}`}
                className={`absolute border-2 cursor-move ${isBelow ? 'border-emerald-400 bg-emerald-500/20' : 'border-purple-400 bg-purple-500/20'}`}
                style={{
                  left: box.left,
                  top: box.top,
                  width: box.width,
                  height: box.height,
                }}
              >
                <span className={`absolute -top-4 left-0 text-[9px] text-white px-1 rounded-t whitespace-nowrap ${isBelow ? 'bg-emerald-600' : 'bg-purple-600'}`}>
                  {region.text.length > 20 ? region.text.slice(0, 20) + '…' : region.text}
                </span>
                {hasEmbroideryFontGeometry(region.fontId) ? (
                  <EmbroideryFontPreview
                    testId={`text-region-preview-${region.id}`}
                    text={region.text}
                    fontId={region.fontId}
                    color={region.textColor ?? defaultTextColor}
                    fontSizeMm={region.fontSizeMm}
                    sizeMode={region.sizeMode}
                    className="absolute inset-x-1 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{
                      width: 'calc(100% - 0.5rem)',
                      height: Math.max(12, box.height * 0.88),
                      overflow: 'visible',
                      color: region.textColor ?? defaultTextColor,
                      filter: isBelow ? undefined : 'drop-shadow(0 0 1px white) drop-shadow(0 0 2px white)',
                    }}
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
                      textShadow: isBelow ? 'none' : '0 0 2px white, 0 0 4px white',
                    }}
                  >
                    {region.text}
                  </span>
                )}
                <div
                  onPointerDown={e => handlePointerDown(e, region.id, 'resize-br')}
                  aria-label={`Resize text region ${region.text || region.id}`}
                  className={`absolute -bottom-1 -right-1 w-3 h-3 border border-white rounded-sm cursor-se-resize ${isBelow ? 'bg-emerald-500' : 'bg-purple-500'}`}
                />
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
