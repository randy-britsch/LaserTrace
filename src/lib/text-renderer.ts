import opentype from 'opentype.js';
import { renderEmbroideryFont } from './embroidery-font-renderer';

export interface FontOption {
  id: string;
  label: string;
  style: 'cursive' | 'script' | 'serif' | 'sans-serif';
  path: string;
  embroideryAssetPath?: string;
  minSizeMm: number;
  maxSizeMm: number;
}

export type TextSizeMode =
  | 'auto'
  | 'micro'
  | 'tiny'
  | 'compact'
  | 'small'
  | 'mediumSmall'
  | 'petite'
  | 'medium'
  | 'mediumLarge'
  | 'mediumPlus'
  | 'largeSmall'
  | 'large'
  | 'largePlus'
  | 'xlargeSmall'
  | 'xlarge'
  | 'xlargePlus'
  | 'showcase'
  | 'showcasePlus'
  | 'xxlarge'
  | 'xxlargePlus'
  | 'xxxlarge';

export interface TextSizeOption {
  value: TextSizeMode;
  label: string;
  scale: number;
  previewFontSizePx: number;
  textOnlyFontSizeMm?: number;
}

export const FONT_OPTIONS: FontOption[] = [
  { id: 'inkstitch-medium-satin', label: 'Ink/Stitch Medium (Satin)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/inkstitch-medium-satin.json', minSizeMm: 11.43, maxSizeMm: 22.86 },
  { id: 'pacificlo-tiny-satin', label: 'Pacificlo Tiny (Script Satin)', style: 'script', path: '/fonts/Satisfy-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/pacificlo-tiny-satin.json', minSizeMm: 4.25, maxSizeMm: 9.35 },
  { id: 'pacificlo-satin', label: 'Pacificlo (Script Satin)', style: 'script', path: '/fonts/Satisfy-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/pacificlo-satin.json', minSizeMm: 13.6, maxSizeMm: 23.8 },
  { id: 'auberge-small-satin', label: 'Auberge Small (Thin-thread Satin)', style: 'script', path: '/fonts/Parisienne-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/auberge-small-satin.json', minSizeMm: 6.8, maxSizeMm: 18.7 },
  { id: 'magnolia-kor-satin', label: 'Magnolia KOR (Script Satin)', style: 'script', path: '/fonts/DancingScript-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/magnolia-kor-satin.json', minSizeMm: 16, maxSizeMm: 24 },
  { id: 'magnolia-small-satin', label: 'Magnolia Small (Thin-thread Satin)', style: 'script', path: '/fonts/DancingScript-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/magnolia-small-satin.json', minSizeMm: 5, maxSizeMm: 10 },
  { id: 'mam-script-satin', label: 'MAM Script (Satin)', style: 'script', path: '/fonts/KaushanScript-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/mam-script-satin.json', minSizeMm: 19.6, maxSizeMm: 49 },
  { id: 'amitaclo-satin', label: 'Amitaclo (Large Script Satin)', style: 'script', path: '/fonts/Allura-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/amitaclo-satin.json', minSizeMm: 18.4, maxSizeMm: 36.8 },
  { id: 'auberge-marif-satin', label: 'Auberge Marif (Large Script Satin)', style: 'script', path: '/fonts/Parisienne-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/auberge-marif-satin.json', minSizeMm: 20.4, maxSizeMm: 47.6 },
  { id: 'venezia-satin', label: 'Venezia (Satin)', style: 'serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/venezia-satin.json', minSizeMm: 11.9, maxSizeMm: 30.6 },
  { id: 'allegria-55-satin', label: 'Allegria 55 (Satin)', style: 'script', path: '/fonts/AlexBrush-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/allegria-55-satin.json', minSizeMm: 16, maxSizeMm: 77 },
  { id: 'manga-impact-satin', label: 'Manga Impact (Satin)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/manga-impact-satin.json', minSizeMm: 8.56, maxSizeMm: 42.8 },
  { id: 'barstitch-bold-satin', label: 'Barstitch Bold (Satin)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/barstitch-bold-satin.json', minSizeMm: 11.5, maxSizeMm: 29.9 },
  { id: 'bathaus-fi-satin', label: 'Bathaus FI (Satin)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/bathaus-fi-satin.json', minSizeMm: 24, maxSizeMm: 45 },
];

