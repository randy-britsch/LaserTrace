import type { Point } from './processing/svg-path';
import type { TextRenderRequest } from './text-renderer';

interface EmbroideryFontElement {
  type: 'running' | 'satin';
  paths: Point[][];
  spacingMm?: number;
  runningStitchLengthMm?: number;
  centerWalkUnderlayStitchLengthMm?: number;
}

interface EmbroideryFontGlyph {
  advance: number;
  elements: EmbroideryFontElement[];
}

interface EmbroideryFontCatalog {
  defaultAdvance: number;
  spaceAdvance: number;
  glyphs: Record<string, EmbroideryFontGlyph>;
}

export interface EmbroideryTextBounds {
  width: number;
  height: number;
}

interface PositionedElement extends EmbroideryFontElement {
  paths: Point[][];
  routeGroupKey: string;
}

const catalogCache = new Map<string, EmbroideryFontCatalog>();

export async function renderEmbroideryFont(
  request: TextRenderRequest,
  assetPath: string,
): Promise<string> {
  const catalog = await loadCatalog(assetPath);
  const elements = positionTextElements(request.text, catalog);
  const points = elements.flatMap(element => element.paths.flat());
  if (points.length === 0) return '';
  const bounds = pointBounds(points);
  const requestedHeight = resolveRequestedHeight(request);
  const heightScale = requestedHeight / Math.max(0.001, bounds.height);
  const widthScale = request.bbox.width / Math.max(0.001, bounds.width);
  const scale = Math.min(heightScale, widthScale);
  const renderedWidth = bounds.width * scale;
  const renderedHeight = bounds.height * scale;
  const offsetX = request.bbox.x + (request.bbox.width - renderedWidth) / 2 - bounds.minX * scale;
  const offsetY = request.bbox.y + (request.bbox.height - renderedHeight) / 2 - bounds.minY * scale;
  const color = normalizeColor(request.color);
  const group = `${request.fontId}-${round(request.bbox.x)}-${round(request.bbox.y)}`;

  return elements.map((element, index) => {
    const d = element.paths.map(path => pointsToPath(path, scale, offsetX, offsetY)).join(' ');
    const spacing = element.spacingMm ? ` data-embroidery-satin-spacing="${element.spacingMm}"` : '';
    const runningLength = element.runningStitchLengthMm
      ? ` data-embroidery-running-stitch-length="${element.runningStitchLengthMm}"`
      : '';
    const centerWalkLength = element.centerWalkUnderlayStitchLengthMm
      ? ` data-embroidery-center-walk-underlay-stitch-length="${element.centerWalkUnderlayStitchLengthMm}"`
      : '';
    // Route authored components by word so component transitions stay
    // non-sewing without forcing a trim at every element boundary.
    return `<path d="${d}" fill="none" stroke="${color}" data-text="true" data-embroidery-text-element="${element.type}" data-embroidery-text-group="${group}-word-${element.routeGroupKey}" data-embroidery-text-order="${index}"${spacing}${runningLength}${centerWalkLength}/>`;
  }).join('\n');
}

export async function measureEmbroideryText(
  text: string,
  assetPath: string,
): Promise<EmbroideryTextBounds | null> {
  const catalog = await loadCatalog(assetPath);
  const points = positionTextElements(text, catalog).flatMap(element => element.paths.flat());
  if (points.length === 0) return null;
  const bounds = pointBounds(points);
  return bounds.width > 0 && bounds.height > 0
    ? { width: bounds.width, height: bounds.height }
    : null;
}

async function loadCatalog(assetPath: string): Promise<EmbroideryFontCatalog> {
  const cached = catalogCache.get(assetPath);
  if (cached) return cached;
  const response = await fetch(assetPath);
  if (!response.ok && 'ok' in response) throw new Error(`Unable to load embroidery font: ${assetPath}`);
  const catalog = await response.json() as EmbroideryFontCatalog;
  catalogCache.set(assetPath, catalog);
  return catalog;
}

function positionTextElements(text: string, catalog: EmbroideryFontCatalog): PositionedElement[] {
  const elements: PositionedElement[] = [];
  let cursorX = 0;
  let wordIndex = 0;

  for (const character of text.normalize('NFC')) {
    if (character === ' ') {
      cursorX += catalog.spaceAdvance;
      wordIndex++;
      continue;
    }
    const glyph = catalog.glyphs[character];
    if (!glyph) {
      cursorX += catalog.defaultAdvance;
      continue;
    }
    for (const element of glyph.elements) {
      elements.push({
        ...element,
        routeGroupKey: `${wordIndex}`,
        paths: element.paths.map(path => path.map(point => ({ x: point.x + cursorX, y: point.y }))),
      });
    }
    cursorX += glyph.advance;
  }

  return elements;
}

function resolveRequestedHeight(request: TextRenderRequest): number {
  if (typeof request.fontSize === 'number' && Number.isFinite(request.fontSize)) {
    return Math.max(1, request.fontSize);
  }
  const scale = request.sizeMode === 'auto'
    ? 1
    : ({
      micro: 0.333,
      tiny: 0.55,
      compact: 0.556,
      small: 0.7,
      mediumSmall: 0.778,
      petite: 0.889,
      medium: 1,
      mediumLarge: 1.111,
      mediumPlus: 1.222,
      largeSmall: 1.333,
      large: 1.3,
      largePlus: 1.667,
      xlargeSmall: 1.889,
      xlarge: 1.65,
      xlargePlus: 2.222,
      showcase: 2.4,
      showcasePlus: 2.556,
      xxlarge: 2.1,
      xxlargePlus: 3.333,
      xxxlarge: 3.889,
    }[request.sizeMode] ?? 1);
  return Math.max(1, request.bbox.height * 0.85 * scale);
}

function pointBounds(points: Point[]) {
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    minX,
    minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  };
}

function pointsToPath(points: Point[], scale: number, offsetX: number, offsetY: number): string {
  return points.map((point, index) => {
    const x = round(point.x * scale + offsetX);
    const y = round(point.y * scale + offsetY);
    return `${index === 0 ? 'M' : 'L'}${x} ${y}`;
  }).join(' ');
}

function normalizeColor(color?: string): string {
  return /^#[0-9a-f]{6}$/i.test(color ?? '') ? color! : '#000000';
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
