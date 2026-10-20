const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, 'tmp/floyd-simple-exact.png');
const TRACE_RESPONSE = path.join(ROOT, 'tmp/floyd-final-browser-trace-response.network-response');
const OUT_PES = path.join(ROOT, 'tmp/floyd-browser-export-live.pes');
const OUT_JSON = path.join(ROOT, 'tmp/floyd-browser-export-live.json');

async function main() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });

  await page.route('**/api/color-trace', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: fs.readFileSync(TRACE_RESPONSE, 'utf8'),
    });
  });

  const consoleMessages = [];
  page.on('console', message => consoleMessages.push(`${message.type()}: ${message.text()}`));
  page.on('pageerror', error => consoleMessages.push(`pageerror: ${error.message}`));

  await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  await page.locator('input[type="file"]').first().setInputFiles(SOURCE);

  await clickByText(page, /Embroidery/i);
  await setSelect(page, /Artwork Style/i, 'cartoon_render');
  await setSelect(page, /Stitch Type/i, 'auto_fill');
  await setSelect(page, /Target Format|Format/i, 'pes');

  await page.waitForTimeout(1000);
  const downloadPromise = page.waitForEvent('download', { timeout: 120000 });
  await clickByText(page, /Download PES file|Download PES/i);
  const download = await downloadPromise;
  const suggestedFilename = download.suggestedFilename();
  const tempPath = await download.path();
  if (!tempPath) throw new Error('Download did not produce a temp file');
  fs.copyFileSync(tempPath, OUT_PES);

  const pes = fs.readFileSync(OUT_PES);
  const meta = {
    suggestedFilename,
    outPes: path.relative(ROOT, OUT_PES),
    byteLength: pes.length,
    signature: pes.subarray(0, 8).toString('ascii'),
    consoleMessages: consoleMessages.slice(-40),
  };
  fs.writeFileSync(OUT_JSON, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(JSON.stringify(meta, null, 2));

  await browser.close();
}

async function clickByText(page, pattern) {
  const button = page.getByRole('button', { name: pattern }).first();
  if (await button.count()) {
    await button.click();
    return;
  }
  await page.getByText(pattern).first().click();
}

async function setSelect(page, labelPattern, value) {
  const labeled = page.getByLabel(labelPattern).first();
  if (await labeled.count()) {
    await labeled.selectOption(value);
    return;
  }
  const selects = await page.locator('select').all();
  for (const select of selects) {
    const options = await select.locator('option').evaluateAll(nodes => (
      nodes.map(node => ({ value: node.value, text: node.textContent || '' }))
    ));
    if (options.some(option => option.value === value)) {
      await select.selectOption(value);
      return;
    }
  }
  throw new Error(`Could not find select option ${value}`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
