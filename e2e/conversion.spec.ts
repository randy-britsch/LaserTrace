import { test, expect } from '@playwright/test';
import path from 'path';

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/checkerboard.png');

test.describe('SVG conversion', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    const fileInput = page.locator('#file-input');
    await fileInput.setInputFiles(FIXTURE_PATH);
    await page.getByRole('button', { name: /Laser Engraving/ }).click();
    await expect(page.getByRole('button', { name: 'Trace Image' })).toBeVisible();
  });

  test('converts image to SVG and shows preview', async ({ page }) => {
    await page.getByRole('button', { name: 'Trace Image' }).click();

    // Wait for conversion to complete - Download button appears
    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeVisible({ timeout: 30000 });
  });

  test('shows stats after conversion', async ({ page }) => {
    await page.getByRole('button', { name: 'Trace Image' }).click();

    // Wait for conversion
    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeVisible({ timeout: 30000 });

    // Stats should include paths and nodes
    await expect(page.getByText(/\d+ paths/).first()).toBeVisible();
    await expect(page.getByText(/\d+ nodes/).first()).toBeVisible();
    await expect(page.getByText(/\d+ms/).first()).toBeVisible();
  });

  test('shows optimization tips for complex images', async ({ page }) => {
    await page.getByRole('button', { name: 'Trace Image' }).click();

    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeVisible({ timeout: 30000 });

    // Tips section should appear after successful conversion
    await expect(page.getByText('Optimization Tips')).toBeVisible();
  });

  test('can convert again after changing settings', async ({ page }) => {
    // First conversion
    await page.getByRole('button', { name: 'Trace Image' }).click();
    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeVisible({ timeout: 30000 });

    // Expand Fine-Tune & Export to access settings
    await page.getByRole('button', { name: 'Fine-Tune & Export' }).click();

    // Change threshold
    const thresholdSlider = page.getByRole('slider', { name: 'Threshold' });
    await thresholdSlider.fill('200');

    // Convert again
    await page.getByRole('button', { name: 'Trace Image' }).click();
    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeVisible({ timeout: 30000 });

    // Still shows stats
    await expect(page.getByText(/\d+ paths/).first()).toBeVisible();
  });

  test('fill mode produces valid SVG', async ({ page }) => {
    // Expand Fine-Tune & Export to access settings
    await page.getByRole('button', { name: 'Fine-Tune & Export' }).click();

    // Switch to fill mode (4th select: thresholdMode, algorithm, engine, mode)
    const modeSelect = page.locator('select').nth(3);
    await modeSelect.selectOption('fill');

    await page.getByRole('button', { name: 'Trace Image' }).click();
    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeVisible({ timeout: 30000 });
  });
});
