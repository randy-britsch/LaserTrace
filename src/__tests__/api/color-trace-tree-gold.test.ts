import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { POST as traceColor } from '@/app/api/color-trace/route';
import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';
import { readPes } from '@/lib/processing/embroidery-reader';
import { STITCH, TRIM } from '@/lib/processing/stitch';

jest.setTimeout(90000);

it('keeps a selected gold thread in the tree star only', async () => {
  const image = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'tree-gold-isolation.png'));
  const traceResponse = await traceColor(new NextRequest('http://localhost/api/color-trace', {
    method: 'POST',
    body: JSON.stringify({
      imageData: `data:image/png;base64,${image.toString('base64')}`,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
      threadColors: ['#465e0e', '#794b18', '#f9b315'],
    }),
    headers: { 'content-type': 'application/json' },
  }));
  const trace = await traceResponse.json();
  expect(trace.success).toBe(true);

  const modern = await runModernPipelineSafely({
    svg: trace.svg,
    format: 'pes',
    options: {
      widthMm: 100,
      heightMm: 100,
      fitArtworkToHoop: true,
      designWidthMm: 30,
      classificationMode: 'logo-fill',
    },
  });
  expect(modern.success).toBe(true);
  const blocks = readPes(Buffer.from(modern.fileBase64!, 'base64')).blocks;
  const sewn = (color: string) => blocks
    .filter(block => block.color === color)
    .flatMap(block => block.stitches)
    .filter(stitch => stitch.cmd === STITCH);
  const gold = sewn('#f9b315');
  expect(gold.length).toBeGreaterThan(50);
  expect(sewn('#465e0e').length).toBeGreaterThan(100);
  expect(sewn('#794b18').length).toBeGreaterThan(20);
  expect(gold.every(stitch => stitch.x >= 45 && stitch.x <= 55 && stitch.y >= 28 && stitch.y <= 38)).toBe(true);
  expect(blocks.every(block => block.stitches.some(stitch => stitch.cmd === TRIM))).toBe(true);
});
