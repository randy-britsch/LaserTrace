import {
  hexLuminance,
  normalizePalette,
  createElements,
} from '@/lib/processing/stitch-pipeline/element-factory';
import { STITCH } from '@/lib/processing/stitch-pipeline/types';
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

  it('routes sparse generated fills to light fill even when stitchType is auto_fill', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const sparsePaths: SvgPathData[] = [
      { d: 'M0 0 L10 0 L10 10 L0 10 Z', color: '#ff0000', fillMode: 'sparse' },
    ];
    const elements = createElements(sparsePaths, polylinesByPath, settings, ['#ff0000']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('fill-with-running-outline');
  });

  it('keeps dark generated photo regions as fill stitches when solid fill mode is set', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const solidPhotoPaths: SvgPathData[] = [
      { d: 'M0 0 L10 0 L10 10 L0 10 Z', color: '#000000', fillMode: 'solid' },
    ];
    const elements = createElements(solidPhotoPaths, polylinesByPath, settings, ['#000000']);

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

  it('routes generated cartoon detail-line paths to a compact bean stitch pass', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      runningStitchLength: 2.5,
    };
    const detailPaths: SvgPathData[] = [
      { d: 'M0 0 L10 2', color: '#32455c', paintType: 'stroke', detailMode: 'line' },
    ];
    const detailPolylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 10, y: 2 }]],
    ];

    const elements = createElements(detailPaths, detailPolylines, settings, ['#32455c']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('detail-line');
    const stitches = elements[0].digitize(settings);
    expect(stitches.length).toBeGreaterThan(10);
  });

  it('drops noisy generated cartoon detail lines but preserves small cool details', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const detailPaths: SvgPathData[] = [
      { d: 'M0 0 L12 2', color: '#76a5bd', paintType: 'stroke', detailMode: 'line', traceMode: 'cartoon_render' },
      { d: 'M0 0 L4 1', color: '#1f4a65', paintType: 'stroke', detailMode: 'line', traceMode: 'cartoon_render' },
    ];
    const detailPolylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 12, y: 2 }]],
      [[{ x: 0, y: 0 }, { x: 4, y: 1 }]],
    ];

    const elements = createElements(detailPaths, detailPolylines, settings, ['#76a5bd', '#1f4a65']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('detail-line');
    expect(elements[0].color).toBe('#1f4a65');
  });

  it('preserves meaningful warm generated cartoon detail contours as source outlines', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const detailPaths: SvgPathData[] = [
      { d: 'M0 0 C 10 2 20 12 35 30', color: '#bd3e72', paintType: 'stroke', detailMode: 'line', traceMode: 'cartoon_render' },
    ];
    const detailPolylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 10, y: 2 }, { x: 20, y: 12 }, { x: 35, y: 30 }]],
    ];

    const elements = createElements(detailPaths, detailPolylines, settings, ['#bd3e72']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('detail-line');
    const stitches = elements[0].digitize(settings);
    expect(stitches.length).toBeGreaterThan(10);
  });

  it('preserves small light-neutral generated cartoon detail lines for low-resolution badge text', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const detailPaths: SvgPathData[] = [
      { d: 'M0 0 C 4 2 10 2 16 1', color: '#bec098', paintType: 'stroke', detailMode: 'line', traceMode: 'cartoon_render' },
    ];
    const detailPolylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 4, y: 2 }, { x: 10, y: 2 }, { x: 16, y: 1 }]],
    ];

    const elements = createElements(detailPaths, detailPolylines, settings, ['#bec098']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('detail-line');
  });

  it('uses a single bean stitch pass for stroke paths in outline_light_fill', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'outline_light_fill',
    };
    const strokePaths: SvgPathData[] = [
      { d: 'M0 0 L10 0', color: '#111827', paintType: 'stroke' },
    ];

    const elements = createElements(strokePaths, polylinesByPath, settings, ['#111827']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('bean-stitch');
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

  describe('solid-fill row spacing cap', () => {
    // Build a polygon large enough that fill emits real rows: a 30mm square.
    const largeSquare: Point[][] = [
      [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 30 },
        { x: 0, y: 30 },
        { x: 0, y: 0 },
      ],
    ];
    const largePath: SvgPathData[] = [
      { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#ff0000' },
    ];

    function countFillRows(stitches: Array<{ y: number; cmd: number }>): number {
      const ys = new Set<number>();
      for (const s of stitches) ys.add(Math.round(s.y * 10) / 10);
      return ys.size;
    }

    it('auto_fill caps user-chosen rowSpacing at 0.55mm so fills render solid without over-densifying', () => {
      // User picks 0.7mm — too sparse for solid coverage. The cap should kick in.
      const sparseSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
      };
      const elements = createElements(largePath, largeSquare.map(p => [p]) as unknown as Point[][][], sparseSettings, ['#ff0000']);
      // Wrapper preserves type 'fill-stitch' from inner element.
      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');

      // Calling digitize directly with rowSpacing 0.7 should produce ~0.55mm rows
      // (the cap), giving roughly 30/0.55 = 55 rows for a 30mm-tall polygon.
      const stitches = elements[0].digitize(sparseSettings);
      const rowCount = countFillRows(stitches);
      // At true 0.55mm: ~55 rows. At uncapped 0.7mm: ~43 rows. Require > 50 to
      // confirm cap engaged.
      expect(rowCount).toBeGreaterThan(50);
    });

    it('auto_fill does NOT override a user-chosen tighter rowSpacing (cap is a max)', () => {
      // User picks 0.2mm — even tighter than the 0.55mm cap. Should be preserved.
      const tightSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.2,
      };
      const elements = createElements(largePath, largeSquare.map(p => [p]) as unknown as Point[][][], tightSettings, ['#ff0000']);
      const stitches = elements[0].digitize(tightSettings);
      const rowCount = countFillRows(stitches);
      // 30mm / 0.2mm = 150 rows. Require > 120 to confirm the user's tighter
      // setting wasn't widened to the 0.55 cap.
      expect(rowCount).toBeGreaterThan(120);
    });

    it('generated cartoon render auto_fill uses Minnie-like solid-fill rows', () => {
      const cartoonPath: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#ff0000', traceMode: 'cartoon_render' },
      ];
      const defaultSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
      };
      const elements = createElements(
        cartoonPath,
        largeSquare.map(p => [p]) as unknown as Point[][][],
        defaultSettings,
        ['#ff0000'],
      );
      const stitches = elements[0].digitize(defaultSettings);
      const stitchCount = stitches.length;

      // Generated cartoon patches should use ordinary filled-region row spacing,
      // not the old sparse 1.0mm cartoon pass that looked hollow in PES viewers.
      // The rows are angled for patch output, so unique-y row counting is no
      // longer a stable proxy; use total stitch density instead.
      expect(stitchCount).toBeGreaterThan(300);
      expect(stitchCount).toBeLessThan(800);
    });

    it('does not add synthetic fill-contour outlines for generated cartoon patch fills', () => {
      const cartoonPath: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#ff0000', traceMode: 'cartoon_render' },
      ];
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const elements = createElements(
        cartoonPath,
        largeSquare.map(p => [p]) as unknown as Point[][][],
        settings,
        ['#ff0000', '#050605'],
      );

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
    });

    it('preserves small generated cartoon fill holes such as leg gaps', () => {
      const outer: Point[] = [
        { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 },
      ];
      const smallGap: Point[] = [
        { x: 8, y: 8 }, { x: 11, y: 8 }, { x: 11, y: 11 }, { x: 8, y: 11 }, { x: 8, y: 8 },
      ];
      const cartoonPath: SvgPathData[] = [
        { d: 'M0 0 L20 0 L20 20 L0 20 Z M8 8 L11 8 L11 11 L8 11 Z', color: '#ff0000', traceMode: 'cartoon_render' },
      ];
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        pullCompensation: 0,
        rowSpacing: 0.5,
        fillStitchLength: 1,
      };
      const elements = createElements(
        cartoonPath,
        [[outer, smallGap]],
        settings,
        ['#ff0000'],
      );
      const stitches = elements[0].digitize(settings);

      expect(stitches.some(stitch =>
        stitch.cmd === STITCH
        && stitch.x > 8.2
        && stitch.x < 10.8
        && stitch.y > 8.2
        && stitch.y < 10.8,
      )).toBe(false);
    });

    it('applies generated cartoon density after hoop-fit scale compensation', () => {
      const cartoonPath: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#ff0000', traceMode: 'cartoon_render' },
      ];
      const scaledSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 7,
        stitchScaleCompensation: 10,
      };
      const elements = createElements(
        cartoonPath,
        largeSquare.map(p => [p]) as unknown as Point[][][],
        scaledSettings,
        ['#ff0000'],
      );
      const stitches = elements[0].digitize(scaledSettings);
      const rowCount = countFillRows(stitches);

      expect(rowCount).toBeGreaterThan(30);
      expect(rowCount).toBeLessThan(60);
    });

    it('keeps small generated cartoon whites dense after hoop-fit scale compensation', () => {
      const cartoonPath: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#ffffff', traceMode: 'cartoon_render' },
      ];
      const scaledSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 7,
        fillStitchLength: 35,
        stitchScaleCompensation: 10,
      };
      const elements = createElements(
        cartoonPath,
        largeSquare.map(p => [p]) as unknown as Point[][][],
        scaledSettings,
        ['#ffffff'],
      );
      const stitches = elements[0].digitize(scaledSettings);
      const rowCount = countFillRows(stitches);

      expect(rowCount).toBeGreaterThanOrEqual(10);
    });

    it('fills light neutral generated cartoon regions instead of treating them as sparse line detail', () => {
      const cartoonPath: SvgPathData[] = [
        {
          d: 'M0 0 L30 0 L30 30 L0 30 Z',
          color: '#b1b5bc',
          fillMode: 'sparse',
          traceMode: 'cartoon_render',
        },
      ];
      const defaultSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
      };
      const elements = createElements(
        cartoonPath,
        largeSquare.map(p => [p]) as unknown as Point[][][],
        defaultSettings,
        ['#b1b5bc'],
      );
      const stitches = elements[0].digitize(defaultSettings);
      const rowCount = countFillRows(stitches);

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
      expect(rowCount).toBeGreaterThan(85);
      expect(rowCount).toBeLessThan(105);
    });

    it('preserves generated cartoon light neutral thread colors', () => {
      const cartoonPath: SvgPathData[] = [
        {
          d: 'M0 0 L30 0 L30 30 L0 30 Z',
          color: '#b1b5bc',
          fillMode: 'sparse',
          traceMode: 'cartoon_render',
        },
      ];
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const elements = createElements(
        cartoonPath,
        largeSquare.map(p => [p]) as unknown as Point[][][],
        settings,
        ['#b1b5bc', '#ffffff'],
      );

      expect(elements).toHaveLength(1);
      expect(elements[0].color.toLowerCase()).toBe('#b1b5bc');
    });

    it('generated cartoon sparse auto_fill promotes to solid machine fill', () => {
      const cartoonPath: SvgPathData[] = [
        {
          d: 'M0 0 L30 0 L30 30 L0 30 Z',
          color: '#ff0000',
          fillMode: 'sparse',
          traceMode: 'cartoon_render',
        },
      ];
      const defaultSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
      };
      const elements = createElements(
        cartoonPath,
        largeSquare.map(p => [p]) as unknown as Point[][][],
        defaultSettings,
        ['#ff0000'],
      );

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
      const stitches = elements[0].digitize(defaultSettings);
      const rowCount = countFillRows(stitches);
      expect(rowCount).toBeGreaterThan(50);
    });

    it('outline_light_fill (sparse-by-design) is NOT row-spacing-capped', () => {
      // Sparse fills are intentional for outline_light_fill — the wrapper must
      // not engage here.
      const sparseSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'outline_light_fill',
        rowSpacing: 1.5,
      };
      const elements = createElements(largePath, largeSquare.map(p => [p]) as unknown as Point[][][], sparseSettings, ['#ff0000']);
      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-with-running-outline');
    });
  });

  describe('text paths (data-text="true")', () => {
    const textPaths: SvgPathData[] = [
      { d: 'M0 0 L10 0 L10 10 L0 10 Z', color: '#000000', isText: true },
    ];

    it('routes text paths to a fill-stitch element regardless of stitchType', () => {
      for (const stitchType of ['running_stitch', 'outline_light_fill', 'whitework', 'satin_column', 'auto_fill'] as const) {
        const settings: EmbroiderySettings = { ...DEFAULT_EMBROIDERY_SETTINGS, stitchType };
        const elements = createElements(textPaths, polylinesByPath, settings, ['#000000']);
        expect(elements).toHaveLength(1);
        expect(elements[0].type).toBe('fill-stitch');
      }
    });

    it('keeps text paths as filled glyphs when outlineOnly (Highlights only) is enabled', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        outlineOnly: true,
      };
      const elements = createElements(textPaths, polylinesByPath, settings, ['#000000']);
      // Text must still produce a fill-stitch element, not the outline-only
      // element that traces the letterforms' contours (illegible for script fonts).
      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
    });

    it('uses denser row spacing and shorter stitch length for text fill so small letterforms read as solid', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'whitework',
        // Very sparse fill settings — text should NOT inherit these as-is.
        rowSpacing: 2.0,
        fillStitchLength: 4.0,
      };
      const elements = createElements(textPaths, polylinesByPath, settings, ['#000000']);
      expect(elements).toHaveLength(1);

      const stitches = elements[0].digitize(settings);
      expect(stitches.length).toBeGreaterThan(0);

      // With the overrides (rowSpacing ≤ 0.25, fillStitchLength ≤ 1.0) the
      // 10×10 square produces ~40 rows of fill. Sparse user settings alone
      // would have produced ~5. Use the row count as a cheap stand-in.
      const minY = Math.min(...stitches.map(s => s.y));
      const maxY = Math.max(...stitches.map(s => s.y));
      const uniqueYs = new Set(stitches.map(s => Math.round(s.y * 10) / 10));
      expect(maxY - minY).toBeGreaterThan(5);
      // ≥ 30 distinct rows means rowSpacing was clamped near 0.25mm, not the 2.0mm setting.
      expect(uniqueYs.size).toBeGreaterThanOrEqual(30);
    });

    it('routes complex text overlays to contour running stitches instead of dense fill', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        rowSpacing: 2.0,
        fillStitchLength: 4.0,
        runningStitchLength: 2.0,
      };
      const complexGlyphPolylines: Point[][] = Array.from({ length: 11 }, (_, index) => {
        const x = index * 12;
        return [
          { x, y: 0 },
          { x: x + 10, y: 0 },
          { x: x + 10, y: 10 },
          { x, y: 10 },
          { x, y: 0 },
        ];
      });
      const elements = createElements(textPaths, [complexGlyphPolylines], settings, ['#000000']);
      const stitches = elements[0].digitize(settings);

      expect(elements[0].type).toBe('fill-stitch');
      expect(stitches.length).toBeGreaterThan(0);
      expect(stitches.length).toBeLessThan(1200);
    });

    it('respects user settings when they are already denser than the text-fill caps', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'outline_light_fill',
        rowSpacing: 0.2,
        fillStitchLength: 0.8,
      };
      const elements = createElements(textPaths, polylinesByPath, settings, ['#000000']);
      // Text element should still produce fill; user's denser values are kept (Math.min).
      expect(elements[0].type).toBe('fill-stitch');
      const stitches = elements[0].digitize(settings);
      expect(stitches.length).toBeGreaterThan(0);
    });
  });

  describe('cartoon_render dark/black path handling', () => {
    it('skips small cartoon_render black paths without solidFill', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const cartoonBlackPaths: SvgPathData[] = [
        { d: 'M0 0 L10 0 L10 10 L0 10 Z', color: '#000000', traceMode: 'cartoon_render' },
      ];
      const elements = createElements(cartoonBlackPaths, polylinesByPath, settings, ['#000000']);

      expect(elements).toHaveLength(0);
    });

    it('keeps larger cartoon_render black paths without solidFill as top outline linework', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const cartoonBlackPaths: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#000000', traceMode: 'cartoon_render' },
      ];
      const broadPolyline: Point[][][] = [[[
        { x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 },
      ]]];
      const elements = createElements(cartoonBlackPaths, broadPolyline, settings, ['#000000']);

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('detail-line');
    });

    it('drops cartoon_render black paths with solidFill as splotches', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const cartoonBlackPaths: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#000000', fillMode: 'solid', traceMode: 'cartoon_render' },
      ];
      const broadPolyline: Point[][][] = [[[
        { x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 },
      ]]];
      const elements = createElements(cartoonBlackPaths, broadPolyline, settings, ['#000000']);

      expect(elements).toHaveLength(0);
    });

    it('uses dense row spacing for dark solidFill cartoon paths (not sparse cartoon density)', () => {
      const largeSquare: Point[][] = [
        [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 }],
      ];
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
      };
      const cartoonBlackPaths: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#333333', fillMode: 'solid', traceMode: 'cartoon_render' },
      ];
      const elements = createElements(
        cartoonBlackPaths,
        [largeSquare] as unknown as Point[][][],
        settings,
        ['#333333'],
      );
      const stitches = elements[0].digitize(settings);
      const ys = new Set(stitches.map(s => Math.round(s.y * 10) / 10));

      // SolidFillRowCap caps at 0.55mm → ~55 rows for 30mm. The sparse
      // CartoonRenderFillDensity (≥1.0mm) would give ~30 rows. Require >50
      // to confirm the dense cap is used for dark fills.
      expect(ys.size).toBeGreaterThan(50);
    });

    it('keeps medium dark cartoon shadow blobs as normal region-level fill pass elements', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const largeShape: Point[] = [
        { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 },
      ];
      const mediumShadow: Point[] = [
        { x: 30, y: 0 }, { x: 36, y: 0 }, { x: 36, y: 6 }, { x: 30, y: 6 }, { x: 30, y: 0 },
      ];
      const cartoonDarkPaths: SvgPathData[] = [
        { d: 'M0 0 L20 0 L20 20 L0 20 Z M30 0 L36 0 L36 6 L30 6 Z', color: '#333333', fillMode: 'solid', traceMode: 'cartoon_render' },
      ];
      const elements = createElements(
        cartoonDarkPaths,
        [[largeShape, mediumShadow]],
        settings,
        ['#333333'],
      );

      expect(elements).toHaveLength(2);
      expect(elements[0].polylines).toHaveLength(1);
      expect(elements[1].polylines).toHaveLength(1);
    });

    it('drops tiny near-black cartoon splotches', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const largeShape: Point[] = [
        { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 },
      ];
      const tinyPupil: Point[] = [
        { x: 30, y: 0 }, { x: 32, y: 0 }, { x: 32, y: 2 }, { x: 30, y: 2 }, { x: 30, y: 0 },
      ];
      const cartoonDarkPaths: SvgPathData[] = [
        { d: 'M0 0 L20 0 L20 20 L0 20 Z M30 0 L32 0 L32 2 L30 2 Z', color: '#000000', fillMode: 'solid', traceMode: 'cartoon_render' },
      ];
      const elements = createElements(
        cartoonDarkPaths,
        [[largeShape, tinyPupil]],
        settings,
        ['#000000'],
      );

      expect(elements).toHaveLength(0);
    });

    it('still produces running stitches for non-cartoon dark paths without solidFill (line art outlines)', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const lineArtPaths: SvgPathData[] = [
        { d: 'M0 0 L10 0 L10 10 L0 10 Z', color: '#000000' },
      ];
      const elements = createElements(lineArtPaths, polylinesByPath, settings, ['#000000']);

      expect(elements).toHaveLength(1);
      // Non-cartoon dark paths are thin boundary strokes → running stitch
      expect(elements[0].type).toBe('running-stitch');
    });

    it('skips cartoon_render very dark paths without solidFill', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const cartoonDarkPaths: SvgPathData[] = [
        { d: 'M0 0 L10 0 L10 10 L0 10 Z', color: '#0a0a0a', traceMode: 'cartoon_render' },
      ];
      const elements = createElements(cartoonDarkPaths, polylinesByPath, settings, ['#0a0a0a']);

      expect(elements).toHaveLength(0);
    });

    it('drops broad cartoon_render very dark paths WITH solidFill as splotches', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const cartoonDarkPaths: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#0a0a0a', fillMode: 'solid', traceMode: 'cartoon_render' },
      ];
      const broadPolyline: Point[][][] = [[[
        { x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 },
      ]]];
      const elements = createElements(cartoonDarkPaths, broadPolyline, settings, ['#0a0a0a']);

      expect(elements).toHaveLength(0);
    });
  });
});
