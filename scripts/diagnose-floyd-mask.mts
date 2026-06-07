/**
 * Inspect the binary mask produced for Floyd. Dumps it to PNG so we
 * can see what the cartoon detector's CC pass actually sees.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ingestImage } from '../src/lib/perception/ingestion';
import { rgbaToGray } from '../src/lib/perception/cv/grayscale';
import { otsuThreshold, thresholdBinary } from '../src/lib/perception/cv/threshold';
import { connectedComponents } from '../src/lib/perception/cv/connected-components';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const imagePath = path.resolve(__dirname, '..', 'public', 'samples', 'floyd.png');
  const bytes = fs.readFileSync(imagePath);
  const img = await ingestImage(bytes);

  console.log(`Image: ${img.widthPx} x ${img.heightPx}`);
  // Sample some pixels: 4 corners + center
  const corners = [
    [0, 0], [img.widthPx - 1, 0], [0, img.heightPx - 1],
    [img.widthPx - 1, img.heightPx - 1], [img.widthPx >> 1, img.heightPx >> 1],
  ];
  console.log('--- corner RGBA samples ---');
  for (const [x, y] of corners) {
    const i = (y * img.widthPx + x) * 4;
    console.log(`  (${x},${y}): R=${img.rgba[i]} G=${img.rgba[i + 1]} B=${img.rgba[i + 2]} A=${img.rgba[i + 3]}`);
  }

  const gray = rgbaToGray(img.rgba, img.widthPx, img.heightPx);
  console.log('--- corner gray values (after alpha fix) ---');
  for (const [x, y] of corners) {
    console.log(`  (${x},${y}): gray=${gray.data[y * img.widthPx + x]}`);
  }

  // Histogram bands
  const bands = new Array(8).fill(0);
  for (const v of gray.data) bands[Math.min(7, v >> 5)]++;
  console.log('--- gray histogram (8 bands of 32) ---');
  for (let b = 0; b < 8; b++) {
    const pct = ((bands[b] / gray.data.length) * 100).toFixed(1);
    console.log(`  [${b * 32}..${b * 32 + 31}]: ${bands[b]} px  (${pct}%)`);
  }

  const t = otsuThreshold(gray);
  console.log(`--- Otsu threshold: ${t} ---`);

  const mask = thresholdBinary(gray, t);
  let fgCount = 0;
  for (const v of mask.data) if (v === 1) fgCount++;
  console.log(`Foreground pixels: ${fgCount} / ${mask.data.length} (${((fgCount / mask.data.length) * 100).toFixed(1)}%)`);

  // Dump mask as PNG (255=foreground, 0=background)
  const maskBytes = new Uint8Array(mask.data.length);
  for (let i = 0; i < mask.data.length; i++) maskBytes[i] = mask.data[i] === 1 ? 255 : 0;
  const outPath = path.resolve(process.cwd(), 'floyd-mask.png');
  await sharp(Buffer.from(maskBytes), { raw: { width: img.widthPx, height: img.heightPx, channels: 1 } })
    .png()
    .toFile(outPath);
  console.log(`Mask written → ${outPath}`);

  const cc = connectedComponents(mask);
  console.log(`CC count: ${cc.components.length}`);
  const sorted = [...cc.components].sort((a, b) => b.area - a.area).slice(0, 5);
  for (const c of sorted) {
    console.log(
      `  label=${c.label} area=${c.area} bbox=(${c.bbox.x},${c.bbox.y}) ${c.bbox.width}x${c.bbox.height}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
