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
 *
 * Optional env:
 *   GOOGLE_GENERATIVE_AI_API_KEY — enables LLM feature detection for
 *     cartoons. Without it the fail-open interpreter is used; the
 *     builders still run on the deterministic FeatureRecord.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  runPerception,
  buildLayeredSvg,
  installBuiltInBuilders,
  installBuiltInDetectors,
} from '../src/lib/perception';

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
  return manifest.fixtures.map((f) => ({
    file: f.file,
    expected: f.groundTruth,
    note: f.notes ?? (f.knownPhantom ? `phantom: ${f.knownPhantom}` : ''),
  }));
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
    const result = await runPerception({ imageBytes: bytes });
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
      const summary =
        `resolved: <b>${r.resolvedCategory}</b> &middot; ` +
        `top candidate: ${r.topCandidate} &middot; ` +
        `layers: ${r.layerCount} &middot; ` +
        `features: ${r.featureCount} &middot; ` +
        `color-regions: ${r.regionCount}`;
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
