const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

require('ts-node').register({
  transpileOnly: true,
  compilerOptions: { module: 'CommonJS', moduleResolution: 'node' },
});
const { digitizeWithEngine } = require('../src/lib/embroidery-engine');
const { DEFAULT_EMBROIDERY_SETTINGS } = require('../src/lib/types');
const { encode } = require('../src/lib/processing/stitch-encoder');
const { writePesV6 } = require('../src/lib/processing/pes-writer');
const { readPes } = require('../src/lib/processing/embroidery-reader');
const { STITCH } = require('../src/lib/processing/stitch');
const { extractPathsWithColors, parseSvgGeometry } = require('../src/lib/processing/stitch-pipeline/svg-parser');
const { flattenPath } = require('../src/lib/processing/svg-path');
const { analyzePesStitches } = require('../src/lib/embroidery/pes-stitch-diagnostics');

const fixtures = [
  ['outline', ['outline']],
  ['intersections', ['lines']],
  ['curves', ['curves']],
  ['gaps-and-tiny', ['details']],
  ['letterforms', ['letters']],
  ['multicolor', ['red', 'blue']],
];
const inkstitch = process.env.INKSTITCH_BIN || '/opt/inkstitch/bin/inkstitch';
const fixtureDir = path.resolve(__dirname, '../test-fixtures/embroidery/autoroute-comparison');
const pixelsPerMm = 10;
const size = 1200;

