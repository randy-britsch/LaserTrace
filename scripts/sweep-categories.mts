/**
 * Visual-fidelity sweep across categories. For each curated sample,
 * runs perception + buildLayeredSvg and writes:
 *   - the original image (copied into the output dir)
 *   - the rendered SVG
 *   - one comparison.html that puts original next to output, side by
 *     side, captioned with the resolved category + layer count.
 *
 * Usage:
 *   npx tsx scripts/sweep-categories.mts
 *   npx tsx scripts/sweep-categories.mts --force-category=architecture
 *
 * CLI flags:
 *   --force-category=<name>  Bypass the auto-classifier and run only the
 *     named detector + builder for every fixture. Useful for A/B'ing a
 *     new category builder against the corpus. Same allowed values as the
 *     /api/perception-demo `category` form field.
 *
 * Optional env:
 *   GOOGLE_GENERATIVE_AI_API_KEY — enables LLM feature detection for
 *     cartoons. Without it the fail-open interpreter is used; the
 *     builders still run on the deterministic FeatureRecord.
 *   LASER_TRACE_SAMPLE — substring match against fixture filenames
 *     to filter the sweep to one or a few images for dev iteration.
 *     UNSET BEFORE A FULL SWEEP — partial-corpus output should never
 *     replace the full comparison.html.
 *   LASER_TRACE_FIXTURES_DIR — defaults to c:/tmp.
 */
import fs from 'node:fs';
import path from 'node:path';

// Load .env.local so GOOGLE_GENERATIVE_AI_API_KEY is picked up when
// running via `npx tsx` (Next.js loads it automatically; tsx does not).
// Node 20.6+ ships loadEnvFile built-in — no dotenv dependency needed.
try {
  process.loadEnvFile(path.resolve(process.cwd(), '.env.local'));
} catch {
  // .env.local absent or unreadable — that's fine; sweep falls back
  // to the fail-open interpreter.
}

import {
  runPerception,
  buildLayeredSvg,
  installBuiltInBuilders,
  installBuiltInDetectors,
  type CategoryOverride,
} from '../src/lib/perception';

// Same allow-list as src/app/api/perception-demo/route.ts. Kept in sync by
// hand — both sites reject anything else with a clear error.
const ALLOWED_FORCE_CATEGORIES = new Set([
  'cartoon',
  'architecture',
  'botanical',
  'figure',
  'logo',
  'unknown',
]);

function parseForceCategory(): string | undefined {
  const flag = process.argv.find((a) => a.startsWith('--force-category='));
  if (!flag) return undefined;
  const value = flag.slice('--force-category='.length).trim();
  if (!value || value === 'auto') return undefined;
  if (!ALLOWED_FORCE_CATEGORIES.has(value)) {
    console.error(
      `--force-category=${value} is not a built-in category. Allowed: ${[...ALLOWED_FORCE_CATEGORIES].join(', ')}`,
    );
    process.exit(2);
  }
  return value;
}

const FORCE_CATEGORY = parseForceCategory();

interface Sample {
  file: string;
  expected: string;
  note: string;
}

interface ManifestEntry {
  file: string;
  groundTruth: string;
  knownPhantom: string | null;
  notes?: string;
}

interface Manifest {
  fixtures: ManifestEntry[];
}

function loadSamplesFromManifest(): Sample[] {
  const manifestPath = path.resolve(process.cwd(), 'scripts', 'fixtures', 'manifest.json');
  const raw = fs.readFileSync(manifestPath, 'utf-8');
  const manifest = JSON.parse(raw) as Manifest;
  const all = manifest.fixtures.map((f) => ({
    file: f.file,
    expected: f.groundTruth,
    note: f.notes ?? (f.knownPhantom ? `phantom: ${f.knownPhantom}` : ''),
  }));
  // Dev-iteration filter: when LASER_TRACE_SAMPLE is set, keep only
  // fixtures whose filename contains the substring (case-insensitive).
  // Intentionally lossy — meant for quick triage, not full sweeps.
  const filter = process.env.LASER_TRACE_SAMPLE?.trim().toLowerCase();
  if (!filter) return all;
  const filtered = all.filter((s) => s.file.toLowerCase().includes(filter));
  console.log(
    `[LASER_TRACE_SAMPLE=${filter}] keeping ${filtered.length}/${all.length} fixtures`,
  );
  return filtered;
}

const SAMPLES: Sample[] = loadSamplesFromManifest();

const FIXTURES_DIR = process.env.LASER_TRACE_FIXTURES_DIR ?? 'c:/tmp';
const OUT_DIR = path.resolve(process.cwd(), 'test-results', 'category-sweep');

interface Row {
  sample: Sample;
  ok: boolean;
  resolvedCategory?: string;
  topCandidate?: string;
  layerCount?: number;
  regionCount?: number;
  featureCount?: number;
  /** LLM interpreter's chosen category (may differ from candidates[0] when the LLM reroutes). */
  semanticCategory?: string;
  /** LLM interpreter's confidence in semanticCategory, 0–1. */
  semanticConfidence?: number;
  svgPath?: string;
  origPath?: string;
  error?: string;
}

