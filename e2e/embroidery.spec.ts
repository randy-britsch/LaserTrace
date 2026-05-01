import { test, expect } from '@playwright/test';
import path from 'path';

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/checkerboard.png');

test.describe('Embroidery export', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(FIXTURE_PATH);

    // Convert first
    await page.getByRole('button', { name: 'Trace Image' }).click();
    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeVisible({ timeout: 30000 });
  });

  test('Embroidery Export button opens the embroidery panel', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    // The Fine-Tune & Export section should now be visible
    // and the Embroidery panel should be expanded
    await expect(page.getByText('Target Format')).toBeVisible();
    await expect(page.getByText('Stitch Plan')).toBeVisible();
    await expect(page.getByText('Hoop Width (mm)')).toBeVisible();
    await expect(page.getByText('Thread Colors')).toBeVisible();
  });

  test('embroidery panel is collapsed by default in Fine-Tune', async ({ page }) => {
    // Open Fine-Tune & Export without using the embroidery shortcut
    await page.getByRole('button', { name: 'Fine-Tune & Export' }).click();

    await expect(page.getByText('Embroidery Export (Ink/Stitch)')).toBeVisible();
    // Panel content should be collapsed
    await expect(page.getByText('Target Format')).not.toBeVisible();
  });

  test('expands embroidery panel on click within Fine-Tune', async ({ page }) => {
    await page.getByRole('button', { name: 'Fine-Tune & Export' }).click();
    await page.getByText('Embroidery Export (Ink/Stitch)').click();

    await expect(page.getByText('Target Format')).toBeVisible();
    await expect(page.getByText('Stitch Plan')).toBeVisible();
    await expect(page.getByText('Direct Export')).toBeVisible();
  });

  test('downloads Ink/Stitch SVG in handoff mode', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    // Switch to handoff mode
    await page.getByText('Ink/Stitch Handoff').click();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Ink/Stitch SVG' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/-inkstitch\.svg$/);
  });

  test('shows path count after download', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();
    await page.getByText('Ink/Stitch Handoff').click();
    await page.getByRole('button', { name: 'Download Ink/Stitch SVG' }).click();

    await expect(page.getByText(/Ink\/Stitch handoff SVG generated with \d+ paths/)).toBeVisible();
  });

  test('changes target format and shows machine hint', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    await page.getByLabel('Target embroidery format').selectOption('dst');

    await expect(page.getByText(/Tajima and many commercial machines/)).toBeVisible();
  });

  test('switches to auto-fill stitch plan', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    await page.getByLabel('Embroidery stitch plan').selectOption('auto_fill');

    await expect(page.getByText('Max Stitch (mm)')).toBeVisible();
    await expect(page.getByText('Row Spacing (mm)')).toBeVisible();
    await expect(page.getByText('Pull Comp. (mm)')).toBeVisible();
  });

  test('adds and removes thread colors', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    // Default 4 colors
    await expect(page.getByLabel('Add thread color')).toBeVisible();
    const initialColors = await page.getByLabel(/Thread color \d+/).count();
    expect(initialColors).toBe(4);

    // Add a color
    await page.getByLabel('Add thread color').click();
    const afterAdd = await page.getByLabel(/Thread color \d+/).count();
    expect(afterAdd).toBe(5);

    // Remove a color
    await page.getByLabel('Remove thread color 1').click();
    const afterRemove = await page.getByLabel(/Thread color \d+/).count();
    expect(afterRemove).toBe(4);
  });

  test('shows Ink/Stitch handoff instructions', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    await page.getByText('Ink/Stitch Handoff').click();
    await expect(page.getByText(/Open it in Inkscape with Ink\/Stitch installed/)).toBeVisible();
  });

  test('shows stitch preview in direct mode', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    // Direct export mode should be default
    await expect(page.getByText('Direct Export')).toBeVisible();
    // Stitch preview heading should appear
    await expect(page.getByRole('heading', { name: 'Stitch Preview' })).toBeVisible({ timeout: 10000 });
  });

  test('downloads PES file in direct mode', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    // Should be in direct mode by default
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PES file' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.pes$/);
  });

  test('downloads DST file when DST format selected', async ({ page }) => {
    await page.getByRole('button', { name: 'Open embroidery export' }).click();

    await page.getByLabel('Target embroidery format').selectOption('dst');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download DST file' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.dst$/);
  });
});
