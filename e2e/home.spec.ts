import { test, expect } from '@playwright/test';

test.describe('Home page', () => {
  test('shows upload UI on initial load', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'LaserTrace' })).toBeVisible();
    await expect(page.getByText('Drop an image here, paste, or click to upload')).toBeVisible();
    await expect(page.getByText('How it works')).toBeVisible();
    await expect(page.getByRole('button', { name: /Wildflower/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Mountain Badge/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Sailboat/ })).toBeVisible();
  });

  test('shows step instructions', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByText('Upload an image (PNG, JPEG, WebP, BMP, or SVG')).toBeVisible();
    await expect(page.getByText(/Download SVG.*LightBurn/)).toBeVisible();
    await expect(page.getByText(/For embroidery: export an Ink\/Stitch SVG/)).toBeVisible();
  });

  test('converts the Mountain Badge sample as a flat logo', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Mountain Badge/ }).click();

    await expect(page.getByTestId('embroidery-preview-stats')).toContainText('stitches', { timeout: 45000 });
    await expect(page.getByTestId('embroidery-blocked-preview')).toHaveCount(0);
    await expect(page.getByText('Detected type: logo')).toBeVisible();
  });
});
