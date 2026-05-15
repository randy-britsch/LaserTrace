import {
  hexLuminance,
  normalizePalette,
  createElements,
} from '@/lib/processing/stitch-pipeline/element-factory';
import type { SvgPathData } from '@/lib/processing/stitch-pipeline/types';
import type { EmbroiderySettings } from '@/lib/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

// ---------------------------------------------------------------------------
// hexLuminance
// ---------------------------------------------------------------------------
describe('hexLuminance', () => {
  it('returns 0 for pure black (#000000)', () => {
    expect(hexLuminance('#000000')).toBe(0);
  });

  it('returns 255 for pure white (#FFFFFF)', () => {
    expect(hexLuminance('#FFFFFF')).toBeCloseTo(255, 0);
  });

  it('returns ~76 for pure red (#FF0000)', () => {
    // 0.299 * 255 = 76.245
    expect(hexLuminance('#FF0000')).toBeCloseTo(76.245, 1);
  });

  it('returns ~150 for pure green (#00FF00)', () => {
    // 0.587 * 255 = 149.685
    expect(hexLuminance('#00FF00')).toBeCloseTo(149.685, 1);
  });

  it('returns ~29 for pure blue (#0000FF)', () => {
    // 0.114 * 255 = 29.07
    expect(hexLuminance('#0000FF')).toBeCloseTo(29.07, 1);
  });

  it('returns 128 for a non-hex string', () => {
    expect(hexLuminance('not-a-color')).toBe(128);
  });

  it('returns 128 for an empty string', () => {
    expect(hexLuminance('')).toBe(128);
  });

  it('returns 128 for a string missing the # prefix', () => {
    expect(hexLuminance('FF0000')).toBe(128);
  });

  it('handles lowercase hex correctly', () => {
    expect(hexLuminance('#ff0000')).toBeCloseTo(76.245, 1);
  });
});

// ---------------------------------------------------------------------------
// normalizePalette
// ---------------------------------------------------------------------------
describe('normalizePalette', () => {
  it('keeps valid 6-digit hex colors', () => {
    expect(normalizePalette(['#ff0000', '#00ff00'])).toEqual(['#ff0000', '#00ff00']);
  });

  it('removes invalid color strings', () => {
    expect(normalizePalette(['red', 'rgb(0,0,0)', '#xyz'])).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(normalizePalette([])).toEqual([]);
  });

  it('trims whitespace from entries before matching', () => {
    expect(normalizePalette([' #aabbcc ', '  #112233'])).toEqual([' #aabbcc ', '  #112233']);
    // The regex test is applied to c.trim(), so space-wrapped entries pass
  });

  it('filters a mixed array to only valid hex', () => {
    const input = ['#111827', 'blue', '#ZZZZZZ', '#dc2626', ''];
    expect(normalizePalette(input)).toEqual(['#111827', '#dc2626']);
  });
});

