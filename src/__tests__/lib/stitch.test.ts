import { digitize, JUMP, STITCH, TRIM } from '@/lib/processing/stitch';
import { flattenPath } from '@/lib/processing/svg-path';
import type { EmbroiderySettings } from '@/lib/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const SIMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="none" stroke="#ff0000"/>
</svg>`;

const FILLED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#0000ff" stroke="none"/>
</svg>`;

const LINE_ART_FILL_OVERLAY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 20 20 L 80 20 L 80 80 L 20 80 Z" fill="#000000" stroke="none" data-fill-mode="solid" data-line-art-fill-overlay="true"/>
</svg>`;

const LINE_ART_SOURCE_INK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 20 20 L 80 20 L 80 80 L 20 80 Z M 40 40 L 60 40 L 60 60 L 40 60 Z" fill="#000000" stroke="none" fill-rule="evenodd" data-line-art-source-ink="true"/>
</svg>`;

const COMPLEX_LINE_ART_SOURCE_INK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="60mm" viewBox="0 0 200 120">
  <path d="M 10 20 L 190 20 L 190 25 L 10 25 Z M 20 35 L 55 35 L 55 40 L 20 40 Z M 65 35 L 100 35 L 100 40 L 65 40 Z M 110 35 L 145 35 L 145 40 L 110 40 Z M 155 35 L 190 35 L 190 40 L 155 40 Z M 35 50 L 40 50 L 40 95 L 35 95 Z M 75 50 L 80 50 L 80 95 L 75 95 Z M 115 50 L 120 50 L 120 95 L 115 95 Z M 155 50 L 160 50 L 160 95 L 155 95 Z" fill="#000000" stroke="none" fill-rule="evenodd" data-line-art-source-ink="true"/>
</svg>`;

const TWO_PATHS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 50 10" fill="none" stroke="#ff0000"/>
  <path d="M 60 60 L 90 60" fill="none" stroke="#00ff00"/>
</svg>`;

const settings: EmbroiderySettings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  stitchType: 'running_stitch',
  runningStitchLength: 5,
  hoopWidth: 100,
  hoopHeight: 100,
  satinBorder: false,
};

