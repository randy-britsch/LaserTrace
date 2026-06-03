'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { prepareEmbroiderySvg } from '@/lib/embroidery';
import { digitize, stitchPlanToSvg, type StitchPlan } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { writePes, writePesV6, type PesThreadInfo } from '@/lib/processing/pes-writer';
import { writeDst } from '@/lib/processing/dst-writer';
import { writeJef } from '@/lib/processing/jef-writer';
import { writeVp3 } from '@/lib/processing/vp3-writer';
import { writeExp } from '@/lib/processing/exp-writer';
import { readPes, readDst } from '@/lib/processing/embroidery-reader';
import AnimatedStitchPreview from './AnimatedStitchPreview';
import ThreadPaletteSelector from './ThreadPaletteSelector';
import NumberField from './embroidery/NumberField';
import TextEditor, { type EditableTextRegion } from './TextEditor';
import { detectText } from '@/lib/text-detection';
import { renderTextToSvgPaths, defaultFontForText } from '@/lib/text-renderer';
import { mergeSvgWithTextPaths } from '@/lib/svg-merge';

import type { ThreadColor } from '@/lib/processing/thread-palettes';
import {
  DEFAULT_SETTINGS,
  DEFAULT_EMBROIDERY_SETTINGS,
  EMBROIDERY_FORMAT_OPTIONS,
} from '@/lib/types';
import type {
  ConversionSettings,
  EmbroideryFormat,
  EmbroiderySettings,
} from '@/lib/types';
import { hexToThreadName } from '@/lib/thread-color-names';
import { validThreadColors, singleThreadColor, hasMultipleThreadColors, safeFileName } from '@/lib/thread-color-utils';
import { STITCH_TYPE_OPTIONS, EMBROIDERY_PRESETS } from '@/lib/embroidery-presets';
import type { EmbroideryPreset } from '@/lib/embroidery-presets';

interface EmbroideryExportProps {
  svgContent: string | null;
  imageData?: string | null;
  fileName?: string;
  defaultOpen?: boolean;
  initialPlan?: StitchPlan | null;
  onColorSvgChange?: (svg: string | null) => void;
  onStitchPlanChange?: (plan: import('@/lib/processing/stitch').StitchPlan | null) => void;
  onProcessingChange?: (processing: boolean) => void;
  onFabricColorChange?: (color: string) => void;
}

const CENTERLINE_TRACE_SETTINGS: ConversionSettings = {
  ...DEFAULT_SETTINGS,
  threshold: 210,
  thresholdMode: 'binary',
  edgeDetection: false,
  smoothing: 1,
  traceType: 'brightness',
  mode: 'line',
  centerLine: true,
  detailLevel: 5,
  pathSimplification: 5,
  minFeatureSize: 3,
  despeckle: 1,
  engine: 'potrace',
};

const MAX_API_DIMENSION = 1400;

function resizeImageForApi(base64: string): Promise<string> {
  return new Promise((resolve) => {
    try {
      const probe = document.createElement('canvas');
      if (!probe.getContext('2d')) { resolve(base64); return; }
    } catch { resolve(base64); return; }

    const fallback = setTimeout(() => resolve(base64), 3000);
    const img = new Image();
    img.onload = () => {
      clearTimeout(fallback);
      if (img.width <= MAX_API_DIMENSION && img.height <= MAX_API_DIMENSION) {
        resolve(base64);
        return;
      }
      const scale = MAX_API_DIMENSION / Math.max(img.width, img.height);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(base64); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => { clearTimeout(fallback); resolve(base64); };
    img.src = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
  });
}

const ALWAYS_CENTERLINE_TYPES = new Set(['whitework']);
const FILL_ONLY_TYPES = new Set(['auto_fill', 'auto_fill_outline', 'contour_fill', 'circular_fill', 'meander_fill', 'zigzag']);
const CENTERLINE_IF_MONOCHROME_TYPES = new Set(['outline_light_fill', 'running_stitch', 'bean_stitch']);

function shouldUseCenterlineTrace(settings: EmbroiderySettings): boolean {
  if (settings.artworkStyle === 'line_art') {
    return !FILL_ONLY_TYPES.has(settings.stitchType);
  }
  if (
    settings.artworkStyle === 'logo'
    || settings.artworkStyle === 'cartoon_render'
    || settings.artworkStyle === 'shaded'
  ) {
    return false;
  }
  return ALWAYS_CENTERLINE_TYPES.has(settings.stitchType);
}

function detectMonochromeLineArt(base64: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const probe = document.createElement('canvas');
      if (!probe.getContext('2d')) { resolve(false); return; }
    } catch { resolve(false); return; }

    const fallback = setTimeout(() => resolve(false), 1000);
    const img = new Image();
    img.onload = () => {
      clearTimeout(fallback);
      const canvas = document.createElement('canvas');
      const size = 100;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(false); return; }
      ctx.drawImage(img, 0, 0, size, size);
      const px = ctx.getImageData(0, 0, size, size).data;
      let chromatic = 0;
      let total = 0;
      for (let i = 0; i < px.length; i += 16) {
        const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
        if (a < 128) continue;
        total++;
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        if (mx > 0 && (mx - mn) / mx > 0.2) chromatic++;
      }
      resolve(total > 0 && chromatic / total < 0.05);
    };
    img.onerror = () => { clearTimeout(fallback); resolve(false); };
    img.src = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
  });
}

