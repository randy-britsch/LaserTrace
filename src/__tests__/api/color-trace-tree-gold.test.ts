import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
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

it('uses one green thread for a tree with a subtle green gradient', async () => {
  const image = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="680">
    <rect width="600" height="680" fill="white"/>
    <defs><linearGradient id="green" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#405713"/>
      <stop offset="0.35" stop-color="#576f22"/>
      <stop offset="0.36" stop-color="#576f22"/>
      <stop offset="1" stop-color="#576f22"/>
    </linearGradient></defs>
    <path d="M300 95 L315 129 L352 135 L325 158 L335 195 L300 178 L265 195 L275 158 L248 135 L285 129 Z" fill="#f9b315"/>
    <path d="M300 175 L210 325 L245 315 L160 450 L190 437 L125 535 L475 535 L410 437 L440 450 L355 315 L390 325 Z" fill="url(#green)"/>
    <path d="M278 530 L322 530 L322 590 L278 590 Z" fill="#794b18"/>
  </svg>`)).png().toBuffer();
  const response = await traceColor(new NextRequest('http://localhost/api/color-trace', {
    method: 'POST',
    body: JSON.stringify({
      imageData: `data:image/png;base64,${image.toString('base64')}`,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'logo',
    }),
    headers: { 'content-type': 'application/json' },
  }));
  const trace = await response.json();
  expect(trace.success).toBe(true);
  expect(trace.detectedColors).toHaveLength(3);
  const rgb = (trace.detectedColors as string[]).map(hex => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16)));
  expect(rgb.filter(([red, green, blue]) => green > red * 1.1 && green > blue * 1.3)).toHaveLength(1);
  expect(rgb.filter(([red, green, blue]) => red > green && green > blue)).toHaveLength(2);
});