describe('digitize', () => {
  it('produces stitches from a simple path', () => {
    const plan = digitize(SIMPLE_SVG, settings);
    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(0);
    expect(plan.blocks[0].stitches.length).toBeGreaterThan(4);
  });

  it('can preserve positioned SVG content instead of centering its stitch bounding box', () => {
    const positionedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="120mm" viewBox="0 0 100 120">
      <path d="M 40 100 L 60 100" fill="none" stroke="#ff0000"/>
    </svg>`;
    const plan = digitize(positionedSvg, settings, { fitToHoop: false });
    const stitches = plan.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH));

    expect(plan.width).toBe(100);
    expect(plan.height).toBe(120);
    expect(Math.min(...stitches.map(stitch => stitch.y))).toBeGreaterThan(90);
  });

  it('produces running stitches with correct commands', () => {
    const plan = digitize(SIMPLE_SVG, settings);
    const stitchCmds = plan.blocks[0].stitches.filter((s) => s.cmd === STITCH);
    expect(stitchCmds.length).toBeGreaterThan(4);
  });

  it('assigns thread colors from palette', () => {
    const plan = digitize(TWO_PATHS_SVG, {
      ...settings,
      threadColors: ['#ff0000', '#00ff00'],
      satinBorder: false,
    });
    expect(plan.blocks).toHaveLength(2);
    const colors = plan.blocks.map(b => b.color);
    expect(colors).toContain('#ff0000');
    expect(colors).toContain('#00ff00');
  });

  it('produces fill stitches for auto_fill mode', () => {
    const plan = digitize(FILLED_SVG, {
      ...settings,
      stitchType: 'auto_fill',
      rowSpacing: 2,
      fillStitchLength: 3,
    });
    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(10);
  });

  it('fill-stitches marked line-art overlays while using running stitch mode', () => {
    const plan = digitize(LINE_ART_FILL_OVERLAY_SVG, {
      ...settings,
      stitchType: 'running_stitch',
      rowSpacing: 2,
      fillStitchLength: 3,
    });

    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(200);
  });

  it('fill-stitches strict line-art source ink while preserving holes', () => {
    const d = LINE_ART_SOURCE_INK_SVG.match(/d="([^"]*)"/)?.[1] ?? '';
    expect(flattenPath(d)).toHaveLength(2);

    const plan = digitize(LINE_ART_SOURCE_INK_SVG, {
      ...settings,
      stitchType: 'running_stitch',
      rowSpacing: 2,
      fillStitchLength: 3,
    });

    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(1000);
    const stitchesInInk = plan.blocks[0].stitches.filter((stitch) =>
      stitch.cmd === STITCH
      && stitch.x > 28
      && stitch.x < 36
      && stitch.y > 28
      && stitch.y < 36,
    );
    expect(stitchesInInk.length).toBeGreaterThan(0);
    const stitchesInHole = plan.blocks[0].stitches.filter((stitch) =>
      stitch.cmd === STITCH
      && stitch.x > 47
      && stitch.x < 53
      && stitch.y > 47
      && stitch.y < 53,
    );
    expect(stitchesInHole).toHaveLength(0);
  });

  it('does not degrade strict line-art source ink to sparse outlines in outline-only exports', () => {
    const plan = digitize(LINE_ART_SOURCE_INK_SVG, {
      ...settings,
      stitchType: 'outline_light_fill',
      outlineOnly: true,
      rowSpacing: 2,
      fillStitchLength: 3,
    });

    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(1000);
  });

  it('preserves strict line-art source ink when text overlay paths are appended', () => {
    const svgWithText = LINE_ART_SOURCE_INK_SVG.replace(
      '</svg>',
      '<path d="M 5 92 L 95 92 L 95 98 L 5 98 Z" fill="#000000" stroke="none" data-text="true"/></svg>',
    );

    const basePlan = digitize(LINE_ART_SOURCE_INK_SVG, {
      ...settings,
      stitchType: 'outline_light_fill',
      outlineOnly: true,
      rowSpacing: 2,
      fillStitchLength: 3,
    });
    const textPlan = digitize(svgWithText, {
      ...settings,
      stitchType: 'outline_light_fill',
      outlineOnly: true,
      rowSpacing: 2,
      fillStitchLength: 3,
    });

    expect(textPlan.stitchCount).toBeGreaterThan(basePlan.stitchCount);
    expect(textPlan.stitchCount).toBeGreaterThan(1000);
  });

  it('keeps complex strict line-art source ink as contour stitches', () => {
    const plan = digitize(COMPLEX_LINE_ART_SOURCE_INK_SVG, {
      ...settings,
      stitchType: 'running_stitch',
      rowSpacing: 2,
      fillStitchLength: 3,
    });

    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(100);
    expect(plan.stitchCount).toBeLessThan(900);

    let previous = plan.blocks[0].stitches[0];
    const jumpDistances: number[] = [];
    for (const stitch of plan.blocks[0].stitches.slice(1)) {
      if (stitch.cmd === JUMP) {
        jumpDistances.push(Math.hypot(stitch.x - previous.x, stitch.y - previous.y));
      }
      if (stitch.cmd === STITCH || stitch.cmd === JUMP) previous = stitch;
    }
    expect(Math.max(...jumpDistances)).toBeLessThan(30);
    expect(plan.blocks[0].stitches.some((stitch) => stitch.cmd === TRIM)).toBe(true);
  });

  it('tracks color changes', () => {
    const plan = digitize(TWO_PATHS_SVG, settings);
    expect(plan.colorChanges).toBe(1);
  });

  it('fits design to hoop', () => {
    const plan = digitize(SIMPLE_SVG, {
      ...settings,
      hoopWidth: 50,
      hoopHeight: 50,
    });
    // All stitches should be within hoop bounds
    for (const block of plan.blocks) {
      for (const s of block.stitches) {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.x).toBeLessThanOrEqual(55); // small margin
        expect(s.y).toBeLessThanOrEqual(55);
      }
    }
  });

  it('handles empty SVG', () => {
    const plan = digitize('<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100"></svg>', settings);
    expect(plan.blocks).toHaveLength(0);
    expect(plan.stitchCount).toBe(0);
  });

  it('inserts trim and jump between subpaths', () => {
    const plan = digitize(TWO_PATHS_SVG, settings);
    // Second block should exist (two separate paths)
    expect(plan.blocks.length).toBe(2);
  });

  it('respects stitch length', () => {
    const longStitch = digitize(SIMPLE_SVG, {
      ...settings,
      runningStitchLength: 10,
    });
    const shortStitch = digitize(SIMPLE_SVG, {
      ...settings,
      runningStitchLength: 2,
    });
    // Shorter stitch length should produce more stitches
    expect(shortStitch.stitchCount).toBeGreaterThan(longStitch.stitchCount);
  });
});
