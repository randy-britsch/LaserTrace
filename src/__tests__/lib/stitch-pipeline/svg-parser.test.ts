import {
  parseSvgGeometry,
  extractPathsWithColors,
} from '@/lib/processing/stitch-pipeline/svg-parser';
import { digitize } from '@/lib/processing/stitch-pipeline';
import { STITCH } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import { EMBROIDERY_TRACE_MODE } from '@/lib/embroidery-svg-contract';

describe('svg-parser', () => {
  describe('parseSvgGeometry', () => {
    it('parses viewBox with width and height attributes', () => {
      const svg = '<svg viewBox="0 0 200 150" width="100mm" height="75mm"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.viewBoxWidth).toBe(200);
      expect(geo.viewBoxHeight).toBe(150);
      expect(geo.physicalWidth).toBe(100);
      expect(geo.physicalHeight).toBe(75);
      expect(geo.offsetX).toBe(0);
      expect(geo.offsetY).toBe(0);
    });

    it('falls back to viewBox dimensions when width/height missing', () => {
      const svg = '<svg viewBox="0 0 300 200"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.viewBoxWidth).toBe(300);
      expect(geo.viewBoxHeight).toBe(200);
      expect(geo.physicalWidth).toBe(300);
      expect(geo.physicalHeight).toBe(200);
    });

    it('defaults to 100x100 when no viewBox is present', () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.viewBoxWidth).toBe(100);
      expect(geo.viewBoxHeight).toBe(100);
    });

    it('uses the viewport coordinates when an SVG has dimensions but no viewBox', () => {
      const geo = parseSvgGeometry('<svg width="1122" height="1402"></svg>');
      expect(geo.viewBoxWidth).toBe(1122);
      expect(geo.viewBoxHeight).toBe(1402);
      expect(geo.physicalWidth).toBe(1122);
      expect(geo.physicalHeight).toBe(1402);
    });

    it('parses viewBox with offset', () => {
      const svg = '<svg viewBox="10 20 200 150"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.offsetX).toBe(10);
      expect(geo.offsetY).toBe(20);
      expect(geo.viewBoxWidth).toBe(200);
      expect(geo.viewBoxHeight).toBe(150);
    });

    it('rejects viewBox with negative dimensions (falls back to defaults)', () => {
      const svg = '<svg viewBox="0 0 -100 200"></svg>';
      const geo = parseSvgGeometry(svg);
      // Validation: parts[2] > 0 fails, so defaults apply
      expect(geo.viewBoxWidth).toBe(100);
      expect(geo.viewBoxHeight).toBe(100);
    });

    it('rejects viewBox with zero width (falls back to defaults)', () => {
      const svg = '<svg viewBox="0 0 0 200"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.viewBoxWidth).toBe(100);
      expect(geo.viewBoxHeight).toBe(100);
    });

    it('returns defaults for empty string', () => {
      const geo = parseSvgGeometry('');
      expect(geo.viewBoxWidth).toBe(100);
      expect(geo.viewBoxHeight).toBe(100);
      expect(geo.physicalWidth).toBe(100);
      expect(geo.physicalHeight).toBe(100);
      expect(geo.offsetX).toBe(0);
      expect(geo.offsetY).toBe(0);
    });

    it('parses width/height with various unit suffixes', () => {
      const svg = '<svg viewBox="0 0 100 100" width="50px" height="30pt"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.physicalWidth).toBe(50);
      expect(geo.physicalHeight).toBe(30);
    });

    it('uses viewBox dimensions for percentage width or height attributes', () => {
      const svg = '<svg viewBox="0 0 2400 2400" width="100%"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.physicalWidth).toBe(2400);
      expect(geo.physicalHeight).toBe(2400);
    });

    it('does not treat percentage dimensions as physical stitch units', () => {
      const svg = '<svg viewBox="0 0 320 180" width="100%" height="100%"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.physicalWidth).toBe(320);
      expect(geo.physicalHeight).toBe(180);
    });

    it('handles comma-separated viewBox values', () => {
      const svg = '<svg viewBox="0,0,200,150"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.viewBoxWidth).toBe(200);
      expect(geo.viewBoxHeight).toBe(150);
    });
  });

  describe('extractPathsWithColors', () => {
    it('accumulates nested group and path transforms', () => {
      const paths = extractPathsWithColors(`<svg>
        <g transform="translate(1 1)">
          <path d="M 2 2 L 5 2" transform="matrix(2 0 0 2 0 0)" stroke="#000000" fill="none"/>
        </g>
      </svg>`);

      expect(paths[0].transform).toEqual({ a: 2, b: 0, c: 0, d: 2, e: 1, f: 1 });
    });

    it('imports native Ink/Stitch satin rails, rungs, spacing, and center-walk metadata', () => {
      const svg = `<svg viewBox="0 0 40 20" width="40mm" height="20mm">
        <g transform="translate(1 1)">
        <path id="native-column" transform="scale(2)" d="M 3.5 2 L 3.5 4 M 2 2 L 5 2 M 2 4 L 5 4"
          fill="none" stroke="#222222" inkstitch:satin_column="True" inkstitch:zigzag_spacing_mm="0.35"
          inkstitch:center_walk_underlay="True" inkstitch:center_walk_underlay_stitch_length_mm="0.8"/>
        </g>
      </svg>`;

      const [path] = extractPathsWithColors(svg);
      expect(path).toMatchObject({
        embroideryTextElement: 'satin',
        embroideryTextGroup: 'inkstitch-satin-0',
        embroiderySatinSpacing: 0.35,
        embroideryCenterWalkUnderlayStitchLength: 0.8,
      });

      const plan = digitize(svg, DEFAULT_EMBROIDERY_SETTINGS, { fitToHoop: false });
      const stitches = plan.blocks.flatMap(block => block.stitches)
        .filter(stitch => stitch.cmd === STITCH);
      const hasStitchAt = (x: number, y: number) => stitches.some(stitch =>
        Math.abs(stitch.x - x) < 1e-6 && Math.abs(stitch.y - y) < 1e-6,
      );

      expect(hasStitchAt(5, 5)).toBe(true);
      expect(hasStitchAt(5, 9)).toBe(true);
      expect(hasStitchAt(11, 5)).toBe(true);
      expect(hasStitchAt(11, 9)).toBe(true);
      expect(hasStitchAt(8, 5)).toBe(true);
      expect(hasStitchAt(8, 9)).toBe(true);
      expect(hasStitchAt(5, 7)).toBe(true);
    });

    it('does not classify unmarked SVG paths as native satin columns', () => {
      const paths = extractPathsWithColors(
        '<svg><path d="M 0 0 L 10 0 M 0 2 L 10 2" fill="none" stroke="#000000"/></svg>',
      );

      expect(paths[0].embroideryTextElement).toBeUndefined();
      expect(paths[0].embroideryTextGroup).toBeUndefined();
      expect(paths[0].embroiderySatinSpacing).toBeUndefined();
    });

    it('extracts a single path with fill color', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="#ff0000"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].d).toBe('M 0 0 L 10 10');
      expect(paths[0].color).toBe('#ff0000');
      expect(paths[0].paintType).toBe('fill');
    });

    it('preserves inherited even-odd fill rules', () => {
      const svg = '<svg><g fill-rule="evenodd"><path d="M 0 0 L 10 10" fill="#000000"/></g></svg>';
      const paths = extractPathsWithColors(svg);

      expect(paths[0]).toHaveProperty('fillRule', 'evenodd');
    });

    it('uses default black fill inside unpainted groups without leaking sibling colors', () => {
      const svg = `<svg viewBox="0 0 100 100"><g fill-rule="evenodd" clip-rule="evenodd">
        <path d="M 10 10 L 35 10 L 35 35 L 10 35 Z" fill="#fff"/>
        <path d="M 55 55 L 90 55 L 90 90 L 55 90 Z"/>
      </g></svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths).toHaveLength(2);
      expect(paths.map((path) => path.color)).toEqual(['#ffffff', '#000000']);
      expect(paths.map((path) => path.paintType)).toEqual(['fill', 'fill']);
    });

    it('falls back to stroke when fill is none', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="none" stroke="#00ff00"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#00ff00');
      expect(paths[0].paintType).toBe('stroke');
    });

    it('preserves measured source outline width metadata', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="none" stroke="#24384a" data-source-outline-width="12.5"/></svg>';
      const paths = extractPathsWithColors(svg);

      expect(paths[0].sourceOutlineWidth).toBe(12.5);
    });

    it('scales measured outline width once when fitting source pixels to the hoop', () => {
      const svg = '<svg viewBox="0 0 500 500"><path d="M 100 100 L 400 100 L 400 400 L 100 400 Z" fill="#e8f0e9"/><path d="M 100 250 L 400 250" fill="none" stroke="#24384a" data-stitch-role="source-outline" data-source-outline-width="14"/></svg>';
      const plan = digitize(svg, {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        hoopWidth: 100,
        hoopHeight: 100,
        stitchType: 'auto_fill',
        pullCompensation: 0,
      });
      const outlineBlock = plan.blocks.find(block => block.color === '#24384a');
      const stitchY = (outlineBlock?.stitches ?? [])
        .filter(stitch => stitch.cmd === STITCH)
        .map(stitch => stitch.y);
      const measuredWidth = Math.max(...stitchY) - Math.min(...stitchY);
      // The outline's ends extend half a width past the fill, widening the fitted design.
      const expectedWidth = 14 * (100 / (300 + 14));

      expect(measuredWidth).toBeCloseTo(expectedWidth, 1);
      expect(plan.blocks.at(-1)?.color).toBe('#24384a');
    });

    it('inherits visible group stroke styles for paths', () => {
      const svg = `<svg><g fill="None" fill-opacity="0.0" stroke="#866E7B" stroke-opacity="0.22" stroke-width="0.3">
        <path d="M 20 20 L 30 30"/>
      </g></svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#e4dfe2');
      expect(paths[0].paintType).toBe('stroke');
    });

    it('treats closed inherited stroke paths as fillable regions', () => {
      const svg = `<svg><g fill="None" fill-opacity="0.0" stroke="#000000" stroke-opacity="1" stroke-width="0.3">
        <path d="M 20 20 L 40 20 L 40 40 L 20 40 Z"/>
      </g></svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths).toHaveLength(1);
      expect(paths[0].paintType).toBe('fill');
      expect(paths[0].color).toBe('#000000');
    });

    it('keeps large near-black inherited stroke paths as linework', () => {
      const svg = `<svg viewBox="0 0 1200 1200"><g fill="None" fill-opacity="0.0" stroke="#060302" stroke-opacity="1" stroke-width="0.3">
        <path d="M 100 100 L 1100 100 L 1100 1100 L 100 1100 Z"/>
      </g></svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths).toHaveLength(1);
      expect(paths[0].paintType).toBe('stroke');
      expect(paths[0].color).toBe('#060302');
    });

    it('keeps large near-black closed stroke wrappers as linework when other artwork exists', () => {
      const svg = `<svg viewBox="0 0 1200 1200">
        <g fill="None" fill-opacity="0.0" stroke="#060302" stroke-opacity="1" stroke-width="0.3">
          <path d="M 100 100 L 1100 100 L 1100 1100 L 100 1100 Z"/>
        </g>
        <path d="M 400 400 L 800 400 L 800 800 L 400 800 Z" fill="#e61114"/>
        <g fill="None" fill-opacity="0.0" stroke="#060302" stroke-opacity="1" stroke-width="0.3">
          <path d="M 530 530 L 560 530 L 560 560 L 530 560 Z"/>
        </g>
      </svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths).toHaveLength(3);
      expect(paths.map((path) => path.color)).toEqual(['#060302', '#e61114', '#060302']);
      expect(paths.map((path) => path.paintType)).toEqual(['stroke', 'fill', 'fill']);
      expect(paths[0].detailMode).toBe('line');
    });

    it('keeps complex near-black wrappers as deduped linework and removes duplicate fills', () => {
      const wrapper = Array.from({ length: 260 }, (_, index) => `L ${100 + (index % 20) * 50} ${100 + Math.floor(index / 20) * 70}`).join(' ');
      const svg = `<svg viewBox="0 0 1200 1200">
        <path d="M 100 100 ${wrapper} L 1100 1100 L 100 1100 Z" fill="#080000"/>
        <path d="M 400 400 L 800 400 L 800 800 L 400 800 Z" fill="#e61114"/>
        <path d="M 400 400 L 800 400 L 800 800 L 400 800 Z" fill="#e61114"/>
      </svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths).toHaveLength(2);
      expect(paths.map((path) => path.color)).toEqual(['#080000', '#e61114']);
      expect(paths[0].paintType).toBe('stroke');
      expect(paths[0].detailMode).toBe('line');
    });

    it('skips paths whose inherited paint is fully transparent', () => {
      const svg = `<svg><g fill="None" fill-opacity="0.0" stroke="#000000" stroke-opacity="0.00" stroke-width="0.3">
        <path d="M 0 0 L 10 10"/>
      </g></svg>`;

      expect(extractPathsWithColors(svg)).toEqual([]);
    });

    it('parses fill from inline style', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" style="fill: #abcdef; stroke: none"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#abcdef');
    });

    it('parses stroke from inline style when fill is none', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" style="fill: none; stroke: #123456"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#123456');
    });

    it('uses the SVG default black fill when no paint is specified', () => {
      const svg = '<svg><path d="M 0 0 L 10 10"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#000000');
      expect(paths[0].paintType).toBe('fill');
    });

    it('extracts multiple paths', () => {
      const svg = `<svg>
        <path d="M 0 0 L 10 10" fill="#ff0000"/>
        <path d="M 20 20 L 30 30" fill="#0000ff"/>
      </svg>`;
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(2);
      expect(paths[0].d).toBe('M 0 0 L 10 10');
      expect(paths[0].color).toBe('#ff0000');
      expect(paths[1].d).toBe('M 20 20 L 30 30');
      expect(paths[1].color).toBe('#0000ff');
    });

    it('skips neutral edge-cover background paths when foreground paths exist', () => {
      const svg = `<svg viewBox="0 0 100 100">
        <path d="M 0 0 L 100 0 L 100 45 L 0 45 Z" fill="#000000"/>
        <path d="M 25 25 L 75 25 L 75 75 L 25 75 Z" fill="#013ea5"/>
        <path d="M 35 35 L 65 35 L 65 65 L 35 65 Z" fill="#fdfdfe"/>
      </svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths).toHaveLength(2);
      expect(paths.map((path) => path.color)).toEqual(['#013ea5', '#fdfdfe']);
    });

    it('keeps a single neutral edge path when it is the only artwork path', () => {
      const svg = '<svg viewBox="0 0 100 100"><path d="M 0 0 L 100 0 L 100 100 L 0 100 Z" fill="#000000"/></svg>';

      const paths = extractPathsWithColors(svg);

      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#000000');
    });

    it('skips large muted backdrop paths when saturated foreground artwork exists', () => {
      const svg = `<svg viewBox="0 0 500 900">
        <path d="M 10 0 L 185 0 L 185 330 L 10 330 Z" fill="#86797e"/>
        <path d="M 185 0 L 500 0 L 500 240 L 185 240 Z" fill="#8b7a81"/>
        <path d="M 0 0 L 12 0 L 12 900 L 0 900 Z" fill="#ffffff"/>
        <path d="M 70 35 C 120 10 280 20 360 470 Z" fill="#bc3d71"/>
        <path d="M 160 610 L 300 610 L 300 790 L 160 790 Z" fill="#274d65"/>
      </svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths.map((path) => path.color)).toEqual(['#bc3d71', '#274d65']);
    });

    it('clusters near-duplicate SVG fill colors for embroidery thread output', () => {
      const svg = `<svg viewBox="0 0 100 100">
        <path d="M 0 0 L 10 0 L 10 10 Z" fill="#c3aa7c"/>
        <path d="M 20 0 L 30 0 L 30 10 Z" fill="#c6ac7e"/>
        <path d="M 40 0 L 50 0 L 50 10 Z" fill="#333a72"/>
        <path d="M 60 0 L 70 0 L 70 10 Z" fill="#42497d"/>
        <path d="M 80 0 L 90 0 L 90 10 Z" fill="#ffffff"/>
        <path d="M 90 0 L 100 0 L 100 10 Z" fill="#ededf2"/>
      </svg>`;

      const paths = extractPathsWithColors(svg);

      expect(paths.map((path) => path.color)).toEqual([
        '#c3aa7c',
        '#c3aa7c',
        '#333a72',
        '#333a72',
        '#ffffff',
        '#ffffff',
      ]);
    });

    it('keeps a dark illustrated outline separate from a nearby hull fill color', () => {
      const svg = `<svg viewBox="0 0 100 100">
        <path d="M 0 0 L 90 0 L 90 60 L 0 60 Z" fill="#25394b"/>
        <path d="M 5 5 L 85 5 L 85 55 L 5 55 Z" fill="#1c2d3b"/>
      </svg>`;

      expect(extractPathsWithColors(svg).map((path) => path.color)).toEqual([
        '#25394b',
        '#1c2d3b',
      ]);
    });

    it('clusters near-duplicate RGB functional colors from Adobe SVG exports', () => {
      const svg = `<svg viewBox="0 0 100 100">
        <path d="M 0 0 L 10 0 L 10 10 Z" fill="rgb(159,118,66)"/>
        <path d="M 20 0 L 30 0 L 30 10 Z" fill="rgb(160, 119, 67)"/>
        <path d="M 40 0 L 50 0 L 50 10 Z" fill="rgb(195,128,6)"/>
      </svg>`;

      expect(extractPathsWithColors(svg).map(path => path.color)).toEqual([
        '#9f7642', '#9f7642', '#c38006',
      ]);
    });

    it('returns empty array for SVG with no paths', () => {
      const svg = '<svg><rect width="10" height="10"/></svg>';
      expect(extractPathsWithColors(svg)).toEqual([]);
    });

    it('returns empty array for empty string', () => {
      expect(extractPathsWithColors('')).toEqual([]);
    });

    it('skips paths with empty d attribute', () => {
      const svg = '<svg><path d="" fill="#ff0000"/><path d="M 0 0 L 1 1" fill="#00ff00"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#00ff00');
    });

    it('prefers fill over stroke when both are present', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="#ff0000" stroke="#00ff00"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#ff0000');
    });

    it('handles self-closing path tags', () => {
      const svg = '<svg><path d="M 5 5 L 15 15" fill="#aabbcc" /></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].d).toBe('M 5 5 L 15 15');
      expect(paths[0].color).toBe('#aabbcc');
    });

    it('handles paths with no closing slash', () => {
      const svg = '<svg><path d="M 5 5 L 15 15" fill="#aabbcc"></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#aabbcc');
    });

    it('uses inline style fill over inline style stroke', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" style="fill: #111111; stroke: #222222"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].color).toBe('#111111');
    });

    it('normalizes CSS named color "black" to hex', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="black"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].color).toBe('#000000');
      expect(paths[0].paintType).toBe('fill');
    });

    it('normalizes CSS named color "red" to hex', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="red"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].color).toBe('#ff0000');
    });

    it('normalizes CSS named color in inline style', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" style="fill: navy"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].color).toBe('#000080');
    });

    it('leaves hex colors unchanged through normalization', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="#abcdef"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].color).toBe('#abcdef');
    });

    it('detects data-text="true" attribute', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="black" data-text="true"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].isText).toBe(true);
    });

    it('does not set isText for paths without data-text', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="#000000"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].isText).toBeUndefined();
    });

    it('detects solid fill mode for generated photo traces', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="#000000" data-fill-mode="solid"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].fillMode).toBe('solid');
    });

    it('detects sparse fill mode for generated embroidery traces', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="#ff0000" data-fill-mode="sparse"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].fillMode).toBe('sparse');
    });

    it('detects generated cartoon detail-line overlays', () => {
      const svg = '<svg><path d="M 0 0 L 10 2" fill="none" stroke="#32455c" data-detail-mode="line"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].color).toBe('#32455c');
      expect(paths[0].paintType).toBe('stroke');
      expect(paths[0].detailMode).toBe('line');
    });

    it('detects generated cartoon render paths', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="#32455c" data-trace-mode="cartoon-render"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths[0].traceMode).toBe(EMBROIDERY_TRACE_MODE.cartoonRender);
    });
  });
});
