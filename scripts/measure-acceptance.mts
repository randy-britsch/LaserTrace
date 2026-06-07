/**
 * Acceptance-metric measurement against a labeled fixture corpus.
 *
 * Replays `scripts/fixtures/manifest.json` through `runPerception` and
 * computes the spec's Phase 2 acceptance criteria:
 *
 *   - Phantom-detection rate    — % of Gemini-path images where the FINAL
 *                                 routed category disagrees with ground truth.
 *                                 Target: < 5%.
 *   - Phantom-recovery rate     — % of "known phantom" cases (detector
 *                                 wrong vs. ground truth) where the LLM
 *                                 successfully redirected to ground truth.
 *                                 Higher is better.
 *   - Fail-open rate            — % of verdicts that came from fail-open.
 *                                 Target: < 10%.
 *   - Cross-detector agreement  — % of final-routed categories agreeing
 *                                 with ground truth on the logo /
 *                                 soft-rendered / line-art subset.
 *                                 Target: > 80%.  (We use the whole corpus
 *                                 here; soft-rendered / line-art subset
 *                                 needs additional labeling.)
 *
 * Usage:
 *   $env:GOOGLE_GENERATIVE_AI_API_KEY = "<key>"
 *   $env:LASER_TRACE_FIXTURES_DIR = "c:/tmp"
 *   npx tsx scripts/measure-acceptance.mts
 *
 * Without the API key, all fixtures route through fail-open and
 * phantom-rate cannot be measured.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPerception } from '../src/lib/perception';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface FixtureEntry {
  file: string;
  groundTruth: string;
  knownPhantom: string | null;
  notes?: string;
}

interface Manifest {
  version: number;
  description: string;
  fixtures: FixtureEntry[];
}

interface FixtureResult {
  file: string;
  groundTruth: string;
  knownPhantom: string | null;
  detectorCategory: string;
  finalCategory: string;
  interpreterId: string;
  interpAccepted: boolean;
  interpConf: number;
  durationMs: number;
  error?: string;
}

function pad(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length);
}

function pct(n: number, d: number): string {
  if (d === 0) return 'n/a';
  return `${((n / d) * 100).toFixed(1)}%`;
}

async function processFixture(filePath: string, entry: FixtureEntry): Promise<FixtureResult> {
  const start = Date.now();
  const base: FixtureResult = {
    file: entry.file,
    groundTruth: entry.groundTruth,
    knownPhantom: entry.knownPhantom,
    detectorCategory: '-',
    finalCategory: '-',
    interpreterId: '-',
    interpAccepted: false,
    interpConf: 0,
    durationMs: 0,
  };
  try {
    const bytes = fs.readFileSync(filePath);
    const result = await runPerception({ imageBytes: bytes });
    const winner = result.candidates[0];
    base.detectorCategory = winner?.category ?? result.featureRecord.category;
    base.finalCategory = result.featureRecord.category;
    base.interpreterId = result.interpretation.interpreterId;
    base.interpAccepted = result.interpretation.accepted;
    base.interpConf = result.interpretation.confidence;
    base.durationMs = Date.now() - start;
  } catch (err) {
    base.durationMs = Date.now() - start;
    base.error = String((err as Error)?.message ?? err);
  }
  return base;
}

async function main(): Promise<void> {
  const manifestPath = path.resolve(__dirname, 'fixtures/manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error(`Manifest not found: ${manifestPath}`);
    process.exit(2);
  }
  const fixturesDir = process.env.LASER_TRACE_FIXTURES_DIR ?? 'c:/tmp';
  if (!fs.existsSync(fixturesDir)) {
    console.error(`Fixtures dir not found: ${fixturesDir}  (set LASER_TRACE_FIXTURES_DIR)`);
    process.exit(2);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
  const hasKey = !!process.env.GOOGLE_GENERATIVE_AI_API_KEY;

  console.log('');
  console.log(`━━━ Acceptance-metric measurement ━━━`);
  console.log(`  Manifest:  ${manifestPath}`);
  console.log(`  Fixtures:  ${path.resolve(fixturesDir)}`);
  console.log(`  Count:     ${manifest.fixtures.length}`);
  console.log(`  API key:   ${hasKey ? 'set (Gemini path)' : 'unset (fail-open only — phantom-rate not measurable)'}`);
  console.log('');

  const results: FixtureResult[] = [];
  for (let i = 0; i < manifest.fixtures.length; i++) {
    const entry = manifest.fixtures[i];
    const filePath = path.join(fixturesDir, entry.file);
    process.stdout.write(`  [${i + 1}/${manifest.fixtures.length}] ${entry.file} ... `);
    if (!fs.existsSync(filePath)) {
      console.log('SKIP (file missing)');
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const r = await processFixture(filePath, entry);
    results.push(r);
    if (r.error) console.log(`ERROR: ${r.error.slice(0, 60)}`);
    else console.log(
      `${r.detectorCategory}->${r.finalCategory} ` +
        `(truth=${r.groundTruth})  ${r.durationMs}ms`,
    );
  }

  // Aggregate metrics
  const total = results.length;
  const gemini = results.filter((r) => r.interpreterId === 'gemini-flash@v1');
  const failOpen = results.filter((r) => r.interpreterId === 'fail-open@v1');
  const escalations = results.filter((r) => r.interpreterId === 'escalation@v1');
  const policySkipped = results.filter((r) => r.interpreterId === 'policy-skipped@v1');

  // Latency percentiles across all successful runs
  const durations = results.filter((r) => !r.error).map((r) => r.durationMs).sort((a, b) => a - b);
  const pct50 = durations.length > 0 ? durations[Math.floor(durations.length * 0.5)] : 0;
  const pct95 = durations.length > 0 ? durations[Math.floor(durations.length * 0.95)] : 0;
  const max = durations[durations.length - 1] ?? 0;
  const totalMs = durations.reduce((s, d) => s + d, 0);

  // Phantom rate: final-routed != ground-truth on Gemini path
  const phantoms = gemini.filter((r) => r.finalCategory !== r.groundTruth);

  // Phantom recovery: known-phantom rows where final matches ground truth
  const knownPhantomCases = results.filter((r) => r.knownPhantom !== null);
  const phantomRecovered = knownPhantomCases.filter((r) => r.finalCategory === r.groundTruth);

  // Final-routed agreement vs. ground truth (any-path)
  const agreeing = results.filter((r) => r.finalCategory === r.groundTruth);

  console.log('');
  console.log('━━━ Per-fixture summary ━━━');
  console.log(
    pad('File', 52) + pad('Truth', 14) + pad('Detector', 14) +
      pad('Final', 14) + pad('LLM', 14) + pad('Verdict', 16),
  );
  console.log('─'.repeat(52 + 14 + 14 + 14 + 14 + 16));
  for (const r of results) {
    const verdict =
      r.error ? 'ERROR' :
      r.finalCategory === r.groundTruth ? '✓ MATCH' :
      r.knownPhantom !== null && r.finalCategory === r.groundTruth ? '✓ RECOVERED' :
      r.interpreterId === 'gemini-flash@v1' ? '✗ PHANTOM' :
      r.interpreterId === 'fail-open@v1' ? 'fail-open' :
      r.interpreterId === 'escalation@v1' ? 'escalated' :
      r.interpreterId === 'policy-skipped@v1' ? 'policy-skip' : '?';
    console.log(
      pad(r.file, 52) +
        pad(r.groundTruth, 14) +
        pad(r.detectorCategory, 14) +
        pad(r.finalCategory, 14) +
        pad(r.interpreterId.split('@')[0], 14) +
        pad(verdict, 16),
    );
  }

  console.log('');
  console.log('━━━ Acceptance metrics ━━━');
  console.log(`  Total fixtures measured:        ${total}`);
  console.log(`  Gemini-path verdicts:           ${gemini.length}`);
  console.log(`  Fail-open verdicts:             ${failOpen.length}`);
  console.log(`  Escalations:                    ${escalations.length}`);
  console.log(`  Policy-skipped:                 ${policySkipped.length}`);
  console.log('');
  console.log(`  Phantom-detection rate:         ${phantoms.length} / ${gemini.length} = ${pct(phantoms.length, gemini.length)}  ` +
    `(spec target: < 5%)`);
  console.log(`  Fail-open rate:                 ${failOpen.length} / ${total} = ${pct(failOpen.length, total)}  ` +
    `(spec target: < 10%)`);
  console.log(`  Final-routed agreement:         ${agreeing.length} / ${total} = ${pct(agreeing.length, total)}  ` +
    `(spec target: > 80% on logo/soft/line-art subset)`);
  console.log(`  Phantom-recovery rate:          ${phantomRecovered.length} / ${knownPhantomCases.length} = ` +
    `${pct(phantomRecovered.length, knownPhantomCases.length)}  ` +
    `(percent of known-bad detector calls that LLM successfully redirected)`);
  console.log('');
  console.log(`  Latency p50:                    ${pct50}ms`);
  console.log(`  Latency p95:                    ${pct95}ms`);
  console.log(`  Latency max:                    ${max}ms`);
  console.log(`  Total wall time:                ${(totalMs / 1000).toFixed(1)}s  (avg ${Math.round(totalMs / Math.max(durations.length, 1))}ms/img)`);

  if (phantoms.length > 0) {
    console.log('');
    console.log('━━━ Phantom cases ━━━');
    for (const r of phantoms) {
      console.log(`  ${r.file}  truth=${r.groundTruth}  actual=${r.finalCategory}`);
    }
  }

  console.log('');
}

main().catch((err) => {
  console.error('measure-acceptance.mts failed:', err);
  process.exit(1);
});
