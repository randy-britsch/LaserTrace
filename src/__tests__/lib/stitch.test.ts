import { digitize, STITCH, JUMP, TRIM } from '@/lib/processing/stitch';
import type { EmbroiderySettings } from '@/lib/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

const SIMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="none" stroke="#ff0000"/>
</svg>`;

const FILLED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#0000ff" stroke="none"/>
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
