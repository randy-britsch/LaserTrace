'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { prepareEmbroiderySvg } from '@/lib/embroidery';
import { digitize, stitchPlanToSvg, type StitchPlan } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { writePes } from '@/lib/processing/pes-writer';
import { writeDst } from '@/lib/processing/dst-writer';
import { writeJef } from '@/lib/processing/jef-writer';
import { writeVp3 } from '@/lib/processing/vp3-writer';
import { writeExp } from '@/lib/processing/exp-writer';
import { readPes, readDst } from '@/lib/processing/embroidery-reader';
import { generateEdgeStitches } from '@/lib/processing/edge-stitches';
import { STITCH as STITCH_CMD, JUMP as JUMP_CMD, TRIM as TRIM_CMD } from '@/lib/processing/stitch';
import AnimatedStitchPreview from './AnimatedStitchPreview';
import ThreadPaletteSelector from './ThreadPaletteSelector';

import type { ThreadColor } from '@/lib/processing/thread-palettes';
import {
  DEFAULT_EMBROIDERY_SETTINGS,
  EMBROIDERY_FORMAT_OPTIONS,
} from '@/lib/types';
import type {
  EmbroideryFormat,
  EmbroiderySettings,
  EmbroideryStitchType,
} from '@/lib/types';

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

