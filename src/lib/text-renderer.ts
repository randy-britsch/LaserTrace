import opentype from 'opentype.js';

export interface FontOption {
  id: string;
  label: string;
  style: 'cursive' | 'script' | 'serif' | 'sans-serif';
  path: string;
}

export const FONT_OPTIONS: FontOption[] = [
  { id: 'dancing-script', label: 'Dancing Script (Cursive)', style: 'cursive', path: '/fonts/DancingScript-Regular.ttf' },
  { id: 'satisfy', label: 'Satisfy (Calligraphy)', style: 'script', path: '/fonts/Satisfy-Regular.ttf' },
  { id: 'parisienne', label: 'Parisienne (Script)', style: 'script', path: '/fonts/Parisienne-Regular.ttf' },
  { id: 'alex-brush', label: 'Alex Brush (Script)', style: 'script', path: '/fonts/AlexBrush-Regular.ttf' },
  { id: 'allura', label: 'Allura (Script)', style: 'script', path: '/fonts/Allura-Regular.ttf' },
  { id: 'kaushan-script', label: 'Kaushan Script (Brush)', style: 'cursive', path: '/fonts/KaushanScript-Regular.ttf' },
  { id: 'sacramento', label: 'Sacramento (Script)', style: 'script', path: '/fonts/Sacramento-Regular.ttf' },
  { id: 'tangerine', label: 'Tangerine Bold (Script)', style: 'script', path: '/fonts/Tangerine-Bold.ttf' },
  { id: 'playfair-display', label: 'Playfair Display (Serif)', style: 'serif', path: '/fonts/PlayfairDisplay-Regular.ttf' },
  { id: 'eb-garamond', label: 'EB Garamond (Serif)', style: 'serif', path: '/fonts/EBGaramond-Regular.ttf' },
  { id: 'montserrat', label: 'Montserrat (Sans-serif)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf' },
];

export interface TextRenderRequest {
  text: string;
  fontId: string;
  color?: string;
  bbox: { x: number; y: number; width: number; height: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
  sizeMode: 'auto' | 'small' | 'medium' | 'large';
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

const SIZE_SCALE: Record<string, number> = {
  small: 0.7,
  medium: 1.0,
  large: 1.3,
};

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
  const font = await loadFont(request.fontId);

  let fontSize: number;
  if (typeof request.fontSize === 'number' && Number.isFinite(request.fontSize)) {
    fontSize = scaleFontToFitBbox(font, request.text, request.bbox.width, Math.max(1, request.fontSize));
  } else if (request.sizeMode === 'auto') {
    fontSize = Math.round(request.bbox.height * 0.85);
    fontSize = scaleFontToFitBbox(font, request.text, request.bbox.width, fontSize);
  } else {
    const scale = SIZE_SCALE[request.sizeMode] ?? 1.0;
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
  const upper = text.replace(/[^A-Z0-9]/g, '').length;
  const total = text.replace(/\s/g, '').length;
  if (total === 0) return 'montserrat';
  if (upper / total > 0.6) return 'playfair-display';
  return 'dancing-script';
}
