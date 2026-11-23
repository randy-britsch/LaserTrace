import { digitizeSatinTracedLines, scaleTracedSatinSvgToDesignWidth } from '@/lib/embroidery/traced-line-satin';
import { REFERENCE_SATIN_LINE_WIDTH_MM } from '@/lib/processing/stitch-pipeline/elements/satin-column';
import { STITCH } from '@/lib/processing/stitch';
import { encode } from '@/lib/processing/stitch-encoder';
import { writePesV6 } from '@/lib/processing/pes-writer';
import { readPes } from '@/lib/processing/embroidery-reader';
import { parseSvgGeometry } from '@/lib/processing/stitch-pipeline/svg-parser';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { EmbroideryAnalysis } from '@/lib/embroidery/types';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm" viewBox="0 0 20 10"><path d="M2 5 L18 5" fill="none" stroke="#ffdd00"/></svg>';
const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  stitchType: 'satin_traced_lines' as const,
  hoopWidth: 20,
  hoopHeight: 10,
  threadColors: ['#ffdd00'],
};

function sewnY(plan: ReturnType<typeof digitizeSatinTracedLines>): number[] {
  return plan.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.y));
}

it('uses the PES-inspired satin width for every traced line when all coverage is selected', () => {
  const running = digitizeSatinTracedLines(svg, { ...settings, satinLineScope: 'thin' }, null);
  const satin = digitizeSatinTracedLines(svg, { ...settings, satinLineScope: 'all' }, null);

  expect(satin.stitchCount).toBeGreaterThan(running.stitchCount);
  const sewnWidth = Math.max(...sewnY(satin)) - Math.min(...sewnY(satin));
  expect(sewnWidth).toBeGreaterThan(1);
  expect(sewnWidth).toBeLessThanOrEqual(REFERENCE_SATIN_LINE_WIDTH_MM);
  expect(Math.max(...sewnY(running)) - Math.min(...sewnY(running))).toBe(0);
});

it('scales traced geometry before digitizing so a larger design gets additional satin rows', () => {
  const taggedSvg = svg.replace('viewBox=', 'data-source-width="500" data-source-height="500" viewBox=');
  const resizedSvg = scaleTracedSatinSvgToDesignWidth(taggedSvg, 24);
  expect(resizedSvg).toContain('width="30.0000mm" height="15.0000mm"');
  expect(parseSvgGeometry(resizedSvg).physicalWidth).toBe(30);
  const roomyHoop = { ...settings, hoopWidth: 40, hoopHeight: 20, satinLineScope: 'all' as const };
  const original = digitizeSatinTracedLines(svg, roomyHoop, null);
  const enlarged = digitizeSatinTracedLines(svg, roomyHoop, null, 24);
  expect(enlarged.stitchCount).toBeGreaterThan(original.stitchCount * 1.3);
  const xs = enlarged.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.x));
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(24, 0);
});

it('uses satin in thin-only coverage only when image analysis detects thin line art', () => {
  const running = digitizeSatinTracedLines(svg, { ...settings, satinLineScope: 'thin' }, null);
  const thinAnalysis = { classificationReason: 'thin-chromatic-line-art' } as EmbroideryAnalysis;
  const satin = digitizeSatinTracedLines(svg, { ...settings, satinLineScope: 'thin' }, thinAnalysis);

  expect(satin.stitchCount).toBeGreaterThan(running.stitchCount);
  expect(Math.max(...sewnY(satin)) - Math.min(...sewnY(satin))).toBeGreaterThan(1);
});

it('keeps measured wide lines running while satinizing measured thin lines', () => {
  const mixedSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm" viewBox="0 0 20 10">'
    + '<path d="M2 3 L18 3" fill="none" stroke="#ffdd00" data-source-outline-width="0.5"/>'
    + '<path d="M2 7 L18 7" fill="none" stroke="#0000ff" data-source-outline-width="4"/>'
    + '</svg>';
  const options = { ...settings, satinLineScope: 'thin' as const, threadColors: ['#ffdd00', '#0000ff'] };
  const thinAnalysis = { classificationReason: 'thin-chromatic-line-art' } as EmbroideryAnalysis;
  const plan = digitizeSatinTracedLines(mixedSvg, options, thinAnalysis);
  const thinY = plan.blocks.filter(block => block.color === '#ffdd00')
    .flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.y));
  const wideY = plan.blocks.filter(block => block.color === '#0000ff')
    .flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.y));

  expect(thinY.length).toBeGreaterThan(10);
  expect(Math.max(...thinY) - Math.min(...thinY)).toBeGreaterThan(1);
  expect(wideY.length).toBeGreaterThan(1);
  expect(Math.max(...wideY) - Math.min(...wideY)).toBe(0);
});

it('exports a satin traced line as a readable PES design', () => {
  const plan = digitizeSatinTracedLines(svg, { ...settings, satinLineScope: 'all' }, null);
  const exported = readPes(writePesV6(encode(plan)));

  expect(exported.stitchCount).toBeGreaterThan(20);
  expect(exported.blocks[0].color).toBe('#ffdd00');
});

it('keeps a tiny traced image segment as a zigzag in the exported PES', () => {
  const design = '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm" viewBox="0 0 20 10">'
    + '<path d="M2 5 L2.2 5" fill="none" stroke="#ff0000"/>'
    + '<path d="M5 5 L18 5" fill="none" stroke="#0000ff"/>'
    + '</svg>';
  const plan = digitizeSatinTracedLines(design, {
    ...settings, satinLineScope: 'all', threadColors: ['#ff0000', '#0000ff'],
  }, null);
  const exported = readPes(writePesV6(encode(plan)));
  const shortStitches = exported.blocks.filter(block => block.color === '#ff0000')
    .flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH));
  const shortYs = shortStitches.map(stitch => stitch.y);

  expect(shortStitches.length).toBeGreaterThan(3);
  expect(Math.max(...shortYs) - Math.min(...shortYs)).toBeGreaterThan(0.3);
});

it('sews both broad facades and narrow open contours as satin in every-line coverage', () => {
  const design = (width: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm" viewBox="0 0 20 10"><path d="M2 1 L2 9 L${2 + width} 9 L${2 + width} 1" fill="none" stroke="#ffdd00"/></svg>`;
  const xSpan = (width: number) => {
    const plan = digitizeSatinTracedLines(design(width), { ...settings, satinLineScope: 'all' }, null);
    const xs = plan.blocks.flatMap(block => block.stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.x));
    return Math.max(...xs) - Math.min(...xs);
  };

  expect(xSpan(4)).toBeGreaterThan(4.5);
  expect(xSpan(0.6)).toBeGreaterThan(0.8);
  expect(xSpan(0.6)).toBeLessThan(1.2);
});
