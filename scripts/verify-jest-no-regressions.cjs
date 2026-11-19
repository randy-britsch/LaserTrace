const fs = require('node:fs');
const path = require('node:path');

const [branchFile, baselineFile, branchRoot, baselineRoot] = process.argv.slice(2);
if (!branchFile || !baselineFile || !branchRoot || !baselineRoot) {
  throw new Error('Expected branch report, baseline report, branch root, and baseline root.');
}

function readFailures(file, root) {
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(report.testResults) || report.testResults.length === 0) {
    throw new Error(`Jest produced no test results in ${file}.`);
  }

  const failures = new Set();
  for (const suite of report.testResults) {
    const relativePath = path.relative(root, suite.name).replaceAll(path.sep, '/');
    const failedAssertions = (suite.assertionResults ?? []).filter(test => test.status === 'failed');
    for (const test of failedAssertions) {
      failures.add(`${relativePath}: ${test.fullName}`);
    }
    if (suite.status === 'failed' && failedAssertions.length === 0) {
      failures.add(`${relativePath}: suite setup or teardown failed`);
    }
  }
  return { testCount: report.numTotalTests, failures };
}

const branch = readFailures(branchFile, branchRoot);
const baseline = readFailures(baselineFile, baselineRoot);
const newFailures = [...branch.failures].filter(failure => !baseline.failures.has(failure));

console.log(`Branch: ${branch.testCount} tests, ${branch.failures.size} failures.`);
console.log(`Main baseline: ${baseline.testCount} tests, ${baseline.failures.size} failures.`);
if (newFailures.length > 0) {
  console.error(`New failures (${newFailures.length}):`);
  for (const failure of newFailures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log('No new Jest failures relative to main.');
}