// Comprehensive thread color names sourced from Brother Embroidery and Madeira Rayon palettes
const THREAD_COLOR_NAMES: [string, number, number, number][] = [
  // ── Whites & Creams ──
  ['White', 240, 240, 240],
  ['Bright White', 227, 229, 251],
  ['Natural White', 233, 231, 231],
  ['Ivory', 205, 186, 166],
  ['Linen', 254, 227, 197],
  ['Cream', 212, 177, 143],
  ['Cream Yellow', 255, 240, 141],
  ['Cream Brown', 255, 255, 179],
  ['Ecru', 220, 199, 179],
  ['Tusk', 237, 224, 191],
  ['Celery', 233, 222, 186],
  ['Beige', 239, 227, 185],
  ['Seashell', 204, 186, 164],
  ['Aspen White', 220, 210, 189],
  ['Wheat', 244, 218, 171],
  ['Pale Yellow', 237, 206, 136],
  // ── Yellows ──
  ['Lemon Yellow', 240, 249, 112],
  ['Lemon', 243, 218, 104],
  ['Yellow', 255, 255, 0],
  ['Canary', 255, 188, 22],
  ['Daffodil', 255, 199, 29],
  ['Sunshine', 240, 221, 166],
  ['Star Gold', 250, 199, 75],
  ['Moonbeam', 250, 206, 90],
  ['Harvest Gold', 255, 217, 17],
  ['Pollen Gold', 205, 129, 38],
  ['Deep Gold', 232, 169, 0],
  ['Gold', 218, 175, 32],
  ['Brass', 186, 152, 0],
  ['Old Gold', 185, 150, 50],
  ['Bullion', 169, 121, 42],
  ['Scholastic', 240, 166, 83],
  // ── Oranges ──
  ['Orange', 254, 186, 53],
  ['Pumpkin', 254, 179, 67],
  ['Tangerine', 254, 158, 50],
  ['Mango', 229, 120, 33],
  ['Paprika', 237, 83, 42],
  ['Vermilion', 254, 55, 15],
  ['Burnt Orange', 200, 90, 15],
  ['Sunkist', 221, 56, 35],
  ['Rust', 170, 65, 10],
  ['Merit Gold', 244, 140, 13],
  ['Chamois', 245, 158, 101],
  ['Buff Orange', 213, 141, 100],
  ['Toast', 205, 122, 78],
  // ── Peach / Flesh ──
  ['Peach', 244, 188, 172],
  ['Flesh Pink', 233, 172, 165],
  ['Opaline', 239, 178, 150],
  ['Rosewater', 238, 209, 202],
  ['Desert Bloom', 234, 149, 149],
  ['Flamingo', 247, 136, 125],
  ['Arctic Ice', 250, 137, 114],
  ['Glow', 228, 186, 130],
  ['Impala', 219, 162, 114],
  ['Alesan', 220, 186, 165],
  // ── Reds ──
  ['Bright Red', 237, 23, 31],
  ['Scarlet', 218, 71, 81],
  ['Saffron', 212, 39, 39],
  ['Tuxedo Red', 190, 20, 34],
  ['Foxy Red', 182, 15, 47],
  ['Cardinal Red', 180, 20, 30],
  ['Red Berry', 161, 40, 49],
  ['Coral', 225, 84, 69],
  ['Dark Rust', 204, 75, 109],
  ['Atom Red', 159, 35, 63],
  ['Carmine', 247, 56, 102],
  // ── Pinks ──
  ['Salmon Pink', 252, 187, 196],
  ['Pink Mist', 235, 197, 192],
  ['Crystal Pink', 239, 187, 193],
  ['Orchid Pink', 238, 178, 188],
  ['Emily Pink', 234, 149, 149],
  ['Dusty Rose', 233, 139, 163],
  ['Petal Pink', 225, 146, 184],
  ['Shell Pink', 232, 98, 118],
  ['Hot Pink', 255, 60, 140],
  ['Pink Icing', 225, 117, 120],
  ['Light Pink', 255, 182, 193],
  ['Bisque', 234, 186, 186],
  ['Deep Rose', 246, 74, 138],
  ['Begonia', 212, 98, 142],
  ['Wild Pink', 214, 99, 153],
  // ── Magentas / Fuchsia ──
  ['Dark Fuchsia', 199, 1, 86],
  ['Magenta', 145, 54, 151],
  ['Wildfire', 186, 48, 81],
  ['Cerise', 216, 70, 96],
  ['Cherrystone', 156, 31, 84],
  ['Dark Pink', 183, 24, 85],
  ['Cabernet', 140, 40, 66],
  ['Hot Peony', 149, 60, 115],
  // ── Burgundy / Wine / Maroon ──
  ['Maroon', 110, 20, 30],
  ['Burgundy', 128, 0, 32],
  ['Warm Wine', 96, 44, 49],
  ['Wine', 97, 37, 51],
  ['Cranberry', 141, 49, 82],
  ['Dark Maroon', 101, 61, 71],
  ['Amber Red', 181, 76, 100],
  ['Brushed Burgundy', 115, 46, 74],
  ['K.A. Bronze', 164, 100, 98],
  // ── Purples ──
  ['Lavender', 178, 175, 212],
  ['Light Lilac', 228, 154, 203],
  ['Lilac', 145, 95, 172],
  ['Wistaria Violet', 104, 106, 176],
  ['Violet', 106, 28, 138],
  ['Purple', 78, 41, 144],
  ['Royal Purple', 119, 1, 118],
  ['Deep Purple', 72, 20, 110],
  ['Purple Accent', 83, 70, 128],
  ['Purple Shadow', 78, 53, 104],
  ['Mulberry', 110, 73, 129],
  ['Iris', 129, 108, 157],
  ['Pastel Lilac', 147, 157, 195],
  ['Sterling', 126, 120, 151],
  ['Thistle', 147, 140, 158],
  ['Light Grape', 116, 103, 126],
  ['Medium Purple', 90, 64, 92],
  ['Pale Purple', 60, 125, 158],
  ['Rose Dust', 154, 104, 142],
  ['Plum', 78, 42, 54],
  ['Blackberry', 78, 69, 100],
  // ── Blues ──
  ['Light Blue', 168, 222, 235],
  ['Baby Blue', 132, 168, 200],
  ['Sky Blue', 37, 132, 187],
  ['Cadet Blue', 154, 186, 202],
  ['Corn Flower', 75, 107, 175],
  ['Caribbean Blue', 90, 137, 170],
  ['Dolphin Blue', 46, 137, 189],
  ['Electric Blue', 9, 91, 166],
  ['Royal Blue', 30, 68, 130],
  ['Baltic Blue', 0, 129, 182],
  ['Ocean Blue', 0, 109, 167],
  ['Prussian Blue', 14, 31, 124],
  ['Peacock Blue', 14, 74, 118],
  ['Fire Blue', 0, 85, 146],
  ['Blue Ink', 35, 61, 91],
  ['Jamie Blue', 43, 83, 146],
  ['Blue Suede', 35, 72, 119],
  ['Ultramarine', 11, 61, 145],
  ['Navy', 44, 53, 107],
  ['Light Navy', 51, 60, 83],
  ['Midnight', 15, 15, 55],
  ['Dark Navy', 42, 46, 54],
  ['Blue Ribbon', 42, 55, 74],
  ['Salem Blue', 35, 77, 103],
  ['Slate Blue', 79, 107, 128],
  ['Country Blue', 118, 145, 161],
  ['Ice Blue', 149, 181, 207],
  ['Lake Blue', 71, 89, 110],
  ['Wonder Blue', 76, 114, 131],
  ['Illusion Blue', 172, 191, 203],
  ['Pale Blue', 136, 187, 207],
  ['Ozone', 89, 154, 181],
  ['Cosmic Sky', 121, 145, 183],
  ['Dawn Blue', 207, 205, 202],
  ['Blue Gray', 128, 151, 158],
  ['Purple Cloud', 121, 129, 145],
  ['Deep Windsor', 31, 63, 74],
  ['Billowing Sail', 224, 228, 255],
  // ── Teals / Aquas ──
  ['Teal Green', 0, 135, 119],
  ['Aquamarine', 0, 169, 194],
  ['Indian Ocean Blue', 27, 187, 201],
  ['Periwinkle', 0, 179, 201],
  ['Basic Turquoise', 108, 169, 178],
  ['Capri', 70, 152, 165],
  ['Mallard Blue', 0, 100, 115],
  ['Dark Aqua Green', 0, 112, 128],
  ['Imperial Aqua', 57, 116, 116],
  ['Brite Jade', 0, 134, 122],
  ['Aqua Pearl', 0, 185, 172],
  ['Seafrost', 134, 204, 191],
  ['Bleached Aqua', 175, 210, 192],
  ['Sprite', 163, 188, 184],
  ['Light Aqua', 142, 196, 195],
  ['Deep Atlantic', 55, 91, 99],
  ['Blue Spruce', 21, 75, 75],
  ['Seafoam', 43, 159, 132],
  ['Peppermint', 0, 147, 109],
  ['Bluestone', 56, 168, 125],
  ['Blue Surf', 88, 135, 115],
  // ── Greens ──
  ['Fresh Green', 227, 243, 91],
  ['Lime Green', 112, 188, 31],
  ['Neon Green', 113, 172, 107],
  ['Sharp Green', 150, 168, 78],
  ['Leaf Green', 102, 186, 73],
  ['Mint Green', 158, 214, 125],
  ['Mint', 158, 189, 162],
  ['Seacrest', 168, 221, 196],
  ['Moss Green', 47, 126, 32],
  ['Kelly Green', 0, 160, 50],
  ['Emerald', 69, 150, 69],
  ['Emerald Green', 0, 103, 62],
  ['Harvest Green', 14, 161, 70],
  ['Vibrant Green', 0, 145, 76],
  ['Deep Green', 0, 56, 34],
  ['Dark Green', 0, 112, 71],
  ['Green Forest', 0, 98, 83],
  ['Forest Green', 34, 100, 34],
  ['Holly', 52, 77, 59],
  ['Evergreen', 35, 79, 59],
  ['Dark Army Green', 54, 64, 51],
  ['Olive Green', 19, 43, 26],
  ['Dark Olive', 67, 86, 7],
  ['Olive', 110, 117, 50],
  ['Meadow', 90, 110, 41],
  ['Medium Green', 141, 153, 73],
  ['Green Dust', 123, 149, 83],
  ['Spruce', 111, 160, 77],
  ['Pale Green', 143, 195, 180],
  ['Pastel Green', 190, 209, 178],
  ['Lime Cream', 193, 197, 150],
  ['Green Haze', 182, 175, 124],
  ['Silver Fern', 171, 163, 126],
  ['Crescent Moon', 151, 140, 84],
  ['Pebblestone', 219, 224, 140],
  ['Harbor Green', 106, 122, 106],
  ['Mitchell Green', 61, 73, 63],
  ['Water Lily', 81, 97, 80],
  ['Hedge', 65, 65, 55],
  ['Green Bay', 20, 90, 74],
  ['Sage', 145, 163, 115],
  ['Pussywillow Gray', 153, 154, 135],
  ['Pale Gray Green', 167, 165, 149],
  ['Arcadian Green', 123, 121, 102],
  ['Desert Cactus', 119, 107, 76],
  ['Tamarack', 128, 128, 51],
  ['Autumn Green', 146, 112, 56],
  // ── Browns ──
  ['Light Brown', 178, 118, 36],
  ['Light Bronze', 174, 125, 90],
  ['Almond', 194, 121, 63],
  ['Candied Ginger', 167, 140, 97],
  ['Khaki', 208, 166, 96],
  ['Tan', 210, 180, 140],
  ['Camel', 193, 154, 107],
  ['Amber Beige', 193, 153, 136],
  ['Rose Beige', 181, 153, 161],
  ['Taupe', 162, 144, 130],
  ['Wicker', 158, 105, 71],
  ['Fawn', 160, 113, 85],
  ['Tawny Birch', 172, 131, 122],
  ['Mahogany Rose', 173, 114, 107],
  ['Sirocco', 175, 127, 86],
  ['Light Cocoa', 132, 106, 87],
  ['Mushroom', 121, 67, 55],
  ['Brown', 139, 90, 43],
  ['Russet Brown', 125, 111, 0],
  ['Reddish Brown', 209, 92, 0],
  ['Clay Brown', 209, 84, 0],
  ['Dark Brown', 119, 77, 77],
  ['Chocolate', 93, 55, 23],
  ['Egyptian Brown', 66, 55, 52],
  ['Espresso', 73, 57, 55],
  ['Dark Sepia', 89, 48, 50],
  ['Dark Coffee', 42, 19, 1],
  ['Olive Drab', 171, 143, 106],
  ['Earthen Tan', 121, 93, 60],
  ['String', 139, 121, 108],
  ['Beige Thread', 143, 113, 84],
  ['Shadow Gray', 152, 125, 110],
  ['Fungi', 97, 78, 63],
  // ── Grays ──
  ['Platinum', 179, 166, 151],
  ['Palest Ivory', 199, 201, 198],
  ['Pearl Gray', 188, 188, 184],
  ['White Sand', 184, 181, 175],
  ['Silver Moon', 187, 197, 206],
  ['Sea Mist', 210, 185, 157],
  ['Warm Gray', 216, 204, 198],
  ['Vapor', 194, 196, 191],
  ['Whisper Grey', 163, 175, 179],
  ['Traditional Gray', 169, 175, 178],
  ['Pale Silver', 163, 175, 179],
  ['Silver', 168, 168, 168],
  ['Banner Gray', 137, 145, 147],
  ['Light Grey', 192, 192, 192],
  ['Moon Mist', 122, 121, 118],
  ['Medium Grey', 94, 96, 94],
  ['Grey', 135, 135, 135],
  ['Metal', 110, 116, 123],
  ['Gull', 83, 90, 99],
  ['Pewter', 79, 85, 86],
  ['Charcoal', 114, 105, 103],
  ['Twilight', 87, 82, 81],
  ['Dark Grey', 59, 63, 69],
  ['Dark Gray', 41, 49, 51],
  ['Light Midnight', 64, 73, 95],
  ['Black', 0, 0, 0],
  ['Ruby Black', 40, 42, 44],
  ['Sapphire Black', 43, 43, 48],
  ['Diamond Black', 41, 40, 42],
];

