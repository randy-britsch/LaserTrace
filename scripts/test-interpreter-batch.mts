/**
 * Batch verification helper for the M-perc-8 Interpreter.
 *
 * Runs the full perception pipeline on every image in a directory
 * and prints a compact summary table + aggregate stats.
 *
 * Usage:
 *   $env:GOOGLE_GENERATIVE_AI_API_KEY = "<key>"
 *   npx tsx scripts/test-interpreter-batch.mts c:/tmp
 *
 * Without the API key set, all rows route through fail-open.
 */

import fs from 'node:fs';
import path from 'node:path';
import { runPerception } from '../src/lib/perception';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);

interface Row {
  file: string;
  detectorCategory: string;
  detectorConf: number;
  finalCategory: string;
  interpreterId: string;
  interpAccepted: boolean;
  interpConf: number;
  rationale: string;
  redirect: string | null;
  durationMs: number;
  phantomCaught: boolean;
  error?: string;
}

function pad(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length);
}

async function processOne(filePath: string): Promise<Row> {
  const start = Date.now();
  const base: Row = {
    file: path.basename(filePath),
    detectorCategory: '-',
    detectorConf: 0,
    finalCategory: '-',
    interpreterId: '-',
    interpAccepted: false,
    interpConf: 0,
    rationale: '',
    redirect: null,
    durationMs: 0,
    phantomCaught: false,
  };
  try {
    const bytes = fs.readFileSync(filePath);
    const result = await runPerception({ imageBytes: bytes });
    const winner = result.candidates[0];
    const detectorCategory = winner?.category ?? result.featureRecord.category;
    const detectorConf = winner?.confidence ?? result.featureRecord.diagnostics.confidence;
    const finalCategory = result.featureRecord.category;
    base.detectorCategory = detectorCategory;
    base.detectorConf = detectorConf;
    base.finalCategory = finalCategory;
    base.interpreterId = result.interpretation.interpreterId;
    base.interpAccepted = result.interpretation.accepted;
    base.interpConf = result.interpretation.confidence;
    base.rationale = result.interpretation.rationale;
    base.redirect = result.interpretation.suggestedRedirect ?? null;
    base.phantomCaught =
      result.interpretation.interpreterId === 'gemini-flash@v1' &&
      detectorCategory !== finalCategory;
    base.durationMs = Date.now() - start;
    return base;
  } catch (err) {
    base.durationMs = Date.now() - start;
    base.error = String((err as Error)?.message ?? err);
    return base;
  }
}

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: npx tsx scripts/test-interpreter-batch.mts <dir>');
    process.exit(2);
  }
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.error(`Not a directory: ${dir}`);
    process.exit(2);
  }
  const hasKey = !!process.env.GOOGLE_GENERATIVE_AI_API_KEY;

  const files = fs
    .readdirSync(dir)
    .filter((f) => IMAGE_EXTS.has(path.extname(f).toLowerCase()))
    .map((f) => path.join(dir, f))
    .sort();

  console.log('');
  console.log(`━━━ Batch interpreter run ━━━`);
  console.log(`  Dir:        ${path.resolve(dir)}`);
  console.log(`  Images:     ${files.length}`);
  console.log(`  API key:    ${hasKey ? 'set (Gemini path)' : 'unset (fail-open path)'}`);
  console.log('');

  const rows: Row[] = [];
  for (let i = 0; i < files.length; i++) {
    process.stdout.write(`  [${i + 1}/${files.length}] ${path.basename(files[i])} ... `);
    // eslint-disable-next-line no-await-in-loop
    const r = await processOne(files[i]);
    rows.push(r);
    if (r.error) console.log(`ERROR (${r.durationMs}ms): ${r.error.slice(0, 80)}`);
    else console.log(
      `${r.detectorCategory}->${r.finalCategory} ` +
        `via ${r.interpreterId.split('@')[0]} ` +
        `${r.phantomCaught ? '[PHANTOM CAUGHT]' : ''} ` +
        `${r.durationMs}ms`,
    );
  }

  console.log('');
  console.log('━━━ Summary table ━━━');
  console.log(
    pad('File', 50) + pad('Detector', 14) + pad('Conf', 6) +
      pad('Final', 14) + pad('LLM', 14) + pad('Conf', 6) +
      pad('Notes', 30),
  );
  console.log('─'.repeat(50 + 14 + 6 + 14 + 14 + 6 + 30));
  for (const r of rows) {
    const notes: string[] = [];
    if (r.phantomCaught) notes.push('PHANTOM CAUGHT');
    if (r.redirect) notes.push(`redirect→${r.redirect}`);
    if (r.interpreterId === 'fail-open@v1') notes.push('fail-open');
    if (r.interpreterId === 'escalation@v1') notes.push('escalated');
    if (!r.interpAccepted) notes.push('rejected');
    if (r.error) notes.push('ERROR');
    console.log(
      pad(r.file, 50) +
        pad(r.detectorCategory, 14) +
        pad(r.detectorConf.toFixed(2), 6) +
        pad(r.finalCategory, 14) +
        pad(r.interpreterId.split('@')[0], 14) +
        pad(r.interpConf.toFixed(2), 6) +
        pad(notes.join(', '), 30),
    );
  }

  console.log('');
  console.log('━━━ Aggregate ━━━');
  const totalMs = rows.reduce((s, r) => s + r.durationMs, 0);
  const errors = rows.filter((r) => r.error).length;
  const failOpen = rows.filter((r) => r.interpreterId === 'fail-open@v1').length;
  const gemini = rows.filter((r) => r.interpreterId === 'gemini-flash@v1').length;
  const phantoms = rows.filter((r) => r.phantomCaught).length;
  const rejected = rows.filter((r) => !r.interpAccepted).length;
  const escalated = rows.filter((r) => r.interpreterId === 'escalation@v1').length;

  console.log(`  Total wall time:       ${(totalMs / 1000).toFixed(1)}s  (avg ${Math.round(totalMs / rows.length)}ms/img)`);
  console.log(`  Errors:                ${errors}/${rows.length}`);
  console.log(`  Gemini path:           ${gemini}/${rows.length}`);
  console.log(`  Fail-open path:        ${failOpen}/${rows.length}`);
  console.log(`  Phantoms caught:       ${phantoms}/${rows.length}  (LLM disagreed with detector)`);
  console.log(`  Rejected verdicts:     ${rejected}/${rows.length}`);
  console.log(`  Escalations:           ${escalated}/${rows.length}`);

  if (phantoms > 0) {
    console.log('');
    console.log('━━━ Phantom-detection cases ━━━');
    for (const r of rows.filter((r) => r.phantomCaught)) {
      console.log(`  ${r.file}: ${r.detectorCategory} → ${r.finalCategory}`);
      console.log(`    "${r.rationale}"`);
    }
  }
  console.log('');
}

main().catch((err) => {
  console.error('test-interpreter-batch.mts failed:', err);
  process.exit(1);
});