async function processOne(sample: Sample): Promise<Row> {
  const abs = path.join(FIXTURES_DIR, sample.file);
  if (!fs.existsSync(abs)) {
    return { sample, ok: false, error: `source not found at ${abs}` };
  }
  const bytes = fs.readFileSync(abs);
  try {
    const override: CategoryOverride | undefined = FORCE_CATEGORY
      ? { kind: 'force', category: FORCE_CATEGORY }
      : undefined;
    const result = await runPerception({ imageBytes: bytes, override });
    const layered = await buildLayeredSvg(
      result,
      { widthMm: 100, heightMm: 100 },
      bytes,
    );
    const safeBase = sample.file.replace(/[^a-z0-9_-]+/gi, '_');
    const svgPath = path.join(OUT_DIR, `${safeBase}.svg`);
    const origPath = path.join(OUT_DIR, sample.file);
    fs.copyFileSync(abs, origPath);
    fs.writeFileSync(svgPath, layered.svgXml);
    return {
      sample,
      ok: true,
      resolvedCategory: result.featureRecord.category,
      topCandidate: result.candidates[0]?.category,
      semanticCategory: result.interpretation?.semanticCategory,
      semanticConfidence: result.interpretation?.confidence,
      layerCount: Object.keys(layered.metadata).length,
      regionCount: (result.featureRecord.colorRegions ?? []).length,
      featureCount: result.featureRecord.features.length,
      svgPath: path.basename(svgPath),
      origPath: path.basename(origPath),
    };
  } catch (err) {
    return {
      sample,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function html(rows: Row[]): string {
  const cards = rows
    .map((r) => {
      const head =
        `<div class="meta"><b>${escapeHtml(r.sample.file)}</b><br/>` +
        `<small>expected: ${r.sample.expected} — ${escapeHtml(r.sample.note)}</small></div>`;
      if (!r.ok) {
        return `<section class="card error"><h2>${escapeHtml(r.sample.expected)}</h2>${head}<pre>FAILED: ${escapeHtml(r.error ?? '')}</pre></section>`;
      }
      const status = r.resolvedCategory === r.sample.expected ? 'ok' : 'mismatch';
      // Highlight when the LLM interpreter chose a different category
      // than the top deterministic candidate — that's the rerouting
      // signal we care about for phantom-detection cases.
      const llmRerouted = r.semanticCategory && r.topCandidate && r.semanticCategory !== r.topCandidate;
      const semanticLine = r.semanticCategory
        ? `<br/>interpreter: <b>${escapeHtml(r.semanticCategory)}</b>` +
          (typeof r.semanticConfidence === 'number'
            ? ` (${Math.round(r.semanticConfidence * 100)}%)`
            : '') +
          (llmRerouted ? ` <span class="reroute">← LLM rerouted from ${escapeHtml(r.topCandidate ?? '')}</span>` : '')
        : '';
      const summary =
        `resolved: <b>${r.resolvedCategory}</b> &middot; ` +
        `top candidate: ${r.topCandidate} &middot; ` +
        `layers: ${r.layerCount} &middot; ` +
        `features: ${r.featureCount} &middot; ` +
        `color-regions: ${r.regionCount}` +
        semanticLine;
      return `
<section class="card ${status}">
  <h2>${escapeHtml(r.sample.expected)} <span class="badge">${escapeHtml(r.resolvedCategory ?? '')}</span></h2>
  ${head}
  <p class="summary">${summary}</p>
  <div class="pair">
    <figure><img src="${escapeHtml(r.origPath ?? '')}"/><figcaption>original</figcaption></figure>
    <figure><img src="${escapeHtml(r.svgPath ?? '')}"/><figcaption>output</figcaption></figure>
  </div>
</section>`;
    })
    .join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"/>
<title>Category sweep</title>
<style>
body { font: 14px/1.4 system-ui, sans-serif; margin: 24px; background: #f6f6f6; max-width: 1600px; }
.card { background: #fff; border-radius: 8px; padding: 16px 20px; margin-bottom: 32px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
.card.mismatch { border-left: 4px solid #d97706; }
.card.error { border-left: 4px solid #b91c1c; }
.card h2 { margin: 0 0 4px; font-size: 16px; text-transform: capitalize; }
.badge { display: inline-block; font-size: 11px; padding: 2px 8px; background: #eef; border-radius: 999px; vertical-align: middle; margin-left: 6px; }
.card.mismatch .badge { background: #fed7aa; }
.meta { color: #555; margin-bottom: 8px; }
.summary { color: #333; margin: 4px 0 12px; }
.reroute { color: #0369a1; font-weight: 600; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
figure { margin: 0; }
figure img { display: block; width: 100%; height: auto; min-height: 360px; max-height: 720px; object-fit: contain; background: #fff; border: 1px solid #ddd; border-radius: 4px; }
figcaption { font-size: 12px; color: #666; text-align: center; padding: 4px 0; }
pre { white-space: pre-wrap; color: #b91c1c; }
h1 { margin-top: 0; }
</style>
</head><body>
<h1>Category sweep — ${rows.filter((r) => r.ok).length}/${rows.length} ok</h1>
<p>Each row: source image (left) vs. perception output rendered as SVG (right). Mismatched category gets an orange border.</p>
${cards}
</body></html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

async function main(): Promise<void> {
  installBuiltInDetectors();
  installBuiltInBuilders();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log(`fixtures: ${FIXTURES_DIR}`);
  console.log(`output:   ${OUT_DIR}`);
  if (FORCE_CATEGORY) {
    console.log(`force-category: ${FORCE_CATEGORY} (auto-classifier bypassed)`);
  }
  console.log('');
  const rows: Row[] = [];
  for (const sample of SAMPLES) {
    process.stdout.write(`${sample.file.padEnd(60)} ... `);
    const row = await processOne(sample);
    rows.push(row);
    if (row.ok) {
      const ok = row.resolvedCategory === row.sample.expected ? 'ok' : 'MISMATCH';
      console.log(`${ok}  cat=${row.resolvedCategory}  layers=${row.layerCount}  regions=${row.regionCount}`);
    } else {
      console.log(`FAIL  ${row.error}`);
    }
  }
  const reportPath = path.join(OUT_DIR, 'comparison.html');
  fs.writeFileSync(reportPath, html(rows));
  console.log('');
  console.log(`report written → ${reportPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