// ---------------------------------------------------------------------------
// createElements
// ---------------------------------------------------------------------------
describe('createElements', () => {
  const squarePolyline: Point[][] = [
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }],
  ];

  const paths: SvgPathData[] = [
    { d: 'M0 0 L10 0 L10 10 L0 10 Z', color: '#ff0000' },
  ];
  const polylinesByPath: Point[][][] = [squarePolyline];

  it('creates RunningStitchElement when stitchType is running_stitch', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'running_stitch',
    };
    const palette = ['#ff0000'];
    const elements = createElements(paths, polylinesByPath, settings, palette);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('running-stitch');
    expect(elements[0].color).toBe('#ff0000');
  });

  it('creates OutlineOnlyElement for dark paths when outlineOnly is true', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      outlineOnly: true,
    };
    const darkPaths: SvgPathData[] = [
      { d: 'M0 0 L10 0', color: '#000000' },
    ];
    const darkPolylines: Point[][][] = [squarePolyline];
    const elements = createElements(darkPaths, darkPolylines, settings, ['#000000']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('outline-only');
  });

  it('keeps light detail colors and skips only near-white in outlineOnly mode', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      outlineOnly: true,
    };
    const paths: SvgPathData[] = [
      { d: 'M0 0 L10 0', color: '#ffffff' },
      { d: 'M0 0 L10 0', color: '#f9f9f9' },
      { d: 'M0 0 L10 0', color: '#00aa00' },
      { d: 'M0 0 L10 0', color: '#c2c4bf' },
    ];
    const polylines: Point[][][] = [squarePolyline, squarePolyline, squarePolyline, squarePolyline];
    const elements = createElements(paths, polylines, settings, ['#ffffff', '#f9f9f9', '#00aa00', '#c2c4bf']);

    expect(elements).toHaveLength(2);
    expect(elements.map(element => element.color)).toEqual(['#00aa00', '#c2c4bf']);
  });

  it('keeps only dark achromatic colors in outlineOnly mode', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      outlineOnly: true,
    };
    const paths: SvgPathData[] = [
      { d: 'M0 0 L10 0', color: '#000000' },
      { d: 'M0 0 L10 0', color: '#333333' },
    ];
    const polylines: Point[][][] = [squarePolyline, squarePolyline];
    const elements = createElements(paths, polylines, settings, ['#000000', '#333333']);

    expect(elements).toHaveLength(2);
    expect(elements[0].type).toBe('outline-only');
    expect(elements[1].type).toBe('outline-only');
  });

  it('returns empty array for empty paths input', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'running_stitch',
    };
    const elements = createElements([], [], settings, ['#ff0000']);
    expect(elements).toEqual([]);
  });

  it('matches palette colors case-insensitively', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'running_stitch',
    };
    // Path color is lowercase, palette is uppercase
    const mixedPaths: SvgPathData[] = [
      { d: 'M0 0 L10 0', color: '#ff0000' },
    ];
    const elements = createElements(mixedPaths, [squarePolyline], settings, ['#FF0000']);

    expect(elements).toHaveLength(1);
    // Should use the palette entry (#FF0000), not the path color (#ff0000)
    expect(elements[0].color).toBe('#FF0000');
  });

  it('creates FillStitchElement when stitchType is auto_fill', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const elements = createElements(paths, polylinesByPath, settings, ['#ff0000']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('fill-stitch');
  });

  it('keeps stroke-only SVG paths as running stitches in fill modes', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const strokePaths: SvgPathData[] = [
      { d: 'M0 0 L10 0', color: '#6b7280', paintType: 'stroke' },
    ];

    const elements = createElements(strokePaths, polylinesByPath, settings, ['#6b7280']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('running-stitch');
  });

  it('double-stitches stroke paths with bean stitch + parallel offset in outline_light_fill', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'outline_light_fill',
    };
    const strokePaths: SvgPathData[] = [
      { d: 'M0 0 L10 0', color: '#111827', paintType: 'stroke' },
    ];

    const elements = createElements(strokePaths, polylinesByPath, settings, ['#111827']);

    expect(elements).toHaveLength(2);
    expect(elements[0].type).toBe('bean-stitch');
    expect(elements[1].type).toBe('bean-stitch');
  });

  it('creates FillWithSatinOutlineElement when stitchType is auto_fill_outline', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill_outline',
    };
    const elements = createElements(paths, polylinesByPath, settings, ['#ff0000']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('fill-with-satin-outline');
  });

  it('creates FillWithRunningOutlineElement when stitchType is outline_light_fill', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'outline_light_fill',
    };
    const elements = createElements(paths, polylinesByPath, settings, ['#ff0000']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('fill-with-running-outline');
  });

  it('creates WhiteworkElement when stitchType is whitework', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'whitework',
    };
    const elements = createElements(paths, polylinesByPath, settings, ['#ff0000']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('whitework');
  });

  it('skips paths with empty polylines', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'running_stitch',
    };
    const emptyPolylines: Point[][][] = [[]];
    const elements = createElements(paths, emptyPolylines, settings, ['#ff0000']);
    expect(elements).toHaveLength(0);
  });
});
