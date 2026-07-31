import { test, expect } from '@playwright/test';

test.describe('Home page', () => {
  test('shows upload UI on initial load', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'LaserTrace' })).toBeVisible();
    await expect(page.getByText('Drop an image here or click to upload')).toBeVisible();
    await expect(page.getByText('How it works')).toBeVisible();
  });

  test('shows step instructions', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByText('Upload an image (PNG, JPEG, WebP, BMP, or SVG')).toBeVisible();
    await expect(page.getByText(/Download SVG.*LightBurn/)).toBeVisible();
    await expect(page.getByText(/For embroidery: export an Ink\/Stitch SVG/)).toBeVisible();
  });
});
