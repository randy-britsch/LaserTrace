import { test, expect } from '@playwright/test';
import path from 'path';

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/checkerboard.png');

test.describe('Embroidery export', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    const fileInput = page.locator('#file-input');
    await fileInput.setInputFiles(FIXTURE_PATH);

    // Wait for image to load
    await expect(page.locator('img[alt="Original"]')).toBeVisible({ timeout: 10000 });
  });

  // Helper to switch to embroidery mode tab
  async function switchToEmbroidery(page: import('@playwright/test').Page) {
    await page.getByRole('button', { name: /Embroidery/ }).first().click();
    await expect(page.getByText('Target Format')).toBeVisible({ timeout: 10000 });
  }

  test('Embroidery tab shows the embroidery panel', async ({ page }) => {
    await switchToEmbroidery(page);

    await expect(page.getByText('Target Format')).toBeVisible();
    await page.getByRole('link', { name: /Change embroidery image size/ }).click();
    await expect(page.getByLabel('Embroidery image width (mm)')).toBeFocused();
    await expect(page.getByText('Stitch Plan', { exact: true })).toBeVisible();
    await expect(page.getByText(/Advanced: Hoop size/)).toBeVisible();
    await expect(page.getByLabel('Hoop size')).toBeHidden();
    await page.getByText(/Advanced: Hoop size/).click();
    await expect(page.getByLabel('Hoop size')).toBeVisible();
    await expect(page.getByText('Thread Colors')).toBeVisible();
  });

  test('embroidery mode is selected by default after upload', async ({ page }) => {
    await expect(page.getByText('Target Format')).toBeVisible();
    await expect(page.getByText('Stitch Plan', { exact: true })).toBeVisible();
  });

  test('embroidery panel is hidden in laser mode', async ({ page }) => {
    await page.getByRole('button', { name: /Laser Engraving/ }).click();
    await expect(page.getByText('Target Format')).not.toBeVisible();
  });

  test('embroidery panel opens when switching to embroidery tab', async ({ page }) => {
    await switchToEmbroidery(page);

    await expect(page.getByText('Target Format')).toBeVisible();
    await expect(page.getByText('Stitch Plan', { exact: true })).toBeVisible();
    await expect(page.getByText('Direct Export')).toBeVisible();
  });

  test('downloads Ink/Stitch SVG in handoff mode', async ({ page }) => {
    await switchToEmbroidery(page);

    // Switch to handoff mode
    await page.getByText('Ink/Stitch Handoff').click();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Ink/Stitch SVG' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/-inkstitch\.svg$/);
  });

  test('shows path count after download', async ({ page }) => {
    await switchToEmbroidery(page);
    await page.getByText('Ink/Stitch Handoff').click();
    await page.getByRole('button', { name: 'Download Ink/Stitch SVG' }).click();

    await expect(page.getByText(/Ink\/Stitch handoff SVG generated with \d+ paths/)).toBeVisible();
  });

  test('changes target format and shows machine hint', async ({ page }) => {
    await switchToEmbroidery(page);

    await page.getByLabel('Target embroidery format').selectOption('dst');

    await expect(page.getByText(/Tajima and many commercial machines/)).toBeVisible();
  });

  test('switches to auto-fill stitch plan', async ({ page }) => {
    await switchToEmbroidery(page);

    await page.getByLabel('Embroidery stitch plan').selectOption('auto_fill');

    await expect(page.getByText('Max Stitch (mm)')).toBeVisible();
    await expect(page.getByText('Row Spacing (mm)')).toBeVisible();
    await expect(page.getByText('Pull Comp. (mm)')).toBeVisible();
  });

  test('offers satin coverage for all traced lines or detected thin lines', async ({ page }) => {
    await switchToEmbroidery(page);

    await page.getByLabel('Embroidery stitch plan').selectOption('satin_traced_lines');
    const coverage = page.getByLabel('Satin line coverage');
    await expect(coverage).toHaveValue('all');
    await expect(coverage.locator('option')).toHaveCount(2);
    await coverage.selectOption('thin');
    await expect(coverage).toHaveValue('thin');
  });

  test('adds and removes thread colors', async ({ page }) => {
    await switchToEmbroidery(page);

    // Wait for color tracing to finish (colors auto-detected)
    await expect(page.getByLabel('Add thread color')).toBeVisible({ timeout: 15000 });

    // Add a color
    const initialColors = await page.getByLabel(/Thread color \d+/).count();
    await page.getByLabel('Add thread color').click();
    const afterAdd = await page.getByLabel(/Thread color \d+/).count();
    expect(afterAdd).toBe(initialColors + 1);

    // Remove a color
    await page.getByLabel('Remove thread color 1').click();
    const afterRemove = await page.getByLabel(/Thread color \d+/).count();
    expect(afterRemove).toBe(initialColors);
  });

  test('shows Ink/Stitch handoff instructions', async ({ page }) => {
    await switchToEmbroidery(page);

    await page.getByText('Ink/Stitch Handoff').click();
    await expect(page.getByText(/Open it in Inkscape with Ink\/Stitch installed/)).toBeVisible();
  });

  test('shows embroidery preview in preview panel', async ({ page }) => {
    await switchToEmbroidery(page);

    // Embroidery preview should appear in the PreviewPanel
    await expect(page.getByRole('heading', { name: 'Embroidery Preview' })).toBeVisible({ timeout: 15000 });
  });

  test('downloads PES file in direct mode', async ({ page }) => {
    await switchToEmbroidery(page);

    // Should be in direct mode by default
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PES file' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.pes$/);
  });

  test('downloads DST file when DST format selected', async ({ page }) => {
    await switchToEmbroidery(page);

    await page.getByLabel('Target embroidery format').selectOption('dst');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download DST file' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.dst$/);
  });
});
