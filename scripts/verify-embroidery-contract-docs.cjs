const fs = require('node:fs');
const path = require('node:path');

function readText(relativePath) {
  const absolutePath = path.resolve(relativePath);
  return fs.readFileSync(absolutePath, 'utf8');
}

function assertIncludes(text, expected, context) {
  if (!text.includes(expected)) {
    throw new Error(`${context}: missing expected text: ${expected}`);
  }
}

function listFiles(directory, excludedDirectoryNames = new Set()) {
  const absoluteDirectory = path.resolve(directory);
  const entries = fs.readdirSync(absoluteDirectory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = path.join(absoluteDirectory, entry.name);
    const relativePath = path.relative(process.cwd(), absolutePath).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (!excludedDirectoryNames.has(entry.name)) {
        files.push(...listFiles(relativePath, excludedDirectoryNames));
      }
      continue;
    }
    if (entry.isFile()) files.push(relativePath);
  }

  return files;
}

function assertNoRawEmbroiderySvgContractAttributesOutsideContract() {
  const allowedPath = 'src/lib/embroidery-svg-contract.ts';
  const attributePattern = /data-(?:trace-mode|fill-mode|detail-mode|stitch-role|thread-color|solid-fill|sparse-fill|line-art-fill-overlay|line-art-source-ink)/g;
  const offenders = [];

  for (const relativePath of listFiles('src', new Set(['__tests__']))) {
    if (relativePath === allowedPath) continue;
    if (!/\.(?:ts|tsx|js|jsx|mts|mjs|cjs)$/.test(relativePath)) continue;

    const text = readText(relativePath);
    const matches = [...new Set(text.match(attributePattern) ?? [])];
    if (matches.length > 0) {
      offenders.push(`${relativePath}: ${matches.join(', ')}`);
    }
  }

  if (offenders.length > 0) {
    throw new Error([
      'Embroidery SVG contract attributes must be referenced through src/lib/embroidery-svg-contract.ts outside tests.',
      ...offenders,
    ].join('\n'));
  }
}

