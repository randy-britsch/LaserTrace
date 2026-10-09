import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AuthoredRunningTextElement, AuthoredSatinTextElement } from '@/lib/processing/stitch-pipeline/elements/authored-satin-text';
import { assemblePlan } from '@/lib/processing/stitch-pipeline/plan-assembler';
import { JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import { FONT_OPTIONS } from '@/lib/text-renderer';

interface FontCatalog {
  id: string;
  name: string;
  license: string;
  nativeSizeMm: number;
  minScale: number;
  maxScale: number;
  defaultAdvance: number;
  spaceAdvance: number;
  glyphs: Record<string, {
    advance: number;
    elements: Array<{
      type: 'running' | 'satin';
      paths: Array<Array<{ x: number; y: number }>>;
      spacingMm?: number;
      runningStitchLengthMm?: number;
      centerWalkUnderlayStitchLengthMm?: number;
    }>;
  }>;
}

const FONT_ASSETS = [
  'auberge-small-satin.json',
  'pacificlo-tiny-satin.json',
  'pacificlo-satin.json',
  'inkstitch-medium-satin.json',
  'magnolia-kor-satin.json',
  'magnolia-small-satin.json',
  'mam-script-satin.json',
  'amitaclo-satin.json',
  'auberge-marif-satin.json',
  'venezia-satin.json',
  'allegria-55-satin.json',
  'manga-impact-satin.json',
  'barstitch-bold-satin.json',
  'bathaus-fi-satin.json',
];

const SUPPORTED_FONT_SIZES: Record<string, number[]> = {
  'auberge-small-satin.json': [8, 12, 18],
  'pacificlo-tiny-satin.json': [6, 8],
  'pacificlo-satin.json': [14, 16, 18, 20, 22],
  'inkstitch-medium-satin.json': [12, 14, 16, 18, 20, 22],
  'magnolia-kor-satin.json': [16, 18, 20, 22, 24],
  'magnolia-small-satin.json': [6, 8, 10],
  'mam-script-satin.json': [20, 22, 24, 26, 30, 34, 36, 40, 42, 46],
  'amitaclo-satin.json': [20, 22, 24, 26, 30, 34, 36],
  'auberge-marif-satin.json': [22, 24, 26, 30, 34, 36, 40, 42, 46],
  'venezia-satin.json': [12, 14, 16, 18, 20, 22, 24, 26, 30],
  'allegria-55-satin.json': [16, 18, 20, 22, 24, 26, 30, 34, 36, 40, 42, 46, 50],
  'manga-impact-satin.json': [10, 12, 14, 16, 18, 20, 22, 24, 26, 30, 34, 36, 40, 42],
  'barstitch-bold-satin.json': [12, 14, 16, 18, 20, 22, 24, 26],
  'bathaus-fi-satin.json': [24, 26, 30, 34, 36, 40, 42],
};

function readCatalog(filename: string): FontCatalog {
  return JSON.parse(readFileSync(path.join(
    process.cwd(),
    'public/fonts/embroidery',
    filename,
  ), 'utf8')) as FontCatalog;
}

function authoredElementsForText(catalog: FontCatalog, text: string, sizeMm: number) {
  const positioned = [];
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
      positioned.push({
        ...element,
        wordIndex,
        paths: element.paths.map(polyline => polyline.map(point => ({
          x: point.x + cursorX,
          y: point.y,
        }))),
      });
    }
    cursorX += glyph.advance;
  }

  const points = positioned.flatMap(element => element.paths.flat());
  const minY = Math.min(...points.map(point => point.y));
  const maxY = Math.max(...points.map(point => point.y));
  const scale = sizeMm / Math.max(0.001, maxY - minY);

  return positioned.map((element) => {
    const polylines = element.paths.map(polyline => polyline.map(point => ({
      x: point.x * scale,
      y: (point.y - minY) * scale,
    })));
    return element.type === 'satin'
      ? new AuthoredSatinTextElement(
        polylines,
        '#000000',
        `auberge-text-word-${element.wordIndex}`,
        element.spacingMm,
        element.centerWalkUnderlayStitchLengthMm,
      )
      : new AuthoredRunningTextElement(
        polylines,
        '#000000',
        `auberge-text-word-${element.wordIndex}`,
        element.runningStitchLengthMm,
      );
  });
}

