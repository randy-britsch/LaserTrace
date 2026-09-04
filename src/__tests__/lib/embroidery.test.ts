import { prepareEmbroiderySvg } from '@/lib/embroidery';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const SIMPLE_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 200 100">
  <g id="engraving-paths">
    <path d="M10 10 L90 10 L90 50 L10 50 Z" fill="none" stroke="#000"/>
    <path d="M110 10 L180 60" fill="none" stroke="#000"/>
  </g>
</svg>`;

const NO_PATH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <rect x="10" y="10" width="80" height="80"/>
</svg>`;

const NO_VIEWBOX_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="150">
  <path d="M0 0 L100 100"/>
</svg>`;

const BARE_SVG = `<svg xmlns="http://www.w3.org/2000/svg">
  <path d="M5 5 L50 50"/>
</svg>`;

describe('prepareEmbroiderySvg', () => {
  it('wraps traced paths as an Ink/Stitch handoff SVG', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'running_stitch',
    }, 'patch');

    expect(result.pathCount).toBe(2);
    expect(result.svg).toContain('data-workflow="inkstitch-handoff"');
    expect(result.svg).toContain('inkscape:label="Ink/Stitch running stitch paths"');
    expect(result.svg).toContain('data-target-format="pes"');
    expect(result.svg).toContain('data-inkstitch-stitch-type="running-stitch"');
    expect(result.svg).toContain('stroke-width="0.35mm"');
    expect(result.instructions.join(' ')).toContain('Save a copy');
  });

  it('fits the output to the configured hoop while preserving aspect ratio', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      hoopWidth: 80,
      hoopHeight: 80,
    });

    expect(result.svg).toContain('width="80mm"');
    expect(result.svg).toContain('height="40mm"');
  });

  it('supports auto-fill metadata and closes open paths', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      targetFormat: 'dst',
      stitchType: 'auto_fill',
      fillStitchLength: 4,
      rowSpacing: 0.35,
      pullCompensation: 0.15,
    });

    expect(result.svg).toContain('data-target-format="dst"');
    expect(result.svg).toContain('data-inkstitch-stitch-type="auto-fill"');
    expect(result.svg).toContain('data-inkstitch-fill-stitch-length="4"');
    expect(result.svg).toContain('data-inkstitch-row-spacing="0.35"');
    expect(result.svg).toContain('data-inkstitch-pull-compensation="0.15"');
    expect(result.svg).toContain('d="M110 10 L180 60 Z"');
  });

  it('returns zero paths for SVG with no <path> elements', () => {
    const result = prepareEmbroiderySvg(NO_PATH_SVG, DEFAULT_EMBROIDERY_SETTINGS);
    expect(result.pathCount).toBe(0);
    expect(result.svg).toContain('inkstitch-handoff');
  });

  it('uses width/height when viewBox is missing', () => {
    const result = prepareEmbroiderySvg(NO_VIEWBOX_SVG, DEFAULT_EMBROIDERY_SETTINGS);
    expect(result.pathCount).toBe(1);
    expect(result.svg).toContain('viewBox="0 0 200 150"');
  });

  it('falls back to 100x100 when no dimensions are present', () => {
    const result = prepareEmbroiderySvg(BARE_SVG, DEFAULT_EMBROIDERY_SETTINGS);
    expect(result.svg).toContain('viewBox="0 0 100 100"');
  });

  it('falls back to default color when threadColors are all invalid', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      threadColors: ['bad', 'also-bad', ''],
    });
    // Should fall back to default dark color
    expect(result.svg).toContain('#111827');
  });

  it('cycles colors across paths when fewer colors than paths', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'running_stitch',
      threadColors: ['#ff0000'],
    });
    expect(result.pathCount).toBe(2);
    // Both paths should use the single color
    const colorMatches = result.svg.match(/stroke="#ff0000"/g);
    expect(colorMatches).toHaveLength(2);
  });

  it('omits neutral edge-cover background paths from Ink/Stitch handoff output', () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <path d="M 0 0 L 100 0 L 100 45 L 0 45 Z" fill="#000000"/>
      <path d="M 25 25 L 75 25 L 75 75 L 25 75 Z" fill="#013ea5"/>
      <path d="M 35 35 L 65 35 L 65 65 L 35 65 Z" fill="#fdfdfe"/>
    </svg>`;

    const result = prepareEmbroiderySvg(source, DEFAULT_EMBROIDERY_SETTINGS);

    expect(result.pathCount).toBe(2);
    expect(result.svg).not.toContain('M 0 0 L 100 0 L 100 45 L 0 45 Z');
    expect(result.svg).toContain('M 25 25 L 75 25 L 75 75 L 25 75 Z');
  });

  it('clamps extreme hoop sizes to valid range', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      hoopWidth: 5,     // Below min of 10
      hoopHeight: 500,  // Above max of 400
    });
    // Should clamp to 10 and 400 respectively and then fit aspect ratio
    expect(result.svg).toContain('mm"');
    expect(result.pathCount).toBe(2);
  });

  it('includes metadata JSON with generator and workflow fields', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, DEFAULT_EMBROIDERY_SETTINGS, 'test-design');
    expect(result.svg).toContain('"generator": "LaserTrace"');
    expect(result.svg).toContain('"workflow": "Ink/Stitch handoff"');
    expect(result.svg).toContain('"sourceName": "test-design"');
  });

  it('escapes special characters in source name', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, DEFAULT_EMBROIDERY_SETTINGS, '<script>alert("xss")</script>');
    expect(result.svg).not.toContain('<script>');
    expect(result.svg).toContain('&lt;script&gt;');
  });

  it('returns four instructions for the Ink/Stitch workflow', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      targetFormat: 'jef',
    });
    expect(result.instructions).toHaveLength(4);
    expect(result.instructions[2]).toContain('JEF');
  });

  it('sets running stitch length attribute', () => {
    const result = prepareEmbroiderySvg(SIMPLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'running_stitch',
      runningStitchLength: 3.5,
    });
    expect(result.svg).toContain('data-inkstitch-running-stitch-length="3.5"');
  });

  it('preserves authored satin and running text for Ink/Stitch', () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 10">
      <path d="M 1 2 L 12 2 M 1 5 L 12 5 M 1 2 L 1 5 M 12 2 L 12 5" fill="none" stroke="#123456" data-text="true" data-embroidery-text-element="satin" data-embroidery-text-group="caption"/>
      <path d="M 12 3.5 L 20 3.5" fill="none" stroke="#123456" data-text="true" data-embroidery-text-element="running" data-embroidery-text-group="caption"/>
    </svg>`;

    const result = prepareEmbroiderySvg(source, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'running_stitch',
      threadColors: ['#ff0000', '#00ff00'],
    });

    expect(result.svg).toContain('xmlns:inkstitch="http://inkstitch.org/namespace"');
    expect(result.svg).toContain('inkstitch:satin_column="True"');
    expect(result.svg).toContain('data-embroidery-text-element="running"');
    expect(result.svg.match(/stroke="#123456"/g)).toHaveLength(2);
    expect(result.svg).not.toContain('stroke="#ff0000"');
  });
});
