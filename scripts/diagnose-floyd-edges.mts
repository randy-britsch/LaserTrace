/**
 * One-shot diagnostic: run Floyd through the perception pipeline and
 * dump what each stage produces, plus write the final LayeredSVG to disk.
 *
 * Goal: understand exactly what "edge detection on Floyd" looks like
 * today, so the fix can be targeted.
 *
 * Usage:
 *   $env:GOOGLE_GENERATIVE_AI_API_KEY = "<key>"
 *   npx tsx scripts/diagnose-floyd-edges.mts [path-to-image]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  runPerception,
  buildLayeredSvg,
  installBuiltInBuilders,
} from '../src/lib/perception';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const imagePath = process.argv[2] ?? path.resolve(__dirname, '..', 'public', 'samples', 'floyd.png');
  if (!fs.existsSync(imagePath)) {
    console.error(`File not found: ${imagePath}`);
    process.exit(2);
  }
  const bytes = fs.readFileSync(imagePath);
  installBuiltInBuilders();
  const result = await runPerception({ imageBytes: bytes });
  const layered = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, bytes);

  console.log('━━━ Detector ranking ━━━');
  for (const c of result.candidates) {
    console.log(
      `  ${c.category.padEnd(13)} score=${c.score.toFixed(3)} conf=${c.confidence.toFixed(3)} ` +
        `features=${c.featureCount} record-features=${c.record.features.length}`,
    );
  }
  console.log('');

  console.log('━━━ Final FeatureRecord ━━━');
  console.log(`  Category:   ${result.featureRecord.category}`);
  console.log(`  Features:   ${result.featureRecord.features.length}`);
  for (let i = 0; i < result.featureRecord.features.length; i++) {
    const f = result.featureRecord.features[i];
    const summary = describeFeature(f);
    console.log(`    [${i}] kind=${f.kind}  ${summary}`);
  }
  console.log('');

  console.log('━━━ Interpreter verdict ━━━');
  console.log(`  ${result.interpretation.interpreterId}: ${result.interpretation.accepted ? 'ACCEPTED' : 'REJECTED'}`);
  console.log(`  semanticCategory: ${result.interpretation.semanticCategory}`);
  console.log(`  rationale: ${result.interpretation.rationale}`);
  console.log(`  detectedFeatures (raw from LLM): ${(result.interpretation.detectedFeatures ?? []).length}`);
  for (const f of result.interpretation.detectedFeatures ?? []) {
    const parts: string[] = [`kind=${f.kind}`];
    if (f.side) parts.push(`side=${f.side}`);
    if (f.name) parts.push(`name=${f.name}`);
    parts.push(`bbox=[${f.bbox.x.toFixed(2)},${f.bbox.y.toFixed(2)},${f.bbox.width.toFixed(2)}x${f.bbox.height.toFixed(2)}]`);
    if (f.polyline) parts.push(`polyline=${f.polyline.length}pts`);
    if (f.polygon) parts.push(`polygon=${f.polygon.length}pts`);
    parts.push(`conf=${f.confidence.toFixed(2)}`);
    console.log(`    ${parts.join(' ')}`);
  }
  console.log('');

  console.log('━━━ Color regions on record ━━━');
  const regions = result.featureRecord.colorRegions ?? [];
  console.log(`  Count: ${regions.length}`);
  for (const r of regions) {
    console.log(`    ${r.id.padEnd(18)} rgb=(${r.rgb[0]},${r.rgb[1]},${r.rgb[2]})  ${r.polygon.outer.length}pts`);
  }
  console.log('');

  console.log('━━━ LayeredSVG output ━━━');
  console.log(`  Category:  ${layered.category}`);
  console.log(`  Layers:    ${Object.keys(layered.metadata).length}`);
  for (const [id, m] of Object.entries(layered.metadata)) {
    console.log(`    ${id.padEnd(20)} color=${m.threadColor} order=${m.stitchOrder}  paths=${(layered.svgXml.match(new RegExp(`<g id="${id}"[\\s\\S]*?</g>`))?.[0].match(/<path/g) ?? []).length}`);
  }
  console.log(`  SVG bytes: ${layered.svgXml.length}`);
  console.log('');

  const outPath = path.resolve(process.cwd(), 'floyd-diagnostic.svg');
  fs.writeFileSync(outPath, layered.svgXml);
  console.log(`SVG written → ${outPath}`);
}

function describeFeature(f: { kind: string } & Record<string, unknown>): string {
  const bbox = (f as { bbox?: { x: number; y: number; width: number; height: number } }).bbox;
  const polygon = (f as { polygon?: { outer: unknown[]; holes: unknown[] } }).polygon;
  const polyline = (f as { polyline?: unknown[] }).polyline;
  const parts: string[] = [];
  if (bbox) parts.push(`bbox=[${bbox.x},${bbox.y},${bbox.width}x${bbox.height}]`);
  if (polygon) parts.push(`outer=${polygon.outer.length}pts holes=${polygon.holes.length}`);
  if (polyline) parts.push(`polyline=${polyline.length}pts`);
  return parts.join(' ');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
