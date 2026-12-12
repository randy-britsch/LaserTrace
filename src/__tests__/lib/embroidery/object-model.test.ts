import { classifyEmbroideryObject } from '@/lib/embroidery/object-classifier';
import { adaptSvgToEmbroideryObjects, embroideryArtworkAspectRatio } from '@/lib/embroidery/object-adapter';
import { createStitchPlan } from '@/lib/embroidery/plan-stitches';
import { generateStitchCoordinates } from '@/lib/embroidery/generate-coordinates';
import { summarizeEmbroideryObjects } from '@/lib/embroidery/stitchability';
import { EMBROIDERY_SOURCE_REGION_ROLE, EMBROIDERY_SVG_ATTR } from '@/lib/embroidery-svg-contract';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path', sourceId: 'p1' },
    role: 'review',
    color: { hex: '#112233' },
    geometry: {
      pathData: 'M 0 0 L 10 0 L 10 10 L 0 10 Z',
      bounds: { x: 0, y: 0, width: 10, height: 10 },
    },
    stitch: {},
    order: 0,
    warnings: [],
    ...overrides,
  };
}

describe('embroidery object adapter + classifier', () => {
  it('measures the stitched artwork without counting empty image margins', () => {
    const svg = '<svg viewBox="0 0 300 300"><path d="M 100 125 L 200 125 L 200 175 L 100 175 Z" fill="#ff0000"/></svg>';
    expect(embroideryArtworkAspectRatio(svg)).toBeCloseTo(2);
  });
  it('converts svg paths into EmbroideryObject[]', () => {
    const svg = '<svg viewBox="0 0 100 100"><path id="a" d="M 0 0 L 40 0 L 40 40 L 0 40 Z" fill="#ff0000"/><path id="b" d="M 60 10 L 95 10 L 95 20" stroke="#000000" fill="none"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
    });

    expect(objects).toHaveLength(2);
    expect(objects[0].id).toBe('obj-1');
    expect(objects[0].geometry.bounds.width).toBeGreaterThan(0);
    expect(objects[0].geometry.bounds.height).toBeGreaterThan(0);
  });

  it('parses Adobe-style rgb() SVG fills and removes a white page background', () => {
    const svg = '<svg width="100" height="100"><path d="M 0 0 L 100 0 L 100 100 L 0 100 Z" fill="rgb(250,250,250)"/><path d="M 20 20 L 80 20 L 80 80 L 20 80 Z" fill="rgb(12, 34, 56)"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      fitArtworkToHoop: true,
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].color.hex).toBe('#0c2238');
    expect(objects[0].geometry.bounds.width).toBeCloseTo(100);
  });

  it('uses measured logo outline width to sew broad source outlines as parallel runs', () => {
    const svg = '<svg viewBox="0 0 500 500"><path d="M 100 100 L 400 100" fill="none" stroke="#25394b" data-source-region-role="outline" data-source-outline-width="14"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].source.sourceOutlineWidthMm).toBeCloseTo(2.8);
    expect(objects[0].geometry.points?.filter((point) => point.jump)).toHaveLength(8);

    const plan = createStitchPlan(objects, { classificationMode: 'logo-fill' });
    const stitches = generateStitchCoordinates(plan).commands
      .filter((command) => command.type === 'stitch');
    const distinctRows = new Set(stitches.map((command) => command.y.toFixed(3)));
    const rowCoordinates = [...distinctRows].map(Number);

    expect(rowCoordinates).toHaveLength(8);
    expect(Math.max(...rowCoordinates) - Math.min(...rowCoordinates)).toBeCloseTo(2.8);
  });

  it('keeps parallel outline rows aligned through acute sail tips', () => {
    const svg = '<svg viewBox="0 0 100 100"><path d="M 20 80 L 50 20 L 80 80 Z" fill="none" stroke="#25394b" data-source-region-role="outline" data-source-outline-width="1.4"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });
    const rows: Array<Array<{ x: number; y: number; jump?: boolean }>> = [];
    for (const point of objects[0].geometry.points ?? []) {
      if (point.jump || rows.length === 0) rows.push([]);
      rows[rows.length - 1].push(point);
    }
    const sailTips = rows.map((row) => row[1]);

    expect(sailTips).toHaveLength(5);
    expect(Math.max(...sailTips.map((point) => point.x)) - Math.min(...sailTips.map((point) => point.x))).toBeLessThan(0.01);
    expect(Math.max(...sailTips.map((point) => point.y)) - Math.min(...sailTips.map((point) => point.y))).toBeGreaterThan(2.5);
  });

  it('preserves source-region provenance from svg paths', () => {
    const svg = `<svg viewBox="0 0 100 100">
      <path d="M 0 0 L 40 0 L 40 40 L 0 40 Z" fill="#ff0000" ${EMBROIDERY_SVG_ATTR.sourceRegionId}="src-fill-red" ${EMBROIDERY_SVG_ATTR.sourceRegionRole}="${EMBROIDERY_SOURCE_REGION_ROLE.fill}"/>
      <path d="M 50 0 L 90 0 L 90 40 L 50 40 Z" fill="#000000" ${EMBROIDERY_SVG_ATTR.sourceRegionIds}="src-a src-b"/>
    </svg>`;

    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
    });

    expect(objects[0].source).toMatchObject({
      sourceRegionId: 'src-fill-red',
      sourceRegionRole: EMBROIDERY_SOURCE_REGION_ROLE.fill,
    });
    expect(objects[1].source.sourceRegionIds).toEqual(['src-a', 'src-b']);
    expect(objects[1].source.sourceRegionId).toBeUndefined();
  });

  it('expands three-digit SVG hex colors instead of replacing them with fallback thread', () => {
    const svg = '<svg viewBox="0 0 100 100"><path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#fff"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].color.hex).toBe('#ffffff');
  });

  it('uses the stroke color for unfilled SVG centerlines', () => {
    const svg = '<svg viewBox="0 0 100 100"><path d="M 10 10 L 90 10 M 10 20 L 90 20" fill="none" stroke="#24384a" data-source-region-role="outline"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].source.kind).toBe('centerline');
    expect(objects[0].color.hex).toBe('#24384a');
    expect(objects[0].geometry.points).toEqual([
      { x: 10, y: 10, jump: true },
      { x: 90, y: 10 },
      { x: 10, y: 20, jump: true },
      { x: 90, y: 20 },
    ]);
  });

  it('preserves source aspect ratio when fitting a wide logo into a square hoop', () => {
    const svg = '<svg viewBox="0 0 200 100"><path id="wordmark" d="M 20 30 L 180 30 L 180 70 L 20 70 Z" fill="#000000"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].geometry.bounds).toMatchObject({
      x: 10,
      y: 40,
      width: 80,
      height: 20,
    });
  });

  it('preserves circular arc geometry instead of treating arc flags as coordinates', () => {
    const svg = '<svg viewBox="0 0 100 100"><path d="M 10 50 A 40 40 0 1 1 90 50 A 40 40 0 1 1 10 50 Z" fill="#0f2439"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].geometry.bounds.width).toBeCloseTo(80, 0);
    expect(objects[0].geometry.bounds.height).toBeCloseTo(80, 0);
  });

  it('computes bounds for compound paths larger than the function argument limit', () => {
    const pathData = Array.from(
      { length: 30_000 },
      () => 'M 10 20 L 90 20 L 90 80 L 10 80 Z',
    ).join(' ');
    const svg = `<svg viewBox="0 0 100 100"><path d="${pathData}" fill="#0f2439"/></svg>`;
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].geometry.bounds).toMatchObject({
      x: 10,
      y: 20,
      width: 80,
      height: 60,
    });
  });

  it('applies a single global group matrix when sizing SVG path objects', () => {
    const svg = '<svg viewBox="0 0 100 100"><g transform="matrix(.5 0 0 .5 0 0)"><path d="M 0 0 L 200 0 L 200 200 L 0 200 Z" fill="#0f2439"/></g></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].geometry.bounds).toMatchObject({
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
  });

  it('treats filled svg paths as closed when adapting objects', () => {
    const svg = '<svg viewBox="0 0 100 100"><path d="M 10 10 L 80 10 L 80 80 L 10 80" fill="#ff0000"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'patch-simplified',
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].geometry.pathData?.trim().endsWith('Z')).toBe(true);
    expect(objects[0].role).toBe('fill');
  });

  it('omits neutral edge-cover background paths before classifying SVG objects', () => {
    const svg = `<svg viewBox="0 0 330 215">
      <path d="M 147 1 L 184 1 L 331 98 L 331 117 L 179 216 L 153 216 L 1 119 L 1 97 Z" fill="#013EA5"/>
      <path d="M 179 216 L 331 216 L 331 117 Z" fill="#000000"/>
      <path d="M 1 119 L 153 216 L 1 216 Z" fill="#000000"/>
      <path d="M 184 1 L 331 1 L 331 98 Z" fill="#000000"/>
      <path d="M 147 1 L 1 97 L 1 1 Z" fill="#000000"/>
      <path d="M 72 68 L 77 65 L 181 108 L 253 63 L 287 57 L 222 189 L 114 191 Z" fill="#FDFDFE"/>
    </svg>`;

    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });

    expect(objects.map((object) => object.color.hex)).toEqual(['#013ea5', '#fdfdfe']);
  });

  it('keeps explicitly owned neutral fill artwork that touches two edges', () => {
    const svg = `<svg viewBox="0 0 1400 353">
      <path data-source-region-role="outline" data-source-region-ids="src-outline-black-cx" d="M 1 0 L 520 0 L 520 353 L 1 353 Z" fill="#000000"/>
      <path data-source-region-role="fill" data-source-region-ids="src-fill-blue-badge" d="M 560 8 L 1399 8 L 1399 345 L 560 345 Z" fill="#3593fc"/>
      <path data-source-region-role="fill" data-source-region-ids="src-fill-white-word" d="M 700 80 L 1300 80 L 1300 280 L 700 280 Z" fill="#ffffff"/>
    </svg>`;

    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      mode: 'logo-fill',
    });

    expect(objects.map((object) => object.color.hex)).toEqual(['#000000', '#3593fc', '#ffffff']);
  });

  it('fills closed data-text glyph paths densely in logo-fill exports', () => {
    const svg = '<svg viewBox="0 0 100 140"><path data-text="true" d="M 20 110 L 80 110 L 80 125 L 20 125 Z" fill="#ffffff"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 140,
      mode: 'logo-fill',
    });

    expect(objects).toHaveLength(1);
    expect(objects[0].source).toMatchObject({ sourceId: 'text-overlay', kind: 'svg-path' });
    expect(objects[0].role).toBe('fill');
    expect(objects[0].color.hex).toBe('#ffffff');
    expect(objects[0].stitch.density).toBeGreaterThanOrEqual(0.9);

    const plan = createStitchPlan(objects, {
      widthMm: 100,
      heightMm: 140,
      classificationMode: 'logo-fill',
    });
    expect(plan.operations.filter((operation) => operation.type === 'fill')).toHaveLength(1);
    expect(plan.operations[0].stitchSettings.density).toBeGreaterThanOrEqual(0.9);
  });

  it('keeps open data-text paths stitchable in logo-fill exports', () => {
    const svg = '<svg viewBox="0 0 100 140"><path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#ffcc00"/><path data-text="true" d="M 20 118 Q 25 105 30 118 M 34 118 L 34 106 L 44 118" fill="black"/></svg>';
    const objects = adaptSvgToEmbroideryObjects({
      svgContent: svg,
      hoopWidthMm: 100,
      hoopHeightMm: 140,
      mode: 'logo-fill',
    });
    const textObjects = objects.filter((object) => object.source.sourceId?.startsWith('text-overlay'));

    expect(textObjects.length).toBeGreaterThanOrEqual(2);
    expect(textObjects.every((object) => object.role === 'running')).toBe(true);
    expect(textObjects.every((object) => (object.geometry.points?.length ?? 0) >= 2)).toBe(true);

    const plan = createStitchPlan(objects, {
      widthMm: 100,
      heightMm: 140,
      classificationMode: 'logo-fill',
    });
    expect(plan.operations.filter((operation) => operation.type === 'running')).toHaveLength(textObjects.length);
    expect(plan.warnings.some((warning) => warning.includes('text-overlay') && warning.includes('review'))).toBe(false);
  });

  it('marks tiny objects as ignore', () => {
    const classified = classifyEmbroideryObject(makeObject({
      geometry: {
        pathData: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
        bounds: { x: 0, y: 0, width: 1, height: 1 },
      },
    }));

    expect(classified.role).toBe('ignore');
  });

  it('classifies large closed regions as fill', () => {
    const classified = classifyEmbroideryObject(makeObject({
      geometry: {
        pathData: 'M 0 0 L 20 0 L 20 20 L 0 20 Z',
        bounds: { x: 0, y: 0, width: 20, height: 20 },
      },
    }));

    expect(classified.role).toBe('fill');
  });

  it('classifies narrow regions as running', () => {
    const classified = classifyEmbroideryObject(makeObject({
      source: { kind: 'centerline' },
      geometry: {
        pathData: 'M 0 0 L 20 0',
        bounds: { x: 0, y: 0, width: 0.6, height: 20 },
      },
    }));

    expect(classified.role).toBe('running');
  });

  it('classifies long narrow closed objects as satin', () => {
    const classified = classifyEmbroideryObject(makeObject({
      geometry: {
        pathData: 'M 0 0 L 7 0 L 7 1.2 L 0 1.2 Z',
        bounds: { x: 0, y: 0, width: 7, height: 1.2 },
      },
    }));

    expect(classified.role).toBe('satin');
  });

  it('returns review for ambiguous/open geometry', () => {
    const classified = classifyEmbroideryObject(makeObject({
      geometry: {
        pathData: 'M 0 0 L 10 3 L 4 8',
        bounds: { x: 0, y: 0, width: 10, height: 8 },
      },
    }));

    expect(classified.role).toBe('review');
  });

  it('summarizes roles and warnings correctly', () => {
    const summary = summarizeEmbroideryObjects([
      makeObject({ role: 'fill', warnings: ['Large fill'] }),
      makeObject({ id: 'obj-2', role: 'satin', warnings: [] }),
      makeObject({ id: 'obj-3', role: 'running', warnings: [] }),
      makeObject({ id: 'obj-4', role: 'ignore', warnings: [] }),
      makeObject({ id: 'obj-5', role: 'review', warnings: ['Ambiguous'] }),
    ]);

    expect(summary.objectCount).toBe(5);
    expect(summary.fillCount).toBe(1);
    expect(summary.satinCount).toBe(1);
    expect(summary.runningCount).toBe(1);
    expect(summary.ignoredCount).toBe(1);
    expect(summary.reviewCount).toBe(1);
    expect(summary.warnings.length).toBeGreaterThan(0);
  });
});