function hexToThreadName(hex: string): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);

  let bestName = 'Custom';
  let bestDist = Infinity;
  for (const [name, cr, cg, cb] of THREAD_COLOR_NAMES) {
    const dist = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestName = name;
    }
  }
  return bestName;
}

const THREAD_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function normalizeThreadColor(color: string): string | null {
  const trimmed = color.trim();
  return THREAD_COLOR_RE.test(trimmed) ? trimmed : null;
}

function validThreadColors(colors: string[]): string[] {
  return colors
    .map(normalizeThreadColor)
    .filter((color): color is string => color != null);
}

function singleThreadColor(colors: string[]): string | null {
  const validColors = validThreadColors(colors);
  if (validColors.length === 0) return null;

  const first = validColors[0].toLowerCase();
  return validColors.every((color) => color.toLowerCase() === first) ? validColors[0] : null;
}

function hasMultipleThreadColors(colors: string[]): boolean {
  return new Set(validThreadColors(colors).map((color) => color.toLowerCase())).size > 1;
}

const STITCH_TYPE_OPTIONS: { value: EmbroideryStitchType; label: string; hint: string }[] = [
  {
    value: 'running_stitch',
    label: 'Running stitch outlines',
    hint: 'Best for line art, sketch artwork, redwork, and simple outlines.',
  },
  {
    value: 'auto_fill',
    label: 'Auto-fill shapes',
    hint: 'Best for closed logo shapes and filled patches after tracing in Filled mode.',
  },
  {
    value: 'auto_fill_outline',
    label: 'Fill + satin outline',
    hint: 'Auto-fill with raised satin borders — ideal for white-on-white and tone-on-tone embroidery.',
  },
  {
    value: 'satin_column',
    label: 'Satin column',
    hint: 'Dense zigzag stitch for borders, letters, and narrow shapes.',
  },
  {
    value: 'bean_stitch',
    label: 'Bean stitch (triple)',
    hint: 'Triple-run for bold outlines — each stitch is sewn forward, back, and forward.',
  },
  {
    value: 'zigzag',
    label: 'Zigzag',
    hint: 'Simple zigzag stitch for appliqué edges or decorative fills.',
  },
  {
    value: 'contour_fill',
    label: 'Contour fill',
    hint: 'Fill that follows the shape outline inward (spiral offset).',
  },
  {
    value: 'circular_fill',
    label: 'Circular fill',
    hint: 'Concentric circles from the center outward — great for round shapes.',
  },
  {
    value: 'meander_fill',
    label: 'Meander fill',
    hint: 'Organic serpentine fill — good for texture and quilting-style patterns.',
  },
];

