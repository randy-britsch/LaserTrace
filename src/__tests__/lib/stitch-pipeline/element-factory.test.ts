import {
  hexLuminance,
  normalizePalette,
  createElements,
} from '@/lib/processing/stitch-pipeline/element-factory';
import { assemblePlan } from '@/lib/processing/stitch-pipeline/plan-assembler';
import { JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/types';
import type { SvgPathData } from '@/lib/processing/stitch-pipeline/types';
import type { EmbroiderySettings } from '@/lib/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';
import { EMBROIDERY_STITCH_ROLE } from '@/lib/embroidery-svg-contract';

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

  it('marks long lettering fill jumps for trimming before PES encoding', () => {
    const left = squarePolyline[0];
    const right = left.map(point => ({ x: point.x + 30, y: point.y }));
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      letteringGraphics: true,
      rowSpacing: 0.25,
      fillStitchLength: 3,
      pullCompensation: 0,
    };
    const elements = createElements(
      [{ d: 'M0 0 L10 0 L10 10 L0 10 Z M30 0 L40 0 L40 10 L30 10 Z', color: '#ff0000' }],
      [[left, right]], settings, ['#ff0000'],
    );
    const commands = elements[0].digitize(settings).map(stitch => stitch.cmd);
    const trim = commands.indexOf(TRIM);
    expect(trim).toBeGreaterThan(-1);
    expect(commands[trim + 1]).toBe(JUMP);
  });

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

  it.each([
    ['running_stitch', 'running-stitch'],
    ['bean_stitch', 'bean-stitch'],
    ['zigzag', 'zigzag-stitch'],
    ['ripple_stitch', 'ripple-stitch'],
    ['manual_stitch', 'manual-stitch'],
  ] as const)('uses the %s generator for stroked paths', (stitchType, expectedType) => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType,
      runningStitchLength: 2.5,
    };
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 10, y: 0 },
    ];
    const elements = createElements(
      [{ d: 'M0 0 L5 0 L10 0', color: '#ff0000', paintType: 'stroke' }],
      [[line]],
      settings,
      ['#ff0000'],
    );

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe(expectedType);
    expect(elements[0].digitize(settings).some((stitch) => stitch.cmd === STITCH)).toBe(true);
  });

  it('keeps source-region outlines as linework instead of filling them', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'logo',
    };
    const outlinePaths: SvgPathData[] = [
      { d: 'M0 0 L10 0 L10 10 L0 10 Z', color: '#6b3544', sourceRegionRole: 'outline' },
    ];

    const elements = createElements(outlinePaths, [squarePolyline], settings, ['#6b3544']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('detail-line');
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

  it('preserves independent routing on layered cartoon outline details', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const outlinePaths: SvgPathData[] = [
      {
        d: 'M0 0 L30 0 L30 30 L0 30 Z M60 0 L90 0 L90 30 L60 30 Z',
        color: '#050605',
        paintType: 'fill',
        stitchRole: EMBROIDERY_STITCH_ROLE.sourceOutline,
        traceMode: 'cartoon-render',
      },
    ];
    const outlinePolylines: Point[][] = [
      [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 }],
      [{ x: 60, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 30 }, { x: 60, y: 30 }, { x: 60, y: 0 }],
    ];

    const elements = createElements(outlinePaths, [outlinePolylines], settings, ['#050605']);

    expect(elements).toHaveLength(1);
    expect(elements[0].renderLayer).toBe(7);
    expect(elements[0].routeRunsIndependently).toBe(true);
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

  it('splits tiny direct dark details from broad black linework', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const broadBlackContour: Point[] = [
      { x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 },
    ];
    const tinyBlackDetail: Point[] = [
      { x: 70, y: 0 }, { x: 72, y: 0 }, { x: 72, y: 2 }, { x: 70, y: 2 }, { x: 70, y: 0 },
    ];
    const elements = createElements(
      [{ d: 'M0 0 L60 0 L60 30 L0 30 Z M70 0 L72 0 L72 2 L70 2 Z', color: '#050505', paintType: 'fill' }],
      [[broadBlackContour, tinyBlackDetail]],
      settings,
      ['#050505'],
    );

    expect(elements.map(element => element.type)).toEqual(['fill-stitch', 'detail-line']);
    expect(elements[0].polylines).toEqual([tinyBlackDetail]);
    expect(elements[1].polylines).toEqual([broadBlackContour]);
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

  it('densifies compact direct SVG dark fills so eye details survive auto-fill', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      directSvgSparseFill: true,
    };
    const compactDetail: Point[][] = [[
      { x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 4 }, { x: 0, y: 4 }, { x: 0, y: 0 },
    ]];
    const broadOutline: Point[][] = [[
      { x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 },
    ]];
    const darkPaths: SvgPathData[] = [
      { d: 'M0 0 L8 0 L8 4 L0 4 Z', color: '#080000', paintType: 'fill' },
      { d: 'M0 0 L40 0 L40 20 L0 20 Z', color: '#080000', paintType: 'fill' },
    ];

    const elements = createElements(darkPaths, [compactDetail, broadOutline], settings, ['#080000']);
    const compactStitches = elements[0].digitize(settings);
    const broadStitches = elements[1].digitize(settings);

    expect(compactStitches.length).toBeGreaterThan(20);
    expect(broadStitches.length).toBeLessThan(compactStitches.length * 2);
  });

  it('routes direct SVG filled dark shapes as solid fill under sparse SVG defaults', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      rowSpacing: 0.55,
      fillStitchLength: 4,
      directSvgSparseFill: true,
    };
    const darkFill: SvgPathData = {
      d: 'M0 0 L40 0 L40 20 L0 20 Z',
      color: '#080000',
      paintType: 'fill',
    };

    const elements = createElements([darkFill], [squarePolyline], settings, ['#080000']);
    const stitches = elements[0].digitize(settings);

    expect(stitches.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(500);
  });

  it('keeps broad direct SVG dark linework sparse for outer tracing', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const complexLine = Array.from({ length: 260 }, (_, index) => ({
      x: 100 + (index % 20) * 50,
      y: 100 + Math.floor(index / 20) * 70,
    }));
    const linePath: SvgPathData = {
      d: 'M 100 100 L 1100 100 L 1100 1100 L 100 1100 Z',
      color: '#060302',
      paintType: 'stroke',
      detailMode: 'line',
    };

    const elements = createElements([linePath], [[complexLine]], settings, ['#060302']);
    const stitches = elements[0].digitize(settings);

    expect(stitches.length).toBeLessThan(2500);
    expect(stitches.length).toBeGreaterThan(100);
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

  it('uses measured satin width for marked source outlines', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const sourceOutlinePaths: SvgPathData[] = [
      {
        d: 'M0 0 L10 0',
        color: '#24384a',
        paintType: 'stroke',
        stitchRole: EMBROIDERY_STITCH_ROLE.sourceOutline,
        sourceOutlineWidth: 12,
      },
    ];

    const sourceOutlinePolylines: Point[][][] = [[[
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]]];
    const elements = createElements(sourceOutlinePaths, sourceOutlinePolylines, settings, ['#24384a']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('satin-column');
    expect(elements[0].renderLayer).toBe(100);
    expect(elements[0].directBridgeMaxMm).toBe(4.5);
  });

  it('fills source outline regions instead of reducing them to running contours', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const outlineRegionPaths: SvgPathData[] = [
      {
        d: 'M0 0 L10 0 L10 10 L0 10 Z M3 3 L7 3 L7 7 L3 7 Z',
        color: '#6b3544',
        paintType: 'fill',
        fillRule: 'evenodd',
        sourceRegionRole: 'outline',
      },
    ];
    const outlinePolylines: Point[][][] = [[
      [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }],
      [{ x: 3, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 3, y: 7 }, { x: 3, y: 3 }],
    ]];

    const elements = createElements(outlineRegionPaths, outlinePolylines, settings, ['#6b3544']);
    const stitches = elements[0].digitize(settings).filter(stitch => stitch.cmd === STITCH);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('fill-stitch');
    expect(stitches.length).toBeGreaterThan(0);
    expect(stitches.every(stitch => !(stitch.x > 3.25 && stitch.x < 6.75 && stitch.y > 3.25 && stitch.y < 6.75))).toBe(true);
  });

  it('scales source-outline bridge allowance with hoop compensation', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      stitchScaleCompensation: 4,
    };
    const sourceOutlinePaths: SvgPathData[] = [
      {
        d: 'M0 0 L10 0',
        color: '#24384a',
        paintType: 'stroke',
        stitchRole: EMBROIDERY_STITCH_ROLE.sourceOutline,
        sourceOutlineWidth: 12,
      },
    ];

    const elements = createElements(sourceOutlinePaths, polylinesByPath, settings, ['#24384a']);

    expect(elements[0].directBridgeMaxMm).toBe(18);
  });

  it('stitches bottom-reaching landscape fills after source outlines', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
    };
    const paths: SvgPathData[] = [
      {
        d: 'M0 0 L100 0 L100 70 L0 70 Z',
        color: '#d7835f',
        paintType: 'fill',
        sourceRegionRole: 'fill',
      },
      {
        d: 'M80 40 L90 40 L90 70 L80 70 Z M0 70 L100 70 L100 100 L0 100 Z',
        color: '#426c53',
        paintType: 'fill',
        sourceRegionRole: 'fill',
      },
      {
        d: 'M10 70 L90 70',
        color: '#24384a',
        paintType: 'stroke',
        stitchRole: EMBROIDERY_STITCH_ROLE.sourceOutline,
        sourceOutlineWidth: 10,
      },
      {
        d: 'M82 67 L84 69 L85 70 L88 70',
        color: '#24384a',
        paintType: 'stroke',
        stitchRole: EMBROIDERY_STITCH_ROLE.sourceOutline,
        sourceOutlineWidth: 2,
      },
      {
        d: 'M88 70 L88 70.4',
        color: '#24384a',
        paintType: 'stroke',
        stitchRole: EMBROIDERY_STITCH_ROLE.sourceOutline,
        sourceOutlineWidth: 2,
      },
      {
        d: 'M0 50 L50 0 L100 50 L50 100 Z',
        color: '#24384a',
        paintType: 'stroke',
        stitchRole: EMBROIDERY_STITCH_ROLE.sourceOutline,
        sourceOutlineWidth: 2,
      },
    ];
    const polylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 70 }, { x: 0, y: 70 }, { x: 0, y: 0 }]],
      [
        [{ x: 80, y: 40 }, { x: 90, y: 40 }, { x: 90, y: 70 }, { x: 80, y: 70 }, { x: 80, y: 40 }],
        [{ x: 0, y: 70 }, { x: 100, y: 70 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 70 }],
      ],
      [[{ x: 10, y: 70 }, { x: 90, y: 70 }]],
      [[{ x: 82, y: 67 }, { x: 84, y: 69 }, { x: 85, y: 70 }, { x: 88, y: 70 }]],
      [[{ x: 88, y: 70 }, { x: 88, y: 70.4 }]],
      [[{ x: 0, y: 50 }, { x: 50, y: 0 }, { x: 100, y: 50 }, { x: 50, y: 100 }, { x: 0, y: 50 }]],
    ];

    const elements = createElements(paths, polylines, settings, ['#d7835f', '#24384a', '#426c53']);
    const foregroundTreeOutline = elements.find(element => (
      element.type === 'satin-column'
      && element.polylines.some(polyline => polyline.some(point => point.x === 85 && point.y === 70))
    ));
    const longSharedBoundary = elements.find(element => (
      element.type === 'satin-column'
      && element.polylines.some(polyline => polyline[0]?.x === 10 && polyline[0]?.y === 70)
    ));
    const shortTreeBase = elements.find(element => (
      element.type === 'satin-column'
      && element.polylines.some(polyline => polyline[0]?.x === 88 && polyline[0]?.y === 70)
    ));
    const circleOutline = elements.find(element => (
      element.type === 'satin-column'
      && element.polylines.some(polyline => (
        polyline.length > 2
        && polyline[0].x === polyline[polyline.length - 1].x
        && polyline[0].y === polyline[polyline.length - 1].y
      ))
    ));
    const blocks = assemblePlan(elements, settings);
    const mountainFillIndex = blocks.findIndex(block => block.color === '#d7835f');
    const treeFillIndex = blocks.findIndex(block => block.color === '#426c53' && block.renderLayer === undefined);
    const openOutlineIndex = blocks.findIndex(block => block.color === '#24384a' && block.renderLayer === 100);
    const grassFillIndex = blocks.findIndex(block => block.color === '#426c53' && block.renderLayer === 101);
    const treeOutlineIndex = blocks.findIndex(block => block.color === '#24384a' && block.renderLayer === 102);

    expect(mountainFillIndex).toBeLessThan(treeFillIndex);
    expect(treeFillIndex).toBeLessThan(openOutlineIndex);
    expect(openOutlineIndex).toBeLessThan(grassFillIndex);
    expect(grassFillIndex).toBeLessThan(treeOutlineIndex);
    expect(foregroundTreeOutline?.renderLayer).toBe(102);
    expect(longSharedBoundary?.renderLayer).toBe(100);
    expect(shortTreeBase?.renderLayer).toBe(102);
    expect(circleOutline?.renderLayer).toBe(103);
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

  it('preserves source ink for source outlines inside colored fill regions', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
      stitchScaleCompensation: 12.99,
    };
    const paths: SvgPathData[] = [
      {
        d: 'M0 0 L20 0 L20 20 L0 20 Z',
        color: '#15551b',
        fillMode: 'solid',
        stitchRole: EMBROIDERY_STITCH_ROLE.fillRegion,
        traceMode: 'cartoon_render',
      },
      {
        d: 'M5 10 L15 10',
        color: '#1e1d1c',
        paintType: 'stroke',
        detailMode: 'line',
        stitchRole: EMBROIDERY_STITCH_ROLE.sourceOutline,
        traceMode: 'cartoon_render',
      },
    ];
    const polylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 }]],
      [[{ x: 5, y: 10 }, { x: 15, y: 10 }]],
    ];

    const elements = createElements(paths, polylines, settings, ['#15551b', '#1e1d1c']);
    const sourceOutline = elements.find(element => element.type === 'detail-line');

    expect(sourceOutline?.color).toBe('#1e1d1c');
  });

  it('preserves explicit near-black generated cartoon detail lines', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const detailPaths: SvgPathData[] = [
      { d: 'M0 0 L28 0 L28 3 L0 3 Z', color: '#060302', paintType: 'stroke', detailMode: 'line', traceMode: 'cartoon_render' },
    ];
    const detailPolylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 28, y: 0 }, { x: 28, y: 3 }, { x: 0, y: 3 }, { x: 0, y: 0 }]],
    ];

    const elements = createElements(detailPaths, detailPolylines, settings, ['#060302']);

    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe('detail-line');
    expect(elements[0].color).toBe('#060302');
  });

  it('does not duplicate synthetic outlines when generated cartoon source linework exists', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const paths: SvgPathData[] = [
      { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#ffffff', fillMode: 'solid', traceMode: 'cartoon_render' },
      { d: 'M0 0 L28 0 L28 3 L0 3 Z', color: '#060302', paintType: 'stroke', detailMode: 'line', traceMode: 'cartoon_render' },
    ];
    const polylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 }]],
      [[{ x: 0, y: 0 }, { x: 28, y: 0 }, { x: 28, y: 3 }, { x: 0, y: 3 }, { x: 0, y: 0 }]],
    ];

    const elements = createElements(paths, polylines, settings, ['#ffffff', '#060302']);

    expect(elements).toHaveLength(2);
    expect(elements[0].color).toBe('#ffffff');
    expect(elements[1].color).toBe('#060302');
    expect(elements[1].type).toBe('detail-line');
  });

  it('recolors generated cartoon dark linework from the containing color region', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const paths: SvgPathData[] = [
      { d: 'M0 0 L40 0 L40 40 L0 40 Z', color: '#76a5bd', stitchRole: 'fill-region', fillMode: 'solid', traceMode: 'cartoon_render' },
      { d: 'M10 10 L30 10 L30 12 L10 12 Z', color: '#050605', paintType: 'stroke', stitchRole: 'detail-line', detailMode: 'line', traceMode: 'cartoon_render' },
    ];
    const polylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }, { x: 0, y: 0 }]],
      [[{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 12 }, { x: 10, y: 12 }, { x: 10, y: 10 }]],
    ];

    const elements = createElements(paths, polylines, settings, ['#76a5bd', '#1f4a65', '#050605']);

    expect(elements.map(element => `${element.color}:${element.type}`)).toContain('#1f4a65:detail-line');
  });

  it('preserves saturated dark cartoon detail-line colors such as irises', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const paths: SvgPathData[] = [
      { d: 'M0 0 L40 0 L40 40 L0 40 Z', color: '#76a5bd', stitchRole: 'fill-region', fillMode: 'solid', traceMode: 'cartoon_render' },
      { d: 'M10 10 L32 10 L32 32 L10 32 Z', color: '#61193e', paintType: 'stroke', stitchRole: 'detail-line', detailMode: 'line', traceMode: 'cartoon_render' },
    ];
    const polylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }, { x: 0, y: 0 }]],
      [[{ x: 10, y: 10 }, { x: 32, y: 10 }, { x: 32, y: 32 }, { x: 10, y: 32 }, { x: 10, y: 10 }]],
    ];

    const elements = createElements(paths, polylines, settings, ['#76a5bd', '#1f4a65', '#61193e']);

    expect(elements.map(element => `${element.color}:${element.type}`)).toContain('#61193e:detail-line');
    expect(elements.map(element => `${element.color}:${element.type}`)).not.toContain('#1f4a65:detail-line');
  });

  it('scales generated cartoon detail-line stitch length before hoop fitting', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
      runningStitchLength: 22,
      stitchScaleCompensation: 8,
    };
    const paths: SvgPathData[] = [
      { d: 'M0 0 L160 0', color: '#050605', paintType: 'stroke', stitchRole: 'detail-line', detailMode: 'line', traceMode: 'cartoon_render' },
    ];
    const polylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 160, y: 0 }]],
    ];

    const elements = createElements(paths, polylines, settings, ['#050605']);
    const stitches = elements[0].digitize(settings).filter(stitch => stitch.cmd === 0);

    expect(stitches.length).toBeLessThan(25);
  });

  it('adds final dark outlines for meaningful cartoon fill region boundaries', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
    };
    const paths: SvgPathData[] = [
      { d: 'M0 0 L40 0 L40 30 L0 30 Z', color: '#e61114', fillMode: 'solid', traceMode: 'cartoon_render' },
      { d: 'M8 8 L16 8 L16 12 L8 12 Z', color: '#060302', fillMode: 'solid', traceMode: 'cartoon_render' },
    ];
    const polylines: Point[][][] = [
      [[{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 }]],
      [[{ x: 8, y: 8 }, { x: 16, y: 8 }, { x: 16, y: 12 }, { x: 8, y: 12 }, { x: 8, y: 8 }]],
    ];

    const elements = createElements(paths, polylines, settings, ['#e61114', '#060302']);

    expect(elements.map(element => `${element.color}:${element.type}`)).toContain('#060302:detail-line');
    expect(elements.at(-1)?.color).toBe('#060302');
    expect(elements.at(-1)?.type).toBe('detail-line');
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

  it('keeps overlapping traced fill regions filled in auto_fill_outline mode', () => {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill_outline',
      rowSpacing: 1,
      fillStitchLength: 3,
      pullCompensation: 0,
    };
    const overlappingContours: Point[][] = [
      [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }],
      [{ x: 5, y: 0 }, { x: 15, y: 0 }, { x: 15, y: 10 }, { x: 5, y: 10 }, { x: 5, y: 0 }],
    ];
    const elements = createElements(
      [{ d: 'M0 0 H10 V10 H0 Z M5 0 H15 V10 H5 Z', color: '#ff0000', paintType: 'fill' }],
      [overlappingContours],
      settings,
      ['#ff0000'],
    );
    const stitches = elements[0].digitize(settings);

    expect(stitches.some(stitch => stitch.cmd === STITCH
      && stitch.y > 4 && stitch.y < 6 && stitch.x > 6 && stitch.x < 9)).toBe(true);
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

    function countAngledFillRows(stitches: Array<{ x: number; y: number; cmd: number }>): number {
      const angle = 18 * Math.PI / 180;
      const rows = new Set<number>();
      for (const stitch of stitches) {
        if (stitch.cmd !== STITCH) continue;
        const row = -stitch.x * Math.sin(angle) + stitch.y * Math.cos(angle);
        rows.add(Math.round(row * 10) / 10);
      }
      return rows.size;
    }

    it('auto_fill caps larger user-chosen rowSpacing at 0.7mm', () => {
      const sparseSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 1.0,
      };
      const elements = createElements(largePath, largeSquare.map(p => [p]) as unknown as Point[][][], sparseSettings, ['#ff0000']);
      // Wrapper preserves type 'fill-stitch' from inner element.
      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');

      // A larger requested spacing is capped at 0.7mm, giving roughly 43 rows.
      const stitches = elements[0].digitize(sparseSettings);
      const rowCount = countFillRows(stitches);
      expect(rowCount).toBeGreaterThan(38);
      expect(rowCount).toBeLessThan(48);
    });

    it('auto_fill does NOT override a user-chosen tighter rowSpacing (cap is a max)', () => {
      // User picks 0.2mm — even tighter than the 0.7mm cap. Should be preserved.
      const tightSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.2,
      };
      const elements = createElements(largePath, largeSquare.map(p => [p]) as unknown as Point[][][], tightSettings, ['#ff0000']);
      const stitches = elements[0].digitize(tightSettings);
      const rowCount = countFillRows(stitches);
      // 30mm / 0.2mm = 150 rows. Require > 120 to confirm the user's tighter
      // setting wasn't widened to the 0.7 cap.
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
      expect(stitchCount).toBeLessThan(1300);
    });

    it('adds final dark contour outlines for generated cartoon patch fills', () => {
      const cartoonPath: SvgPathData[] = [
        { d: 'M0 0 L30 0 L30 30 L0 30 Z', color: '#ff0000', traceMode: 'cartoon_render' },
      ];
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        artworkStyle: 'logo',
      };
      const elements = createElements(
        cartoonPath,
        largeSquare.map(p => [p]) as unknown as Point[][][],
        settings,
        ['#ff0000', '#050605'],
      );

      expect(elements).toHaveLength(2);
      expect(elements[0].type).toBe('fill-stitch');
      expect(elements[1].type).toBe('detail-line');
      expect(elements[1].color).toBe('#050605');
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
      expect(rowCount).toBeLessThan(80);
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

    it('tightens large sparse cartoon fill regions regardless of hue', () => {
      const cartoonPath: SvgPathData[] = [
        {
          d: 'M0 0 L30 0 L30 30 L0 30 Z',
          color: '#d6a65f',
          fillMode: 'sparse',
          stitchRole: 'fill-region',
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
        ['#d6a65f'],
      );

      const rowCount = countAngledFillRows(elements[0].digitize(defaultSettings));
      expect(rowCount).toBeGreaterThan(80);
    });

    it('keeps compact sparse cartoon fill regions on the normal sparse density', () => {
      const cartoonPath: SvgPathData[] = [
        {
          d: 'M0 0 L12 0 L12 12 L0 12 Z',
          color: '#d6a65f',
          fillMode: 'sparse',
          stitchRole: 'fill-region',
          traceMode: 'cartoon_render',
        },
      ];
      const compactSquare: Point[] = [
        { x: 0, y: 0 },
        { x: 12, y: 0 },
        { x: 12, y: 12 },
        { x: 0, y: 12 },
        { x: 0, y: 0 },
      ];
      const defaultSettings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
      };
      const elements = createElements(
        cartoonPath,
        [[compactSquare]],
        defaultSettings,
        ['#d6a65f'],
      );

      const rowCount = countAngledFillRows(elements[0].digitize(defaultSettings));
      expect(rowCount).toBeLessThan(80);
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

    const authoredSatinPath: SvgPathData = {
      d: 'M0 0 L12 0 M0 2 L12 2',
      color: '#000000',
      isText: true,
      embroideryTextElement: 'satin',
      embroideryTextGroup: 'caption-word-0',
    };
    const authoredSatinRails: Point[][] = [
      [{ x: 0, y: 0 }, { x: 12, y: 0 }],
      [{ x: 0, y: 2 }, { x: 12, y: 2 }],
    ];

    it('routes text paths to a fill-stitch element regardless of stitchType', () => {
      for (const stitchType of ['running_stitch', 'outline_light_fill', 'whitework', 'satin_column', 'auto_fill'] as const) {
        const settings: EmbroiderySettings = { ...DEFAULT_EMBROIDERY_SETTINGS, stitchType };
        const elements = createElements(textPaths, polylinesByPath, settings, ['#000000']);
        expect(elements).toHaveLength(1);
        expect(elements[0].type).toBe('fill-stitch');
      }
    });

    it('keeps font-default authored lettering on its font construction', () => {
      const elements = createElements(
        [authoredSatinPath],
        [[authoredSatinRails[0], authoredSatinRails[1]]],
        { ...DEFAULT_EMBROIDERY_SETTINGS, letteringStyle: 'font_default' },
        ['#000000'],
      );

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('authored-satin-text');
    });

    it('supports explicit satin columns for authored lettering', () => {
      const elements = createElements(
        [authoredSatinPath],
        [[authoredSatinRails[0], authoredSatinRails[1]]],
        { ...DEFAULT_EMBROIDERY_SETTINGS, letteringStyle: 'satin' },
        ['#000000'],
      );

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('authored-satin-text');
    });

    it('switches authored satin lettering to running outlines when requested', () => {
      const satinElements = createElements(
        [authoredSatinPath],
        [[authoredSatinRails[0], authoredSatinRails[1]]],
        { ...DEFAULT_EMBROIDERY_SETTINGS, letteringStyle: 'font_default' },
        ['#000000'],
      );
      const runningElements = createElements(
        [authoredSatinPath],
        [[authoredSatinRails[0], authoredSatinRails[1]]],
        { ...DEFAULT_EMBROIDERY_SETTINGS, letteringStyle: 'running' },
        ['#000000'],
      );

      expect(satinElements[0].type).toBe('authored-satin-text');
      expect(runningElements[0].type).toBe('authored-running-text');
      expect(runningElements[0].digitize(DEFAULT_EMBROIDERY_SETTINGS).length)
        .not.toBe(satinElements[0].digitize(DEFAULT_EMBROIDERY_SETTINGS).length);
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

      // With the overrides (rowSpacing ≤ 0.4, fillStitchLength ≤ 1.0) the
      // 10×10 square produces ~25 rows of fill. Sparse user settings alone
      // would have produced ~5. Use the row count as a cheap stand-in.
      const minY = Math.min(...stitches.map(s => s.y));
      const maxY = Math.max(...stitches.map(s => s.y));
      const uniqueYs = new Set(stitches.map(s => Math.round(s.y * 10) / 10));
      expect(maxY - minY).toBeGreaterThan(5);
      // ≥ 20 distinct rows means rowSpacing was clamped near 0.4mm, not the 2.0mm setting.
      expect(uniqueYs.size).toBeGreaterThanOrEqual(20);
    });

    it('keeps complex text overlays densely filled', () => {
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
      const uniqueYs = new Set(stitches.map(stitch => Math.round(stitch.y * 10) / 10));

      expect(elements[0].type).toBe('fill-stitch');
      expect(stitches.length).toBeGreaterThan(700);
      expect(uniqueYs.size).toBeGreaterThanOrEqual(20);

      const finalOutlineStart = stitches.findIndex((stitch, index) => (
        stitch.cmd === TRIM
        && stitches[index + 1]?.cmd === JUMP
        && stitches[index + 2]?.cmd === STITCH
      ));
      expect(finalOutlineStart).toBeGreaterThan(0);
      expect(stitches.slice(finalOutlineStart + 2).filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(20);
      const trims = stitches.filter(stitch => stitch.cmd === TRIM);
      expect(trims.length).toBeGreaterThanOrEqual(complexGlyphPolylines.length);
      expect(trims.length).toBeLessThan(100);
      expect(stitches.every((stitch, index) => {
        if (stitch.cmd !== JUMP || stitches[index - 1]?.cmd === TRIM) return true;
        const previous = stitches[index - 1];
        return Math.hypot(stitch.x - previous.x, stitch.y - previous.y) <= 3;
      })).toBe(true);

      const shortStitches = stitches.filter((stitch, index) => {
        const previous = stitches[index - 1];
        return stitch.cmd === STITCH
          && previous?.cmd === STITCH
          && Math.hypot(stitch.x - previous.x, stitch.y - previous.y) < 0.45;
      });
      expect(shortStitches).toHaveLength(0);
    });

    it('fills long wide captions and adds an edge-defining outline pass', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        runningStitchLength: 1,
      };
      const captionPolylines: Point[][] = Array.from({ length: 24 }, (_, index) => {
        const x = index * 8;
        return [
          { x, y: 0 },
          { x: x + 3, y: 0 },
          { x: x + 3, y: 4 },
          { x, y: 4 },
          { x, y: 0 },
        ];
      });
      const elements = createElements(textPaths, [captionPolylines], settings, ['#000000']);
      const stitches = elements[0].digitize(settings);

      expect(elements[0].type).toBe('fill-stitch');
      expect(stitches.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(300);
      const finalOutlineStart = stitches.findIndex((stitch, index) => (
        stitch.cmd === TRIM
        && stitches[index + 1]?.cmd === JUMP
        && stitches[index + 2]?.cmd === STITCH
      ));
      expect(finalOutlineStart).toBeGreaterThan(0);
      expect(stitches.some(stitch => stitch.cmd === JUMP)).toBe(true);
      expect(stitches.every((stitch, index) => {
        if (stitch.cmd !== JUMP) return true;
        const previous = stitches[index - 1];
        const beforePrevious = stitches[index - 2];
        const jumpDistance = previous
          ? Math.hypot(stitch.x - previous.x, stitch.y - previous.y)
          : 0;
        return jumpDistance <= 3 || beforePrevious?.cmd === TRIM || previous?.cmd === TRIM;
      })).toBe(true);
    });

    it('keeps letter counters open while filling the surrounding glyph', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        rowSpacing: 2.0,
        fillStitchLength: 4.0,
      };
      const outer: Point[] = [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 },
      ];
      const counter: Point[] = [
        { x: 3, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 3, y: 7 }, { x: 3, y: 3 },
      ];
      const elements = createElements(textPaths, [[outer, counter]], settings, ['#000000']);
      const stitches = elements[0].digitize(settings).filter(stitch => stitch.cmd === STITCH);
      const centerStitches = stitches.filter(stitch => stitch.x > 3.2 && stitch.x < 6.8 && stitch.y > 3.2 && stitch.y < 6.8);
      const bodyStitches = stitches.filter(stitch => stitch.x > 0.2 && stitch.x < 2.8 && stitch.y > 3.2 && stitch.y < 6.8);

      expect(bodyStitches.length).toBeGreaterThan(0);
      expect(centerStitches).toHaveLength(0);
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

    it('keeps character-scale cartoon_render black outlines without turning them into fills', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const cartoonBlackPaths: SvgPathData[] = [
        { d: 'M0 0 L90 0 L90 70 L0 70 Z', color: '#000000', traceMode: 'cartoon_render' },
      ];
      const characterOutline: Point[][][] = [[[
        { x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 70 }, { x: 0, y: 70 }, { x: 0, y: 0 },
      ]]];
      const elements = createElements(cartoonBlackPaths, characterOutline, settings, ['#000000']);

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('detail-line');
      expect(elements[0].polylines).toHaveLength(1);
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

    it('preserves explicit cartoon fill-region solid dark garments as fills', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const cartoonBlackPaths: SvgPathData[] = [
        {
          d: 'M0 0 L36 0 L36 24 L0 24 Z',
          color: '#050605',
          fillMode: 'solid',
          stitchRole: 'fill-region',
          traceMode: 'cartoon_render',
        },
      ];
      const garmentPolyline: Point[][][] = [[[
        { x: 0, y: 0 }, { x: 36, y: 0 }, { x: 36, y: 24 }, { x: 0, y: 24 }, { x: 0, y: 0 },
      ]]];
      const elements = createElements(cartoonBlackPaths, garmentPolyline, settings, ['#050605']);

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
      expect(elements[0].polylines).toEqual(garmentPolyline[0]);
    });

    it('treats explicit cartoon underlay-fill paths as fill-equivalent geometry', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const cartoonUnderlayPaths: SvgPathData[] = [
        {
          d: 'M0 0 L36 0 L36 24 L0 24 Z',
          color: '#050605',
          fillMode: 'solid',
          stitchRole: EMBROIDERY_STITCH_ROLE.underlayFill,
          traceMode: 'cartoon_render',
        },
      ];
      const underlayPolyline: Point[][][] = [[[
        { x: 0, y: 0 }, { x: 36, y: 0 }, { x: 36, y: 24 }, { x: 0, y: 24 }, { x: 0, y: 0 },
      ]]];
      const elements = createElements(cartoonUnderlayPaths, underlayPolyline, settings, ['#050605']);

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
      expect(elements[0].polylines).toEqual(underlayPolyline[0]);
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

      // Dark cartoon fills use their separate 0.45mm cap to retain detail;
      // the generic 0.7mm fill cap does not apply to these paths.
      expect(ys.size).toBeGreaterThan(50);
    });

    it('keeps generic dark solid fills on normal solid-fill row spacing', () => {
      const largeSquare: Point[][] = [
        [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 }],
      ];
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
      };
      const logoBlackPath: SvgPathData[] = [
        {
          d: 'M0 0 L30 0 L30 30 L0 30 Z',
          color: '#000000',
          fillMode: 'solid',
          stitchRole: 'fill-region',
        },
      ];
      const elements = createElements(
        logoBlackPath,
        [largeSquare] as unknown as Point[][][],
        settings,
        ['#000000'],
      );
      const stitches = elements[0].digitize(settings);
      const ys = new Set(stitches.map(stitch => Math.round(stitch.y * 10) / 10));

      expect(ys.size).toBeGreaterThan(38);
      expect(ys.size).toBeLessThan(48);
    });

    it('fills dark multi-region logo wordmarks and keeps colored marks filled', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        artworkStyle: 'logo',
        stitchType: 'auto_fill',
      };
      const paths: SvgPathData[] = [
        { d: 'M0 0 L20 0 L20 10 L0 10 Z', color: '#ef0819', fillMode: 'solid', stitchRole: 'fill-region' },
        {
          d: 'M0 20 L20 20 L20 30 L0 30 Z',
          color: '#000000',
          fillMode: 'solid',
          stitchRole: 'fill-region',
          sourceRegionIds: ['wordmark-a', 'wordmark-b', 'wordmark-c'],
        },
      ];
      const polylines: Point[][][] = [
        [[{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }]],
        [[{ x: 0, y: 20 }, { x: 20, y: 20 }, { x: 20, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 20 }]],
      ];
      const elements = createElements(paths, polylines, settings, ['#ef0819', '#000000']);

      expect(elements.find(element => element.color === '#ef0819')?.type).toBe('fill-stitch');
      expect(elements.find(element => element.color === '#000000')?.type).toBe('logo-wordmark-fill');
    });

    it('keeps single-region dark logo marks filled', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        artworkStyle: 'logo',
        stitchType: 'auto_fill',
      };
      const elements = createElements(
        [{
          d: 'M0 0 L20 0 L20 10 L0 10 Z',
          color: '#000000',
          fillMode: 'solid',
          stitchRole: 'fill-region',
          sourceRegionIds: ['single-mark'],
        }],
        [[[{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }]]],
        settings,
        ['#000000'],
      );

      expect(elements[0].type).toBe('fill-stitch');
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

    it('restores compact near-black cartoon fill details from suppressed broad blobs', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
      };
      const broadOutline: Point[] = [
        { x: 0, y: 0 }, { x: 28, y: 0 }, { x: 28, y: 28 }, { x: 0, y: 28 }, { x: 0, y: 0 },
      ];
      const pupil: Point[] = [
        { x: 34, y: 4 }, { x: 40, y: 4 }, { x: 40, y: 10 }, { x: 34, y: 10 }, { x: 34, y: 4 },
      ];
      const cartoonDarkPaths: SvgPathData[] = [
        { d: 'M0 0 L28 0 L28 28 L0 28 Z M34 4 L40 4 L40 10 L34 10 Z', color: '#000000', fillMode: 'solid', traceMode: 'cartoon_render' },
      ];
      const elements = createElements(
        cartoonDarkPaths,
        [[broadOutline, pupil]],
        settings,
        ['#000000'],
      );

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
      expect(elements[0].color).toBe('#000000');
      expect(elements[0].polylines).toEqual([pupil]);
    });

    it('preserves explicit cartoon source-detail marks as fill stitches', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
        fillStitchLength: 4,
        runningStitchLength: 2.5,
      };
      const pupil: Point[] = [
        { x: 0, y: 0 }, { x: 2.2, y: 0 }, { x: 2.2, y: 4.0 }, { x: 0, y: 4.0 }, { x: 0, y: 0 },
      ];
      const sourceDetailPaths: SvgPathData[] = [
        {
          d: 'M0 0 L2.2 0 L2.2 4 L0 4 Z',
          color: '#000000',
          fillMode: 'solid',
          stitchRole: 'source-detail',
          traceMode: 'cartoon_render',
        },
      ];
      const elements = createElements(
        sourceDetailPaths,
        [[pupil]],
        settings,
        ['#000000'],
      );
      const stitches = elements[0].digitize(settings).filter(stitch => stitch.cmd === STITCH);
      const stitchSegments = stitches.slice(1).map((stitch, index) => {
        const previous = stitches[index];
        return Math.hypot(stitch.x - previous.x, stitch.y - previous.y);
      });
      const microStitchRatio = stitchSegments.filter(length => length > 0 && length < 0.3).length / stitchSegments.length;

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
      expect(stitches.length).toBeGreaterThan(0);
      expect(microStitchRatio).toBeLessThan(0.2);
    });

    it('promotes compact colored source-detail islands from cartoon fill regions', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        rowSpacing: 0.7,
        fillStitchLength: 4,
        runningStitchLength: 2.5,
      };
      const body: Point[] = [
        { x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 90 }, { x: 0, y: 90 }, { x: 0, y: 0 },
      ];
      const earring: Point[] = [
        { x: 120, y: 10 }, { x: 144, y: 10 }, { x: 144, y: 48 }, { x: 120, y: 48 }, { x: 120, y: 10 },
      ];
      const paths: SvgPathData[] = [
        {
          d: 'M0 0 L90 0 L90 90 L0 90 Z M120 10 L144 10 L144 48 L120 48 Z',
          color: '#1f4a65',
          fillMode: 'solid',
          stitchRole: 'fill-region',
          traceMode: 'cartoon_render',
          sourceRegionIds: ['src-detail-1f4a65-120-10-912'],
        },
      ];
      const elements = createElements(paths, [[body, earring]], settings, ['#1f4a65']);

      expect(elements).toHaveLength(2);
      expect(elements[0].renderLayer).toBeUndefined();
      expect(elements[1].renderLayer).toBe(8);

      const detailStitches = elements[1].digitize(settings).filter(stitch => stitch.cmd === STITCH);
      const ys = new Set(detailStitches.map(stitch => Math.round(stitch.y * 10) / 10));
      expect(ys.size).toBeGreaterThan(100);
    });

    it('keeps protected cartoon retina marks but rejects broad protected eye wedges', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        stitchScaleCompensation: 11.7,
      };
      const retina: Point[] = [
        { x: 0, y: 0 }, { x: 63, y: 0 }, { x: 63, y: 84 }, { x: 0, y: 84 }, { x: 0, y: 0 },
      ];
      const broadEyeWedge: Point[] = [
        { x: 80, y: 0 }, { x: 178, y: 0 }, { x: 178, y: 98 }, { x: 80, y: 98 }, { x: 80, y: 0 },
      ];
      const protectedPaths: SvgPathData[] = [
        {
          d: 'M0 0 L63 0 L63 84 L0 84 Z',
          color: '#000000',
          fillMode: 'solid',
          stitchRole: 'tiny-detail',
          traceMode: 'cartoon_render',
        },
        {
          d: 'M80 0 L178 0 L178 98 L80 98 Z',
          color: '#000000',
          fillMode: 'solid',
          stitchRole: 'tiny-detail',
          traceMode: 'cartoon_render',
        },
      ];
      const elements = createElements(
        protectedPaths,
        [[retina], [broadEyeWedge]],
        settings,
        ['#000000'],
      );

      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('fill-stitch');
      expect(elements[0].polylines).toEqual([retina]);
    });

    it('sews protected dark pupil details after light eye fills', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        artworkStyle: 'cartoon_render',
        stitchScaleCompensation: 11.7,
      };
      const eye: Point[] = [
        { x: 0, y: 0 }, { x: 63, y: 0 }, { x: 63, y: 84 }, { x: 0, y: 84 }, { x: 0, y: 0 },
      ];
      const paths: SvgPathData[] = [
        {
          d: 'M0 0 L63 0 L63 84 L0 84 Z',
          color: '#ffffff',
          fillMode: 'solid',
          stitchRole: 'source-detail',
          traceMode: 'cartoon_render',
        },
        {
          d: 'M0 0 L63 0 L63 84 L0 84 Z',
          color: '#030202',
          fillMode: 'solid',
          stitchRole: 'tiny-detail',
          traceMode: 'cartoon_render',
        },
      ];
      const elements = createElements(paths, [[eye], [eye]], settings, ['#ffffff', '#030202']);
      const blocks = assemblePlan(elements, settings);
      const eyeFillIndex = blocks.findIndex(block => block.color === '#ffffff' && block.renderLayer === 8);
      const pupilIndex = blocks.findIndex(block => block.color === '#030202' && block.renderLayer === 9);

      expect(eyeFillIndex).toBeGreaterThanOrEqual(0);
      expect(pupilIndex).toBeGreaterThan(eyeFillIndex);
    });

    it('deduplicates overlapping compact cartoon dark details without dropping neighboring pupils', () => {
      const settings: EmbroiderySettings = {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        stitchType: 'auto_fill',
        stitchScaleCompensation: 12,
      };
      const leftPupil: Point[] = [
        { x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 70 }, { x: 0, y: 70 }, { x: 0, y: 0 },
      ];
      const duplicateLeftPupil: Point[] = [
        { x: 2, y: 2 }, { x: 42, y: 2 }, { x: 42, y: 72 }, { x: 2, y: 72 }, { x: 2, y: 2 },
      ];
      const rightPupil: Point[] = [
        { x: 90, y: 0 }, { x: 130, y: 0 }, { x: 130, y: 70 }, { x: 90, y: 70 }, { x: 90, y: 0 },
      ];
      const paths: SvgPathData[] = [
        {
          d: 'M0 0 L40 0 L40 70 L0 70 Z',
          color: '#050605',
          fillMode: 'solid',
          stitchRole: 'tiny-detail',
          traceMode: 'cartoon_render',
        },
        {
          d: 'M2 2 L42 2 L42 72 L2 72 Z',
          color: '#050605',
          fillMode: 'solid',
          stitchRole: 'tiny-detail',
          traceMode: 'cartoon_render',
        },
        {
          d: 'M90 0 L130 0 L130 70 L90 70 Z',
          color: '#050605',
          fillMode: 'solid',
          stitchRole: 'tiny-detail',
          traceMode: 'cartoon_render',
        },
      ];

      const elements = createElements(
        paths,
        [[leftPupil], [duplicateLeftPupil], [rightPupil]],
        settings,
        ['#050605'],
      );

      expect(elements).toHaveLength(2);
      expect(elements.map(element => element.polylines[0])).toEqual([leftPupil, rightPupil]);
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
