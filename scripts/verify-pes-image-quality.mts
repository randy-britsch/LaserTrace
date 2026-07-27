#!/usr/bin/env tsx

import fs from 'node:fs/promises';
import path from 'node:path';
import { evaluatePesImageQuality } from '../src/lib/embroidery/pes-image-quality';

interface Args {
  source?: string;
  pes?: string;
  ezstitchRender?: string;
  out?: string;
  maxDimension?: number;
  failOnWatch?: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === '--source') {
      args.source = next;
      index++;
    } else if (arg === '--pes') {
      args.pes = next;
      index++;
    } else if (arg === '--ezstitch-render') {
      args.ezstitchRender = next;
      index++;
    } else if (arg === '--out') {
      args.out = next;
      index++;
    } else if (arg === '--max-dimension') {
      args.maxDimension = Number(next);
      index++;
    } else if (arg === '--fail-on-watch') {
      args.failOnWatch = true;
    } else if (arg === '--help' || arg === '-h') {
      printHelpAndExit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function printHelpAndExit(code: number): never {
  console.log(`Usage:
  npx tsx scripts/verify-pes-image-quality.mts --source <image> --pes <file.pes> [--ezstitch-render <png>] [--out report.json]

Best mode:
  Export or screenshot the PES from EZStitch as a PNG and pass --ezstitch-render.

Fallback mode:
  Pass only --pes and the tool renders an internal stitch approximation for CI-style triage.

Options:
  --max-dimension <px>  Normalize comparison size (default 512)
  --fail-on-watch       Exit non-zero for watch as well as fail
`);
  process.exit(code);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.source) printHelpAndExit(1);
  if (!args.pes && !args.ezstitchRender) printHelpAndExit(1);

  const sourceImage = await fs.readFile(args.source);
  const pesFile = args.pes ? await fs.readFile(args.pes) : undefined;
  const ezstitchRender = args.ezstitchRender ? await fs.readFile(args.ezstitchRender) : undefined;
  const report = await evaluatePesImageQuality({
    sourceImage,
    pesFile,
    ezstitchRender,
    options: {
      maxDimension: args.maxDimension,
    },
  });

  const json = JSON.stringify(report, null, 2);
  if (args.out) {
    await fs.mkdir(path.dirname(path.resolve(args.out)), { recursive: true });
    await fs.writeFile(args.out, `${json}\n`);
  }

  console.log(`PES image quality: ${report.status}`);
  console.log(`Shape IoU: ${report.metrics.shapeIou}`);
  console.log(`Mean color delta: ${report.metrics.meanColorDelta}`);
  console.log(`Shade coverage: ${report.metrics.shadeCoverageScore}`);
  console.log(`Source shades: ${report.source.shadeCount}; converted shades: ${report.converted.shadeCount}; render source: ${report.converted.source}`);
  console.log('Recommendations:');
  for (const recommendation of report.recommendations) {
    console.log(`- ${recommendation}`);
  }
  if (args.out) console.log(`Wrote ${args.out}`);

  if (report.status === 'fail' || (args.failOnWatch && report.status === 'watch')) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});