export const DEFAULT_TEXT_ONLY_FONT_ID = 'allegria-55-satin';

export const TEXT_SIZE_OPTIONS: TextSizeOption[] = [
  { value: 'auto', label: 'Auto (match original)', scale: 1.0, previewFontSizePx: 25 },
  { value: 'micro', label: 'Micro - 6 mm', scale: 0.333, previewFontSizePx: 14, textOnlyFontSizeMm: 6 },
  { value: 'tiny', label: 'Tiny - 8 mm', scale: 0.55, previewFontSizePx: 16, textOnlyFontSizeMm: 8 },
  { value: 'compact', label: 'Compact - 10 mm', scale: 0.556, previewFontSizePx: 18, textOnlyFontSizeMm: 10 },
  { value: 'small', label: 'Small - 12 mm', scale: 0.7, previewFontSizePx: 20, textOnlyFontSizeMm: 12 },
  { value: 'mediumSmall', label: 'Medium-small - 14 mm', scale: 0.778, previewFontSizePx: 22, textOnlyFontSizeMm: 14 },
  { value: 'petite', label: 'Petite - 16 mm', scale: 0.889, previewFontSizePx: 24, textOnlyFontSizeMm: 16 },
  { value: 'medium', label: 'Medium - 18 mm', scale: 1.0, previewFontSizePx: 25, textOnlyFontSizeMm: 18 },
  { value: 'mediumLarge', label: 'Medium-large - 20 mm', scale: 1.111, previewFontSizePx: 27, textOnlyFontSizeMm: 20 },
  { value: 'mediumPlus', label: 'Medium-plus - 22 mm', scale: 1.222, previewFontSizePx: 28, textOnlyFontSizeMm: 22 },
  { value: 'largeSmall', label: 'Large-small - 24 mm', scale: 1.333, previewFontSizePx: 29, textOnlyFontSizeMm: 24 },
  { value: 'large', label: 'Large - 26 mm', scale: 1.3, previewFontSizePx: 30, textOnlyFontSizeMm: 26 },
  { value: 'largePlus', label: 'Large-plus - 30 mm', scale: 1.667, previewFontSizePx: 34, textOnlyFontSizeMm: 30 },
  { value: 'xlargeSmall', label: 'Extra large-small - 34 mm', scale: 1.889, previewFontSizePx: 36, textOnlyFontSizeMm: 34 },
  { value: 'xlarge', label: 'Extra large - 36 mm', scale: 1.65, previewFontSizePx: 38, textOnlyFontSizeMm: 36 },
  { value: 'xlargePlus', label: 'Extra large-plus - 40 mm', scale: 2.222, previewFontSizePx: 42, textOnlyFontSizeMm: 40 },
  { value: 'showcase', label: 'Showcase - 42 mm', scale: 2.4, previewFontSizePx: 52, textOnlyFontSizeMm: 42 },
  { value: 'showcasePlus', label: 'Showcase-plus - 46 mm', scale: 2.556, previewFontSizePx: 56, textOnlyFontSizeMm: 46 },
  { value: 'xxlarge', label: 'Jumbo - 50 mm', scale: 2.1, previewFontSizePx: 46, textOnlyFontSizeMm: 50 },
  { value: 'xxlargePlus', label: 'Extra jumbo - 60 mm', scale: 3.333, previewFontSizePx: 60, textOnlyFontSizeMm: 60 },
  { value: 'xxxlarge', label: 'Ultra jumbo - 70 mm', scale: 3.889, previewFontSizePx: 70, textOnlyFontSizeMm: 70 },
];

export function getTextSizeOption(sizeMode: string | undefined): TextSizeOption {
  return TEXT_SIZE_OPTIONS.find(option => option.value === sizeMode) ?? TEXT_SIZE_OPTIONS[0];
}

export function getFontOption(fontId: string | undefined): FontOption {
  return FONT_OPTIONS.find(font => font.id === fontId) ?? FONT_OPTIONS[0];
}

export function getSupportedTextSizeOptions(fontId: string | undefined): TextSizeOption[] {
  const font = getFontOption(fontId);
  return TEXT_SIZE_OPTIONS.filter(option => option.textOnlyFontSizeMm !== undefined
    && option.textOnlyFontSizeMm >= font.minSizeMm
    && option.textOnlyFontSizeMm <= font.maxSizeMm);
}

