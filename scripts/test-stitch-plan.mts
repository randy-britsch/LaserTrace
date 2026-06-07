/**
 * End-to-end smoke test for runPerceptionToStitchPlan.
 *
 * Runs the full chain on a single image:
 *   image bytes → runPerception → buildLayeredSvg → digitize → StitchPlan
 *
 * Prints detector winner, LLM verdict, layered-SVG breakdown, and the
 * resulting stitch plan stats. Useful for confirming the perception →
 * stitching wiring works on real fixtures before integrating into a
 * route handler.
 *
 * Usage:
 *   $env:GOOGLE_GENERATIVE_AI_API_KEY = "<key>"
 *   npx tsx scripts/test-stitch-plan.mts public/samples/floyd.png
 *
 * Without GOOGLE_GENERATIVE_AI_API_KEY, the interpreter falls back to
 * fail-open (no phantom-detection backstop, but the full chain still runs).
 */

import fs from 'node:fs';
import path from 'node:path';
import { runPerceptionToStitchPlan } from '../src/lib/perception';
import { DEFAULT_EMBROIDERY_SETTINGS } from '../src/lib/types';

async function main(): Promise<void> {
  const imagePath = process.argv[2];
  if (!imagePath) {
    console.error('Usage: npx tsx scripts/test-stitch-plan.mts <path-to-image>');
    process.exit(2);
  }
  if (!fs.existsSync(imagePath)) {
    console.error(`File not found: ${imagePath}`);
    process.exit(2);
  }

  const imageBytes = fs.readFileSync(imagePath);
  const sizeKb = (imageBytes.length / 1024).toFixed(1);
  const hasKey = !!process.env.GOOGLE_GENERATIVE_AI_API_KEY;

  console.log('');
  console.log('━━━ Perception → StitchPlan — end-to-end ━━━');
  console.log(`  Image:      ${path.resolve(imagePath)}  (${sizeKb} KB)`);
  console.log(`  API key:    ${hasKey ? 'set (Gemini path)' : 'unset (fail-open path)'}`);
  console.log(`  Hoop:       ${DEFAULT_EMBROIDERY_SETTINGS.hoopWidth}×${DEFAULT_EMBROIDERY_SETTINGS.hoopHeight} mm`);
  console.log('');

  const start = Date.now();
  const { stitchPlan, layered, perception } = await runPerceptionToStitchPlan(
    imageBytes,
    DEFAULT_EMBROIDERY_SETTINGS,
  );
  const totalMs = Date.now() - start;

  console.log('━━━ Perception ━━━');
  console.log(`  Detector category:   ${perception.candidates[0]?.category ?? perception.featureRecord.category}`);
  console.log(`  Final category:      ${perception.featureRecord.category}`);
  console.log(`  Interpreter:         ${perception.interpretation.interpreterId}`);
  console.log(`  Accepted:            ${perception.interpretation.accepted}`);
  console.log(`  Confidence:          ${perception.interpretation.confidence.toFixed(3)}`);
  if (perception.interpretation.suggestedRedirect) {
    console.log(`  Redirected to:       ${perception.interpretation.suggestedRedirect}`);
  }
  console.log(`  Rationale:           ${perception.interpretation.rationale}`);
  console.log('');

  console.log('━━━ LayeredSVG ━━━');
  console.log(`  Category:            ${layered.category}`);
  console.log(`  Layer count:         ${Object.keys(layered.metadata).length}`);
  console.log(`  SVG byte size:       ${layered.svgXml.length}`);
  for (const [id, m] of Object.entries(layered.metadata)) {
    console.log(`    ${id.padEnd(25)} thread=${m.threadColor.padEnd(8)} order=${m.stitchOrder}  ` +
      `from ${m.sourceFeatureIds.length} feature(s)`);
  }
  console.log('');

  console.log('━━━ StitchPlan ━━━');
  console.log(`  Total stitches:      ${stitchPlan.stitchCount}`);
  console.log(`  Color changes:       ${stitchPlan.colorChanges}`);
  console.log(`  Blocks (per color):  ${stitchPlan.blocks.length}`);
  console.log(`  Output dims:         ${stitchPlan.width.toFixed(1)} × ${stitchPlan.height.toFixed(1)} mm`);
  for (const [i, block] of stitchPlan.blocks.entries()) {
    console.log(`    block[${i}]  color=${block.color.padEnd(10)} stitches=${block.stitches.length}`);
  }
  console.log('');

  console.log('━━━ Summary ━━━');
  console.log(`  Total wall time:     ${totalMs} ms`);
  console.log('');
}

main().catch((err) => {
  console.error('test-stitch-plan.mts failed:', err);
  process.exit(1);
});
