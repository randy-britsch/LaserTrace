import { detectWordmarkContext, prepareLogoObjects } from '@/lib/embroidery/logo-object-prep';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

/**
 * Logo-flat wordmark preservation regression suite.
 *
 * Models the "NICE" stress case: a horizontal row of small solid letterforms that
 * previously collapsed into ignored outline fragments because each letter fell below
 * the generic tiny-region floor. The wordmark heuristic should keep them as filled
 * shapes while leaving background-like blocks and non-wordmark inputs untouched.
 */

function makeLetter(
  id: string,
  x: number,
  width: number,
  height: number,
  areaMm2: number,
  overrides: Partial<EmbroideryObject> = {},
): EmbroideryObject {
  return {
    id,
    source: { kind: 'svg-path', sourceId: id },
    role: 'review',
    color: { hex: '#111111' },
    geometry: {
      pathData: `M ${x} 20 L ${x + width} 20 L ${x + width} ${20 + height} L ${x} ${20 + height} Z`,
      bounds: { x, y: 20, width, height },
      areaMm2,
      minWidthMm: Math.min(width, height),
      maxWidthMm: Math.max(width, height),
    },
    stitch: {},
    order: 0,
    warnings: [],
    ...overrides,
  };
}

// Each letter glyph covers ~1.4 mm2 — below the generic 2.0 mm2 fill floor but a
// legitimate part of the wordmark. N, I, C, E share a baseline at y=20..26.
function makeNiceWordmark(): EmbroideryObject[] {
  return [
    makeLetter('letter-n', 4, 4, 6, 1.4),
    makeLetter('letter-i', 11, 1.5, 6, 1.4),
    makeLetter('letter-c', 16, 4, 6, 1.4),
    makeLetter('letter-e', 23, 4, 6, 1.4),
  ];
}

describe('logo object prep wordmark preservation', () => {
  it('detects a horizontal row of letter-like regions as a wordmark', () => {
    expect(detectWordmarkContext(makeNiceWordmark())).toBe(true);
  });

  it('does not treat a single region or stacked shapes as a wordmark', () => {
    expect(detectWordmarkContext([makeLetter('solo', 4, 4, 6, 1.4)])).toBe(false);

    const stacked = [
      makeLetter('a', 4, 4, 6, 1.4, { geometry: { pathData: 'M 4 0 L 8 0 L 8 6 L 4 6 Z', bounds: { x: 4, y: 0, width: 4, height: 6 }, areaMm2: 1.4, minWidthMm: 4, maxWidthMm: 6 } }),
      makeLetter('b', 4, 4, 6, 1.4, { geometry: { pathData: 'M 4 8 L 8 8 L 8 14 L 4 14 Z', bounds: { x: 4, y: 8, width: 4, height: 6 }, areaMm2: 1.4, minWidthMm: 4, maxWidthMm: 6 } }),
      makeLetter('c', 4, 4, 6, 1.4, { geometry: { pathData: 'M 4 16 L 8 16 L 8 22 L 4 22 Z', bounds: { x: 4, y: 16, width: 4, height: 6 }, areaMm2: 1.4, minWidthMm: 4, maxWidthMm: 6 } }),
    ];
    expect(detectWordmarkContext(stacked)).toBe(false);
  });

  it('preserves wordmark letterforms as fill instead of ignoring them as outline fragments', () => {
    const result = prepareLogoObjects(makeNiceWordmark());

    expect(result.summary.wordmarkDetected).toBe(true);
    expect(result.summary.preservedWordmarkLetterCount).toBeGreaterThanOrEqual(3);
    expect(result.objects.every((object) => object.role !== 'ignore')).toBe(true);

    const filledLetters = result.objects.filter(
      (object) => object.role === 'fill' || object.role === 'satin',
    );
    expect(filledLetters.length).toBeGreaterThanOrEqual(3);
    expect(result.warnings.some((warning) => warning.includes('wordmark letterform'))).toBe(true);
  });

  it('still ignores the same tiny letterforms when no wordmark context exists', () => {
    const loneLetter = makeLetter('letter-n', 4, 4, 6, 1.4);
    const result = prepareLogoObjects([loneLetter]);

    expect(result.summary.wordmarkDetected).toBe(false);
    expect(result.objects[0].role).toBe('ignore');
  });

  it('can be disabled via preserveWordmarks without affecting other prep behavior', () => {
    const result = prepareLogoObjects(makeNiceWordmark(), { preserveWordmarks: false });

    expect(result.summary.wordmarkDetected).toBe(false);
    expect(result.objects.every((object) => object.role === 'ignore')).toBe(true);
  });

  it('keeps a background-like block protected as review even inside a wordmark', () => {
    const background: EmbroideryObject = {
      id: 'background',
      source: { kind: 'svg-path', sourceId: 'background' },
      role: 'review',
      color: { hex: '#f4f4f4' },
      geometry: {
        pathData: 'M 0 0 L 40 0 L 40 60 L 0 60 Z',
        bounds: { x: 0, y: 0, width: 40, height: 60 },
        areaMm2: 2400,
        minWidthMm: 40,
        maxWidthMm: 60,
      },
      stitch: {},
      order: 0,
      warnings: [],
    };

    const result = prepareLogoObjects([background, ...makeNiceWordmark()]);

    expect(result.summary.wordmarkDetected).toBe(true);
    const backgroundResult = result.objects.find((object) => object.id === 'background');
    expect(backgroundResult?.role).toBe('review');
    expect(
      backgroundResult?.warnings.some((warning) => warning.includes('possible background')),
    ).toBe(true);
  });
});
