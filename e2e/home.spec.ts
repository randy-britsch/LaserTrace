import { test, expect } from '@playwright/test';

test.describe('Home page', () => {
  test('shows upload UI on initial load', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'LaserTrace' })).toBeVisible();
    await expect(page.getByText('Image tools for laser & embroidery')).toBeVisible();
    await expect(page.getByText('Turn images into designs for laser projects or embroidery.')).toBeVisible();
    await expect(page.getByText('Drop an image or embroidery file here, paste an image, or click to upload')).toBeVisible();
    await expect(page.locator('#file-input')).toHaveAttribute('accept', /\.pes,\.dst/);
    await expect(page.getByRole('button', { name: /Wildflower/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Mountain Badge/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Sailboat/ })).toBeVisible();
  });

  test('keeps laser guidance in a collapsed disclosure', async ({ page }) => {
    await page.goto('/');

    const guide = page.locator('details');
    await expect(guide.locator('summary')).toHaveText('Getting started with laser engraving');
    await expect(guide).not.toHaveAttribute('open', '');

    await guide.locator('summary').click();
    await expect(guide).toHaveAttribute('open', '');
    await expect(guide.getByText(/Test on scrap material first/)).toBeVisible();
  });

  test('imports a PES file from the combined landing page picker', async ({ page }) => {
    await page.goto('/');
    await page.locator('#file-input').setInputFiles('e2e/fixtures/embroidery-samples/14447.pes');

    await expect(page.getByText('Target Format')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Imported 14447\.pes:/)).toBeVisible({ timeout: 15000 });
  });

  test('converts the Mountain Badge sample with lettering and graphics treatment', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Mountain Badge/ }).click();

    await expect(page.getByTestId('embroidery-preview-stats')).toContainText('stitches', { timeout: 45000 });
    await expect(page.getByTestId('embroidery-blocked-preview')).toHaveCount(0);
    await expect(page.getByText('Detected type: lettering & graphics')).toBeVisible();
  });
});
