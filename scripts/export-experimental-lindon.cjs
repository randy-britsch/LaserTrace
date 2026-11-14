const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

require('ts-node').register({
  transpileOnly: true,
  compilerOptions: { module: 'CommonJS', moduleResolution: 'node' },
});
const { digitizeWithEngine } = require('../src/lib/embroidery-engine');
const { DEFAULT_EMBROIDERY_SETTINGS } = require('../src/lib/types');
const { encode } = require('../src/lib/processing/stitch-encoder');
const { writePesV6 } = require('../src/lib/processing/pes-writer');
const { readPes } = require('../src/lib/processing/embroidery-reader');
const { analyzePesStitches } = require('../src/lib/embroidery/pes-stitch-diagnostics');

if (process.argv.length !== 3) {
  throw new Error('Usage: node scripts/export-experimental-lindon.cjs <new-output-file.pes>');
}
const trace = readFileSync(path.join(__dirname, '../test-fixtures/embroidery/lindon-lasertrace-trace.svg'));
const traceHash = createHash('sha256').update(trace).digest('hex');
if (traceHash !== '80f0b054bac8f0c2299f275fa725c017137ae159a53fae8b743dbebbb0dbf66c') {
  throw new Error('The Lindon trace does not match the reviewed fixture.');
}
const plan = digitizeWithEngine(trace.toString('utf8'), {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  engine: 'v1',
  artworkStyle: 'line_art',
  stitchType: 'running_stitch',
  hoopWidth: 130,
  hoopHeight: 180,
  trimJumpDistanceMm: 0.6,
  threadColors: ['#b00020'],
}, { experimentalRunningStitch: {
  experimentalCycleAware: true,
  experimentalPreferCorners: true,
  minimumCornerAngleDegrees: 25,
} });
if (plan.blocks.length !== 1) throw new Error('Expected one Lindon thread color; no file was written.');
const coloredPlan = { ...plan, blocks: [{ ...plan.blocks[0], color: '#b00020' }] };
const bytes = writePesV6(encode(coloredPlan, { maxJumpLength: 120, lockTrimmedRuns: true }), {
  hoopWidthMm: 130, hoopHeightMm: 180,
});
const decoded = readPes(bytes);
const report = analyzePesStitches(decoded);
const failures = [];
if (decoded.blocks.length !== 1) failures.push(`expected one color block, received ${decoded.blocks.length}`);
if (decoded.blocks[0]?.color.toLowerCase() !== '#b00020') failures.push(`unexpected thread color: ${decoded.blocks[0]?.color}`);
if (report.commandCounts.trims !== 2) failures.push(`expected two trims, received ${report.commandCounts.trims}`);
if (report.sewingRuns.noDistinctSegment !== 0) failures.push('a sewing run has no distinct segment');
if (report.exactSegments.traversalsOfRepeatedSegments > Math.floor(1711 * 0.7)) failures.push('repeated-traversal target missed');
if (report.needlePenetrationsPerSquareMm.max > 22) failures.push('maximum 1 mm cell concentration exceeded baseline');
if (report.stitchLengths.underHalfMm > 729) failures.push('short-stitch count exceeded baseline');
if (failures.length) throw new Error(`Experimental Lindon export rejected: ${failures.join('; ')}. No file was written.`);
writeFileSync(process.argv[2], bytes, { flag: 'wx' });
console.log(JSON.stringify({
  warning: 'EXPERIMENTAL: not machine-validated; professional review and supervised test sew-out required.',
  output: path.resolve(process.argv[2]),
  sha256: createHash('sha256').update(bytes).digest('hex'),
  threadColor: decoded.blocks[0].color,
  ...report,
}, null, 2));
