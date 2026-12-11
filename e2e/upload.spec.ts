import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const FIXTURE_PATH = path.resolve(__dirname, 'fixtures/checkerboard.png');
const FIXTURE_DATA_URL = `data:image/png;base64,${fs.readFileSync(FIXTURE_PATH).toString('base64')}`;
const fixture = (name: string) => path.resolve(__dirname, `fixtures/${name}`);

test.describe('Image upload', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('transitions to editor after uploading an image', async ({ page }) => {
    const fileInput = page.locator('#file-input');
    await fileInput.setInputFiles(FIXTURE_PATH);

    // Editor state: basic actions and preview should appear
    await expect(page.getByRole('button', { name: /Laser Engraving/ })).toBeVisible();
    await expect(page.getByText('Original Image')).toBeVisible();
    await page.getByRole('button', { name: /Laser Engraving/ }).click();
    await expect(page.getByText('SVG Preview')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Trace Image' })).toBeVisible();
  });

  test('shows the original image preview', async ({ page }) => {
    const fileInput = page.locator('#file-input');
    await fileInput.setInputFiles(FIXTURE_PATH);

    const img = page.locator('img[alt="Original"]');
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', /^data:image\/png;base64,/);
  });

  test('accepts a pasted image on the landing page', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(async (imageData) => {
      const blob = await (await fetch(imageData)).blob();
      await navigator.clipboard.write([
        new ClipboardItem({ [blob.type]: blob }),
      ]);
    }, FIXTURE_DATA_URL);
    await page.locator('body').click({ position: { x: 10, y: 10 } });
    await page.keyboard.press('Control+V');

    await expect(page.getByRole('button', { name: /Laser Engraving/ })).toBeVisible();
    await expect(page.locator('img[alt="Original"]')).toHaveAttribute('src', /^data:image\/png;base64,/);
  });

  test('accepts a dropped image anywhere on the landing page', async ({ page }) => {
    await page.evaluate(async (imageData) => {
      const blob = await (await fetch(imageData)).blob();
      const file = new File([blob], 'dropped-checkerboard.png', { type: 'image/png' });
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);
      document.body.dispatchEvent(new DragEvent('dragover', {
        dataTransfer,
        bubbles: true,
        cancelable: true,
      }));
      document.body.dispatchEvent(new DragEvent('drop', {
        dataTransfer,
        bubbles: true,
        cancelable: true,
      }));
    }, FIXTURE_DATA_URL);

    await expect(page.getByRole('button', { name: /Laser Engraving/ })).toBeVisible();
    await expect(page.locator('img[alt="Original"]')).toHaveAttribute('src', /^data:image\/png;base64,/);
  });

  test('shows Reset button after upload', async ({ page }) => {
    const fileInput = page.locator('#file-input');
    await fileInput.setInputFiles(FIXTURE_PATH);

    await expect(page.getByRole('button', { name: 'Reset', exact: true })).toBeVisible();
  });

  test('accepts and normalizes native SVG shapes', async ({ page }) => {
    await page.locator('#file-input').setInputFiles(fixture('native-shapes.svg'));

    await page.getByRole('button', { name: /Laser Engraving/ }).click();
    await expect(page.getByText('SVG Preview')).toBeVisible();
    await expect(page.getByText('Upload needs attention')).not.toBeVisible();
  });

  test('routes a raster-only SVG wrapper through image tracing', async ({ page }) => {
    await page.locator('#file-input').setInputFiles(fixture('raster-wrapper.svg'));

    await page.getByRole('button', { name: /Laser Engraving/ }).click();
    await expect(page.locator('img[alt="Original"]')).toHaveAttribute('src', /^data:image\/png;base64,/);
    await expect(page.getByRole('button', { name: 'Trace Image' })).toBeVisible();
  });

  test('blocks mixed vector and raster SVG with actionable guidance', async ({ page }) => {
    await page.locator('#file-input').setInputFiles(fixture('mixed-artwork.svg'));

    const warning = page.getByRole('alert').filter({ hasText: 'Upload needs attention' });
    await expect(warning).toContainText('mixes vector artwork with embedded raster images');
    await expect(warning).toContainText('Flatten it to a PNG');
    await expect(page.getByRole('button', { name: 'Trace Image' })).not.toBeVisible();
  });

  test('blocks live SVG text and fonts with actionable guidance', async ({ page }) => {
    await page.locator('#file-input').setInputFiles(fixture('unsupported-text.svg'));

    const warning = page.getByRole('alert').filter({ hasText: 'Upload needs attention' });
    await expect(warning).toContainText('live SVG text or fonts');
    await expect(warning).toContainText('Object to Path');
    await expect(page.getByRole('button', { name: 'Trace Image' })).not.toBeVisible();
  });

  test('transitions to editor after pasting an image URL', async ({ page }) => {
    await page.route('**/api/image-url', async (route) => {
      const body = route.request().postDataJSON() as { imageUrl?: string };
      expect(body.imageUrl).toBe('https://example.com/checkerboard.png');

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          imageData: FIXTURE_DATA_URL,
          fileName: 'checkerboard.png',
          contentType: 'image/png',
        }),
      });
    });

    await page.getByLabel('Paste a public image URL').fill('https://example.com/checkerboard.png');
    await page.getByRole('button', { name: 'Use URL' }).click();

    await expect(page.getByRole('button', { name: /Laser Engraving/ })).toBeVisible();
    await expect(page.locator('img[alt="Original"]')).toHaveAttribute('src', /^data:image\/png;base64,/);
  });

  test('Reset returns to upload state', async ({ page }) => {
    const fileInput = page.locator('#file-input');
    await fileInput.setInputFiles(FIXTURE_PATH);

    await expect(page.getByText('Target Format')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (
      document.documentElement.scrollHeight > window.innerHeight
    ))).toBe(true);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Reset', exact: true }).click();

    await expect(page.getByText('Drop an image or embroidery file here, paste an image, or click to upload')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    // The Convert section heading should not be visible after reset
    await expect(page.getByRole('heading', { name: 'Convert', exact: true, level: 2 })).not.toBeVisible();
  });

  test('logo returns to upload state', async ({ page }) => {
    const fileInput = page.locator('#file-input');
    await fileInput.setInputFiles(FIXTURE_PATH);

    await expect(page.getByRole('button', { name: /Laser Engraving/ })).toBeVisible();
    await page.getByRole('link', { name: 'Reset to upload screen' }).click();

    await expect(page.getByText('Drop an image or embroidery file here, paste an image, or click to upload')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Trace Image' })).not.toBeVisible();
  });
});
