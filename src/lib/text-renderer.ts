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

export type TextSizeMode = 'auto' | 'tiny' | 'small' | 'medium' | 'large' | 'xlarge' | 'xxlarge';

export interface TextSizeOption {
  value: TextSizeMode;
  label: string;
  scale: number;
  previewFontSizePx: number;
  textOnlyFontSizeMm?: number;
}

export const FONT_OPTIONS: FontOption[] = [
  { id: 'inkstitch-medium-satin', label: 'Ink/Stitch Medium (Satin)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/inkstitch-medium-satin.json', minSizeMm: 11.43, maxSizeMm: 22.86 },
  { id: 'auberge-small-satin', label: 'Auberge Small (Thin-thread Satin)', style: 'script', path: '/fonts/Parisienne-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/auberge-small-satin.json', minSizeMm: 6.8, maxSizeMm: 18.7 },
  { id: 'venezia-satin', label: 'Venezia (Satin)', style: 'serif', path: '/fonts/Montserrat-Regular.ttf', embroideryAssetPath: '/fonts/embroidery/venezia-satin.json', minSizeMm: 11.9, maxSizeMm: 30.6 },
];

export const TEXT_SIZE_OPTIONS: TextSizeOption[] = [
  { value: 'auto', label: 'Auto (match original)', scale: 1.0, previewFontSizePx: 25 },
  { value: 'tiny', label: 'Tiny - 8 mm', scale: 0.55, previewFontSizePx: 16, textOnlyFontSizeMm: 8 },
  { value: 'small', label: 'Small - 12 mm', scale: 0.7, previewFontSizePx: 20, textOnlyFontSizeMm: 12 },
  { value: 'medium', label: 'Medium - 18 mm', scale: 1.0, previewFontSizePx: 25, textOnlyFontSizeMm: 18 },
  { value: 'large', label: 'Large - 26 mm', scale: 1.3, previewFontSizePx: 30, textOnlyFontSizeMm: 26 },
  { value: 'xlarge', label: 'Extra large - 36 mm', scale: 1.65, previewFontSizePx: 38, textOnlyFontSizeMm: 36 },
  { value: 'xxlarge', label: 'Jumbo - 50 mm', scale: 2.1, previewFontSizePx: 46, textOnlyFontSizeMm: 50 },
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
  void text;
  return 'inkstitch-medium-satin';
}