function main() {
  const packageJson = readText('package.json');
  const workflow = readText('.github/workflows/embroidery-contracts.yml');
  const migrationDoc = readText('docs/embroidery-modern-migration-readiness.md');
  const pipelineDoc = readText('docs/embroidery-modern-pipeline.md');
  const readme = readText('README.md');
  const contributing = readText('CONTRIBUTING.md');
  const codeowners = readText('.github/CODEOWNERS');
  const fixtureManifest = readText('src/__tests__/fixtures/embroidery-family-fixtures.ts');
  const betaReadinessPolicy = readText('src/__tests__/fixtures/embroidery-beta-readiness-policy.ts');
  const pullRequestTemplate = readText('.github/pull_request_template.md');

  assertIncludes(packageJson, '"test:embroidery-contracts"', 'package.json');
  assertIncludes(packageJson, '"test:embroidery-core-contracts"', 'package.json');
  assertIncludes(packageJson, '"test:embroidery-gate-b-policy"', 'package.json');
  assertIncludes(packageJson, '"test:embroidery-doc-contracts"', 'package.json');
  assertIncludes(packageJson, '"test:embroidery-guards"', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-guard-summary.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-guard-trend.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-guard-trend-report.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-guard-trend-digest.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-family-readiness-snapshot.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-family-readiness-delta.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-family-readiness-scorecard.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-family-readiness-decision-matrix.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/manual-qa-family-beta-workflow.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery/beta-harness-gate.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/lib/embroidery-svg-contract-audit.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/fixtures/embroidery-fixture-policy.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/fixtures/embroidery-fixture-policy-runtime.test.ts', 'package.json');
  assertIncludes(packageJson, 'src/__tests__/fixtures/embroidery-beta-readiness-policy.test.ts', 'package.json');

  assertIncludes(workflow, 'core-contracts:', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'gate-b-policy:', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'docs-contract-sync:', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'pull_request:', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'push:', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'branches: [main]', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'uses: actions/checkout@v4', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'uses: actions/setup-node@v4', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'node-version: 20', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'run: npm ci', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'Run embroidery core contract tests', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'npm run test:embroidery-core-contracts', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'Run embroidery Gate B policy tests', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'npm run test:embroidery-gate-b-policy', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'Run embroidery docs/contracts sync check', 'embroidery-contracts workflow');
  assertIncludes(workflow, 'npm run test:embroidery-doc-contracts', 'embroidery-contracts workflow');

  assertIncludes(migrationDoc, '## CI Contract Guard', 'migration readiness doc');
  assertIncludes(migrationDoc, 'npm run test:embroidery-guards', 'migration readiness doc');
  assertIncludes(migrationDoc, 'npm run test:embroidery-contracts', 'migration readiness doc');
  assertIncludes(migrationDoc, 'npm run test:embroidery-core-contracts', 'migration readiness doc');
  assertIncludes(migrationDoc, 'npm run test:embroidery-gate-b-policy', 'migration readiness doc');
  assertIncludes(migrationDoc, 'npm run test:embroidery-doc-contracts', 'migration readiness doc');
  assertIncludes(migrationDoc, 'core-contracts', 'migration readiness doc');
  assertIncludes(migrationDoc, 'gate-b-policy', 'migration readiness doc');
  assertIncludes(migrationDoc, 'docs-contract-sync', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Workflow trigger scope', 'migration readiness doc');
  assertIncludes(migrationDoc, 'pull_request', 'migration readiness doc');
  assertIncludes(migrationDoc, 'push', 'migration readiness doc');
  assertIncludes(migrationDoc, 'main', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Workflow execution invariants', 'migration readiness doc');
  assertIncludes(migrationDoc, 'actions/checkout@v4', 'migration readiness doc');
  assertIncludes(migrationDoc, 'actions/setup-node@v4', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Node 20', 'migration readiness doc');
  assertIncludes(migrationDoc, 'install dependencies', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Branch protection required checks', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Safe update procedure for required checks', 'migration readiness doc');
  assertIncludes(migrationDoc, 'npm run test:embroidery-doc-contracts', 'migration readiness doc');
  assertIncludes(migrationDoc, 'npm run test:embroidery-guards', 'migration readiness doc');
  assertIncludes(migrationDoc, 'machine-readable manual QA guard summary artifact', 'migration readiness doc');
  assertIncludes(migrationDoc, 'machine-readable guard-summary trend diff', 'migration readiness doc');
  assertIncludes(migrationDoc, 'compact human-readable guard trend report derived from the trend diff artifact', 'migration readiness doc');
  assertIncludes(migrationDoc, 'tiny family trend digest derived from the guard trend artifact/report for fastest checkpoint scans', 'migration readiness doc');
  assertIncludes(migrationDoc, 'compact family readiness snapshot derived from the guard summary/trend flow for the quickest readiness checkpoint', 'migration readiness doc');
  assertIncludes(migrationDoc, 'compact family readiness delta view derived from the readiness snapshot/digest flow for the fastest what-changed-since-last-run checkpoint', 'migration readiness doc');
  assertIncludes(migrationDoc, 'compact family readiness scorecard derived from the readiness snapshot/delta flow for the quickest one-glance operational checkpoint', 'migration readiness doc');
  assertIncludes(migrationDoc, 'guard summary required fields', 'migration readiness doc');
  assertIncludes(migrationDoc, 'trend diff required fields', 'migration readiness doc');
  assertIncludes(migrationDoc, 'trend report required sections', 'migration readiness doc');
  assertIncludes(migrationDoc, 'trend digest required sections', 'migration readiness doc');
  assertIncludes(migrationDoc, 'family readiness snapshot required sections', 'migration readiness doc');
  assertIncludes(migrationDoc, 'family readiness delta required sections', 'migration readiness doc');
  assertIncludes(migrationDoc, 'family readiness scorecard required sections', 'migration readiness doc');
  assertIncludes(migrationDoc, 'family readiness decision matrix required sections', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-guard-summary-YYYY-MM-DD.json', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-guard-trend-YYYY-MM-DD.json', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-guard-trend-report-YYYY-MM-DD.txt', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-guard-trend-digest-YYYY-MM-DD.txt', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-family-readiness-snapshot-YYYY-MM-DD.txt', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-family-readiness-delta-YYYY-MM-DD.txt', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-family-readiness-scorecard-YYYY-MM-DD.txt', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-family-readiness-decision-matrix-YYYY-MM-DD.txt', 'migration readiness doc');
  assertIncludes(migrationDoc, 'qa-family-beta-workflow-YYYY-MM-DD.txt', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Fastest what-changed-since-last-run checkpoint artifact', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Quickest one-glance operational checkpoint artifact', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Family-level go/no-go checkpoint artifact', 'migration readiness doc');
  assertIncludes(migrationDoc, 'Canonical family beta gate', 'migration readiness doc');
  assertIncludes(migrationDoc, 'the family readiness decision matrix is the canonical family beta gate', 'migration readiness doc');
  assertIncludes(migrationDoc, 'manual-review-only=no-go by design', 'migration readiness doc');
  assertIncludes(migrationDoc, 'logo-flat family beta path', 'migration readiness doc');
  assertIncludes(migrationDoc, 'opt-in diagnostic-first beta workflow for the strongest family', 'migration readiness doc');
  assertIncludes(migrationDoc, 'UI beta harness for logo-flat conversions', 'migration readiness doc');
  assertIncludes(migrationDoc, 'is the only beta conversion path', 'migration readiness doc');
  assertIncludes(migrationDoc, 'fixture policy metadata and family coverage floor enforcement', 'migration readiness doc');
  assertIncludes(migrationDoc, 'family coverage floors sourced from fixture-manifest policy constants', 'migration readiness doc');
  assertIncludes(migrationDoc, 'measurable Gate B family readiness policy constants', 'migration readiness doc');

  assertIncludes(pipelineDoc, 'docs/embroidery-modern-stage-contracts.md', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'docs/embroidery-modern-option-ownership.md', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'docs/embroidery-modern-migration-readiness.md', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'core-contracts -> npm run test:embroidery-core-contracts', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'gate-b-policy -> npm run test:embroidery-gate-b-policy', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'docs-contract-sync -> npm run test:embroidery-doc-contracts', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-guard-summary-YYYY-MM-DD.json', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-guard-trend-YYYY-MM-DD.json', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-guard-trend-report-YYYY-MM-DD.txt', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-guard-trend-digest-YYYY-MM-DD.txt', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-family-readiness-snapshot-YYYY-MM-DD.txt', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-family-readiness-delta-YYYY-MM-DD.txt', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-family-readiness-scorecard-YYYY-MM-DD.txt', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-family-readiness-decision-matrix-YYYY-MM-DD.txt', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'qa-family-beta-workflow-YYYY-MM-DD.txt', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'Fastest what-changed-since-last-run checkpoint', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'Quickest one-glance operational checkpoint', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'Family-level go/no-go checkpoint', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'Canonical family beta gate', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'the family readiness decision matrix is the canonical family beta gate', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'manual-review-only=no-go by design', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'logo-flat family beta path', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'opt-in diagnostic-first beta workflow for the strongest family', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'UI beta harness for logo-flat conversions', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'is the only beta conversion path', 'pipeline overview doc');
  assertIncludes(pipelineDoc, 'Branch protection required checks', 'pipeline overview doc');

  assertIncludes(readme, '### Embroidery Guardrails', 'README');
  assertIncludes(readme, 'npm run test:embroidery-guards', 'README');
  assertIncludes(readme, 'npm run test:embroidery-core-contracts', 'README');
  assertIncludes(readme, 'npm run test:embroidery-gate-b-policy', 'README');
  assertIncludes(readme, 'npx tsx scripts/manual-qa-pass.mts', 'README');
  assertIncludes(readme, 'qa-guard-summary-YYYY-MM-DD.json', 'README');
  assertIncludes(readme, 'qa-guard-trend-YYYY-MM-DD.json', 'README');
  assertIncludes(readme, 'qa-guard-trend-report-YYYY-MM-DD.txt', 'README');
  assertIncludes(readme, 'qa-guard-trend-digest-YYYY-MM-DD.txt', 'README');
  assertIncludes(readme, 'qa-family-readiness-snapshot-YYYY-MM-DD.txt', 'README');
  assertIncludes(readme, 'qa-family-readiness-delta-YYYY-MM-DD.txt', 'README');
  assertIncludes(readme, 'qa-family-readiness-scorecard-YYYY-MM-DD.txt', 'README');
  assertIncludes(readme, 'qa-family-readiness-decision-matrix-YYYY-MM-DD.txt', 'README');
  assertIncludes(readme, 'qa-family-beta-workflow-YYYY-MM-DD.txt', 'README');
  assertIncludes(readme, 'Fastest what-changed-since-last-run checkpoint', 'README');
  assertIncludes(readme, 'Quickest one-glance operational checkpoint', 'README');
  assertIncludes(readme, 'Family-level go/no-go checkpoint', 'README');
  assertIncludes(readme, 'Canonical family beta gate', 'README');
  assertIncludes(readme, 'the family readiness decision matrix is the canonical family beta gate', 'README');
  assertIncludes(readme, 'manual-review-only=no-go by design', 'README');
  assertIncludes(readme, 'logo-flat family beta path', 'README');
  assertIncludes(readme, 'opt-in diagnostic-first beta workflow for the strongest family', 'README');
  assertIncludes(readme, 'UI beta harness for logo-flat conversions', 'README');
  assertIncludes(readme, 'is the only beta conversion path', 'README');
  assertIncludes(readme, 'core-contracts', 'README');
  assertIncludes(readme, 'gate-b-policy', 'README');
  assertIncludes(readme, 'docs-contract-sync', 'README');
  assertIncludes(readme, '.github/workflows/embroidery-contracts.yml', 'README');

  assertIncludes(contributing, '## Embroidery Guardrails', 'CONTRIBUTING');
  assertIncludes(contributing, 'npm run test:embroidery-guards', 'CONTRIBUTING');
  assertIncludes(contributing, 'npm run test:embroidery-core-contracts', 'CONTRIBUTING');
  assertIncludes(contributing, 'npm run test:embroidery-gate-b-policy', 'CONTRIBUTING');
  assertIncludes(contributing, 'core-contracts', 'CONTRIBUTING');
  assertIncludes(contributing, 'gate-b-policy', 'CONTRIBUTING');
  assertIncludes(contributing, 'docs-contract-sync', 'CONTRIBUTING');
  assertIncludes(contributing, 'actions/checkout@v4', 'CONTRIBUTING');
  assertIncludes(contributing, 'actions/setup-node@v4', 'CONTRIBUTING');
  assertIncludes(contributing, 'Node 20', 'CONTRIBUTING');
  assertIncludes(contributing, 'npm ci', 'CONTRIBUTING');
  assertIncludes(contributing, '.github/workflows/embroidery-contracts.yml', 'CONTRIBUTING');
  assertIncludes(contributing, '.github/pull_request_template.md', 'CONTRIBUTING');
  assertIncludes(contributing, '.github/CODEOWNERS', 'CONTRIBUTING');

  assertIncludes(codeowners, '/scripts/verify-embroidery-contract-docs.cjs', 'CODEOWNERS');
  assertIncludes(codeowners, '/docs/embroidery-modern-pipeline.md', 'CODEOWNERS');
  assertIncludes(codeowners, '/docs/embroidery-modern-stage-contracts.md', 'CODEOWNERS');
  assertIncludes(codeowners, '/docs/embroidery-modern-option-ownership.md', 'CODEOWNERS');
  assertIncludes(codeowners, '/docs/embroidery-modern-migration-readiness.md', 'CODEOWNERS');
  assertIncludes(codeowners, '/.github/workflows/embroidery-contracts.yml', 'CODEOWNERS');
  assertIncludes(codeowners, '/.github/pull_request_template.md', 'CODEOWNERS');
  assertIncludes(codeowners, '/.github/CODEOWNERS', 'CODEOWNERS');
  assertIncludes(codeowners, '/README.md', 'CODEOWNERS');
  assertIncludes(codeowners, '/CONTRIBUTING.md', 'CODEOWNERS');
  assertIncludes(codeowners, '/package.json', 'CODEOWNERS');
  assertIncludes(codeowners, '/jest.config.ts', 'CODEOWNERS');
  assertIncludes(codeowners, '/src/__tests__/fixtures/embroidery-family-fixtures.ts', 'CODEOWNERS');
  assertIncludes(codeowners, '/src/__tests__/fixtures/embroidery-fixture-policy.test.ts', 'CODEOWNERS');
  assertIncludes(codeowners, '/src/__tests__/fixtures/embroidery-fixture-policy-runtime.test.ts', 'CODEOWNERS');
  assertIncludes(codeowners, '/src/__tests__/fixtures/embroidery-beta-readiness-policy.ts', 'CODEOWNERS');
  assertIncludes(codeowners, '/src/__tests__/fixtures/embroidery-beta-readiness-policy.test.ts', 'CODEOWNERS');

  assertIncludes(fixtureManifest, 'export const embroideryFamilyCoverageFloors', 'fixture manifest');
  assertIncludes(betaReadinessPolicy, 'export const embroideryFamilyBetaReadinessPolicy', 'beta readiness policy');

  assertNoRawEmbroiderySvgContractAttributesOutsideContract();

  assertIncludes(pullRequestTemplate, '## Embroidery Guardrails (if touching modern embroidery)', 'pull request template');
  assertIncludes(pullRequestTemplate, 'npm run test:embroidery-guards', 'pull request template');
  assertIncludes(pullRequestTemplate, 'npm run test:embroidery-core-contracts', 'pull request template');
  assertIncludes(pullRequestTemplate, 'npm run test:embroidery-gate-b-policy', 'pull request template');
  assertIncludes(pullRequestTemplate, 'core-contracts', 'pull request template');
  assertIncludes(pullRequestTemplate, 'gate-b-policy', 'pull request template');
  assertIncludes(pullRequestTemplate, 'docs-contract-sync', 'pull request template');
  assertIncludes(pullRequestTemplate, 'README.md', 'pull request template');
  assertIncludes(pullRequestTemplate, 'docs/embroidery-modern-migration-readiness.md', 'pull request template');
  assertIncludes(pullRequestTemplate, '.github/workflows/embroidery-contracts.yml', 'pull request template');

  console.log('Embroidery docs/contracts sync check passed.');
}

try {
  main();
} catch (error) {
  console.error(String(error && error.message ? error.message : error));
  process.exit(1);
}
