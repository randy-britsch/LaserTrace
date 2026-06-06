/**
 * Manual verification helper for the M-perc-8 Interpreter.
 *
 * Runs the full perception pipeline on a single image and prints
 * the detector verdict + LLM interpretation.
 *
 * Usage:
 *   $env:GOOGLE_GENERATIVE_AI_API_KEY = "<your-key>"
 *   npx tsx scripts/test-interpreter.mts public/samples/floyd.png
 *
 * Without GOOGLE_GENERATIVE_AI_API_KEY set, the interpreter falls back
 * to fail-open and the script reports that explicitly. Useful as a
 * smoke check even without a key.
 */

import fs from 'node:fs';
import path from 'node:path';
import { runPerception } from '../src/lib/perception';

async function main(): Promise<void> {
  const imagePath = process.argv[2];
  if (!imagePath) {
    console.error('Usage: npx tsx scripts/test-interpreter.mts <path-to-image>');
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
  console.log('━━━ Perception Interpreter — manual test ━━━');
  console.log(`  Image:      ${path.resolve(imagePath)}  (${sizeKb} KB)`);
  console.log(`  API key:    ${hasKey ? 'set (Gemini path)' : 'unset (fail-open path)'}`);
  console.log('');

  const start = Date.now();
  const result = await runPerception({ imageBytes });
  const totalMs = Date.now() - start;

  console.log('━━━ Detector winner (deterministic CV) ━━━');
  console.log(`  Category:        ${result.featureRecord.category}`);
  console.log(`  Detector id:     ${result.featureRecord.provenance.detectorId}`);
  console.log(`  Feature count:   ${result.featureRecord.features.length}`);
  console.log(`  Det. confidence: ${result.featureRecord.diagnostics.confidence.toFixed(3)}`);
  console.log('');

  console.log('━━━ Candidates (all detectors ranked) ━━━');
  for (const c of result.candidates) {
    console.log(
      `  ${c.category.padEnd(13)} score=${c.score.toFixed(3)}  ` +
        `conf=${c.confidence.toFixed(3)}  features=${c.featureCount}  ` +
        `validation=${c.validation.ok ? 'ok' : 'FAIL'}`,
    );
  }
  console.log('');

  console.log('━━━ Validation gate (deterministic rules) ━━━');
  console.log(`  ok:       ${result.validation.ok}`);
  console.log(`  rule:     ${result.validation.ruleId}`);
  if (result.validation.issues.length > 0) {
    console.log('  issues:');
    for (const issue of result.validation.issues) {
      console.log(`    [${issue.severity}] ${issue.code}: ${issue.message}`);
    }
  }
  console.log('');

  console.log('━━━ Interpreter verdict (LLM or fail-open) ━━━');
  console.log(`  interpreterId:    ${result.interpretation.interpreterId}`);
  console.log(`  accepted:         ${result.interpretation.accepted}`);
  console.log(`  semanticCategory: ${result.interpretation.semanticCategory}`);
  console.log(`  confidence:       ${result.interpretation.confidence.toFixed(3)}`);
  console.log(`  rationale:        ${result.interpretation.rationale}`);
  if (result.interpretation.suggestedRedirect) {
    console.log(`  suggestedRedirect: ${result.interpretation.suggestedRedirect}`);
  }
  if (result.interpretation.featureLabels.length > 0) {
    console.log('  featureLabels:');
    for (const lbl of result.interpretation.featureLabels) {
      console.log(`    ${lbl.featureId}: "${lbl.label}" (${lbl.confidence.toFixed(2)})`);
    }
  }
  console.log('');

  const phantomFlag =
    hasKey &&
    !result.interpretation.accepted &&
    result.interpretation.interpreterId === 'gemini-flash@v1';
  console.log('━━━ Summary ━━━');
  console.log(`  Total wall time: ${totalMs} ms`);
  console.log(
    `  Result:          ${
      phantomFlag
        ? 'LLM REJECTED detector — phantom-detection caught!'
        : result.interpretation.accepted
          ? 'accepted'
          : 'rejected'
    }`,
  );
  console.log('');
}

main().catch((err) => {
  console.error('test-interpreter.mts failed:', err);
  process.exit(1);
});
