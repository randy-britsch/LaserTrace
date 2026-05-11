import { test, expect } from '@playwright/test';
import path from 'path';

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/checkerboard.png');
const NONZERO_ONE_COLOR_PREVIEW = /[1-9][\d,]* stitches.*1 color/;

async function uploadAndOpenEmbroidery(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(FIXTURE_PATH);
  await expect(page.locator('img[alt="Original"]')).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: /Embroidery/ }).first().click();
  await expect(page.getByText('Target Format')).toBeVisible({ timeout: 10000 });
}

test.describe('White on White embroidery preset', () => {
  test('preset buttons show and clear pressed state', async ({ page }) => {
    await uploadAndOpenEmbroidery(page);

    const whiteOnWhite = page.getByRole('button', { name: 'White on White' });
    const goldOnWhite = page.getByRole('button', { name: 'Gold on White' });

    await expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'false');

    await whiteOnWhite.click();
    await expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'true');
    await expect(goldOnWhite).toHaveAttribute('aria-pressed', 'false');

    await goldOnWhite.click();
    await expect(whiteOnWhite).toHaveAttribute('aria-pressed', 'false');
    await expect(goldOnWhite).toHaveAttribute('aria-pressed', 'true');

    await goldOnWhite.click();
    await expect(goldOnWhite).toHaveAttribute('aria-pressed', 'false');
  });

  test('keeps full stitching by default and preserves highlight-only stitches', async ({ page }) => {
    await uploadAndOpenEmbroidery(page);

    await page.getByRole('button', { name: 'White on White' }).click();

    await expect(page.getByLabel('Highlights only')).not.toBeChecked();
    await expect(page.getByText(NONZERO_ONE_COLOR_PREVIEW).first()).toBeVisible({ timeout: 20000 });

    await page.getByLabel('Highlights only').check();

    await expect(page.getByText(NONZERO_ONE_COLOR_PREVIEW).first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/0 stitches.*0 colors/)).not.toBeVisible();
  });
});
