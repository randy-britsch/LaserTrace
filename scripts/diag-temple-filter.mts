/* Diagnostic: which extract-color-regions filter rejects each CC for
 * temple.png and sstemple.png — caption-gap, minArea, fillRatio,
 * outline-mesh-as-stroke, or background-cluster?
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { rgbaToGray, otsuThreshold, thresholdBinary, connectedComponents } from '../src/lib/perception';
import { quantizePalette } from '../src/lib/perception';

async function diag(file: string): Promise<void> {
  console.log(`\n━━━ ${file} ━━━`);
  const bytes = fs.readFileSync(`c:/tmp/${file}`);
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const totalPixels = W * H;
  const rgba = Buffer.from(data);

  // The architecture detector's call to extractColorRegions uses these:
  const k = 8;
  const minAreaFraction = 0.01;
  const minArea = Math.max(50, Math.round(totalPixels * minAreaFraction));

  const palette = quantizePalette(rgba, W, H, { k, sampleStride: 4, alphaThreshold: 16 });
  console.log(`image ${W}x${H}, totalPixels=${totalPixels}, minArea=${minArea}`);
  console.log(`palette: ${palette.centroids.length} centroids`);
  for (let i = 0; i < palette.centroids.length; i++) {
    const c = palette.centroids[i];
    const sat = Math.max(...c) - Math.min(...c);
    console.log(`  centroid ${i}: rgb=(${c.join(',')}) frac=${(palette.fractions[i] * 100).toFixed(1)}% sat=${sat}`);
  }

  // Per-cluster CC stats
  for (let c = 0; c < palette.centroids.length; c++) {
    const mask = new Uint8Array(totalPixels);
    let assigned = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        const i = p * 4;
        if (rgba[i + 3] < 16) continue;
        let bestK = 0, bestD = Infinity;
        for (let cc = 0; cc < palette.centroids.length; cc++) {
          const dr = rgba[i] - palette.centroids[cc][0];
          const dg = rgba[i + 1] - palette.centroids[cc][1];
          const db = rgba[i + 2] - palette.centroids[cc][2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestD) { bestD = d; bestK = cc; }
        }
        if (bestK === c) { mask[p] = 1; assigned++; }
      }
    }
    if (assigned === 0) continue;
    const ccRes = connectedComponents({ data: mask, width: W, height: H });
    const sorted = [...ccRes.components].sort((a, b) => b.area - a.area).slice(0, 3);
    if (sorted.length === 0 || sorted[0].area < minArea) {
      console.log(`  cluster ${c}: assigned=${assigned}, top CC area=${sorted[0]?.area ?? 0} < minArea=${minArea} → ALL REJECTED`);
      continue;
    }
    const cen = palette.centroids[c];
    const sat = Math.max(...cen) - Math.min(...cen);
    for (const comp of sorted) {
      const bboxArea = comp.bbox.width * comp.bbox.height;
      const fillRatio = comp.area / bboxArea;
      const bboxCov = bboxArea / totalPixels;
      const outlineMesh = fillRatio < 0.2 && bboxCov > 0.2 && sat < 30;
      const tooSmall = comp.area < minArea;
      console.log(
        `  cluster ${c} CC area=${comp.area} bbox=${comp.bbox.width}x${comp.bbox.height} ` +
        `bboxCov=${(bboxCov * 100).toFixed(1)}% fill=${(fillRatio * 100).toFixed(1)}% ` +
        `→ ${tooSmall ? 'REJECT(minArea)' : outlineMesh ? 'EMIT-as-STROKE' : 'EMIT-as-FILL'}`,
      );
    }
  }
}

await diag('slc-temple.png');
await diag('temple.png');
await diag('sstemple.png');
