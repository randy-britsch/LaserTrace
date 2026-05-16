import opentype from 'opentype.js';

export interface FontOption {
  id: string;
  label: string;
  style: 'cursive' | 'script' | 'serif' | 'sans-serif';
  path: string;
}

export const FONT_OPTIONS: FontOption[] = [
  { id: 'dancing-script', label: 'Dancing Script (Cursive)', style: 'cursive', path: '/fonts/DancingScript-Regular.ttf' },
  { id: 'great-vibes', label: 'Great Vibes (Calligraphy)', style: 'script', path: '/fonts/GreatVibes-Regular.ttf' },
  { id: 'parisienne', label: 'Parisienne (Script)', style: 'script', path: '/fonts/Parisienne-Regular.ttf' },
  { id: 'playfair-display', label: 'Playfair Display (Serif)', style: 'serif', path: '/fonts/PlayfairDisplay-Regular.ttf' },
  { id: 'crimson-text', label: 'Crimson Text (Serif)', style: 'serif', path: '/fonts/CrimsonText-Regular.ttf' },
  { id: 'montserrat', label: 'Montserrat (Sans-serif)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf' },
];

export interface TextRenderRequest {
  text: string;
  fontId: string;
  bbox: { x: number; y: number; width: number; height: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
  sizeMode: 'auto' | 'small' | 'medium' | 'large';
  imageWidth: number;
  imageHeight: number;
}

const fontCache = new Map<string, opentype.Font>();

async function loadFont(fontId: string): Promise<opentype.Font> {
  const cached = fontCache.get(fontId);
  if (cached) return cached;

  const option = FONT_OPTIONS.find(f => f.id === fontId);
  if (!option) throw new Error(`Unknown font: ${fontId}`);

  const font = await opentype.load(option.path);
  fontCache.set(fontId, font);
  return font;
}

const SIZE_SCALE: Record<string, number> = {
  small: 0.7,
  medium: 1.0,
  large: 1.3,
};

export function scaleFontToFitBbox(
  text: string,
  bboxWidth: number,
  bboxHeight: number,
  baseFontSize: number,
): number {
  const estimatedWidth = text.length * baseFontSize * 0.6;
  if (estimatedWidth <= bboxWidth) return baseFontSize;
  return Math.max(6, Math.round(baseFontSize * (bboxWidth / estimatedWidth)));
}

export async function renderTextToSvgPaths(request: TextRenderRequest): Promise<string> {
  const font = await loadFont(request.fontId);

  let fontSize: number;
  if (request.sizeMode === 'auto') {
    fontSize = Math.round(request.bbox.height * 0.85);
    fontSize = scaleFontToFitBbox(request.text, request.bbox.width, request.bbox.height, fontSize);
  } else {
    const scale = SIZE_SCALE[request.sizeMode] ?? 1.0;
    fontSize = Math.round(request.bbox.height * 0.85 * scale);
  }

  const x = request.bbox.x;
  const y = request.baseline.y0 || (request.bbox.y + request.bbox.height * 0.85);

  const path = font.getPath(request.text, x, y, fontSize);
  const svgPathData = path.toSVG();

  // Replace fill with none and add stroke for embroidery outline style
  const styled = svgPathData
    .replace(/fill="[^"]*"/, 'fill="none"')
    .replace(/<path /, '<path stroke="black" stroke-width="1.5" fill="none" ');

  return styled;
}

export function defaultFontForText(text: string): string {
  const upper = text.replace(/[^A-Z0-9]/g, '').length;
  const total = text.replace(/\s/g, '').length;
  if (total === 0) return 'montserrat';
  if (upper / total > 0.6) return 'playfair-display';
  return 'dancing-script';
}