function runInkStitch(args) {
  const result = spawnSync('xvfb-run', ['-a', inkstitch, ...args], {
    timeout: 60000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Ink/Stitch ${args[0]} failed: ${result.error?.message || result.stderr.toString() || `exit ${result.status}`}`);
  }
  if (!result.stdout.length) throw new Error(`Ink/Stitch ${args[0]} returned no output.`);
  return result.stdout;
}

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function stitchPaths(plan) {
  const paths = [];
  for (const block of plan.blocks) {
    let points = [];
    for (const stitch of block.stitches) {
      if (stitch.cmd === STITCH) points.push(stitch);
      else {
        if (points.length > 1) paths.push(points);
        points = [];
      }
    }
    if (points.length > 1) paths.push(points);
  }
  return paths;
}

async function raster(paths) {
  const points = paths.flat();
  if (points.length === 0) throw new Error('Cannot rasterize an empty path.');
  const minX = Math.min(...points.map(point => point.x));
  const minY = Math.min(...points.map(point => point.y));
  const commands = paths.filter(line => line.length > 1).map(line => line.map((point, index) =>
    `${index ? 'L' : 'M'}${(point.x - minX) * pixelsPerMm + 50} ${(point.y - minY) * pixelsPerMm + 50}`,
  ).join(' ')).join(' ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><path d="${commands}" fill="none" stroke="white" stroke-width="2"/></svg>`;
  return sharp(Buffer.from(svg)).flatten({ background: '#000' }).greyscale().raw().toBuffer();
}

function coverage(reference, candidate) {
  let total = 0;
  let matched = 0;
  for (let i = 0; i < reference.length; i++) {
    if (reference[i] < 128) continue;
    total++;
    const x = i % size;
    const y = Math.floor(i / size);
    let found = false;
    for (let dy = -3; dy <= 3 && !found; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const px = x + dx, py = y + dy;
        if (dx * dx + dy * dy <= 9 && px >= 0 && py >= 0 && px < size && py < size
          && candidate[py * size + px] >= 128) {
          found = true;
          break;
        }
      }
    }
    if (found) matched++;
  }
  if (total === 0) throw new Error('Cannot compare an empty raster.');
  return matched / total;
}

async function summarize(bytes, sourceMask) {
  const plan = readPes(bytes);
  const report = analyzePesStitches(plan);
  const candidateMask = await raster(stitchPaths(plan));
  return {
    sha256: hash(bytes),
    colors: plan.blocks.map(block => block.color),
    commands: report.commandCounts,
    boundsMm: report.sewnBounds,
    sewingRuns: report.sewingRuns,
    shortStitches: report.stitchLengths.underHalfMm,
    maximumStitchMm: report.stitchLengths.maxMm,
    repeatedSegmentTraversals: report.exactSegments.traversalsOfRepeatedSegments,
    sourceToStitch: coverage(sourceMask, candidateMask),
    stitchToSource: coverage(candidateMask, sourceMask),
  };
}

async function main() {
  if (process.argv.length !== 3 && process.argv.length !== 5) {
    throw new Error('Usage: node scripts/compare-autorouting.cjs <new-output-directory> [lindon.svg lindon-autoroute.pes]');
  }
  const output = path.resolve(process.argv[2]);
  mkdirSync(output);
  console.log('Analysis only: LaserTrace comparison files have tie-on, tie-off, and trim-run locking disabled; do not sew them.');
  const settings = {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    engine: 'v1', artworkStyle: 'line_art', stitchType: 'running_stitch',
    runningStitchLength: 2.5, hoopWidth: 100, hoopHeight: 100, trimJumpDistanceMm: 0.6,
    threadColors: ['#111111', '#cc0000', '#0055cc'],
  };
  const experimental = {
    experimentalCycleAware: true, experimentalPreferCorners: true, minimumCornerAngleDegrees: 25,
    experimentalComponentRouting: true, experimentalMaxSewnGapMm: 3,
  };
  const jobs = fixtures.map(([name, ids]) => ({ name, ids, sourcePath: path.join(fixtureDir, `${name}.svg`), hoop: [100, 100] }));
  if (process.argv.length === 5) jobs.push({
    name: 'lindon-user', ids: [], sourcePath: path.resolve(process.argv[3]),
    inkPesPath: path.resolve(process.argv[4]), hoop: [130, 180],
  });
  const results = [];
  for (const { name, ids, sourcePath, inkPesPath, hoop } of jobs) {
    const source = readFileSync(sourcePath);
    const geometry = parseSvgGeometry(source.toString('utf8'));
    if (geometry.physicalWidth !== geometry.viewBoxWidth || geometry.physicalHeight !== geometry.viewBoxHeight
      || geometry.offsetX !== 0 || geometry.offsetY !== 0) {
      throw new Error(`${name}: coverage comparison requires an unscaled, zero-origin millimeter viewBox.`);
    }
    const sourcePaths = extractPathsWithColors(source.toString('utf8'));
    if (sourcePaths.some(({ transform }) => transform && (
      transform.a !== 1 || transform.b !== 0 || transform.c !== 0
      || transform.d !== 1 || transform.e !== 0 || transform.f !== 0
    ))) throw new Error(`${name}: unexpected SVG transform.`);
    const sourceMask = await raster(sourcePaths.flatMap(item => flattenPath(item.d, 0.02)));
    let inkPes;
    if (inkPesPath) {
      inkPes = readFileSync(inkPesPath);
    } else {
      const routed = runInkStitch([
        '--extension=auto_run', '--break_up=true', '--preserve_order=false', '--trim=false',
        ...ids.map(id => `--id=${id}`), sourcePath,
      ]);
      const routedPath = path.join(output, `${name}-inkstitch-routed.svg`);
      writeFileSync(routedPath, routed, { flag: 'wx' });
      inkPes = runInkStitch(['--extension=output', '--format=pes', routedPath]);
    }
    writeFileSync(path.join(output, `${name}-inkstitch-ANALYSIS.pes`), inkPes, { flag: 'wx' });

    const variants = {};
    for (const [label, options] of [['baseline', undefined], ['experimental', experimental]]) {
      const plan = digitizeWithEngine(source.toString('utf8'), {
        ...settings, hoopWidth: hoop[0], hoopHeight: hoop[1],
      }, options ? { experimentalRunningStitch: options } : {});
      const bytes = writePesV6(encode(plan, {
        maxJumpLength: 120, tieOn: false, tieOff: false, lockTrimmedRuns: false,
      }), {
        hoopWidthMm: hoop[0], hoopHeightMm: hoop[1],
      });
      writeFileSync(path.join(output, `${name}-${label}-ANALYSIS.pes`), bytes, { flag: 'wx' });
      let trimLocks;
      try {
        encode(plan, { maxJumpLength: 120, lockTrimmedRuns: true });
        trimLocks = { status: 'accepted' };
      } catch (error) {
        trimLocks = { status: 'rejected', error: error instanceof Error ? error.message : String(error) };
      }
      variants[label] = { ...await summarize(bytes, sourceMask), trimLocks };
    }
    results.push({
      fixture: name, sourceSha256: hash(source), hoopMm: hoop,
      inkstitchSource: inkPesPath ? 'user-provided PES; routed SVG and settings not verified' : 'local Ink/Stitch autoroute',
      ...variants, inkstitch: await summarize(inkPes, sourceMask),
    });
    console.log(`Compared ${name}`);
  }
  const report = {
    warning: 'Research only. No output is recommended for sewing or physically validated.',
    settings: {
      laserTrace: settings,
      experimental,
      encoder: { maxJumpLength: 120, tieOn: false, tieOff: false, lockTrimmedRuns: false },
      inkstitch: { version: readFileSync(path.join(path.dirname(path.dirname(inkstitch)), 'VERSION'), 'utf8').trim(), break_up: true, preserve_order: false, trim: false },
      coverage: '10 pixels/mm, bounds-min aligned, 0.3 mm radius; color ignored',
    },
    results,
  };
  writeFileSync(path.join(output, 'comparison.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
