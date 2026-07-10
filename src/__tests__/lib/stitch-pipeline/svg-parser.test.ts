import {
  parseSvgGeometry,
  extractPathsWithColors,
} from '@/lib/processing/stitch-pipeline/svg-parser';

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

    it('handles comma-separated viewBox values', () => {
      const svg = '<svg viewBox="0,0,200,150"></svg>';
      const geo = parseSvgGeometry(svg);
      expect(geo.viewBoxWidth).toBe(200);
      expect(geo.viewBoxHeight).toBe(150);
    });
  });

  describe('extractPathsWithColors', () => {
    it('extracts a single path with fill color', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="#ff0000"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].d).toBe('M 0 0 L 10 10');
      expect(paths[0].color).toBe('#ff0000');
      expect(paths[0].paintType).toBe('fill');
    });

    it('falls back to stroke when fill is none', () => {
      const svg = '<svg><path d="M 0 0 L 10 10" fill="none" stroke="#00ff00"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#00ff00');
      expect(paths[0].paintType).toBe('stroke');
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

    it('defaults to #000000 when no color is found', () => {
      const svg = '<svg><path d="M 0 0 L 10 10"/></svg>';
      const paths = extractPathsWithColors(svg);
      expect(paths).toHaveLength(1);
      expect(paths[0].color).toBe('#000000');
      expect(paths[0].paintType).toBe('unknown');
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
      expect(paths[0].traceMode).toBe('cartoon_render');
    });
  });
});
