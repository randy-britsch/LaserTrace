'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  FONT_OPTIONS,
  DEFAULT_TEXT_ONLY_FONT_ID,
  TEXT_SIZE_OPTIONS,
  clampFontSizeMm,
  getFontOption,
  getSupportedTextSizeOptions,
  getTextSizeOption,
  type TextSizeOption,
  type TextSizeMode,
} from '@/lib/text-renderer';
import { measureEmbroideryText, type EmbroideryTextBounds } from '@/lib/embroidery-font-renderer';
import type { TextRegion } from '@/lib/text-detection';
import TextRegionOverlay from './TextRegionOverlay';
import EmbroideryFontPreview from './EmbroideryFontPreview';

export interface EditableTextRegion extends TextRegion {
  origin?: 'manual' | 'detected';
  fontId?: string;
  sizeMode?: TextSizeMode;
  textColor?: string;
  fontSizeMm?: number;
  placement?: 'image' | 'below';
}

interface TextEditorProps {
  regions: EditableTextRegion[];
  enabled: boolean;
  onRegionsChange: (regions: EditableTextRegion[]) => void;
  onEnabledChange: (enabled: boolean) => void;
  onTextEdited?: () => void;
  onDetectText?: () => void;
  textDetectionStatus?: 'idle' | 'detecting' | 'no-text' | 'error';
  imageDims?: { w: number; h: number } | null;
  imageData?: string | null;
  defaultTextColor?: string;
  hoopWidthMm?: number;
  hoopHeightMm?: number;
  textOnlyMode?: boolean;
  pesStitchBoundsMm?: { widthMm: number; heightMm: number } | null;
  panelId?: string;
  autoAdd?: boolean;
}

let manualIdCounter = 0;
const TEXT_HOOP_MARGIN_MM = 3;

function textMeasurementKey(region: Pick<EditableTextRegion, 'fontId' | 'text'>): string {
  return JSON.stringify([region.fontId ?? FONT_OPTIONS[0].id, region.text.normalize('NFC')]);
}

function maxTextHeightForHoop(
  bounds: EmbroideryTextBounds,
  hoop: { w: number; h: number },
): number {
  const availableWidth = Math.max(0, hoop.w - TEXT_HOOP_MARGIN_MM * 2);
  const availableHeight = Math.max(0, hoop.h - TEXT_HOOP_MARGIN_MM * 2);
  return Math.min(availableHeight, availableWidth * bounds.height / bounds.width);
}

function formatHoopSize(hoop: { w: number; h: number }): string {
  const widthInches = hoop.w / 25.4;
  const heightInches = hoop.h / 25.4;
  const roundedWidthInches = Math.round(widthInches);
  const roundedHeightInches = Math.round(heightInches);
  if (Math.abs(widthInches - roundedWidthInches) < 0.01
    && Math.abs(heightInches - roundedHeightInches) < 0.01) {
    return `${roundedWidthInches} x ${roundedHeightInches} in`;
  }
  return `${Math.round(hoop.w * 10) / 10} x ${Math.round(hoop.h * 10) / 10} mm`;
}

function fontFamilyForFontId(fontId?: string): string {
  return `LaserTraceText-${fontId ?? FONT_OPTIONS[0].id}`;
}

function isEmbroideryFont(fontId?: string): boolean {
  return Boolean(FONT_OPTIONS.find(font => font.id === fontId)?.embroideryAssetPath);
}

function usesMillimeterSizeOptions(textOnlyMode: boolean, fontId?: string): boolean {
  return textOnlyMode || isEmbroideryFont(fontId);
}

function getRegionSizeOptions(textOnlyMode: boolean, fontId?: string): TextSizeOption[] {
  return usesMillimeterSizeOptions(textOnlyMode, fontId)
    ? getSupportedTextSizeOptions(fontId)
    : TEXT_SIZE_OPTIONS;
}

function selectedTextSizeMode(
  region: EditableTextRegion,
  textOnlyMode: boolean,
  options = getRegionSizeOptions(textOnlyMode, region.fontId),
  measuredHeightMm?: number,
): TextSizeMode | '' {
  if (options.length === 0) return '';
  if (options.some(option => option.value === region.sizeMode)) return region.sizeMode as TextSizeMode;
  const currentSize = measuredHeightMm ?? region.fontSizeMm ?? region.fontSize ?? region.bbox.height * 0.85;
  const nearest = options.reduce((best, option) => (
    Math.abs((option.textOnlyFontSizeMm ?? currentSize) - currentSize)
      < Math.abs((best.textOnlyFontSizeMm ?? currentSize) - currentSize)
      ? option
      : best
  ), options[0]);
  return nearest?.value ?? 'auto';
}