export default function EmbroideryExport({ svgContent, imageData, fileName = 'design', defaultOpen = false, initialPlan, onColorSvgChange, onStitchPlanChange, onProcessingChange, onFabricColorChange }: EmbroideryExportProps) {
  const [settings, setSettings] = useState<EmbroiderySettings>(DEFAULT_EMBROIDERY_SETTINGS);
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [lastResult, setLastResult] = useState<ReturnType<typeof prepareEmbroiderySvg> | null>(null);
  const [prevDefaultOpen, setPrevDefaultOpen] = useState(defaultOpen);
  const [exportMode, setExportMode] = useState<'direct' | 'handoff'>('direct');
  const [colorSvg, _setColorSvg] = useState<string | null>(null);
  const [isColorTracing, _setIsColorTracing] = useState(false);
  const [showPaletteSelector, setShowPaletteSelector] = useState(false);
  const [showAnimated, setShowAnimated] = useState(false);
  const [importedPlan, setImportedPlan] = useState<StitchPlan | null>(initialPlan ?? null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [edgeStitchData, setEdgeStitchData] = useState<{ stitches: { x: number; y: number; cmd: number }[]; width: number; height: number } | null>(null);

  // Sync thread colors from imported plan into settings
  useEffect(() => {
    if (importedPlan) {
      const uniqueColors = [...new Set(importedPlan.blocks.map(b => b.color))];
      if (uniqueColors.length > 0) {
        setSettings(current => ({ ...current, threadColors: uniqueColors }));
      }
    }
  }, [importedPlan]);

  // Wrap setIsColorTracing to notify parent
  const setIsColorTracing = (v: boolean) => {
    _setIsColorTracing(v);
    onProcessingChange?.(v);
  };

  // Wrap setColorSvg to store raw value (preview injection happens in useEffect)
  const setColorSvg = (svg: string | null) => {
    _setColorSvg(svg);
  };
  const userEditedColors = useRef(false);
  const traceCounter = useRef(0);
  // Serialize threadColors for stable dependency
  const threadColorsKey = settings.threadColors.join(',');

  // Fetch color-traced SVG — auto-detects colors on first call for a new image
  useEffect(() => {
    if (!imageData || !isOpen) {
      setColorSvg(null);
      return;
    }

    const currentTrace = ++traceCounter.current;
    setIsColorTracing(true);

    // Only constrain tracing when the user selected multiple thread colors.
    // Single-color tone-on-tone presets should keep auto-detected image regions,
    // then remap the final stitch plan to one thread color.
    const body: Record<string, unknown> = {
      imageData,
      hoopWidth: settings.hoopWidth,
      hoopHeight: settings.hoopHeight,
    };
    if (userEditedColors.current && hasMultipleThreadColors(settings.threadColors)) {
      body.threadColors = settings.threadColors;
    }

    fetch('/api/color-trace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
      .then(res => res.json())
      .then(data => {
        if (currentTrace !== traceCounter.current) return;
        if (data.success) {
          setColorSvg(data.svg);
          if (data.detectedColors?.length > 0 && !userEditedColors.current) {
            setSettings(current => ({ ...current, threadColors: data.detectedColors }));
          }
        }
      })
      .catch(() => { /* fall back to monochrome */ })
      .finally(() => {
        if (currentTrace === traceCounter.current) setIsColorTracing(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageData, threadColorsKey, settings.hoopWidth, settings.hoopHeight, isOpen]);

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

  // Edge stitches disabled — OutlineOnlyElement generates outlines directly
  // from SVG paths. The Sobel overlay created a duplicate larger outline.
  useEffect(() => {
    setEdgeStitchData(null);
  }, [settings.outlineOnly, imageData]);

  // Merge edge stitches into the base plan (maps pixel coords → plan mm coords)
  const enrichedPlan: StitchPlan | null = useMemo(() => {
    if (!basePlan) return null;
    if (!edgeStitchData || edgeStitchData.stitches.length === 0) return basePlan;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const block of basePlan.blocks) {
      for (const s of block.stitches) {
        if (s.x < minX) minX = s.x;
        if (s.y < minY) minY = s.y;
        if (s.x > maxX) maxX = s.x;
        if (s.y > maxY) maxY = s.y;
      }
    }
    const planW = (maxX - minX) || 1;
    const planH = (maxY - minY) || 1;
    const scX = planW / (edgeStitchData.width || 1);
    const scY = planH / (edgeStitchData.height || 1);

    const mapped = edgeStitchData.stitches.map(s => ({
      x: minX + s.x * scX,
      y: minY + s.y * scY,
      cmd: s.cmd,
    }));

    const edgeBlock = {
      stitches: mapped,
      color: basePlan.blocks[0]?.color ?? '#000000',
    };
    const edgeStitchCount = mapped.filter(s => s.cmd === STITCH_CMD).length;

    return {
      ...basePlan,
      blocks: [...basePlan.blocks, edgeBlock],
      stitchCount: basePlan.stitchCount + edgeStitchCount,
    };
  }, [basePlan, edgeStitchData]);

  // Apply user-edited thread colors to the plan's blocks.
  // When the user hasn't edited colors, skip remapping — the plan blocks already
  // have correct colors from the color-traced SVG. The old index-based mapping
  // broke when block colors (sorted by luminance) were in a different order than
  // the API-detected threadColors.
  const stitchPlan: StitchPlan | null = useMemo(() => {
    if (!enrichedPlan) return null;
    if (!userEditedColors.current) return enrichedPlan;
    const singleColor = singleThreadColor(settings.threadColors);
    if (singleColor) {
      if (enrichedPlan.blocks.every((block) => block.color.toLowerCase() === singleColor.toLowerCase())) {
        return enrichedPlan;
      }
      return {
        ...enrichedPlan,
        blocks: enrichedPlan.blocks.map(block => ({
          ...block,
          color: singleColor,
        })),
      };
    }

    const threadColors = validThreadColors(settings.threadColors);
    const uniqueColors = [...new Set(enrichedPlan.blocks.map(b => b.color))];
    const colorMap = new Map<string, string>();
    uniqueColors.forEach((c, i) => {
      if (i < threadColors.length) {
        colorMap.set(c, threadColors[i]);
      }
    });
    // If no remapping needed, return as-is
    if (uniqueColors.every((c, i) => i >= threadColors.length || c.toLowerCase() === threadColors[i].toLowerCase())) {
      return enrichedPlan;
    }
    return {
      ...enrichedPlan,
      blocks: enrichedPlan.blocks.map(block => ({
        ...block,
        color: colorMap.get(block.color) ?? block.color,
      })),
    };
  }, [enrichedPlan, settings.threadColors]);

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

  const update = <K extends keyof EmbroiderySettings>(
    key: K,
    value: EmbroiderySettings[K],
  ) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setLastResult(null);
  };

  const updateThreadColor = (index: number, color: string) => {
    userEditedColors.current = true;
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map((threadColor, i) => (i === index ? color : threadColor)),
    }));
    setLastResult(null);
  };

  const addThreadColor = () => {
    userEditedColors.current = true;
    setSettings((current) => ({
      ...current,
      threadColors: [...current.threadColors, '#6b7280'],
    }));
    setLastResult(null);
  };

  const removeThreadColor = (index: number) => {
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.filter((_, i) => i !== index),
    }));
    setLastResult(null);
  };

  const handlePaletteColorSelect = (index: number, hex: string, _thread: ThreadColor) => {
    userEditedColors.current = true;
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map((c, i) => (i === index ? hex : c)),
    }));
    setLastResult(null);
  };

  const setAllThreadColors = (color: string) => {
    userEditedColors.current = true;
    setSettings((current) => ({
      ...current,
      threadColors: current.threadColors.map(() => color),
    }));
    setLastResult(null);
  };

  const applyPreset = (preset: { threadColor: string; fabricColor: string; stitchType: EmbroideryStitchType; rowSpacing?: number; outlineOnly?: boolean }) => {
    userEditedColors.current = true;
    setSettings((current) => ({
      ...current,
      threadColors: [preset.threadColor],
      fabricColor: preset.fabricColor,
      stitchType: preset.stitchType,
      outlineOnly: preset.outlineOnly ?? false,
      ...(preset.rowSpacing != null && { rowSpacing: preset.rowSpacing }),
    }));
    setLastResult(null);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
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
      default:
        data = writePes(encoded);
        ext = 'pes';
        mimeType = 'application/octet-stream';
        break;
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
            {[
              { label: 'White on White', threadColor: '#ffffff', fabricColor: '#ffffff', stitchType: 'auto_fill_outline' as EmbroideryStitchType, rowSpacing: 0.35 },
              { label: 'White on Cream', threadColor: '#ffffff', fabricColor: '#f5f0e6', stitchType: 'auto_fill_outline' as EmbroideryStitchType, rowSpacing: 0.35 },
              { label: 'Ivory on White', threadColor: '#f5f0e6', fabricColor: '#ffffff', stitchType: 'auto_fill_outline' as EmbroideryStitchType, rowSpacing: 0.35 },
              { label: 'Gold on White', threadColor: '#c9b77d', fabricColor: '#ffffff', stitchType: 'auto_fill_outline' as EmbroideryStitchType, rowSpacing: 0.35 },
            ].map(({ label, ...preset }) => (
              <button
                key={label}
                onClick={() => applyPreset(preset)}
                className="px-2.5 py-1 text-[10px] font-medium rounded-full border border-border-subtle hover:border-accent/50 hover:bg-accent-soft/20 text-text-secondary transition-all"
              >
                {label}
              </button>
            ))}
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

              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Stitch Plan
                </label>
                <select
                  value={settings.stitchType}
                  onChange={(e) => update('stitchType', e.target.value as EmbroideryStitchType)}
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

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-text-secondary block mb-1">
        {label}
      </label>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const nextValue = Number.parseFloat(e.target.value);
          if (Number.isFinite(nextValue)) {
            onChange(Math.max(min, Math.min(max, nextValue)));
          }
        }}
        className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
        aria-label={label}
      />
    </div>
  );
}

function safeFileName(fileName: string): string {
  const cleaned = fileName.trim().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'embroidery-design';
}
