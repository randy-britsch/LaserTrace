/**
 * Manual verification helper for PES v6 writer.
 *
 * Reads each sample PES, re-encodes via writePesV6 with a distinctive
 * design name + per-thread brand/code strings, and writes the result
 * to test-results/pes-v6/.
 *
 * Usage:
 *   npx tsx scripts/test-pes-v6.mts
 *
 * Then open the output files in PE-Design (or load on a Brother machine)
 * and confirm the design name + thread labels appear correctly.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPes } from '../src/lib/processing/embroidery-reader.ts';
import {
  writePes,
  writePesV6,
  type PesThreadInfo,
} from '../src/lib/processing/pes-writer.ts';
import { encode } from '../src/lib/processing/stitch-encoder.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SAMPLES_DIR = path.join(ROOT, 'e2e', 'fixtures', 'embroidery-samples');
const OUT_DIR = path.join(ROOT, 'test-results', 'pes-v6');

const SAMPLES = [
  '14447.pes',
  'CD0453.pes',
  'CSL20051255.pes',
  'FKEK622.pes',
  'SodaShop.PES',
];

const BRANDS = ['Madeira', 'Isacord', 'Sulky', 'Robison-Anton', 'Mettler'];
const CHARTS = ['Polyneon', 'Polyester40', 'Rayon40', 'Super Brite', 'Silk-Finish'];

function makeThreads(count: number): PesThreadInfo[] {
  const out: PesThreadInfo[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      catalogNumber: `LT${(1000 + i).toString()}`,
      description: `LaserTrace Color ${i + 1}`,
      brand: BRANDS[i % BRANDS.length],
      chart: CHARTS[i % CHARTS.length],
    });
  }
  return out;
}

function fmt(n: number): string {
  return n.toString().padStart(8, ' ');
}

fs.mkdirSync(OUT_DIR, { recursive: true });

console.log(`PES v6 verification — writing to ${OUT_DIR}\n`);
console.log(
  ['file', 'orig bytes', 'v1 bytes', 'v6 bytes', 'colors', 'stitches']
    .map((s) => s.padStart(12, ' '))
    .join(' '),
);
console.log('-'.repeat(80));

for (const file of SAMPLES) {
  const srcBytes = new Uint8Array(fs.readFileSync(path.join(SAMPLES_DIR, file)));
  const plan = readPes(srcBytes);
  const encoded = encode(plan);

  const baseName = path.basename(file, path.extname(file));
  const designName = `LaserTrace_${baseName}`;
  const threads = makeThreads(encoded.colors.length);

  const v1Bytes = writePes(encoded);
  const v6Bytes = writePesV6(encoded, {
    designName,
    author: 'LaserTrace',
    category: 'Test',
    keywords: 'pes-v6 round-trip',
    comments: `Re-encoded from ${file} for v6 metadata validation`,
    threads,
  });

  fs.writeFileSync(path.join(OUT_DIR, `${baseName}_v1.pes`), v1Bytes);
  fs.writeFileSync(path.join(OUT_DIR, `${baseName}_v6.pes`), v6Bytes);

  let stitches = 0;
  for (const b of plan.blocks) stitches += b.stitches.length;

  console.log(
    [
      file.padStart(12, ' '),
      fmt(srcBytes.length),
      fmt(v1Bytes.length),
      fmt(v6Bytes.length),
      fmt(encoded.colors.length),
      fmt(stitches),
    ].join(' '),
  );
}

console.log('\nWrote v1 + v6 variants for each sample.');
console.log('Open the *_v6.pes files in PE-Design or your Brother software to verify');
console.log('that the design name and thread brand/code strings appear correctly.');
