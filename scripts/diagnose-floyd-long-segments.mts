import { readFileSync, writeFileSync } from 'node:fs';
import { readPes } from '../src/lib/processing/embroidery-reader';
import { JUMP, STITCH, TRIM, type Stitch } from '../src/lib/processing/stitch-pipeline/types';

const pesPath = process.argv[2] ?? 'tmp/floyd-browser-export-live.pes';
const plan = readPes(readFileSync(pesPath));

const rows: Array<{
  block: number;
  color: string;
  index: number;
  cmd: string;
  previousCmd: string | null;
  distance: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
}> = [];

for (let blockIndex = 0; blockIndex < plan.blocks.length; blockIndex++) {
  const block = plan.blocks[blockIndex];
  let previous: Stitch | null = null;
  let previousCmd: number | null = null;
  for (let index = 0; index < block.stitches.length; index++) {
    const stitch = block.stitches[index];
    if (previous && (stitch.cmd === STITCH || stitch.cmd === JUMP)) {
      const distance = Math.hypot(stitch.x - previous.x, stitch.y - previous.y);
      if (distance >= 8) {
        rows.push({
          block: blockIndex,
          color: block.color,
          index,
          cmd: cmdName(stitch.cmd),
          previousCmd: previousCmd === null ? null : cmdName(previousCmd),
          distance: round(distance),
          from: { x: round(previous.x), y: round(previous.y) },
          to: { x: round(stitch.x), y: round(stitch.y) },
        });
      }
    }
    if (stitch.cmd === STITCH || stitch.cmd === JUMP) {
      previous = stitch;
      previousCmd = stitch.cmd;
    } else if (stitch.cmd === TRIM) {
      previousCmd = stitch.cmd;
    }
  }
}

const summary = rows.reduce<Record<string, { count: number; max: number; trimmedOrAfterTrim: number }>>((acc, row) => {
  const key = `${row.color}:${row.cmd}`;
  const value = acc[key] ?? { count: 0, max: 0, trimmedOrAfterTrim: 0 };
  value.count++;
  value.max = Math.max(value.max, row.distance);
  if (row.previousCmd === 'TRIM') value.trimmedOrAfterTrim++;
  acc[key] = value;
  return acc;
}, {});

const output = {
  pesPath,
  summary,
  longest: rows.sort((a, b) => b.distance - a.distance).slice(0, 80),
};

writeFileSync('tmp/floyd-long-segments.json', `${JSON.stringify(output, null, 2)}\n`);
console.log(JSON.stringify(output, null, 2));

function cmdName(cmd: number): string {
  if (cmd === STITCH) return 'STITCH';
  if (cmd === JUMP) return 'JUMP';
  if (cmd === TRIM) return 'TRIM';
  return `CMD_${cmd}`;
}

function round(value: number) {
  return Math.round(value * 1000) / 1000;
}
