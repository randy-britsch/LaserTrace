import { digitize, STITCH } from '@/lib/processing/stitch';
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

  it('contour-stitches strict line-art source ink without fill hatch rows', () => {
    const d = LINE_ART_SOURCE_INK_SVG.match(/d="([^"]*)"/)?.[1] ?? '';
    expect(flattenPath(d)).toHaveLength(2);

    const plan = digitize(LINE_ART_SOURCE_INK_SVG, {
      ...settings,
      stitchType: 'running_stitch',
      rowSpacing: 2,
      fillStitchLength: 3,
    });

    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(150);
    expect(plan.stitchCount).toBeLessThan(260);
    const stitchesInHole = plan.blocks[0].stitches.filter((stitch) =>
      stitch.cmd === STITCH
      && stitch.x > 47
      && stitch.x < 53
      && stitch.y > 47
      && stitch.y < 53,
    );
    expect(stitchesInHole).toHaveLength(0);
    const longInternalSegments = plan.blocks[0].stitches.filter((stitch, index, stitches) => {
      const previous = stitches[index - 1];
      if (!previous || stitch.cmd !== STITCH || previous.cmd !== STITCH) return false;
      const dx = Math.abs(stitch.x - previous.x);
      const dy = Math.abs(stitch.y - previous.y);
      const length = Math.hypot(dx, dy);
      return stitch.x > 38 && stitch.x < 62 && stitch.y > 38 && stitch.y < 62 && length > 2;
    });
    expect(longInternalSegments).toHaveLength(0);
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
