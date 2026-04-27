import { test, expect } from '@playwright/test';
import path from 'path';

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/checkerboard.png');

test.describe('Settings panel', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(FIXTURE_PATH);
    // Settings is inside the Fine-Tune & Export collapsible section
    await page.getByRole('button', { name: 'Fine-Tune & Export' }).click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  });

  test('displays all setting sections', async ({ page }) => {
    await expect(page.getByText('Image Preprocessing')).toBeVisible();
    await expect(page.getByText('Vectorization')).toBeVisible();
    await expect(page.getByText('Output Dimensions')).toBeVisible();
  });

  test('displays threshold slider with default value', async ({ page }) => {
    await expect(page.getByText('Threshold', { exact: true })).toBeVisible();
    await expect(page.getByText('128')).toBeVisible();
  });

  test('displays engine and mode selectors', async ({ page }) => {
    await expect(page.getByText('Engine')).toBeVisible();
    // Option text is hidden inside <select>; verify the select has the correct value
    // selects: thresholdMode(0), algorithm(1), engine(2), mode(3)
    const engineSelect = page.locator('select').nth(2);
    await expect(engineSelect).toHaveValue('potrace');
    await expect(page.getByText('Output Mode')).toBeVisible();
  });

  test('displays toggle controls', async ({ page }) => {
    await expect(page.getByText('Edge Detection', { exact: true })).toBeVisible();
    await expect(page.getByText('Invert Colors')).toBeVisible();
  });

  test('displays dimension inputs', async ({ page }) => {
    await expect(page.getByText('Width (mm)')).toBeVisible();
    await expect(page.getByText('Height (mm)')).toBeVisible();
    await expect(page.getByText('DPI', { exact: true })).toBeVisible();
  });

  test('Reset defaults button resets slider values', async ({ page }) => {
    // Change threshold slider
    const thresholdSlider = page.getByRole('slider', { name: 'Threshold' });
    await thresholdSlider.fill('200');
    await expect(page.getByText('200')).toBeVisible();

    // Click reset
    await page.getByText('Reset defaults').click();

    // Should be back to 128
    await expect(page.getByText('128')).toBeVisible();
  });
});