export function clampFontSizeMm(fontId: string | undefined, sizeMm: number): number {
  const font = getFontOption(fontId);
  return Math.max(font.minSizeMm, Math.min(font.maxSizeMm, sizeMm));
}

export interface TextRenderRequest {
  text: string;
  fontId: string;
  color?: string;
  bbox: { x: number; y: number; width: number; height: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
  sizeMode: TextSizeMode;
  fontSize?: number;
  imageWidth: number;
  imageHeight: number;
}

const fontCache = new Map<string, opentype.Font>();

async function loadFont(fontId: string): Promise<opentype.Font> {
  const cached = fontCache.get(fontId);
  if (cached) return cached;

  const option = FONT_OPTIONS.find(f => f.id === fontId);
  if (!option) throw new Error(`Unknown font: ${fontId}`);

  const response = await fetch(option.path);
  const buffer = await response.arrayBuffer();
  // opentype.js v2 accepts an options object as second arg but @types/opentype.js
  // declares parse(buffer): Font. Cast to call signature that includes options.
  const font = (opentype.parse as (b: ArrayBuffer, opts?: { lowMemory?: boolean }) => opentype.Font)(buffer, { lowMemory: true });
  fontCache.set(fontId, font);
  return font;
}

export function scaleFontToFitBbox(
  font: opentype.Font,
  text: string,
  bboxWidth: number,
  baseFontSize: number,
): number {
  const actualWidth = font.getAdvanceWidth(text, baseFontSize);
  if (actualWidth <= bboxWidth) return baseFontSize;
  return Math.max(6, Math.round(baseFontSize * (bboxWidth / actualWidth)));
}

export async function renderTextToSvgPaths(request: TextRenderRequest): Promise<string> {
  const option = FONT_OPTIONS.find(font => font.id === request.fontId);
  if (!option) throw new Error(`Unknown font: ${request.fontId}`);
  if (option.embroideryAssetPath) {
    return renderEmbroideryFont(request, option.embroideryAssetPath);
  }
  const font = await loadFont(request.fontId);

  let fontSize: number;
  if (typeof request.fontSize === 'number' && Number.isFinite(request.fontSize)) {
    fontSize = scaleFontToFitBbox(font, request.text, request.bbox.width, Math.max(1, request.fontSize));
  } else if (request.sizeMode === 'auto') {
    fontSize = Math.round(request.bbox.height * 0.85);
    fontSize = scaleFontToFitBbox(font, request.text, request.bbox.width, fontSize);
  } else {
    const scale = getTextSizeOption(request.sizeMode).scale;
    const base = Math.round(request.bbox.height * 0.85 * scale);
    fontSize = scaleFontToFitBbox(font, request.text, request.bbox.width, base);
  }

  // Center text horizontally within the bbox
  const textWidth = font.getAdvanceWidth(request.text, fontSize);
  const x = request.bbox.x + (request.bbox.width - textWidth) / 2;
  const y = request.baseline.y0 || (request.bbox.y + request.bbox.height * 0.85);

  const path = font.getPath(request.text, x, y, fontSize);
  const svgPathData = path.toSVG(2);
  const fillColor = normalizeTextColor(request.color);

  return svgPathData.replace(/<path /, `<path fill="${fillColor}" data-text="true" `);
}

function normalizeTextColor(color?: string): string {
  return /^#[0-9a-f]{6}$/i.test(color ?? '') ? color! : '#000000';
}

export function defaultFontForText(text: string): string {
  const trimmed = text.trim();
  if (looksLikeReadableScriptCaption(trimmed)) return 'auberge-small-satin';
  if (/^[A-Z0-9\s.,'&-]+$/.test(trimmed) && /[A-Z]/.test(trimmed)) return 'barstitch-bold-satin';
  return 'inkstitch-medium-satin';
}

function looksLikeReadableScriptCaption(text: string): boolean {
  if (!text) return false;
  if (!/[a-z]/.test(text)) return false;
  if (!/[A-Z]/.test(text)) return false;
  if (/^[A-Z0-9\s.,'&-]+$/.test(text)) return false;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  const titleCaseWords = words.filter(word => /^[A-Z][a-z]+/.test(word)).length;
  return titleCaseWords >= Math.min(2, words.length);
}
