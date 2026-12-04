import { digitize, stitchPlanToSvg, JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/index';
import type { EmbroiderySettings } from '@/lib/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { StitchPlan } from '@/lib/processing/stitch-pipeline/types';

// ---------------------------------------------------------------------------
// Test SVGs
// ---------------------------------------------------------------------------
const SIMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="none" stroke="#ff0000"/>
</svg>`;

const FILLED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#0000ff" stroke="none"/>
</svg>`;

const TWO_COLOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 50 10 L 50 50 L 10 50 Z" fill="none" stroke="#ff0000"/>
  <path d="M 60 60 L 90 60 L 90 90 L 60 90 Z" fill="none" stroke="#0000ff"/>
</svg>`;

const COMPOUND_TRACE_HOLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z M 35 35 L 35 65 L 65 65 L 65 35 Z" fill="#e51014" stroke="none"/>
  <path d="M 35 35 L 65 35 L 65 65 L 35 65 Z" fill="#f89a4f" stroke="none"/>
</svg>`;

const OUTLINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#111111" stroke="none"/>
</svg>`;

const LIGHT_DETAIL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#c2c4bf" stroke="none"/>
  <path d="M 20 20 L 80 20 L 80 80 L 20 80 Z" fill="#ffffff" stroke="none"/>
</svg>`;

const FRAMED_TRIANGLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 0 0 L 100 0 L 100 100 L 0 100 Z" fill="#ffffff" stroke="none"/>
  <path d="M 50 10 L 90 90 L 10 90 Z" fill="#ffffff" stroke="none"/>
</svg>`;

const CLOSE_DETAIL_STRIPS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 20 20 L 34 20 L 34 80 L 20 80 Z" fill="#ffffff" stroke="none"/>
  <path d="M 35 20 L 49 20 L 49 80 L 35 80 Z" fill="#ffffff" stroke="none"/>
  <path d="M 50 20 L 64 20 L 64 80 L 50 80 Z" fill="#ffffff" stroke="none"/>
</svg>`;

const STROKED_LINEWORK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="20mm" viewBox="0 0 100 20">
  <path d="M 5 10 C 25 2 35 18 50 10 S 75 2 95 10" fill="none" stroke="#ffffff"/>
</svg>`;

const CARTOON_PATCH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path data-trace-mode="cartoon_render" data-fill-mode="solid" d="M 15 15 L 85 15 L 85 85 L 15 85 Z" fill="#76a5bd" stroke="none"/>
</svg>`;

const FLAT_OUTLINED_PATCH_SVG = CARTOON_PATCH_SVG.replace(
  '<svg ',
  '<svg data-trace-profile="flat-outlined-illustration" ',
).replace(
  '</svg>',
  '  <path data-trace-mode="cartoon_render" data-detail-mode="line" data-stitch-role="source-outline" d="M 15 15 L 85 15 L 85 85 L 15 85 Z" fill="none" stroke="#050605"/>\n</svg>',
);

const FLAT_OUTLINED_NARROW_GAP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" data-trace-profile="flat-outlined-illustration" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path data-trace-mode="cartoon_render" data-fill-mode="solid" data-stitch-role="fill-region" d="M 15 15 L 85 15 L 85 85 L 15 85 Z M 49.6 30 L 50.4 30 L 50.4 70 L 49.6 70 Z" fill="#76a5bd" fill-rule="evenodd"/>
</svg>`;

const settings: EmbroiderySettings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  stitchType: 'running_stitch',
  runningStitchLength: 5,
  hoopWidth: 100,
  hoopHeight: 100,
  satinBorder: false,
};

// ---------------------------------------------------------------------------
// digitize — integration tests
// ---------------------------------------------------------------------------
describe('digitize (integration)', () => {
  it.each(['running_stitch', 'auto_fill'] as const)(
    'does not change %s density when only the SVG page size changes',
    stitchType => {
      const artwork = stitchType === 'running_stitch'
        ? '<path d="M 10 10 L 50 10 L 50 30" fill="none" stroke="#111111"/>'
        : '<path d="M 10 10 L 50 10 L 50 30 L 10 30 Z" fill="#111111"/>';
      const svg = (size: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}mm" height="${size}mm" viewBox="0 0 ${size} ${size}">${artwork}</svg>`;
      const options = { ...settings, stitchType, runningStitchLength: 2.5 };
      expect(digitize(svg(200), options)).toEqual(digitize(svg(100), options));
    },
  );

  it('compensates running-stitch spacing when the artwork itself is shrunk', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="500mm" height="200mm" viewBox="0 0 500 200"><path d="M 0 10 L 200 10" fill="none" stroke="#111111"/></svg>';
    const plan = digitize(svg, { ...settings, runningStitchLength: 2.5 });
    const stitches = plan.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH));
    expect(plan.width).toBeCloseTo(100);
    expect(stitches).toHaveLength(41);
    for (let index = 1; index < stitches.length; index++) {
      expect(stitches[index].x - stitches[index - 1].x).toBeCloseTo(2.5);
    }
  });

  it('preserves capped solid-fill density when the artwork is shrunk', () => {
    const svg = (scale: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${100 * scale}mm" height="${50 * scale}mm" viewBox="0 0 ${100 * scale} ${50 * scale}"><path d="M 0 0 L ${100 * scale} 0 L ${100 * scale} ${50 * scale} L 0 ${50 * scale} Z" fill="#76a5bd"/></svg>`;
    const fillSettings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'cartoon_render', stitchType: 'auto_fill',
      hoopWidth: 100, hoopHeight: 100, rowSpacing: 1, fillStitchLength: 3,
      satinBorder: false, threadColors: ['#76a5bd'],
    };
    const alreadyFitted = digitize(svg(1), fillSettings);
    const shrunk = digitize(svg(2), fillSettings);
    expect(alreadyFitted.stitchCount).toBeGreaterThan(1000);
    expect(shrunk.stitchCount).toBe(alreadyFitted.stitchCount);
    expect(shrunk.width).toBeCloseTo(alreadyFitted.width);
    expect(shrunk.height).toBeCloseTo(alreadyFitted.height);
  });

  it('does not compensate spacing when hoop fitting is disabled', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="500mm" height="200mm" viewBox="0 0 500 200"><path d="M 0 10 L 200 10" fill="none" stroke="#111111"/></svg>';
    const plan = digitize(svg, { ...settings, runningStitchLength: 2.5 }, { fitToHoop: false });
    const stitches = plan.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH));
    expect(stitches).toHaveLength(81);
    for (let index = 1; index < stitches.length; index++) {
      expect(stitches[index].x - stitches[index - 1].x).toBeCloseTo(2.5);
    }
  });

  it('produces a valid StitchPlan from a simple stroked path', () => {
    const plan = digitize(SIMPLE_SVG, settings);

    expect(plan.blocks.length).toBeGreaterThanOrEqual(1);
    expect(plan.stitchCount).toBeGreaterThan(0);
    expect(plan.width).toBeGreaterThan(0);
    expect(plan.height).toBeGreaterThan(0);
  });

  it('adds an edge-following border even when the legacy setting is false', () => {
    const plan = digitize(FRAMED_TRIANGLE_SVG, {
      ...settings,
      outlineOnly: true,
      threadColors: ['#ffffff'],
    });
    const stitches = plan.blocks.flatMap(block => block.stitches.filter(s => s.cmd === STITCH));
    const topBand = stitches.filter(s => s.y < 35);
    const topXs = topBand.map(s => s.x);

    expect(plan.blocks).toHaveLength(1);
    expect(topBand.length).toBeGreaterThan(0);
    expect(Math.min(...topXs)).toBeGreaterThan(40);
    expect(Math.max(...topXs)).toBeLessThan(60);
  });

  it('collapses close line-art contours into one silhouette border', () => {
    const plan = digitize(CLOSE_DETAIL_STRIPS_SVG, {
      ...settings,
      outlineOnly: true,
      threadColors: ['#ffffff'],
    });
    const jumps = plan.blocks.flatMap(block => block.stitches.filter(s => s.cmd === JUMP));

    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(0);
    expect(jumps.length).toBeLessThanOrEqual(2);
  });

  it('adds a lean late outline for generated cartoon auto-fill patches', () => {
    const plan = digitize(CARTOON_PATCH_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'cartoon_render',
      stitchType: 'auto_fill',
      threadColors: ['#76a5bd', '#050605'],
      runningStitchLength: 2.5,
      rowSpacing: 0.7,
    });
    const darkBlock = plan.blocks.find(block => block.color.toLowerCase() === '#050605');
    const fillBlock = plan.blocks.find(block => block.color.toLowerCase() === '#76a5bd');

    expect(darkBlock).toBeDefined();
    expect(fillBlock).toBeDefined();
    expect(darkBlock!.stitches.length).toBeLessThan(fillBlock!.stitches.length);
  });

  it('uses sparser fills for detailed flat outlined illustrations', () => {
    const patchSettings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'cartoon_render',
      stitchType: 'auto_fill',
      threadColors: ['#76a5bd', '#050605'],
      rowSpacing: 0.7,
      fillStitchLength: 2.4,
    };

    const regular = digitize(CARTOON_PATCH_SVG, patchSettings);
    const outlined = digitize(FLAT_OUTLINED_PATCH_SVG, patchSettings);
    const darkOutline = outlined.blocks.find(block => block.color.toLowerCase() === '#050605');

    expect(outlined.stitchCount).toBeLessThan(regular.stitchCount * 0.7);
    expect(darkOutline).toBeDefined();
    expect(darkOutline!.stitches.length).toBeLessThan(100);
  });

  it('stitches across sub-millimeter fill gaps for flat outlined illustrations', () => {
    const plan = digitize(FLAT_OUTLINED_NARROW_GAP_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      artworkStyle: 'cartoon_render',
      stitchType: 'auto_fill',
      threadColors: ['#76a5bd'],
    });
    const shortJumps = plan.blocks
      .flatMap(block => block.stitches)
      .filter((stitch, index, stitches) => {
        const previous = stitches[index - 1];
        return stitch.cmd === JUMP
          && previous?.cmd === STITCH
          && Math.hypot(stitch.x - previous.x, stitch.y - previous.y) <= 0.5;
      });

    expect(shortJumps).toHaveLength(0);
  });

  it('uses running stitch length for whitework stroke linework (bean stitch)', () => {
    const shortStitchPlan = digitize(STROKED_LINEWORK_SVG, {
      ...settings,
      stitchType: 'whitework',
      threadColors: ['#ffffff'],
      runningStitchLength: 1,
    });
    const longStitchPlan = digitize(STROKED_LINEWORK_SVG, {
      ...settings,
      stitchType: 'whitework',
      threadColors: ['#ffffff'],
      runningStitchLength: 6,
    });

    expect(shortStitchPlan.stitchCount).toBeGreaterThan(longStitchPlan.stitchCount);
  });

  it('bean-stitches stroke linework for bolder coverage', () => {
    const singlePassPlan = digitize(STROKED_LINEWORK_SVG, {
      ...settings,
      stitchType: 'running_stitch',
    });
    const doublePassPlan = digitize(STROKED_LINEWORK_SVG, {
      ...settings,
      stitchType: 'outline_light_fill',
      threadColors: ['#ffffff'],
    });

    // Bean stitch should produce more stitches than a single running stitch pass.
    expect(doublePassPlan.stitchCount).toBeGreaterThan(singlePassPlan.stitchCount * 1.5);
  });

  it('keeps whitework stroke linework in one clean bean-stitch run', () => {
    const plan = digitize(STROKED_LINEWORK_SVG, {
      ...settings,
      stitchType: 'whitework',
      threadColors: ['#ffffff'],
      fillStitchLength: 6,
    });
    const jumps = plan.blocks.flatMap(block => block.stitches.filter(s => s.cmd === JUMP));

    expect(plan.stitchCount).toBeGreaterThan(0);
    expect(jumps.length).toBeLessThanOrEqual(1);
  });

  it('produces stitches with all-finite coordinates', () => {
    const plan = digitize(SIMPLE_SVG, settings);

    for (const block of plan.blocks) {
      for (const s of block.stitches) {
        expect(Number.isFinite(s.x)).toBe(true);
        expect(Number.isFinite(s.y)).toBe(true);
      }
    }
  });

  it('produces a valid plan from a filled path', () => {
    const fillSettings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      hoopWidth: 100,
      hoopHeight: 100,
      satinBorder: false,
    };
    const plan = digitize(FILLED_SVG, fillSettings);

    expect(plan.blocks.length).toBeGreaterThanOrEqual(1);
    expect(plan.stitchCount).toBeGreaterThan(0);
  });

  it('auto_fill_outline adds a satin detail pass over the fill', () => {
    const fillSettings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      hoopWidth: 100,
      hoopHeight: 100,
      satinBorder: false,
    };
    const outlineSettings: EmbroiderySettings = {
      ...fillSettings,
      stitchType: 'auto_fill_outline',
    };

    const fillPlan = digitize(FILLED_SVG, fillSettings);
    const outlinePlan = digitize(FILLED_SVG, outlineSettings);

    expect(outlinePlan.blocks.length).toBeGreaterThanOrEqual(1);
    expect(outlinePlan.stitchCount).toBeGreaterThan(fillPlan.stitchCount);
  });

  it('produces multiple blocks from a multi-color SVG', () => {
    const plan = digitize(TWO_COLOR_SVG, {
      ...settings,
      threadColors: ['#ff0000', '#0000ff'],
      satinBorder: false,
    });

    expect(plan.blocks.length).toBe(2);
    expect(plan.colorChanges).toBe(1);
  });

  it('preserves compound color-trace holes so larger regions do not overfill details', () => {
    const plan = digitize(COMPOUND_TRACE_HOLE_SVG, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      threadColors: ['#e51014', '#f89a4f'],
      hoopWidth: 100,
      hoopHeight: 100,
      pullCompensation: 0,
      rowSpacing: 2,
      fillStitchLength: 2,
      satinBorder: false,
    });

    const redBlock = plan.blocks.find(block => block.color.toLowerCase() === '#e51014');
    const orangeBlock = plan.blocks.find(block => block.color.toLowerCase() === '#f89a4f');
    const isCenterStitch = (stitch: { x: number; y: number; cmd: number }) =>
      stitch.cmd === STITCH && stitch.x > 42 && stitch.x < 58 && stitch.y > 42 && stitch.y < 58;

    expect(redBlock).toBeDefined();
    expect(orangeBlock).toBeDefined();
    expect(redBlock!.stitches.some(isCenterStitch)).toBe(false);
    expect(orangeBlock!.stitches.some(isCenterStitch)).toBe(true);
  });

  it('preserves even-odd counters in solid logo paths', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
      <path data-fill-mode="solid" data-stitch-role="fill-region"
        d="M 10 10 L 90 10 L 90 90 L 10 90 Z M 35 35 L 65 35 L 65 65 L 35 65 Z"
        fill="#000000" fill-rule="evenodd"/>
    </svg>`;
    const plan = digitize(svg, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      threadColors: ['#000000'],
      pullCompensation: 0,
      rowSpacing: 2,
      fillStitchLength: 2,
      satinBorder: false,
    });
    const blackBlock = plan.blocks.find(block => block.color.toLowerCase() === '#000000');
    const hasCounterStitch = (stitch: { x: number; y: number; cmd: number }) => (
      stitch.cmd === STITCH && stitch.x > 42 && stitch.x < 58 && stitch.y > 42 && stitch.y < 58
    );

    expect(blackBlock).toBeDefined();
    expect(blackBlock!.stitches.some(hasCounterStitch)).toBe(false);
  });

  it('outlineOnly mode produces stitches with all-finite coordinates (regression)', () => {
    const outlineSettings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchType: 'auto_fill',
      outlineOnly: true,
      hoopWidth: 100,
      hoopHeight: 100,
      threadColors: ['#111111'],
      satinBorder: false,
    };
    const plan = digitize(OUTLINE_SVG, outlineSettings);

    // Should produce at least some stitches for dark paths
    expect(plan.blocks.length).toBeGreaterThanOrEqual(1);

    // Bug #1 regression: all coordinates must be finite (not NaN)
    for (const block of plan.blocks) {
      for (const s of block.stitches) {
        expect(Number.isFinite(s.x)).toBe(true);
        expect(Number.isFinite(s.y)).toBe(true);
      }
    }
  });

  it('outlineOnly still adds the mandatory border for light-colored paths', () => {
    const lightSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
      <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#ffffff" stroke="none"/>
    </svg>`;
    const outlineSettings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      outlineOnly: true,
      threadColors: ['#ffffff'],
      hoopWidth: 100,
      hoopHeight: 100,
      satinBorder: false,
    };
    const plan = digitize(lightSvg, outlineSettings);

    expect(plan.stitchCount).toBeGreaterThan(0);
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].color).toBe('#ffffff');
  });

  it('outlineOnly keeps pale gray detail paths for low-contrast highlight artwork', () => {
    const outlineSettings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      outlineOnly: true,
      threadColors: ['#c2c4bf', '#ffffff'],
      hoopWidth: 100,
      hoopHeight: 100,
      satinBorder: false,
    };
    const plan = digitize(LIGHT_DETAIL_SVG, outlineSettings);

    expect(plan.stitchCount).toBeGreaterThan(0);
    expect(plan.blocks.map(block => block.color)).toEqual(['#c2c4bf']);
  });

  it('outlineOnly excludes text overlays from the edge-border silhouette', () => {
    // Two SVGs identical except for the data-text="true" marker on the second
    // path. Without the fix, the edge-border silhouette would include the
    // second path's perimeter in both cases. With the fix, the data-text path
    // is omitted from the silhouette, producing a noticeably smaller border.
    // Second shape is COMPACT (40×40) so the banner-filter doesn't drop its
    // silhouette in the unmarked variant — otherwise both variants would
    // produce the same trimmed silhouette and the test wouldn't isolate the
    // data-text exclusion behavior.
    const SHARED = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
      <path d="M 5 5 L 35 5 L 35 35 L 5 35 Z" fill="#202020" stroke="none"/>`;
    const withTextMarker = SHARED + `<path d="M 60 55 L 95 55 L 95 90 L 60 90 Z" fill="#202020" stroke="none" data-text="true"/></svg>`;
    const withoutTextMarker = SHARED + `<path d="M 60 55 L 95 55 L 95 90 L 60 90 Z" fill="#202020" stroke="none"/></svg>`;
    const outlineSettings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      outlineOnly: true,
      threadColors: ['#202020'],
      hoopWidth: 100,
      hoopHeight: 100,
      satinBorder: false,
    };

    const planTextMarked = digitize(withTextMarker, outlineSettings);
    const planNoTextMarker = digitize(withoutTextMarker, outlineSettings);

    // The non-text path is identical in both. The only difference is whether
    // the second rectangle counts as text. The plan with the text marker
    // should produce different stitch geometry — the silhouette no longer
    // wraps around the text rectangle's outer edges.
    expect(planTextMarked.stitchCount).not.toBe(planNoTextMarker.stitchCount);

    // Distinct stitch counts confirm the data-text exclusion changes
    // behavior. (Text-marked produces dense fill via TextFillElement; the
    // unmarked path uses OutlineOnly on the same rect, producing many fewer
    // stitches.)
    expect(planTextMarked.stitchCount).not.toBe(planNoTextMarker.stitchCount);
  });

  it('preserves authored satin text order and omits trims across visible gaps', () => {
    const satinTextSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="12mm" viewBox="0 0 40 12">
      <path d="M 1 9 L 5 6" fill="none" stroke="#000000" data-text="true" data-embroidery-text-element="running" data-embroidery-text-group="caption" data-embroidery-text-order="0"/>
      <path d="M 5 6 L 14 6 M 5 8 L 14 8 M 5 6 L 5 8 M 14 6 L 14 8" fill="none" stroke="#000000" data-text="true" data-embroidery-text-element="satin" data-embroidery-text-group="caption" data-embroidery-text-order="1"/>
      <path d="M 14 7 L 18 7" fill="none" stroke="#000000" data-text="true" data-embroidery-text-element="running" data-embroidery-text-group="caption" data-embroidery-text-order="2"/>
      <path d="M 28 6 L 37 6 M 28 8 L 37 8 M 28 6 L 28 8 M 37 6 L 37 8" fill="none" stroke="#000000" data-text="true" data-embroidery-text-element="satin" data-embroidery-text-group="caption" data-embroidery-text-order="3"/>
    </svg>`;
    const plan = digitize(satinTextSvg, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      threadColors: ['#000000'],
      hoopWidth: 40,
      hoopHeight: 20,
      satinBorder: false,
    });
    const stitches = plan.blocks.flatMap(block => block.stitches);
    const jumpIndices = stitches.flatMap((stitch, index) => stitch.cmd === JUMP ? [index] : []);

    expect(jumpIndices).toHaveLength(1);
    const gapIndex = jumpIndices[0];
    expect(Math.hypot(stitches[gapIndex].x - stitches[gapIndex - 1].x, stitches[gapIndex].y - stitches[gapIndex - 1].y)).toBeGreaterThan(8);
    expect(jumpIndices.every(index => stitches[index - 1]?.cmd !== TRIM)).toBe(true);
    expect(stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(0);
    expect(stitches.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(40);
  });

  it('jumps across visible gaps between authored text elements', () => {
    const satinTextSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="8mm" viewBox="0 0 20 8">
      <path d="M 1 2 L 5 2 M 1 4 L 5 4" fill="none" stroke="#000000" data-text="true" data-embroidery-text-element="satin" data-embroidery-text-group="caption" data-embroidery-text-order="0"/>
      <path d="M 9 2 L 13 2 M 9 4 L 13 4" fill="none" stroke="#000000" data-text="true" data-embroidery-text-element="satin" data-embroidery-text-group="caption" data-embroidery-text-order="1"/>
    </svg>`;
    const plan = digitize(satinTextSvg, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      threadColors: ['#000000'],
      hoopWidth: 20,
      hoopHeight: 10,
      satinBorder: false,
    });
    const stitches = plan.blocks.flatMap(block => block.stitches);
    const jumpIndices = stitches.flatMap((stitch, index) => stitch.cmd === JUMP ? [index] : []);

    expect(jumpIndices).toHaveLength(1);
    const gapIndex = jumpIndices[0];
    expect(Math.hypot(stitches[gapIndex].x - stitches[gapIndex - 1].x, stitches[gapIndex].y - stitches[gapIndex - 1].y)).toBeGreaterThan(3.5);
    expect(jumpIndices.every(index => stitches[index - 1]?.cmd !== TRIM)).toBe(true);
    expect(stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(0);
  });

  it('converts eligible fills individually in mixed artwork without dropping ordinary fills', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
      <path d="M 20 48.5 L 80 48.5 L 80 51.5 L 20 51.5 Z M 10 10 L 30 10 L 30 30 L 10 30 Z" fill="#000000" stroke="none" data-fill-mode="sparse" data-stitch-role="fill-region" />
    </svg>`;
    const settings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      automaticSatinConversion: true,
      stitchType: 'auto_fill' as const,
      hoopWidth: 100,
      hoopHeight: 100,
    };
    const legacyPlan = digitize(svg, { ...settings, automaticSatinConversion: false });
    const plan = digitize(svg, settings);
    const stitches = plan.blocks.flatMap(block => block.stitches);
    const ordinaryFillStitchCoordinates = (candidate: StitchPlan) => candidate.blocks
      .flatMap(block => block.stitches)
      .filter(stitch => (
        stitch.cmd === STITCH
        && stitch.x >= 10 && stitch.x <= 30
        && stitch.y >= 10 && stitch.y <= 30
      ))
      .map(stitch => `${stitch.x.toFixed(2)},${stitch.y.toFixed(2)}`);
    const hasSatinCrossing = stitches.some((stitch, index) => {
      const next = stitches[index + 1];
      return stitch.cmd === STITCH
        && next?.cmd === STITCH
        && Math.abs(stitch.x - next.x) < 0.01
        && Math.abs(Math.abs(stitch.y - next.y) - 3) < 0.01;
    });
    expect(hasSatinCrossing).toBe(true);
    const legacySquareStitches = ordinaryFillStitchCoordinates(legacyPlan);
    const convertedSquareStitches = ordinaryFillStitchCoordinates(plan);
    expect(new Set(convertedSquareStitches).size).toBeGreaterThan(0);
    expect(new Set(convertedSquareStitches)).toEqual(new Set(legacySquareStitches));
    expect(convertedSquareStitches.length).toBeLessThanOrEqual(legacySquareStitches.length + 1);
    expect(stitches.filter(stitch => stitch.cmd === JUMP).length).toBeLessThan(10);
    expect(stitches.filter(stitch => stitch.cmd === TRIM).length).toBeLessThan(4);
    expect(plan.stitchCount).toBeLessThan(2000);
  });

  it('does not classify pixel-viewBox image traces as physical satin columns', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <path d="M 20 48.5 L 80 48.5 L 80 51.5 L 20 51.5 Z"
        fill="#000000" data-fill-mode="sparse" data-stitch-role="fill-region" />
    </svg>`;
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, stitchType: 'auto_fill' as const,
      hoopWidth: 100, hoopHeight: 100 };
    const ordinary = digitize(svg, { ...settings, automaticSatinConversion: false });
    const optIn = digitize(svg, { ...settings, automaticSatinConversion: true });

    expect(optIn.blocks).toEqual(ordinary.blocks);
  });

  it('routes adjacent automatic satin regions together without forced trims or jumps', () => {
    const paths = Array.from({ length: 8 }, (_, index) => {
      const x = 10 + index * 20.2;
      return `<path d="M ${x} 48.5 L ${x + 20} 48.5 L ${x + 20} 51.5 L ${x} 51.5 Z" fill="#000000" stroke="none" data-fill-mode="sparse" data-stitch-role="fill-region" />`;
    }).join('\n');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="100mm" viewBox="0 0 200 100">${paths}</svg>`;
    const plan = digitize(svg, {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      automaticSatinConversion: true,
      stitchType: 'auto_fill',
      hoopWidth: 200,
      hoopHeight: 100,
    });
    const stitches = plan.blocks.flatMap(block => block.stitches);

    expect(stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(0);
    expect(stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// stitchPlanToSvg
// ---------------------------------------------------------------------------
describe('stitchPlanToSvg', () => {
  it('returns a valid SVG string with path elements', () => {
    const plan = digitize(SIMPLE_SVG, settings);
    const svg = stitchPlanToSvg(plan);

    expect(svg).toContain('<svg');
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('<path');
    expect(svg).toContain('</svg>');
  });

  it('includes correct stroke colors in output paths', () => {
    const plan = digitize(SIMPLE_SVG, settings);
    const svg = stitchPlanToSvg(plan);

    // The block color should appear as a stroke attribute
    for (const block of plan.blocks) {
      expect(svg).toContain(`stroke="${block.color}"`);
    }
  });

  it('produces multiple path elements for multi-color plans', () => {
    const plan = digitize(TWO_COLOR_SVG, {
      ...settings,
      threadColors: ['#ff0000', '#0000ff'],
      satinBorder: false,
    });
    const svg = stitchPlanToSvg(plan);

    // Count path elements — should match number of blocks
    const pathCount = (svg.match(/<path /g) || []).length;
    expect(pathCount).toBe(plan.blocks.length);
  });

  it('handles a plan with a single stitch without crashing', () => {
    const minimalPlan: StitchPlan = {
      blocks: [{ color: '#ff0000', stitches: [{ x: 5, y: 5, cmd: STITCH }] }],
      width: 10,
      height: 10,
      stitchCount: 1,
      colorChanges: 0,
    };
    const svg = stitchPlanToSvg(minimalPlan);
    expect(svg).toContain('<svg');
  });
});