export default function EmbroideryExport({ svgContent, imageData, fileName = 'design', defaultOpen = false, initialPlan, onColorSvgChange, onStitchPlanChange, onProcessingChange, onFabricColorChange }: EmbroideryExportProps) {
  const [settings, setSettings] = useState<EmbroiderySettings>(DEFAULT_EMBROIDERY_SETTINGS);
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [lastResult, setLastResult] = useState<ReturnType<typeof prepareEmbroiderySvg> | null>(null);
  const [prevDefaultOpen, setPrevDefaultOpen] = useState(defaultOpen);
  const [exportMode, setExportMode] = useState<'direct' | 'handoff'>('direct');
  const [mergedSvg, setMergedSvg] = useState<{ for: string; svg: string } | null>(null);
  const [isColorTracing, _setIsColorTracing] = useState(false);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [showPaletteSelector, setShowPaletteSelector] = useState(false);
  const [showAnimated, setShowAnimated] = useState(false);
  const [importedPlan, setImportedPlan] = useState<StitchPlan | null>(initialPlan ?? null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [textRegions, setTextRegions] = useState<EditableTextRegion[]>([]);
  const [textReplaceEnabled, setTextReplaceEnabled] = useState(false);
  const [ocrImageDims, setOcrImageDims] = useState<{ w: number; h: number } | null>(null);
  const [tracedBaseSvg, setTracedBaseSvg] = useState<string | null>(null);
  const [userEditedColors, setUserEditedColors] = useState(false);
  const [trackedImportedPlan, setTrackedImportedPlan] = useState(importedPlan);
  const [trackedImageData, setTrackedImageData] = useState(imageData);
  const [trackedIsOpen, setTrackedIsOpen] = useState(isOpen);

  // Sync thread colors from a newly imported plan — derive during render so we
  // don't pay the cascading-render cost of doing it in an effect.
  if (importedPlan !== trackedImportedPlan) {
    setTrackedImportedPlan(importedPlan);
    if (importedPlan) {
      const uniqueColors = [...new Set(importedPlan.blocks.map(b => b.color))];
      if (uniqueColors.length > 0) {
        setSettings(current => ({ ...current, threadColors: uniqueColors }));
      }
    }
  }

  // Clear traced SVG when the image disappears or the panel collapses — derive
  // on change so the trace effect doesn't need a setState reset path.
  if (imageData !== trackedImageData || isOpen !== trackedIsOpen) {
    setTrackedImageData(imageData);
    setTrackedIsOpen(isOpen);
    if (!imageData || !isOpen) {
      setTracedBaseSvg(null);
      setMergedSvg(null);
    }
  }

  // The visible color-traced SVG: the merged-with-text variant when it matches
  // the current trace, otherwise the traced SVG directly. Deriving instead of
  // storing avoids cascading-render and the bug where a re-trace returning the
  // same string would wipe a previously-merged text overlay.
  const showTextOverlay = textReplaceEnabled && textRegions.length > 0;
  const colorSvg = showTextOverlay && mergedSvg?.for === tracedBaseSvg
    ? mergedSvg.svg
    : tracedBaseSvg;

  // Wrap setIsColorTracing to notify parent
  const setIsColorTracing = (v: boolean) => {
    _setIsColorTracing(v);
    onProcessingChange?.(v);
  };

  const userEditedStitchType = useRef(false);
  const autoDetectedForImage = useRef<string | null>(null);
  const settingsBeforePreset = useRef<EmbroiderySettings | null>(null);
  const userEditedColorsBeforePreset = useRef(false);
  const traceCounter = useRef(0);
  // Latest-value ref synced from state, so async effects see the user's
  // current edit status without depending on userEditedColors and re-running.
  // The render-time assignment is the React-recommended "latest ref" pattern.
  const userEditedColorsRef = useRef(userEditedColors);
  // eslint-disable-next-line react-hooks/refs
  userEditedColorsRef.current = userEditedColors;
  // Serialize threadColors for stable dependency
  const threadColorsKey = settings.threadColors.join(',');
  // Mask key only changes when bbox positions change (not font/text edits) to avoid re-tracing
  const ocrH = ocrImageDims?.h ?? Infinity;
  const textMaskKey = textReplaceEnabled
    ? textRegions.filter(r => r.bbox.y < ocrH).map(r => `${r.id}:${r.bbox.x}:${r.bbox.y}:${r.bbox.width}:${r.bbox.height}`).join('|')
    : '';
  const textRegionsKey = textRegions.map(r => `${r.id}:${r.text}:${r.fontId}:${r.sizeMode}`).join('|');

  // Fetch color-traced SVG — auto-detects colors on first call for a new image
  // Routes line art through centerline tracing for clean shapes, color art through color-trace.
  // (Reset-on-missing-input is handled by the derive-on-change block above.)
  useEffect(() => {
    if (!imageData || !isOpen) return;

    const currentTrace = ++traceCounter.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsColorTracing(true);
    setTraceError(null);

    (async () => {
      const resizedImage = await resizeImageForApi(imageData);

      let useCenterline: boolean;
      if (settings.artworkStyle === 'auto') {
        useCenterline = shouldUseCenterlineTrace(settings);
        if (!useCenterline && CENTERLINE_IF_MONOCHROME_TYPES.has(settings.stitchType)) {
          useCenterline = await detectMonochromeLineArt(imageData);
        }
      } else {
        useCenterline = shouldUseCenterlineTrace(settings);
      }

      if (!useCenterline && autoDetectedForImage.current !== imageData && !userEditedStitchType.current
        && settings.artworkStyle === 'auto' && CENTERLINE_IF_MONOCHROME_TYPES.has(settings.stitchType)) {
        autoDetectedForImage.current = imageData;
        setSettings(current => ({ ...current, stitchType: 'auto_fill' }));
        if (currentTrace === traceCounter.current) setIsColorTracing(false);
        return;
      }
      if (autoDetectedForImage.current !== imageData) {
        autoDetectedForImage.current = imageData;
        userEditedStitchType.current = false;
      }

      if (!useCenterline) {
        // Scale OCR coords to the resized image sent to the server
        const colorResizeScale = ocrImageDims
          ? Math.min(1, MAX_API_DIMENSION / Math.max(ocrImageDims.w, ocrImageDims.h))
          : 1;
        const colorImgH = ocrImageDims?.h ?? Infinity;
        const colorOnImageRegions = textRegions.filter(r => r.bbox.y < colorImgH);
        const colorTextMasks = textReplaceEnabled && colorOnImageRegions.length > 0
          ? colorOnImageRegions.map(r => ({
              x: r.bbox.x * colorResizeScale,
              y: r.bbox.y * colorResizeScale,
              width: r.bbox.width * colorResizeScale,
              height: r.bbox.height * colorResizeScale,
              padding: 5,
            }))
          : undefined;

        const body: Record<string, unknown> = {
          imageData: resizedImage,
          hoopWidth: settings.hoopWidth,
          hoopHeight: settings.hoopHeight,
          artworkStyle: settings.artworkStyle,
        };
        if (userEditedColorsRef.current && hasMultipleThreadColors(settings.threadColors)) {
          body.threadColors = settings.threadColors;
        }
        if (colorTextMasks) {
          body.textMasks = colorTextMasks;
        }
        try {
          const res = await fetch('/api/color-trace', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (!res.ok) {
            if (currentTrace === traceCounter.current) setTraceError(`Tracing failed (${res.status}).`);
            return;
          }
          const data = await res.json();
          if (currentTrace !== traceCounter.current) return;
          if (data.success && data.svg) {
            // Only update tracedBaseSvg here. colorSvg is owned by the text
            // merge effect, which re-runs whenever tracedBaseSvg actually
            // changes. Setting colorSvg here would wipe the text overlay when
            // a re-trace produces the same SVG string (Object.is short-circuit
            // means the merge effect doesn't re-fire), and would also race
            // against the merge effect's own setColorSvg.
            setTracedBaseSvg(data.svg);
            if (data.detectedColors?.length > 0 && !userEditedColorsRef.current) {
              setSettings(current => ({ ...current, threadColors: data.detectedColors }));
            }
          } else if (data.error) {
            if (currentTrace === traceCounter.current) setTraceError(data.error);
          }
        } catch (err) {
          console.warn('[embroidery trace] failed:', err);
          if (currentTrace === traceCounter.current) {
            setTraceError('Failed to process image. Check your connection and try again.');
          }
        }
      } else {
        try {
          // Scale OCR coords to match the resized image sent to server
          const resizeScale = ocrImageDims
            ? Math.min(1, MAX_API_DIMENSION / Math.max(ocrImageDims.w, ocrImageDims.h))
            : 1;
          const imgH = ocrImageDims?.h ?? Infinity;
          const onImageRegions = textRegions.filter(r => r.bbox.y < imgH);
          const textMasks = textReplaceEnabled && onImageRegions.length > 0
            ? onImageRegions.map(r => ({
                x: r.bbox.x * resizeScale,
                y: r.bbox.y * resizeScale,
                width: r.bbox.width * resizeScale,
                height: r.bbox.height * resizeScale,
                padding: 5,
              }))
            : undefined;

          const res = await fetch('/api/convert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageData: resizedImage,
              settings: {
                ...CENTERLINE_TRACE_SETTINGS,
                outputWidth: settings.hoopWidth,
                outputHeight: settings.hoopHeight,
                textMasks,
              },
            }),
          });
          if (!res.ok) {
            if (currentTrace === traceCounter.current) setTraceError(`Tracing failed (${res.status}).`);
            return;
          }
          const data = await res.json();
          if (currentTrace !== traceCounter.current) return;
          if (data.success && data.result?.svg) {
            setTracedBaseSvg(data.result.svg);
          } else if (data.error) {
            if (currentTrace === traceCounter.current) setTraceError(data.error);
          }
        } catch (err) {
          console.warn('[embroidery trace] failed:', err);
          if (currentTrace === traceCounter.current) {
            setTraceError('Failed to process image. Check your connection and try again.');
          }
        }
      }

      if (currentTrace === traceCounter.current) setIsColorTracing(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageData, threadColorsKey, settings.hoopWidth, settings.hoopHeight, settings.stitchType, settings.artworkStyle, isOpen, textMaskKey]);

  // Run OCR text detection when a new image is loaded
  useEffect(() => {
    if (!imageData || !isOpen) return;
    let cancelled = false;

    // Get image dimensions for coordinate scaling later
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setOcrImageDims({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = imageData.startsWith('data:') ? imageData : `data:image/png;base64,${imageData}`;

    detectText(imageData)
      .then(result => {
        if (cancelled) return;
        if (result.regions.length > 0) {
          const regions = result.regions.map(r => ({
            ...r,
            fontId: defaultFontForText(r.text),
            sizeMode: 'auto' as const,
          }));
          setTextRegions(regions);
        }
      })
      .catch((err) => {
        console.warn('[text detection] OCR failed:', err);
      });

    return () => { cancelled = true; };
  }, [imageData, isOpen]);

  // Async-render the text overlay into mergedSvg. The displayed colorSvg is
  // derived above and falls back to tracedBaseSvg when no merged version exists
  // for the current trace, so the no-overlay case needs no effect work here.
  useEffect(() => {
    if (!tracedBaseSvg) return;
    if (!textReplaceEnabled || textRegions.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const vbMatch = tracedBaseSvg.match(/viewBox="([^"]*)"/);
        let scaleX = 1, scaleY = 1, vbH = 0;
        if (vbMatch && ocrImageDims) {
          const parts = vbMatch[1].split(/\s+/).map(Number);
          const vbW = parts[2];
          vbH = parts[3];
          scaleX = vbW / ocrImageDims.w;
          scaleY = vbH / ocrImageDims.h;
        }

        const textPathPromises = textRegions.map(r =>
          renderTextToSvgPaths({
            text: r.text,
            fontId: r.fontId ?? 'dancing-script',
            bbox: {
              x: r.bbox.x * scaleX,
              y: r.bbox.y * scaleY,
              width: r.bbox.width * scaleX,
              height: r.bbox.height * scaleY,
            },
            baseline: {
              x0: r.baseline.x0 * scaleX,
              y0: r.baseline.y0 * scaleY,
              x1: r.baseline.x1 * scaleX,
              y1: r.baseline.y1 * scaleY,
            },
            sizeMode: (r.sizeMode ?? 'auto') as 'auto' | 'small' | 'medium' | 'large',
            imageWidth: 0,
            imageHeight: 0,
          }),
        );
        const textPaths = await Promise.all(textPathPromises);
        if (cancelled) return;

        // Calculate how much to expand viewBox for regions below the image
        const maxBottom = Math.max(
          ...textRegions.map(r => (r.bbox.y + r.bbox.height) * scaleY),
        );
        const expandHeight = maxBottom > vbH ? Math.round(maxBottom - vbH + vbH * 0.03) : 0;

        setMergedSvg({
          for: tracedBaseSvg,
          svg: mergeSvgWithTextPaths(tracedBaseSvg, textPaths.join('\n'), expandHeight),
        });
      } catch (err) {
        console.warn('[text render] failed, using traced SVG as-is:', err);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracedBaseSvg, textReplaceEnabled, textRegionsKey, ocrImageDims]);

  if (defaultOpen && !prevDefaultOpen) {
    setIsOpen(true);
    setPrevDefaultOpen(defaultOpen);
  }

  const selectedFormat = EMBROIDERY_FORMAT_OPTIONS.find((option) => option.value === settings.targetFormat)
    ?? EMBROIDERY_FORMAT_OPTIONS[0];
  const selectedStitchType = STITCH_TYPE_OPTIONS.find((option) => option.value === settings.stitchType)
    ?? STITCH_TYPE_OPTIONS[0];

  const previewResult = useMemo(() => {
    const svg = colorSvg ?? svgContent;
    if (!svg) return null;
    return prepareEmbroiderySvg(svg, settings, fileName);
  }, [fileName, settings, colorSvg, svgContent]);

  const basePlan: StitchPlan | null = useMemo(() => {
    if (importedPlan) return importedPlan;
    // Prefer color-traced SVG for multi-color stitch preview
    const svgForDigitize = colorSvg ?? svgContent;
    if (!svgForDigitize) return null;
    return digitize(svgForDigitize, settings);
  }, [colorSvg, svgContent, settings, importedPlan]);

  // Apply user-edited thread colors to the plan's blocks.
  // When the user hasn't edited colors, skip remapping — the plan blocks already
  // have correct colors from the color-traced SVG. The old index-based mapping
  // broke when block colors (sorted by luminance) were in a different order than
  // the API-detected threadColors.
  const stitchPlan: StitchPlan | null = useMemo(() => {
    if (!basePlan) return null;
    if (!userEditedColors) return basePlan;
    const sc = singleThreadColor(settings.threadColors);
    if (sc) {
      if (basePlan.blocks.every((block) => block.color.toLowerCase() === sc.toLowerCase())) {
        return basePlan;
      }
      return {
        ...basePlan,
        blocks: basePlan.blocks.map(block => ({
          ...block,
          color: sc,
        })),
      };
    }

    const threadColors = validThreadColors(settings.threadColors);
    const uniqueColors = [...new Set(basePlan.blocks.map(b => b.color))];
    const colorMap = new Map<string, string>();
    uniqueColors.forEach((c, i) => {
      if (i < threadColors.length) {
        colorMap.set(c, threadColors[i]);
      }
    });
    // If no remapping needed, return as-is
    if (uniqueColors.every((c, i) => i >= threadColors.length || c.toLowerCase() === threadColors[i].toLowerCase())) {
      return basePlan;
    }
    return {
      ...basePlan,
      blocks: basePlan.blocks.map(block => ({
        ...block,
        color: colorMap.get(block.color) ?? block.color,
      })),
    };
  }, [basePlan, userEditedColors, settings.threadColors]);

  // Notify parent when stitch plan changes
  useEffect(() => {
    onStitchPlanChange?.(stitchPlan);
  }, [stitchPlan, onStitchPlanChange]);

  // Send color SVG to parent preview
  useEffect(() => {
    if (stitchPlan) {
      onColorSvgChange?.(stitchPlanToSvg(stitchPlan));
    } else {
      onColorSvgChange?.(colorSvg ?? null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorSvg, stitchPlan]);

  // Notify parent when fabric color changes
  useEffect(() => {
    onFabricColorChange?.(settings.fabricColor);
  }, [settings.fabricColor, onFabricColorChange]);

  const clearActivePreset = () => {
    setActivePreset(null);
    settingsBeforePreset.current = null;
    userEditedColorsBeforePreset.current = false;
  };

  const update = <K extends keyof EmbroiderySettings>(
    key: K,
    value: EmbroiderySettings[K],
  ) => {
    clearActivePreset();
    setSettings((current) => ({ ...current, [key]: value }));
    setLastResult(null);
  };

  const updateThreadColor = (index: number, color: string) => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map((threadColor, i) => (i === index ? color : threadColor)),
    }));
    setLastResult(null);
  };

  const addThreadColor = () => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: [...current.threadColors, '#6b7280'],
    }));
    setLastResult(null);
  };

  const removeThreadColor = (index: number) => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.filter((_, i) => i !== index),
    }));
    setLastResult(null);
  };

  const handlePaletteColorSelect = (index: number, hex: string, _thread: ThreadColor) => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map((c, i) => (i === index ? hex : c)),
    }));
    setLastResult(null);
  };

  const setAllThreadColors = (color: string) => {
    setUserEditedColors(true);
    clearActivePreset();
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map(() => color),
    }));
    setLastResult(null);
  };

  const applyPreset = (preset: EmbroideryPreset) => {
    if (activePreset === preset.label) {
      const previousSettings = settingsBeforePreset.current;
      const previousUserEditedColors = userEditedColorsBeforePreset.current;
      settingsBeforePreset.current = null;
      userEditedColorsBeforePreset.current = false;
      setUserEditedColors(previousUserEditedColors);
      setActivePreset(null);
      if (previousSettings) {
        setSettings(previousSettings);
      }
      setLastResult(null);
      return;
    }

    if (!activePreset) {
      settingsBeforePreset.current = settings;
      userEditedColorsBeforePreset.current = userEditedColors;
    }

    setUserEditedColors(true);
    userEditedStitchType.current = true;
    setActivePreset(preset.label);
    setSettings((current) => ({
      ...current,
      threadColors: [preset.threadColor],
      fabricColor: preset.fabricColor,
      stitchType: preset.stitchType,
      outlineOnly: preset.outlineOnly ?? false,
      rowSpacing: preset.rowSpacing,
      fillStitchLength: preset.fillStitchLength,
      pullCompensation: preset.pullCompensation,
    }));
    setLastResult(null);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    clearActivePreset();
    setImportStatus(null);
    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    const ext = file.name.split('.').pop()?.toLowerCase();

    try {
      let imported: StitchPlan | null = null;
      if (ext === 'pes') {
        imported = readPes(data);
      } else if (ext === 'dst') {
        imported = readDst(data);
      }
      if (imported) {
        setImportedPlan(imported);
        setImportStatus(`Imported ${file.name}: ${imported.stitchCount.toLocaleString()} stitches, ${imported.blocks.length} color(s)`);
        // Generate SVG from stitch data for the embroidery preview canvas
        onColorSvgChange?.(stitchPlanToSvg(imported));
      } else {
        setImportStatus('Unsupported file format.');
      }
    } catch {
      setImportStatus('Failed to read file — it may be corrupted or in an unsupported format.');
    }
    // Reset so re-uploading the same file works
    e.target.value = '';
  };

  const downloadInkstitchSvg = () => {
    const svg = colorSvg ?? svgContent;
    if (!svg) return;

    const result = prepareEmbroiderySvg(svg, settings, fileName);
    const blob = new Blob([result.svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeFileName(fileName)}-inkstitch.svg`;
    anchor.click();
    URL.revokeObjectURL(url);
    setLastResult(result);
  };

  const downloadMachineFile = () => {
    if (!stitchPlan) return;

    const encoded = encode(stitchPlan);
    let data: Uint8Array;
    let ext: string;
    let mimeType: string;

    switch (settings.targetFormat) {
      case 'dst':
        data = writeDst(encoded);
        ext = 'dst';
        mimeType = 'application/octet-stream';
        break;
      case 'jef':
        data = writeJef(encoded);
        ext = 'jef';
        mimeType = 'application/octet-stream';
        break;
      case 'vp3':
        data = writeVp3(encoded);
        ext = 'vp3';
        mimeType = 'application/octet-stream';
        break;
      case 'exp':
        data = writeExp(encoded);
        ext = 'exp';
        mimeType = 'application/octet-stream';
        break;
      default: {
        if (settings.pesVersion === 'v6') {
          const threads: PesThreadInfo[] = encoded.colors.map((hex) => ({
            description: hexToThreadName(hex),
          }));
          data = writePesV6(encoded, {
            designName: safeFileName(fileName),
            author: 'LaserTrace',
            threads,
          });
        } else {
          data = writePes(encoded);
        }
        ext = 'pes';
        mimeType = 'application/octet-stream';
        break;
      }
    }

    const blob = new Blob([data.buffer as ArrayBuffer], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeFileName(fileName)}.${ext}`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="border border-border-subtle rounded-xl overflow-hidden">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3 bg-background flex items-center justify-between hover:bg-accent-soft/30 transition-colors"
      >
        <h3 className="text-xs font-bold text-text-muted uppercase tracking-[0.12em]" style={{ fontFamily: 'var(--font-display)' }}>
          Embroidery Export (Ink/Stitch)
        </h3>
        <svg
          className={`w-4 h-4 text-text-muted transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="p-4 space-y-4 animate-slide-down">
          {/* Quick Presets */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">Presets</span>
            {EMBROIDERY_PRESETS.map((preset) => {
              const isActive = activePreset === preset.label;
              return (
                <button
                  key={preset.label}
                  onClick={() => applyPreset(preset)}
                  aria-pressed={isActive}
                  className={`px-2.5 py-1 text-[10px] font-semibold rounded-full border transition-all ${
                    isActive
                      ? 'border-accent bg-accent text-white shadow-inner'
                      : 'border-border-subtle hover:border-accent/50 hover:bg-accent-soft/20 text-text-secondary'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-4">
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Target Format
                </label>
                <select
                  value={settings.targetFormat}
                  onChange={(e) => update('targetFormat', e.target.value as EmbroideryFormat)}
                  className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                  aria-label="Target embroidery format"
                >
                  {EMBROIDERY_FORMAT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-text-muted mt-0.5">
                  {selectedFormat.machineHint}. Export the final .{settings.targetFormat} from Inkscape with Ink/Stitch.
                </p>
              </div>

              {settings.targetFormat === 'pes' && (
                <div>
                  <label className="text-xs font-medium text-text-secondary block mb-1">
                    PES Version
                  </label>
                  <select
                    value={settings.pesVersion ?? 'v1'}
                    onChange={(e) => update('pesVersion', e.target.value as 'v1' | 'v6')}
                    className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                    aria-label="PES file version"
                  >
                    <option value="v1">PES v1 (compatibility)</option>
                    <option value="v6">PES v6 (with design + thread names)</option>
                  </select>
                  <p className="text-[10px] text-text-muted mt-0.5">
                    v6 embeds the design name + thread labels for PE-Design and recent Brother machines. Stitch data is identical to v1.
                  </p>
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Stitch Plan
                </label>
                <select
                  value={settings.stitchType}
                  onChange={(e) => { userEditedStitchType.current = true; update('stitchType', e.target.value as EmbroiderySettings['stitchType']); }}
                  className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                  aria-label="Embroidery stitch plan"
                >
                  {STITCH_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-text-muted mt-0.5">{selectedStitchType.hint}</p>
                <label className="flex items-center gap-2 mt-2 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={settings.outlineOnly ?? false}
                    onChange={(e) => update('outlineOnly', e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-border-subtle text-accent focus:ring-accent/40 accent-indigo-500"
                  />
                  <span className="text-xs font-medium text-text-secondary group-hover:text-foreground transition-colors">
                    Highlights only
                  </span>
                </label>
                <p className="text-[10px] text-text-muted mt-0.5 ml-[22px]">
                  Stitch outlines and edges only — skip dense fill
                </p>
              </div>

              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">Hoop Size</label>
                <select
                  value={`${settings.hoopWidth}x${settings.hoopHeight}`}
                  onChange={(e) => {
                    const [w, h] = e.target.value.split('x').map(Number);
                    clearActivePreset();
                    setSettings(current => ({ ...current, hoopWidth: w, hoopHeight: h }));
                    setLastResult(null);
                  }}
                  className="w-full px-3 py-2 bg-background border border-border-subtle rounded-lg text-sm text-foreground"
                >
                  <option value="100x100">4 × 4 in — 100 × 100 mm</option>
                  <option value="130x130">5 × 5 in — 130 × 130 mm</option>
                  <option value="130x180">5 × 7 in — 130 × 180 mm</option>
                  <option value="160x260">6 × 10 in — 160 × 260 mm</option>
                  <option value="200x200">8 × 8 in — 200 × 200 mm</option>
                  <option value="200x300">8 × 12 in — 200 × 300 mm</option>
                  <option value="200x360">8 × 14 in — 200 × 360 mm</option>
                  <option value="240x360">9.5 × 14 in — 240 × 360 mm</option>
                  <option value="280x400">10⅝ × 16 in — 280 × 400 mm</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Artwork Style
                </label>
                <select
                  value={settings.artworkStyle}
                  onChange={(e) => {
                    const style = e.target.value as EmbroiderySettings['artworkStyle'];
                    if (style === 'line_art' && !userEditedStitchType.current && FILL_ONLY_TYPES.has(settings.stitchType)) {
                      setSettings(current => ({ ...current, artworkStyle: style, stitchType: 'outline_light_fill' }));
                    } else {
                      update('artworkStyle', style);
                    }
                  }}
                  className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
                  aria-label="Artwork style"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="line_art">Line art (outlines, text, clean drawings)</option>
                  <option value="logo">Logo / flat graphic (crisp regions)</option>
                  <option value="cartoon_render">Cartoon render / plush character</option>
                  <option value="shaded">Shaded / photo (detailed texture)</option>
                </select>
                <p className="text-[10px] text-text-muted mt-0.5">
                  {settings.artworkStyle === 'auto'
                    ? 'Automatically chooses line, logo, character, or shaded tracing.'
                    : settings.artworkStyle === 'line_art'
                    ? 'Centerline for outline stitches; fill tracing for filled lettering.'
                    : settings.artworkStyle === 'logo'
                    ? 'Keeps hard color edges and removes stray pixels.'
                    : settings.artworkStyle === 'cartoon_render'
                    ? 'Simplifies soft renders into larger stitchable color regions.'
                    : 'Keeps more source texture for detailed images and photos.'}
                </p>
              </div>

              <div>
                <span className="text-xs font-medium text-text-secondary block mb-2">Thread Colors</span>
                <div className="grid grid-cols-4 gap-2">
                  {settings.threadColors.map((color, index) => (
                    <div key={index} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-text-muted truncate" title={hexToThreadName(color)}>{hexToThreadName(color)}</span>
                        {settings.threadColors.length > 1 && (
                          <button
                            onClick={() => removeThreadColor(index)}
                            className="text-[10px] text-red-400 hover:text-red-600 transition-colors"
                            aria-label={`Remove thread color ${index + 1}`}
                          >
                            &times;
                          </button>
                        )}
                      </div>
                      <input
                        type="color"
                        value={color}
                        onChange={(e) => updateThreadColor(index, e.target.value)}
                        className="h-9 w-full rounded-lg border border-border-subtle bg-surface p-1"
                        aria-label={`Thread color ${index + 1}`}
                      />
                    </div>
                  ))}
                </div>
                {settings.threadColors.length < 12 && (
                  <button
                    onClick={addThreadColor}
                    className="mt-2 text-xs text-accent hover:text-accent-hover transition-colors"
                    aria-label="Add thread color"
                  >
                    + Add color
                  </button>
                )}
                <button
                  onClick={() => setShowPaletteSelector(true)}
                  className="mt-2 ml-3 text-xs text-accent hover:text-accent-hover transition-colors"
                  aria-label="Open thread palette"
                >
                  🎨 Thread Palette
                </button>

                <div className="mt-3 flex items-center gap-2">
                  <span className="text-[10px] text-text-muted whitespace-nowrap">Set all to</span>
                  <input
                    type="color"
                    value={settings.threadColors[0] ?? '#ffffff'}
                    onChange={(e) => setAllThreadColors(e.target.value)}
                    className="h-6 w-8 rounded border border-border-subtle bg-surface p-0.5 cursor-pointer"
                    aria-label="Set all thread colors"
                  />
                  {[
                    { color: '#ffffff', label: 'White' },
                    { color: '#f5f0e6', label: 'Ivory' },
                    { color: '#111827', label: 'Black' },
                    { color: '#c9b77d', label: 'Gold' },
                  ].map(({ color, label }) => (
                    <button
                      key={color}
                      onClick={() => setAllThreadColors(color)}
                      className="w-5 h-5 rounded-full border-2 border-border-subtle hover:border-accent/50 transition-all"
                      style={{ backgroundColor: color }}
                      title={`All ${label}`}
                      aria-label={`Set all threads to ${label}`}
                    />
                  ))}
                </div>
              </div>

              {/* Fabric Color — preview background */}
              <div>
                <span className="text-xs font-medium text-text-secondary block mb-1">Fabric Color</span>
                <p className="text-[10px] text-text-muted mb-2">Set to match your fabric so the preview is accurate (e.g. dark for white-on-white embroidery)</p>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={settings.fabricColor}
                    onChange={(e) => update('fabricColor', e.target.value)}
                    className="h-8 w-12 rounded-lg border border-border-subtle bg-surface p-0.5"
                    aria-label="Fabric color"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { color: '#ede8df', label: 'Natural' },
                      { color: '#ffffff', label: 'White' },
                      { color: '#1e293b', label: 'Navy' },
                      { color: '#111827', label: 'Black' },
                      { color: '#991b1b', label: 'Burgundy' },
                      { color: '#f5f5dc', label: 'Cream' },
                      { color: '#d4c5a9', label: 'Khaki' },
                      { color: '#6b7280', label: 'Gray' },
                    ].map(({ color, label }) => (
                      <button
                        key={color}
                        onClick={() => update('fabricColor', color)}
                        className={`w-6 h-6 rounded-full border-2 transition-all ${settings.fabricColor === color ? 'border-accent scale-110' : 'border-border-subtle hover:border-accent/50'}`}
                        style={{ backgroundColor: color }}
                        title={label}
                        aria-label={`${label} fabric`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {settings.stitchType === 'running_stitch' ? (
                <NumberField
                  label="Running Stitch Length (mm)"
                  value={settings.runningStitchLength}
                  min={0.5}
                  max={8}
                  step={0.1}
                  onChange={(value) => update('runningStitchLength', value)}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <NumberField
                    label="Max Stitch (mm)"
                    value={settings.fillStitchLength}
                    min={0.5}
                    max={8}
                    step={0.1}
                    onChange={(value) => update('fillStitchLength', value)}
                  />
                  <NumberField
                    label="Row Spacing (mm)"
                    value={settings.rowSpacing}
                    min={0.1}
                    max={3}
                    step={0.05}
                    onChange={(value) => update('rowSpacing', value)}
                  />
                  <NumberField
                    label="Pull Comp. (mm)"
                    value={settings.pullCompensation}
                    min={0}
                    max={2}
                    step={0.05}
                    onChange={(value) => update('pullCompensation', value)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Text Overlay Panel */}
          <TextEditor
            regions={textRegions}
            enabled={textReplaceEnabled}
            onRegionsChange={setTextRegions}
            onEnabledChange={setTextReplaceEnabled}
            imageDims={ocrImageDims}
            imageData={imageData}
          />

          <div className="rounded-lg border border-border-subtle bg-background p-3 text-xs text-text-secondary">
            <div className="flex items-center gap-3 mb-2">
              <button
                onClick={() => setExportMode('direct')}
                className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${exportMode === 'direct' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300' : 'text-text-muted hover:text-foreground'}`}
              >
                Direct Export
              </button>
              <button
                onClick={() => setExportMode('handoff')}
                className={`text-xs font-semibold px-2 py-1 rounded transition-colors ${exportMode === 'handoff' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300' : 'text-text-muted hover:text-foreground'}`}
              >
                Ink/Stitch Handoff
              </button>
            </div>
            {exportMode === 'direct' ? (
              <p className="text-text-muted">
                Download a machine-ready .{settings.targetFormat} file directly.
                {!['pes', 'dst', 'jef', 'vp3', 'exp'].includes(settings.targetFormat) && (
                  <span className="block mt-1 text-amber-600 dark:text-amber-400">
                    Direct export supports PES, DST, JEF, VP3, and EXP. For .{settings.targetFormat}, use Ink/Stitch Handoff mode.
                  </span>
                )}
              </p>
            ) : (
              <>
                <p className="font-semibold text-foreground">Ink/Stitch handoff</p>
                <ol className="mt-2 list-decimal list-inside space-y-1">
                  <li>Download the Ink/Stitch SVG from this panel.</li>
                  <li>Open it in Inkscape with Ink/Stitch installed.</li>
                  <li>Run Extensions &gt; Ink/Stitch &gt; Params, preview, then save a copy as .{settings.targetFormat}.</li>
                </ol>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-text-muted">
                  <a
                    href="https://github.com/inkstitch/inkstitch/releases/tag/v3.2.2"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-accent transition-colors"
                  >
                    Ink/Stitch v3.2.2
                  </a>
                  <a
                    href="https://inkstitch.org/docs/file-formats/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-accent transition-colors"
                  >
                    Supported formats
                  </a>
                </div>
              </>
            )}
          </div>

          {traceError && (
            <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-800/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              {traceError}
            </div>
          )}

          {exportMode === 'direct' && (
            isColorTracing ? (
              <div className="flex items-center justify-center h-[60px] rounded-lg border border-border-subtle bg-white">
                <p className="text-sm text-text-muted animate-pulse">Tracing colors…</p>
              </div>
            ) : colorSvg ? (
              <div className="space-y-2">
                {stitchPlan && (
                  <div className="flex flex-wrap items-center gap-3 text-[10px] text-text-muted font-mono">
                    <span>{stitchPlan.stitchCount.toLocaleString()} stitches</span>
                    <span>{stitchPlan.colorChanges} color changes</span>
                    <span>{stitchPlan.width.toFixed(1)} &times; {stitchPlan.height.toFixed(1)} mm</span>
                  </div>
                )}
                {stitchPlan && (
                  <div className="flex flex-wrap gap-2 mt-1">
                    {stitchPlan.blocks.map((block, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-[10px] text-text-muted">
                        <span className="w-3 h-3 rounded-sm border border-border-subtle" style={{ backgroundColor: block.color }} />
                        <span>{block.stitches.length.toLocaleString()} stitches</span>
                      </div>
                    ))}
                  </div>
                )}
                {stitchPlan && (
                  <div className="mt-2">
                    <button
                      onClick={() => setShowAnimated(!showAnimated)}
                      className="text-xs text-accent hover:text-accent-hover transition-colors"
                    >
                      {showAnimated ? 'Hide' : 'Show'} Animated Preview
                    </button>
                    {showAnimated && <AnimatedStitchPreview plan={stitchPlan} />}
                  </div>
                )}
              </div>
            ) : (
              <>
                {stitchPlan && (
                  <div className="mt-2">
                    <button
                      onClick={() => setShowAnimated(!showAnimated)}
                      className="text-xs text-accent hover:text-accent-hover transition-colors"
                    >
                      {showAnimated ? 'Hide' : 'Show'} Animated Preview
                    </button>
                    {showAnimated && <AnimatedStitchPreview plan={stitchPlan} />}
                  </div>
                )}
              </>
            )
          )}

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            {exportMode === 'direct' ? (
              <button
                onClick={downloadMachineFile}
                disabled={!stitchPlan}
                className="btn-lift px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 rounded-lg"
                aria-label={`Download ${['pes','dst','jef','vp3','exp'].includes(settings.targetFormat) ? settings.targetFormat.toUpperCase() : 'PES'} file`}
              >
                Download .{['pes','dst','jef','vp3','exp'].includes(settings.targetFormat) ? settings.targetFormat : 'pes'}
              </button>
            ) : (
              <button
                onClick={downloadInkstitchSvg}
                disabled={!svgContent && !colorSvg}
                className="btn-lift px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-400 rounded-lg"
                aria-label="Download Ink/Stitch SVG"
              >
                Download Ink/Stitch SVG
              </button>
            )}
            {previewResult && (
              <span className="text-xs text-text-muted font-mono">
                {previewResult.pathCount} embroidery paths &rarr; .{settings.targetFormat}
              </span>
            )}
          </div>

          {lastResult && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">
              Ink/Stitch handoff SVG generated with {lastResult.pathCount} paths.
            </p>
          )}

          {/* Import PES/DST file */}
          <div className="mt-4 pt-4 border-t border-border-subtle">
            <label className="text-xs font-medium text-text-secondary block mb-2">Import Embroidery File</label>
            <div className="flex items-center gap-2">
              <input
                type="file"
                accept=".pes,.dst"
                onChange={handleImportFile}
                className="text-xs text-text-muted file:mr-2 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-surface file:text-foreground hover:file:bg-surface-hover"
                aria-label="Import PES or DST file"
              />
              {importedPlan && (
                <button
                  onClick={() => { setImportedPlan(null); setImportStatus(null); onColorSvgChange?.(colorSvg ?? null); }}
                  className="text-[10px] text-red-500 hover:text-red-700 transition-colors whitespace-nowrap"
                >
                  Clear import
                </button>
              )}
            </div>
            <p className="text-[10px] text-text-muted mt-1">Supported: .pes, .dst</p>
            {importStatus && (
              <p className={`text-[10px] mt-1 ${importStatus.startsWith('Failed') || importStatus.startsWith('Unsupported') ? 'text-red-500' : 'text-emerald-600'}`}>
                {importStatus}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Thread Palette Selector Modal */}
      {showPaletteSelector && (
        <ThreadPaletteSelector
          currentColors={settings.threadColors}
          onColorSelect={handlePaletteColorSelect}
          onClose={() => setShowPaletteSelector(false)}
        />
      )}
    </div>
  );
}
