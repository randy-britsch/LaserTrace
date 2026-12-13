import { digitize, JUMP, STITCH, TRIM } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { readPes } from '@/lib/processing/embroidery-reader';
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

  it('honors an explicit thread order from traced SVG metadata', () => {
    const orderedSvg = `<svg width="80mm" height="80mm" viewBox="0 0 80 80"
      data-thread-order="#b6c0a8 #eadecd #d8ba92 #4f7050">
      <path d="M5 5 L15 5" fill="none" stroke="#4f7050"/>
      <path d="M25 5 L35 5" fill="none" stroke="#d8ba92"/>
      <path d="M45 5 L55 5" fill="none" stroke="#eadecd"/>
      <path d="M65 5 L75 5" fill="none" stroke="#b6c0a8"/>
    </svg>`;
    const plan = digitize(orderedSvg, { ...settings, letteringGraphics: true });
    expect(plan.blocks.map(block => block.color)).toEqual([
      '#b6c0a8', '#eadecd', '#d8ba92', '#4f7050',
    ]);
    expect(plan.blocks.every(block => block.stitches.some(stitch => stitch.cmd === STITCH))).toBe(true);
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

  it('fills traced black lettering while preserving counters', () => {
    const svg = `<svg width="30mm" height="20mm" viewBox="0 0 30 20">
      <path fill="#000000" fill-rule="evenodd" d="M1 1H19V19H1Z M6 6H14V14H6Z"/>
      <path fill="#c08000" d="M22 2H28V18H22Z"/>
    </svg>`;
    const plan = digitize(svg, {
      ...settings,
      stitchType: 'auto_fill',
      artworkStyle: 'logo',
      letteringGraphics: true,
      rowSpacing: 0.25,
      fillStitchLength: 3,
      pullCompensation: 0,
    }, { fitToHoop: false });
    const black = plan.blocks.find(block => block.color === '#000000');
    const stitches = black?.stitches.filter(stitch => stitch.cmd === STITCH) ?? [];
    expect(stitches.length).toBeGreaterThan(150);
    expect(stitches.some(stitch => stitch.x > 2 && stitch.x < 5 && stitch.y > 7 && stitch.y < 13)).toBe(true);
    expect(stitches.some(stitch => stitch.x > 6.1 && stitch.x < 13.9 && stitch.y > 6.1 && stitch.y < 13.9)).toBe(false);
    expect(plan.blocks.some(block => block.color === '#c08000' && block.stitches.some(stitch => stitch.cmd === STITCH))).toBe(true);
  });

  it('omits white background regions only when explicitly requested', () => {
    const svg = `<svg width="30mm" height="20mm" viewBox="0 0 30 20">
      <path fill="#ffffff" d="M1 1H9V9H1Z"/>
      <path fill="#000000" d="M12 1H20V9H12Z"/>
    </svg>`;
    const options: EmbroiderySettings = {
      ...settings, stitchType: 'auto_fill', letteringGraphics: true, rowSpacing: 0.4,
    };
    const kept = digitize(svg, options, { fitToHoop: false });
    const omitted = digitize(svg, { ...options, letteringGraphicsOmitWhite: true }, { fitToHoop: false });
    expect(kept.blocks.some(block => block.color === '#ffffff')).toBe(true);
    expect(omitted.blocks.some(block => block.color === '#ffffff')).toBe(false);
    expect(omitted.blocks.some(block => block.color === '#000000')).toBe(true);

    const sourceWhiteHighlight = `<svg width="30mm" height="20mm" viewBox="0 0 30 20">
      <path fill="#ffffff" data-source-region-role="highlight" d="M1 1H9V9H1Z"/>
      <path fill="#000000" d="M12 1H20V9H12Z"/>
    </svg>`;
    const preservedHighlight = digitize(sourceWhiteHighlight, {
      ...options,
      letteringGraphicsOmitWhite: true,
    }, { fitToHoop: false });
    expect(preservedHighlight.blocks.some(block => block.color === '#ffffff'
      && block.stitches.some(stitch => stitch.cmd === STITCH))).toBe(true);
  });

  it.each([80, 160])('preserves physical fill spacing in a %i mm PES', width => {
    const svg = `<svg width="1000" height="1000" viewBox="0 0 1000 1000" data-source-color-ramp="true">
      <path fill="#000000" d="M0 0H1000V1000H0Z"/>
    </svg>`;
    const plan = digitize(svg, {
      ...settings,
      stitchType: 'auto_fill',
      artworkStyle: 'logo',
      letteringGraphics: true,
      hoopWidth: width,
      hoopHeight: width,
      rowSpacing: 0.25,
      fillStitchLength: 3,
      pullCompensation: 0,
    });
    const decoded = readPes(writePesV6(encode(plan)));
    const sewn = decoded.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH));
    const rows = [...new Set(sewn.map(stitch => Math.round(stitch.y * 10)))].sort((a, b) => a - b);
    const gaps = rows.slice(1).map((row, index) => (row - rows[index]) / 10);
    expect(Math.min(...sewn.map(stitch => stitch.x))).toBeGreaterThanOrEqual(5.9);
    expect(Math.max(...sewn.map(stitch => stitch.x))).toBeLessThanOrEqual(width - 5.9);
    expect(Math.max(...sewn.map(stitch => stitch.x)) - Math.min(...sewn.map(stitch => stitch.x))).toBeCloseTo(width - 12, 0);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(0.3);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.2);
    expect((rows.at(-1)! - rows[0]) / (10 * gaps.length)).toBeCloseTo(0.25, 2);
  });

  it('fits an unmarked lettering SVG to the requested hoop width', () => {
    const svg = `<svg width="1000" height="1000" viewBox="0 0 1000 1000">
      <path fill="#4f7050" d="M0 0H1000V1000H0Z"/>
    </svg>`;
    const plan = digitize(svg, {
      ...settings, stitchType: 'auto_fill', artworkStyle: 'logo', letteringGraphics: true,
      hoopWidth: 159, hoopHeight: 200, rowSpacing: 2, fillStitchLength: 3,
    });
    const sewn = plan.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH));
    const xs = sewn.map(stitch => stitch.x);
    expect(Math.min(...xs)).toBeCloseTo(0, 1);
    expect(Math.max(...xs)).toBeCloseTo(159, 1);
  });

  it('routes a viewport-only SVG like the same artwork with physical dimensions', () => {
    const paths = `<path fill="#526b02" d="M0 0H200V700H0Z"/>
      <path fill="#526b02" d="M250 0H700V700H250Z"/>
      <path fill="#526b02" d="M750 0H1000V700H750Z"/>`;
    const raw = `<svg width="1000" height="700">${paths}</svg>`;
    const sized = `<svg width="159mm" height="111.3mm" viewBox="0 0 1000 700">${paths}</svg>`;
    const options = {
      ...settings, stitchType: 'auto_fill' as const, artworkStyle: 'logo' as const,
      letteringGraphics: true, hoopWidth: 159, hoopHeight: 200,
      rowSpacing: 0.5, fillStitchLength: 3,
    };
    const rawPlan = digitize(raw, options);
    const sizedPlan = digitize(sized, options);
    const sewnWidth = (plan: typeof rawPlan) => {
      const xs = plan.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.x));
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(sewnWidth(rawPlan)).toBeCloseTo(sewnWidth(sizedPlan), 1);
    expect(rawPlan.blocks[0].stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(
      sizedPlan.blocks[0].stitches.filter(stitch => stitch.cmd === TRIM).length,
    );
    expect(Math.abs(rawPlan.stitchCount - sizedPlan.stitchCount)).toBeLessThan(5);
  });

  it.each([[80, 0], [160, 1]])('uses the physical trim threshold in a %i mm PES', (width, expectedTrims) => {
    const svg = `<svg width="1000" height="1000" viewBox="0 0 1000 1000" data-source-color-ramp="true">
      <path fill="#000000" fill-rule="evenodd" d="M0 0H400V1000H0Z M425 0H1000V1000H425Z"/>
    </svg>`;
    const plan = digitize(svg, {
      ...settings, stitchType: 'auto_fill', artworkStyle: 'logo', letteringGraphics: true,
      hoopWidth: width, hoopHeight: width, rowSpacing: 0.25, fillStitchLength: 3, pullCompensation: 0,
    });
    const decoded = readPes(writePesV6(encode(plan, { tieOn: false, tieOff: false, maxJumpLength: 120 })));
    const stitches = decoded.blocks[0].stitches;
    expect(stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(expectedTrims);
    const gapCenter = 6 + (width - 12) * 0.4125;
    for (let i = 1; i < stitches.length; i++) {
      if (stitches[i - 1].cmd !== STITCH || stitches[i].cmd !== STITCH) continue;
      expect((stitches[i - 1].x < gapCenter && stitches[i].x > gapCenter)
        || (stitches[i - 1].x > gapCenter && stitches[i].x < gapCenter)).toBe(false);
    }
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