describe('embroidery font assets', () => {
  it.each(FONT_OPTIONS)('%s keeps its catalog, license, and UI metadata aligned', (font) => {
    const filename = path.basename(font.embroideryAssetPath!);
    const catalog = readCatalog(filename);
    const license = readFileSync(path.join(
      process.cwd(),
      'public/fonts/embroidery',
      `${font.id}-LICENSE.txt`,
    ), 'utf8');

    expect(catalog.id).toBe(font.id);
    expect(existsSync(path.join(process.cwd(), 'public', font.path))).toBe(true);
    expect(catalog.name).toEqual(expect.any(String));
    expect(catalog.license).toMatch(/SIL Open Font License/i);
    expect(license).toMatch(/SIL Open Font License(?:,)?\s+Version 1\.1/i);
    expect(font.minSizeMm).toBeCloseTo(catalog.nativeSizeMm * catalog.minScale, 2);
    expect(font.maxSizeMm).toBeCloseTo(catalog.nativeSizeMm * catalog.maxScale, 2);
    expect(catalog.glyphs).toEqual(expect.any(Object));
    expect(Object.keys(catalog.glyphs).length).toBeGreaterThan(80);
  });

  it('preserves every Medium satin element for lowercase y and t', () => {
    const catalog = readCatalog('inkstitch-medium-satin.json');

    expect(catalog.glyphs.y.elements).toHaveLength(2);
    expect(catalog.glyphs.t.elements).toHaveLength(3);
    expect([...catalog.glyphs.y.elements, ...catalog.glyphs.t.elements].every(
      element => element.type === 'satin' && element.paths.length >= 2,
    )).toBe(true);
  });

  it('classifies Medium G rails independently of source subpath order', () => {
    const catalog = readCatalog('inkstitch-medium-satin.json');
    const paths = catalog.glyphs.G.elements[0].paths;
    const length = (points: Array<{ x: number; y: number }>) => points.slice(1).reduce(
      (total, point, index) => total + Math.hypot(
        point.x - points[index].x,
        point.y - points[index].y,
      ),
      0,
    );

    expect(length(paths[0])).toBeGreaterThan(100);
    expect(length(paths[1])).toBeGreaterThan(100);
    expect(paths.slice(2).every(path => length(path) < 20)).toBe(true);
  });

  it('preserves Auberge native satin and underlay density parameters', () => {
    const catalog = readCatalog('auberge-small-satin.json');
    const elements = Object.values(catalog.glyphs).flatMap(glyph => glyph.elements);
    const satin = elements.filter(element => element.type === 'satin');
    const running = elements.filter(element => element.type === 'running');

    expect(satin.length).toBeGreaterThan(0);
    expect(satin.every(element => element.spacingMm === 0.25)).toBe(true);
    expect(satin.every(element => element.centerWalkUnderlayStitchLengthMm === 1.2)).toBe(true);
    expect(running.some(element => element.runningStitchLengthMm === 1.2)).toBe(true);
  });

  it('plans Auberge lowercase t without trimming between authored components', () => {
    const catalog = readCatalog('auberge-small-satin.json');
    const glyph = catalog.glyphs.t;
    const points = glyph.elements.flatMap(element => element.paths.flat());
    const minY = Math.min(...points.map(point => point.y));
    const maxY = Math.max(...points.map(point => point.y));
    const scale = 18 / Math.max(0.001, maxY - minY);
    const elements = glyph.elements.map((element) => {
      const polylines = element.paths.map(polyline => polyline.map(point => ({
        x: point.x * scale,
        y: (point.y - minY) * scale,
      })));
      return element.type === 'satin'
        ? new AuthoredSatinTextElement(
          polylines,
          '#000000',
          'auberge-t',
          element.spacingMm,
          element.centerWalkUnderlayStitchLengthMm,
        )
        : new AuthoredRunningTextElement(
          polylines,
          '#000000',
          'auberge-t',
          element.runningStitchLengthMm,
        );
    });

    const stitches = assemblePlan(elements, DEFAULT_EMBROIDERY_SETTINGS)
      .flatMap(block => block.stitches);

    expect(stitches.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(300);
    expect(stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(0);
    expect(stitches.filter(stitch => stitch.cmd === JUMP).length).toBeLessThanOrEqual(4);
  });

  it('keeps Auberge phrase component transitions as non-sewing travel', () => {
    const catalog = readCatalog('auberge-small-satin.json');
    const stitches = assemblePlan(
      authoredElementsForText(catalog, 'Annie Dubois', 18),
      DEFAULT_EMBROIDERY_SETTINGS,
    ).flatMap(block => block.stitches);

    expect(stitches.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(4000);
    expect(stitches.filter(stitch => stitch.cmd === JUMP).length).toBeGreaterThan(0);
    expect(stitches.filter(stitch => stitch.cmd === TRIM).length).toBeLessThanOrEqual(3);
  });

  it('keeps Venezia e path-transformed stitching aligned with the visible glyph', () => {
    const catalog = readCatalog('venezia-satin.json');
    const elementBounds = catalog.glyphs.e.elements.map(element => {
      const points = element.paths.flat();
      return {
        minY: Math.min(...points.map(point => point.y)),
        maxY: Math.max(...points.map(point => point.y)),
      };
    });

    expect(catalog.glyphs.e.elements).toHaveLength(3);
    expect(Math.min(...elementBounds.map(bounds => bounds.minY))).toBeGreaterThan(20);
    expect(elementBounds.every(bounds => bounds.maxY >= 45)).toBe(true);
  });

  it.each(FONT_ASSETS)('%s contains complete Latin letter and digit sets', (filename) => {
    const catalog = readCatalog(filename);
    for (const character of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') {
      expect(catalog.glyphs[character]?.elements.length).toBeGreaterThan(0);
    }
  });

  it.each(FONT_ASSETS)('%s safely digitizes every compiled glyph at every selectable size', (filename) => {
    const catalog = readCatalog(filename);

    for (const [character, glyph] of Object.entries(catalog.glyphs)) {
      const points = glyph.elements.flatMap(element => element.paths.flat());
      const minY = Math.min(...points.map(point => point.y));
      const maxY = Math.max(...points.map(point => point.y));
      for (const sizeMm of SUPPORTED_FONT_SIZES[filename]) {
        const scale = sizeMm / Math.max(0.001, maxY - minY);

        for (const [elementIndex, element] of glyph.elements.entries()) {
          const polylines = element.paths.map(polyline => polyline.map(point => ({
            x: point.x * scale,
            y: (point.y - minY) * scale,
          })));
          const digitizer = element.type === 'satin'
            ? new AuthoredSatinTextElement(
              polylines,
              '#000000',
              character,
              element.spacingMm,
              element.centerWalkUnderlayStitchLengthMm,
            )
            : new AuthoredRunningTextElement(
              polylines,
              '#000000',
              character,
              element.runningStitchLengthMm,
            );
          const stitches = digitizer.digitize(DEFAULT_EMBROIDERY_SETTINGS);
          const sewn = stitches.filter(stitch => stitch.cmd === STITCH);
          const context = `${filename} ${JSON.stringify(character)} at ${sizeMm} mm element ${elementIndex}`;

          if (sewn.length === 0) throw new Error(`${context} produced no sewn stitches`);
          expect(sewn.every(stitch => Number.isFinite(stitch.x) && Number.isFinite(stitch.y))).toBe(true);
          for (let index = 1; index < stitches.length; index++) {
            if (stitches[index - 1].cmd !== STITCH || stitches[index].cmd !== STITCH) continue;
            expect(Math.hypot(
              stitches[index].x - stitches[index - 1].x,
              stitches[index].y - stitches[index - 1].y,
            )).toBeLessThanOrEqual(4.000001);
          }
        }
      }
    }
  });
});
