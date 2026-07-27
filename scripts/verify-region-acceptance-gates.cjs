const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const fixtures = [
  'floyd-simple',
  'knuckles',
  'knuckles-quality-palette',
  'westlake-logo',
  'westlake-thunder-logo',
  'plumeria',
  'hibiscus',
  'slc-temple',
  'laie-temple',
  'nice-logo',
  'byu-logo',
  'byu-logo-svg',
  'floyd-simple-svg',
  'knuckles-svg',
  'nice-traced-svg',
  'nice-emb-preview-svg',
  'file-svg',
];

const expected = {
  'floyd-simple': { status: 'pass', visual: 'pass', budget: 'pass' },
  knuckles: { status: 'pass', visual: 'pass', budget: 'pass' },
  'knuckles-quality-palette': { status: 'pass', visual: 'pass', budget: 'pass' },
  'westlake-logo': { status: 'pass', visual: 'pass', budget: 'pass' },
  'westlake-thunder-logo': { status: 'pass', visual: 'pass', budget: 'pass' },
  plumeria: { status: 'blocked-manual-review', visual: 'pass', budget: 'pass', reasons: ['Analyzer selected manual-review'], manualReviewPolicy: { graduationEligible: true } },
  hibiscus: { status: 'blocked-manual-review', visual: 'watch', budget: 'over-budget', reasons: ['Analyzer selected manual-review'], manualReviewPolicy: { graduationEligible: false, blockers: ['writer stitch budget is over-budget', 'converted SVG visual similarity is watch'] } },
  'slc-temple': { status: 'pass', visual: 'pass', budget: 'pass' },
  'laie-temple': { status: 'pass', visual: 'pass', budget: 'pass' },
  'nice-logo': { status: 'pass', visual: 'pass', budget: 'pass' },
  'byu-logo': { status: 'pass', visual: 'pass', budget: 'pass' },
  'byu-logo-svg': { status: 'blocked-manual-review', visual: 'pass', budget: 'over-budget', reasons: ['Analyzer selected manual-review'], manualReviewPolicy: { graduationEligible: false, blockers: ['writer stitch budget is over-budget'] } },
  'floyd-simple-svg': { status: 'pass', visual: 'pass', budget: 'pass' },
  'knuckles-svg': { status: 'pass', visual: 'pass', budget: 'pass' },
  'nice-traced-svg': { status: 'pass', visual: 'pass', budget: 'pass' },
  'nice-emb-preview-svg': { status: 'needs-attention', visual: 'pass', budget: null, reasons: ['Route-correct writer stitch budget is unknown.', 'Native SVG reliability is needs-normalization.'] },
  'file-svg': { status: 'pass', visual: 'pass', budget: 'pass' },
};

function runSnapshot() {
  const args = ['tsx', 'scripts/generalized-region-ownership-snapshot.mts'];
  for (const fixture of fixtures) args.push('--fixture', fixture);
  args.push('--runs', '1', '--route-pipeline');
  execFileSync('npx', args, { stdio: 'inherit' });
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.resolve(relativePath), 'utf8'));
}

function budgetStatus(snapshot) {
  return snapshot.routePipeline?.export?.writerStitchBudget?.status
    ?? snapshot.routePipeline?.lineArtSourceFaithful?.stitchBudget?.status
    ?? null;
}

function layeringRisk(snapshot) {
  const layering = snapshot.trace?.layeringSummary;
  if (!layering) return 'n/a';
  return `${layering.lateDarkGroupCount ?? 0} groups/${layering.lateDarkPathCount ?? 0} paths/${layering.lateDarkFillRegionPathCount ?? 0} fill/${layering.lateDarkSourceDetailPathCount ?? 0} detail/${layering.lateDarkLargeMixedRoleGroupCount ?? 0} large-mixed/${layering.lateDarkDBytes ?? 0} d-bytes`;
}

function checkReason(actualReasons, expectedReason) {
  return actualReasons.some((reason) => reason.includes(expectedReason));
}

function validateSnapshots() {
  const outDir = '.tmp-validation/generalized-region-ownership-20260723';
  const summaryPath = path.join(outDir, 'summary.json');
  if (!fs.existsSync(summaryPath)) throw new Error(`Missing snapshot summary: ${summaryPath}`);

  const summary = readJson(summaryPath).summary;
  const seen = new Set(summary.map((item) => item.fixture));
  const errors = [];
  const rows = [];

  for (const fixture of fixtures) {
    if (!seen.has(fixture)) {
      errors.push(`${fixture}: missing from summary`);
      continue;
    }

    const snapshot = readJson(path.join(outDir, `${fixture}-run-1.json`));
    const actual = {
      status: snapshot.acceptance?.status,
      visual: snapshot.visualQuality?.sourceToTrace?.status,
      budget: budgetStatus(snapshot),
      layering: layeringRisk(snapshot),
      reasons: snapshot.acceptance?.reasons ?? [],
      manualReviewPolicy: snapshot.acceptance?.manualReviewPolicy,
    };
    const want = expected[fixture];
    rows.push({ fixture, ...actual });

    if (actual.status !== want.status) errors.push(`${fixture}: acceptance ${actual.status} !== ${want.status}`);
    if (actual.visual !== want.visual) errors.push(`${fixture}: visual ${actual.visual} !== ${want.visual}`);
    if (actual.budget !== want.budget) errors.push(`${fixture}: budget ${actual.budget} !== ${want.budget}`);
    for (const reason of want.reasons ?? []) {
      if (!checkReason(actual.reasons, reason)) errors.push(`${fixture}: missing reason containing "${reason}"`);
    }
    if (want.status === 'blocked-manual-review') {
      if (actual.manualReviewPolicy?.mode !== 'manual-review-only') errors.push(`${fixture}: manual-review policy mode ${actual.manualReviewPolicy?.mode} !== manual-review-only`);
      if (actual.manualReviewPolicy?.requiresExplicitUserAction !== true) errors.push(`${fixture}: manual-review policy does not require explicit user action`);
      if (!actual.manualReviewPolicy?.allowedUserActions?.includes('continue-preview')) errors.push(`${fixture}: manual-review policy missing continue-preview action`);
      if (!actual.manualReviewPolicy?.allowedUserActions?.includes('override-export')) errors.push(`${fixture}: manual-review policy missing override-export action`);
      if (actual.manualReviewPolicy?.graduationEligible !== want.manualReviewPolicy?.graduationEligible) {
        errors.push(`${fixture}: graduationEligible ${actual.manualReviewPolicy?.graduationEligible} !== ${want.manualReviewPolicy?.graduationEligible}`);
      }
      for (const blocker of want.manualReviewPolicy?.blockers ?? []) {
        if (!actual.manualReviewPolicy?.graduationBlockers?.includes(blocker)) errors.push(`${fixture}: missing graduation blocker "${blocker}"`);
      }
    } else if (actual.manualReviewPolicy?.mode !== 'auto-export-allowed') {
      errors.push(`${fixture}: non-manual policy mode ${actual.manualReviewPolicy?.mode} !== auto-export-allowed`);
    }
  }

  console.log('\nRegion acceptance gate matrix:');
  for (const row of rows) {
    console.log(`${row.fixture}: ${row.status} visual=${row.visual} budget=${row.budget ?? 'n/a'} lateDark=${row.layering} reasons=${row.reasons.join(' | ')}`);
  }

  if (errors.length > 0) {
    throw new Error(`Region acceptance gate drift:\n${errors.join('\n')}`);
  }
}

function main() {
  runSnapshot();
  validateSnapshots();
}

main();