function textSizeLabel(option: TextSizeOption, textOnlyMode: boolean, fontId?: string): string {
  if (usesMillimeterSizeOptions(textOnlyMode, fontId) && option.textOnlyFontSizeMm) {
    return `${option.textOnlyFontSizeMm} mm`;
  }
  return option.label.replace(/ - \d+ mm$/, '');
}

interface RegionTextInputProps {
  value: string;
  label: string;
  onCommit: (text: string) => void;
  className: string;
  inputRef?: React.Ref<HTMLInputElement>;
}

const TEXT_INPUT_DEBOUNCE_MS = 600;

function RegionTextInput({ value, label, onCommit, className, inputRef }: RegionTextInputProps) {
  const [draft, setDraft] = useState(value);
  const observedValue = useRef(value);
  const committedValue = useRef(value);

  useEffect(() => {
    if (value === observedValue.current) return;
    observedValue.current = value;
    if (value === committedValue.current) return;
    committedValue.current = value;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (draft === committedValue.current) return;
    const timer = window.setTimeout(() => {
      if (draft === committedValue.current) return;
      committedValue.current = draft;
      onCommit(draft);
    }, TEXT_INPUT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, onCommit]);

  function commitDraft() {
    if (draft === committedValue.current) return;
    committedValue.current = draft;
    onCommit(draft);
  }

  return (
    <input
      ref={inputRef}
      type="text"
      aria-label={label}
      value={draft}
      onChange={event => setDraft(event.target.value)}
      onBlur={commitDraft}
      className={className}
    />
  );
}

const fontFaceCss = FONT_OPTIONS.map(font => `
@font-face {
  font-family: "${fontFamilyForFontId(font.id)}";
  src: url("${font.path}") format("truetype");
  font-display: swap;
}`).join('\n');

interface FontPickerProps {
  regionNumber: number;
  value: string;
  onChange: (fontId: string) => void;
}

function FontPicker({ regionNumber, value, onChange }: FontPickerProps) {
  const [open, setOpen] = useState(false);
  const selectedFont = getFontOption(value);

  return (
    <div className="relative">
      <select
        aria-label={`Font for region ${regionNumber}`}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="sr-only"
      >
        {FONT_OPTIONS.map(font => (
          <option
            key={font.id}
            value={font.id}
            style={{ fontFamily: `"LaserTraceText-${font.id}", ${font.style}` }}
          >
            {font.label}
          </option>
        ))}
      </select>

      <button
        type="button"
        aria-label={`Choose font for region ${regionNumber}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen(current => !current)}
        onKeyDown={event => {
          if (event.key === 'Escape') setOpen(false);
        }}
        className="w-full flex items-center gap-2 bg-gray-900 border border-gray-600 text-gray-200 px-2 py-1 rounded text-xs text-left"
      >
        <span className="min-w-0 flex-1 truncate">{selectedFont.label}</span>
        <EmbroideryFontPreview
          text="Aa Bb"
          fontId={selectedFont.id}
          color="#e5e7eb"
          sizeMode="auto"
          testId={`selected-font-sample-${regionNumber}`}
          strokeWidth={2.2}
          className="w-20 h-6 shrink-0"
        />
        <span aria-hidden="true" className="text-gray-500">▾</span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={`Font samples for region ${regionNumber}`}
          className="absolute z-30 mt-1 w-full max-h-80 overflow-auto rounded border border-gray-600 bg-gray-900 p-1 shadow-xl"
        >
          {FONT_OPTIONS.map(font => (
            <button
              key={font.id}
              type="button"
              role="option"
              aria-selected={font.id === selectedFont.id}
              data-testid={`font-picker-option-${font.id}`}
              onClick={() => {
                onChange(font.id);
                setOpen(false);
              }}
              className="w-full flex items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-gray-200 hover:bg-gray-800"
            >
              <EmbroideryFontPreview
                text="Aa Bb"
                fontId={font.id}
                color="#ffffff"
                sizeMode="auto"
                testId={`font-sample-${regionNumber}-${font.id}`}
                strokeWidth={2.5}
                className="w-24 h-7 shrink-0"
              />
              <span className="min-w-0 truncate font-medium">{font.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TextEditor({
  regions,
  enabled,
  onRegionsChange,
  onEnabledChange,
  onTextEdited,
  onDetectText,
  textDetectionStatus = 'idle',
  imageDims,
  imageData,
  defaultTextColor = '#000000',
  hoopWidthMm,
  hoopHeightMm,
  textOnlyMode = false,
  pesStitchBoundsMm,
  panelId,
  autoAdd = false,
}: TextEditorProps) {
  const hasAutoAdded = useRef(false);
  const hasMigratedUnavailableFont = useRef(false);
  const pendingInitialSelection = useRef(false);
  const firstTextInput = useRef<HTMLInputElement>(null);
  const [measuredTextBounds, setMeasuredTextBounds] = useState<Map<string, EmbroideryTextBounds | null>>(() => new Map());
  const hoopWidthForFit = hoopWidthMm ?? (textOnlyMode ? imageDims?.w : undefined);
  const hoopHeightForFit = hoopHeightMm ?? (textOnlyMode ? imageDims?.h : undefined);
  const hoopDimensionsForFit = hoopWidthForFit && hoopHeightForFit
    ? { w: hoopWidthForFit, h: hoopHeightForFit }
    : null;

  function currentRegionHeightMm(region: EditableTextRegion): number {
    if (typeof region.fontSizeMm === 'number' && Number.isFinite(region.fontSizeMm)) return region.fontSizeMm;
    const selectedSize = getTextSizeOption(region.sizeMode).textOnlyFontSizeMm;
    if (selectedSize !== undefined && region.sizeMode !== 'auto') return selectedSize;
    if (!textOnlyMode && imageDims?.w && hoopWidthMm) {
      return Math.max(0.1, region.bbox.height * 0.85 * hoopWidthMm / imageDims.w);
    }
    return Math.max(0.1, region.fontSize || region.bbox.height * 0.85);
  }

  useEffect(() => {
    if (regions.length === 0) return;

    let cancelled = false;
    const requests = new Map<string, { text: string; assetPath: string }>();
    for (const region of regions) {
      if (!region.text.trim()) continue;
      const key = textMeasurementKey(region);
      const assetPath = getFontOption(region.fontId).embroideryAssetPath;
      if (assetPath) requests.set(key, { text: region.text, assetPath });
    }

    void Promise.all([...requests].map(async ([key, request]) => {
      try {
        return [key, await measureEmbroideryText(request.text, request.assetPath)] as const;
      } catch {
        return [key, null] as const;
      }
    })).then(results => {
      if (cancelled) return;
      setMeasuredTextBounds(previous => {
        let changed = false;
        const next = new Map(previous);
        for (const [key, bounds] of results) {
          const previousBounds = next.get(key);
          if (next.has(key)
            && previousBounds?.width === bounds?.width
            && previousBounds?.height === bounds?.height) continue;
          next.set(key, bounds);
          changed = true;
        }
        return changed ? next : previous;
      });
    });

    return () => { cancelled = true; };
  }, [regions]);

  function getFittingSizeOptions(region: EditableTextRegion): TextSizeOption[] {
    const options = getRegionSizeOptions(textOnlyMode, region.fontId);
    if (!hoopDimensionsForFit || !region.text.trim()
      || !usesMillimeterSizeOptions(textOnlyMode, region.fontId)) return options;
    const bounds = measuredTextBounds.get(textMeasurementKey(region));
    if (!bounds) return [];
    const maxSizeMm = maxTextHeightForHoop(bounds, hoopDimensionsForFit);
    return options.filter(option => (option.textOnlyFontSizeMm ?? Infinity) <= maxSizeMm + 0.001);
  }

  function handleTextChange(regionId: string, newText: string) {
    if (regions.some(region => region.id === regionId && region.text !== newText)) {
      onTextEdited?.();
    }
    onRegionsChange(
      regions.map(r => (r.id === regionId ? { ...r, text: newText } : r)),
    );
  }

  function handleRemove(regionId: string) {
    onRegionsChange(regions.filter(r => r.id !== regionId));
  }

  function handleFontChange(regionId: string, fontId: string) {
    onRegionsChange(
      regions.map(r => {
        if (r.id !== regionId) return r;
        if (!usesMillimeterSizeOptions(textOnlyMode, fontId)) return { ...r, fontId };
        const supportedSizes = getFittingSizeOptions({ ...r, fontId }).length > 0
          ? getFittingSizeOptions({ ...r, fontId })
          : getSupportedTextSizeOptions(fontId);
        const currentSize = currentRegionHeightMm(r);
        const nearest = supportedSizes.reduce((best, option) => (
          Math.abs((option.textOnlyFontSizeMm ?? currentSize) - currentSize)
            < Math.abs((best.textOnlyFontSizeMm ?? currentSize) - currentSize)
            ? option
            : best
        ), supportedSizes[0]);
        return applyFontSizeMm({ ...r, fontId, sizeMode: nearest.value }, nearest.textOnlyFontSizeMm!);
      }) as EditableTextRegion[],
    );
  }

  function applyFontSizeMm(region: EditableTextRegion, nextSize: number): EditableTextRegion {
    const fontOption = getFontOption(region.fontId);
    const textBounds = measuredTextBounds.get(textMeasurementKey(region));
    const maxHoopSizeMm = textBounds && hoopDimensionsForFit
      ? maxTextHeightForHoop(textBounds, hoopDimensionsForFit)
      : fontOption.maxSizeMm;
    const nativeSizeMm = clampFontSizeMm(region.fontId, nextSize);
    const fontSizeMm = textBounds && hoopDimensionsForFit
      ? Math.min(nativeSizeMm, maxHoopSizeMm)
      : nativeSizeMm;
    const imageUnitsPerMm = !textOnlyMode && imageDims?.w && hoopWidthMm
      ? imageDims.w / Math.max(1, hoopWidthMm)
      : 1;
    const currentFontSizeMm = currentRegionHeightMm(region);
    const widthScale = fontSizeMm / Math.max(0.001, currentFontSizeMm);
    const geometryWidth = textOnlyMode && textBounds && textBounds.height > 0
      ? textBounds.width * fontSizeMm / textBounds.height
      : region.bbox.width * widthScale;
    const requestedWidth = Math.max(30, Math.round(geometryWidth));
    const hoopMargin = textOnlyMode && imageDims?.w ? TEXT_HOOP_MARGIN_MM : 0;
    const maxTextBoxWidth = textOnlyMode && imageDims?.w
      ? Math.max(1, imageDims.w - hoopMargin * 2)
      : requestedWidth;
    const width = Math.min(requestedWidth, maxTextBoxWidth);
    const imageWidth = imageDims?.w;
    const centerX = region.bbox.x + region.bbox.width / 2;
    const minX = hoopMargin;
    const maxX = imageWidth ? Math.max(minX, imageWidth - hoopMargin - width) : centerX - width / 2;
    const x = imageWidth
      ? Math.max(minX, Math.min(maxX, Math.round(centerX - width / 2)))
      : Math.round(centerX - width / 2);
    const nextHeight = Math.max(6, Math.round((fontSizeMm * imageUnitsPerMm) / 0.85));
    const maxY = imageDims?.h
      ? Math.max(hoopMargin, imageDims.h - hoopMargin - nextHeight)
      : region.bbox.y;
    const y = textOnlyMode && imageDims?.h
      ? Math.max(hoopMargin, Math.min(maxY, region.bbox.y))
      : region.bbox.y;
    const nextBaselineY = y + Math.round(nextHeight * 0.85);
    return {
      ...region,
      fontSizeMm,
      fontSize: Math.round(fontSizeMm),
      bbox: { ...region.bbox, x, y, width, height: nextHeight },
      baseline: {
        ...region.baseline,
        x0: x,
        x1: x + width,
        y0: nextBaselineY,
        y1: nextBaselineY,
      },
    };
  }

  function handleSizeChange(regionId: string, sizeMode: TextSizeMode) {
    const option = getTextSizeOption(sizeMode);
    onRegionsChange(
      regions.map(r => {
        if (r.id !== regionId) return r;
        if (hoopDimensionsForFit && r.text.trim()
          && !getFittingSizeOptions(r).some(fittingOption => fittingOption.value === sizeMode)) return r;
        if (usesMillimeterSizeOptions(textOnlyMode, r.fontId) && option.textOnlyFontSizeMm) {
          return applyFontSizeMm({ ...r, sizeMode }, option.textOnlyFontSizeMm);
        }
        const nextRegion = textOnlyMode
          ? { ...r, sizeMode }
          : { ...r, sizeMode, fontSizeMm: undefined };
        if (textOnlyMode && option.textOnlyFontSizeMm) {
          return applyFontSizeMm(nextRegion, option.textOnlyFontSizeMm);
        }
        return nextRegion;
      }) as EditableTextRegion[],
    );
  }

  function handleColorChange(regionId: string, textColor: string) {
    onRegionsChange(
      regions.map(r =>
        r.id === regionId ? { ...r, textColor } : r,
      ) as EditableTextRegion[],
    );
  }

  function handleFontSizeChange(regionId: string, nextSize: number) {
    if (!Number.isFinite(nextSize)) return;
    onRegionsChange(
      regions.map(r => {
        if (r.id !== regionId) return r;
        return applyFontSizeMm(r, nextSize);
      }) as EditableTextRegion[],
    );
  }

  function addRegionAt(y: number, placement: 'image' | 'below' = 'image') {
    const w = imageDims?.w ?? 800;
    const isTextOnly = textOnlyMode;
    const initialTextSizeMm = 18;
    const regionH = isTextOnly
      ? Math.max(10, Math.round(initialTextSizeMm / 0.85))
      : Math.round(w * (placement === 'below' ? 0.08 : 0.06));
    const regionW = Math.round(w * (isTextOnly ? 0.82 : placement === 'below' ? 0.9 : 0.6));
    const x = Math.round((w - regionW) / 2);

    const newRegion: EditableTextRegion = {
      id: `manual-text-${++manualIdCounter}`,
      origin: 'manual',
      text: isTextOnly ? 'Text' : 'Your text here',
      confidence: 100,
      bbox: { x, y, width: regionW, height: regionH },
      baseline: { x0: x, y0: y + Math.round(regionH * 0.85), x1: x + regionW, y1: y + Math.round(regionH * 0.85) },
      fontSize: Math.round(regionH * 0.85),
      fontId: isTextOnly ? DEFAULT_TEXT_ONLY_FONT_ID : 'inkstitch-medium-satin',
      sizeMode: isTextOnly ? 'medium' : 'auto',
      textColor: defaultTextColor,
      fontSizeMm: isTextOnly ? initialTextSizeMm : undefined,
      placement,
    };

    onRegionsChange([...regions, newRegion]);
    if (!enabled) onEnabledChange(true);
  }

  function handleAddOnImage() {
    const h = imageDims?.h ?? 800;
    addRegionAt(textOnlyMode ? Math.round(h * 0.42) : h - Math.round(h * 0.15), 'image');
  }

  function handleAddBelow() {
    const h = imageDims?.h ?? 800;
    const existingBelow = regions.filter(r => r.bbox.y >= h);
    const belowOffset = existingBelow.length > 0
      ? Math.max(...existingBelow.map(r => r.bbox.y + r.bbox.height)) + Math.round(h * 0.02)
      : h + Math.round(h * 0.03);
    pendingInitialSelection.current = true;
    addRegionAt(belowOffset, 'below');
  }

  const constrainRegionsToHoop = useEffectEvent(() => {
    if (!hoopDimensionsForFit) return;
    let changed = false;
    const nextRegions = regions.map(region => {
      if (!region.text.trim()) return region;
      const bounds = measuredTextBounds.get(textMeasurementKey(region));
      if (!bounds) return region;
      const maxSizeMm = Math.min(
        getFontOption(region.fontId).maxSizeMm,
        maxTextHeightForHoop(bounds, hoopDimensionsForFit),
      );
      const options = getFittingSizeOptions(region);
      const currentSizeMm = region.fontSizeMm ?? getTextSizeOption(region.sizeMode).textOnlyFontSizeMm ?? 18;
      const normalizedRegion = textOnlyMode && currentSizeMm <= maxSizeMm + 0.001
        ? applyFontSizeMm(region, currentSizeMm)
        : region;
      const textOnlyBoxNeedsCorrection = textOnlyMode && (
        Math.abs(normalizedRegion.bbox.width - region.bbox.width) > 0.01
        || Math.abs(normalizedRegion.bbox.x - region.bbox.x) > 0.01
        || Math.abs(normalizedRegion.bbox.height - region.bbox.height) > 0.01
        || Math.abs(normalizedRegion.baseline.y0 - region.baseline.y0) > 0.01
      );
      if (options.length === 0) {
        if (currentSizeMm <= maxSizeMm + 0.001) {
          if (!textOnlyBoxNeedsCorrection) return region;
          changed = true;
          return normalizedRegion;
        }
        changed = true;
        return applyFontSizeMm(region, maxSizeMm);
      }
      const largestOption = options[options.length - 1];
      const largestSizeMm = Math.min(largestOption.textOnlyFontSizeMm!, maxSizeMm);
      if (currentSizeMm <= largestSizeMm + 0.001) {
        if (!textOnlyBoxNeedsCorrection) return region;
        changed = true;
        return normalizedRegion;
      }
      changed = true;
      return applyFontSizeMm({ ...region, sizeMode: largestOption.value }, largestSizeMm);
    });
    if (changed) onRegionsChange(nextRegions);
  });

  useEffect(() => {
    if (!hoopWidthForFit || !hoopHeightForFit) return;
    constrainRegionsToHoop();
  }, [regions, hoopWidthForFit, hoopHeightForFit, measuredTextBounds]);

  const addInitialText = useEffectEvent(() => {
    handleAddOnImage();
  });

  useEffect(() => {
    if (hasMigratedUnavailableFont.current || regions.length === 0) return;
    hasMigratedUnavailableFont.current = true;
    const availableFontIds = new Set(FONT_OPTIONS.map(font => font.id));
    if (regions.some(region => region.fontId && !availableFontIds.has(region.fontId))) {
      onRegionsChange(regions.map(region => region.fontId && !availableFontIds.has(region.fontId)
        ? { ...region, fontId: FONT_OPTIONS[0].id }
        : region));
    }
  }, [regions, onRegionsChange]);

  useEffect(() => {
    if (!autoAdd || hasAutoAdded.current || regions.length > 0) return;
    hasAutoAdded.current = true;
    pendingInitialSelection.current = true;
    addInitialText();
  }, [autoAdd, regions.length]);

  useEffect(() => {
    if (!pendingInitialSelection.current || regions.length === 0) return;
    pendingInitialSelection.current = false;
    firstTextInput.current?.focus();
    firstTextInput.current?.select();
  }, [regions.length]);

  return (
    <div id={panelId} className="border border-purple-500/40 rounded-lg overflow-visible my-3">
      <style data-testid="text-editor-font-faces">{fontFaceCss}</style>
      {/* Header */}
      <div className="bg-purple-100 dark:bg-purple-950/40 px-3 py-2.5 flex items-center justify-between border-b border-purple-300 dark:border-purple-700/70">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold tracking-wide text-purple-950 dark:text-purple-100">
            {textOnlyMode ? 'Embroidery Text' : 'Text Overlay'}
          </span>
          {regions.length > 0 && (
            <span className="bg-purple-600 text-white text-xs px-2 py-0.5 rounded-full">
              {regions.length} region{regions.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {!textOnlyMode && textDetectionStatus === 'error' && (
            <button
              type="button"
              onClick={() => onDetectText ? onDetectText() : onEnabledChange(true)}
              className="text-xs font-semibold text-white bg-purple-700 border border-purple-500 px-3 py-1 rounded-md shadow-sm hover:bg-purple-600 transition-colors"
            >
              Retry Text Detection
            </button>
          )}
          {!textOnlyMode && (
            <button
              type="button"
              onClick={handleAddOnImage}
              className="text-xs font-semibold text-purple-950 dark:text-purple-100 bg-white/80 dark:bg-purple-900/50 border border-purple-400 dark:border-purple-500 px-3 py-1 rounded-md shadow-sm hover:bg-purple-200 dark:hover:bg-purple-800 transition-colors"
              title="Add a text box yourself when detection misses a line"
            >
              + Add Text Region
            </button>
          )}
          {textOnlyMode && (
            <button
              type="button"
              onClick={handleAddOnImage}
              className="text-xs font-semibold text-purple-950 dark:text-purple-100 bg-white/80 dark:bg-purple-900/50 border border-purple-400 dark:border-purple-500 px-3 py-1 rounded-md shadow-sm hover:bg-purple-200 dark:hover:bg-purple-800 transition-colors"
            >
              + Add Text
            </button>
          )}
          {!textOnlyMode && regions.length > 0 && !enabled && (
            <button
              type="button"
              onClick={() => onEnabledChange(true)}
              className="text-xs font-semibold text-white bg-purple-700 border border-purple-500 px-3 py-1 rounded-md shadow-sm hover:bg-purple-600 transition-colors"
            >
              Replace Text
            </button>
          )}
          {!textOnlyMode && (
            <button
              type="button"
              onClick={handleAddBelow}
              className="text-xs font-semibold text-purple-950 dark:text-purple-100 bg-white/80 dark:bg-purple-900/50 border border-purple-400 dark:border-purple-500 px-3 py-1 rounded-md shadow-sm hover:bg-purple-200 dark:hover:bg-purple-800 transition-colors"
            >
              + Add Below
            </button>
          )}
          {regions.length > 0 && (textOnlyMode || enabled) && (
            <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={e => onEnabledChange(e.target.checked)}
                className="accent-purple-500"
              />
              {textOnlyMode ? 'Use in embroidery' : 'Replace in embroidery'}
            </label>
          )}
        </div>
      </div>

      {/* Image overlay for positioning */}
      {imageData && (
        <div className="px-3 pt-3">
          <p className="text-[10px] text-gray-600 dark:text-gray-400 mb-1.5">
            {regions.length > 0
              ? 'Drag boxes to cover old text. Edit the detected wording below; use + Add Text Region if detection missed a line.'
              : 'Text detection starts automatically. Add a text region manually if no wording is found.'}
          </p>
          {regions.length === 0 && textDetectionStatus && textDetectionStatus !== 'idle' && (
            <p role="status" className="text-xs text-purple-300 mb-2">
              {textDetectionStatus === 'detecting' && 'Looking for text…'}
              {textDetectionStatus === 'no-text' && 'No text was detected. Add a text region manually to continue.'}
              {textDetectionStatus === 'error' && 'Text detection failed. Try again or add a text region manually.'}
            </p>
          )}
          <TextRegionOverlay
            imageData={imageData}
            regions={regions}
            onRegionsChange={onRegionsChange}
            defaultTextColor={defaultTextColor}
            hoopWidthMm={hoopWidthMm}
          />
        </div>
      )}

      {regions.length === 0 && !imageData && (
        <div className="px-3 py-3 text-center">
          <p className="text-xs text-gray-500">
            {textOnlyMode ? 'Add lettering for a text-only embroidery design.' : 'Add text to overlay on your embroidery design.'}
          </p>
        </div>
      )}

      {/* Regions */}
      {regions.map((region, i) => {
        const sizeOptions = getFittingSizeOptions(region);
        const textKey = textMeasurementKey(region);
        const hoopFitApplies = Boolean(hoopDimensionsForFit
          && usesMillimeterSizeOptions(textOnlyMode, region.fontId));
        const fitCheckReady = !hoopFitApplies || !region.text.trim() || measuredTextBounds.has(textKey);
        const textBounds = measuredTextBounds.get(textKey);
        const fitUnavailable = hoopFitApplies && fitCheckReady && Boolean(region.text.trim()) && sizeOptions.length === 0;
        const hoopMaxSizeMm = textBounds && hoopDimensionsForFit
          ? Math.min(getFontOption(region.fontId).maxSizeMm, maxTextHeightForHoop(textBounds, hoopDimensionsForFit))
          : getFontOption(region.fontId).maxSizeMm;
        const largestSupportedSizeMm = getRegionSizeOptions(textOnlyMode, region.fontId)
          .at(-1)?.textOnlyFontSizeMm;
        const largestFittingSizeMm = sizeOptions[sizeOptions.length - 1]?.textOnlyFontSizeMm;
        const hoopLimited = hoopFitApplies
          && Boolean(textBounds && hoopDimensionsForFit && largestSupportedSizeMm !== undefined
            && hoopMaxSizeMm + 0.001 < largestSupportedSizeMm);
        const currentHeightMm = currentRegionHeightMm(region);
        const physicalPreview = textOnlyMode
          ? pesStitchBoundsMm ?? (textBounds ? {
            widthMm: textBounds.width * currentHeightMm / textBounds.height,
            heightMm: currentHeightMm,
          } : undefined)
          : undefined;
        const physicalWidthLabel = physicalPreview
          ? ` × ${Math.round(physicalPreview.widthMm * 10) / 10} mm wide`
          : '';
        const physicalHeightInches = (currentHeightMm / 25.4).toFixed(2);
        const fontOption = getFontOption(region.fontId);
        const selectedSizeMode = selectedTextSizeMode(region, textOnlyMode, sizeOptions, currentHeightMm);

        return (
        <div
          key={region.id}
          className={`px-3 py-3 ${i < regions.length - 1 ? 'border-b border-gray-700/50' : ''} ${i === 0 ? 'border-t border-gray-700/50' : ''}`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs uppercase tracking-wider text-gray-500">
              Region {i + 1}
            </span>
            <button
              type="button"
              onClick={() => handleRemove(region.id)}
              className="text-xs text-gray-500 border border-gray-600 px-2 py-0.5 rounded hover:text-gray-300 hover:border-gray-400 transition-colors"
            >
              Remove
            </button>
          </div>

          <RegionTextInput
            value={region.text}
            label={`Region ${i + 1} text`}
            onCommit={text => handleTextChange(region.id, text)}
            inputRef={i === 0 ? firstTextInput : undefined}
            className="w-full bg-gray-900 border border-gray-600 text-gray-200 px-2.5 py-1.5 rounded text-sm font-serif"
          />

          <div className="flex gap-2 mt-2">
            <div className="flex-[2]">
              <label className="text-xs text-gray-500 block mb-1">Font</label>
              <FontPicker
                regionNumber={i + 1}
                value={region.fontId ?? FONT_OPTIONS[0].id}
                onChange={fontId => handleFontChange(region.id, fontId)}
              />
            </div>

            <div className="flex-1">
              <label className="text-xs text-gray-500 block mb-1">Size</label>
              <select
                value={selectedSizeMode}
                onChange={e => handleSizeChange(region.id, e.target.value as TextSizeMode)}
                disabled={hoopFitApplies && (!fitCheckReady || fitUnavailable)}
                className="w-full bg-gray-900 border border-gray-600 text-gray-200 px-2 py-1.5 rounded text-xs"
              >
                {!fitCheckReady && <option value="">Checking hoop fit...</option>}
                {fitUnavailable && <option value="">No size fits this hoop</option>}
                {sizeOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {textSizeLabel(option, textOnlyMode, region.fontId)}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-20">
              <label className="text-xs text-gray-500 block mb-1">Color</label>
              <input
                type="color"
                value={region.textColor ?? defaultTextColor}
                onChange={e => handleColorChange(region.id, e.target.value)}
                className="h-[31px] w-full rounded border border-gray-600 bg-gray-900 p-1"
                aria-label={`Text color for region ${i + 1}`}
              />
            </div>

            {(textOnlyMode || isEmbroideryFont(region.fontId)) && (
              <div className="w-24">
                <label className="text-xs text-gray-500 block mb-1">Height mm</label>
                <input
                  type="number"
                  min={getFontOption(region.fontId).minSizeMm}
                  max={hoopMaxSizeMm}
                  step={1}
                  value={Math.round((region.fontSizeMm ?? currentRegionHeightMm(region)) * 10) / 10}
                  onChange={e => handleFontSizeChange(region.id, Number(e.target.value))}
                  disabled={!fitCheckReady || fitUnavailable}
                  className="w-full bg-gray-900 border border-gray-600 text-gray-200 px-2 py-1.5 rounded text-xs"
                  aria-label={`Text height in millimeters for region ${i + 1}`}
                />
              </div>
            )}
          </div>

          {fitUnavailable && (
            <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {textBounds && hoopDimensionsForFit
                ? `No catalog size for "${region.text}" fits the ${formatHoopSize(hoopDimensionsForFit)} hoop. It was capped at ${Math.round(hoopMaxSizeMm * 10) / 10} mm to stay within the hoop${hoopMaxSizeMm < getFontOption(region.fontId).minSizeMm ? ', below this font\'s recommended minimum' : ''}. Choose another font, shorten the text, or use a larger hoop.`
                : 'Could not measure this lettering against the selected hoop. Choose another font or try again.'}
            </p>
          )}
          {hoopLimited && largestFittingSizeMm !== undefined && hoopDimensionsForFit && (
            <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {`The ${formatHoopSize(hoopDimensionsForFit)} hoop limits "${region.text}" to ${largestFittingSizeMm} mm tall. Larger sizes would exceed the safe stitching area; use a larger hoop or shorten the text.`}
            </p>
          )}
          {isEmbroideryFont(region.fontId) && currentHeightMm + 0.001 < fontOption.minSizeMm && (
            <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {`Detected lettering is about ${Math.round(currentHeightMm * 10) / 10} mm tall. ${fontOption.label} recommends at least ${fontOption.minSizeMm} mm; increase the height and check that the replacement clears nearby stitching.`}
            </p>
          )}

          <div className="mt-2 rounded border border-gray-700 bg-gray-100 px-3 py-2 overflow-hidden">
            {textOnlyMode && (
              <p className="mb-1 text-center text-xs font-medium text-gray-700" data-testid={`text-physical-size-${region.id}`}>
                {pesStitchBoundsMm
                  ? `PES stitch bounds: ${pesStitchBoundsMm.widthMm.toFixed(1)} mm wide × ${pesStitchBoundsMm.heightMm.toFixed(1)} mm high`
                  : `Target lettering: about ${Math.round(currentHeightMm * 10) / 10} mm (${physicalHeightInches} in) high${physicalWidthLabel}`}
              </p>
            )}
            <EmbroideryFontPreview
              testId={`text-preview-${region.id}`}
              text={region.text || 'Text preview'}
              fontId={region.fontId}
              color={region.textColor ?? defaultTextColor}
              fontSizeMm={textOnlyMode || isEmbroideryFont(region.fontId) ? region.fontSizeMm : undefined}
              physicalPreview={physicalPreview}
              sizeMode={region.sizeMode}
              className="block w-full text-center text-gray-950"
              style={{
                fontFamily: `"${fontFamilyForFontId(region.fontId)}", ${FONT_OPTIONS.find(f => f.id === region.fontId)?.style ?? 'cursive'}`,
                  filter: 'drop-shadow(0 0 1px #111827) drop-shadow(0 0 2px #111827)',
                height: physicalPreview
                  ? Math.max(32, Math.min(72, Math.round((physicalPreview.heightMm + 4) * 3)))
                  : (textOnlyMode || isEmbroideryFont(region.fontId)) && region.fontSizeMm
                  ? Math.max(24, Math.min(60, Math.round(region.fontSizeMm * 1.25)))
                  : getTextSizeOption(region.sizeMode).previewFontSizePx * 1.25,
                fontSize: (textOnlyMode || isEmbroideryFont(region.fontId)) && region.fontSizeMm
                  ? Math.max(16, Math.min(52, Math.round(region.fontSizeMm * 1.1)))
                  : getTextSizeOption(region.sizeMode).previewFontSizePx,
                lineHeight: 1.15,
                color: region.textColor ?? defaultTextColor,
              }}
            />
          </div>
        </div>
      );
      })}
    </div>
  );
}
