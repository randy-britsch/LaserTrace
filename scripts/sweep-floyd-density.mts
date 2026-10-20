import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DEFAULT_EMBROIDERY_SETTINGS, type EmbroiderySettings } from '../src/lib/types';
import { digitize } from '../src/lib/processing/stitch-pipeline';
import { encode } from '../src/lib/processing/stitch-encoder';
import { writePesV6 } from '../src/lib/processing/pes-writer';
import { readPes } from '../src/lib/processing/embroidery-reader';
import { JUMP, STITCH, TRIM, type Stitch } from '../src/lib/processing/stitch-pipeline/types';
import { evaluatePesImageQuality } from '../src/lib/embroidery/pes-image-quality';

const TRACE_PATH = 'tmp/floyd-final-browser-trace-response.network-response';
const SOURCE_PATH = 'tmp/floyd-simple-exact.png';
const OUT_DIR = 'tmp/floyd-density-sweep';
const PES_NATIVE_LIKE_MAX_JUMP_MM = 120;
const CARTOON_RENDER_TRIM_JUMP_DISTANCE_MM = 6;

const response = JSON.parse(readFileSync(TRACE_PATH, 'utf8')) as {
  svg: string;
  detectedColors?: string[];
};

const sourceImage = readFileSync(SOURCE_PATH);
mkdirSync(OUT_DIR, { recursive: true });

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});

async function main() {
  const rows = [0.7, 0.55, 0.45, 0.35, 0.3, 0.25];
  const results = [];

  for (const rowSpacing of rows) {
    const settings: EmbroiderySettings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      targetFormat: 'pes',
      stitchType: 'auto_fill',
      artworkStyle: 'cartoon_render',
      hoopWidth: 100,
      hoopHeight: 100,
      fillStitchLength: 4,
      rowSpacing,
      pullCompensation: 0.1,
      threadColors: response.detectedColors ?? DEFAULT_EMBROIDERY_SETTINGS.threadColors,
    };

    const plan = digitize(response.svg, settings);
    const encoded = encode(plan, {
      maxJumpLength: PES_NATIVE_LIKE_MAX_JUMP_MM,
      trimJumpDistance: CARTOON_RENDER_TRIM_JUMP_DISTANCE_MM,
    });
    const pes = writePesV6(encoded, { designName: `floyd-rs-${rowSpacing}` });
    const pesPath = `${OUT_DIR}/floyd-row-${String(rowSpacing).replace('.', 'p')}.pes`;
    writeFileSync(pesPath, pes);

    const decoded = readPes(pes);
    const quality = await evaluatePesImageQuality({
      sourceImage,
      pesFile: Buffer.from(pes),
      options: { maxDimension: 512 },
    });
    results.push({
      rowSpacing,
      pesPath,
      pesBytes: pes.length,
      sha256: createHash('sha256').update(pes).digest('hex'),
      blocks: decoded.blocks.length,
      decoded: metricsForStitches(decoded.blocks.flatMap(block => block.stitches)),
      quality: {
        status: quality.status,
        shapeIou: quality.metrics.shapeIou,
        meanColorDelta: quality.metrics.meanColorDelta,
        shadeCoverageScore: quality.metrics.shadeCoverageScore,
        missingForegroundRatio: quality.metrics.missingForegroundRatio,
        extraForegroundRatio: quality.metrics.extraForegroundRatio,
      },
    });
  }

  writeFileSync(`${OUT_DIR}/summary.json`, `${JSON.stringify(results, null, 2)}\n`);
  console.log(JSON.stringify(results, null, 2));
}

function metricsForStitches(stitches: readonly Stitch[]) {
  let stitch = 0;
  let jump = 0;
  let trim = 0;
  let previous: Stitch | null = null;
  let maxJump = 0;
  for (const entry of stitches) {
    if (entry.cmd === STITCH) stitch++;
    if (entry.cmd === JUMP) {
      jump++;
      if (previous) maxJump = Math.max(maxJump, Math.hypot(entry.x - previous.x, entry.y - previous.y));
    }
    if (entry.cmd === TRIM) trim++;
    if (entry.cmd === STITCH || entry.cmd === JUMP) previous = entry;
  }
  return { stitch, jump, trim, maxJump: Math.round(maxJump * 1000) / 1000 };
}
