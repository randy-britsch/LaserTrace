import { test, expect } from '@playwright/test';
import path from 'path';

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/checkerboard.png');

test.describe('Image upload', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('transitions to editor after uploading an image', async ({ page }) => {
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(FIXTURE_PATH);

    // Editor state: basic actions and preview should appear
    await expect(page.getByRole('heading', { name: 'Convert', exact: true, level: 2 })).toBeVisible();
    await expect(page.getByText('Original Image')).toBeVisible();
    await expect(page.getByText('SVG Preview')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Convert to SVG' })).toBeVisible();
  });

  test('shows the original image preview', async ({ page }) => {
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(FIXTURE_PATH);

    const img = page.locator('img[alt="Original"]');
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', /^data:image\/png;base64,/);
  });

  test('shows Reset button after upload', async ({ page }) => {
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(FIXTURE_PATH);

    await expect(page.getByRole('button', { name: 'Reset', exact: true })).toBeVisible();
  });

  test('Reset returns to upload state', async ({ page }) => {
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(FIXTURE_PATH);

    await page.getByRole('button', { name: 'Reset', exact: true }).click();

    await expect(page.getByText('Drop an image here or click to upload')).toBeVisible();
    // The Convert section heading should not be visible after reset
    await expect(page.getByRole('heading', { name: 'Convert', exact: true, level: 2 })).not.toBeVisible();
  });
});
