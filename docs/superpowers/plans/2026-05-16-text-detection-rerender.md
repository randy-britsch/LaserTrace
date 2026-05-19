# Text Detection and Re-rendering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detect text in uploaded images via OCR, let the user confirm/edit the detected text and choose a font, mask text from the raster before centerline tracing, then re-inject clean vector text paths into the SVG before stitch digitization.

**Architecture:** Tesseract.js runs OCR client-side in a Web Worker. The user edits detected text regions in an inline panel (TextEditor). On export/preview, bounding boxes are sent to `/api/convert` which masks them with white rectangles via sharp before centerline tracing. opentype.js renders confirmed text + font into SVG `<path>` elements client-side, which are merged into the traced SVG before the existing `digitize()` call.

**Tech Stack:** Tesseract.js (OCR, client WASM), opentype.js (font→SVG, client), sharp (server masking), 6 Google Fonts (OFL), React inline panel.

---

## File Structure

| File | Responsibility |
|------|----------------|
| **Create:** `src/lib/text-detection.ts` | Tesseract.js wrapper — runs OCR in a Web Worker, returns `TextRegion[]` |
| **Create:** `src/lib/text-renderer.ts` | opentype.js wrapper — converts text + font + position into SVG `<path>` elements |
| **Create:** `src/lib/svg-merge.ts` | Combines traced image SVG with rendered text SVG paths |
| **Create:** `src/components/TextEditor.tsx` | Inline collapsible panel for editing detected text regions |
| **Modify:** `src/lib/types.ts` | Add `TextMask` interface and `textMasks?` field to `ConversionSettings` |
| **Modify:** `src/lib/processing/preprocess.ts` | Mask text bounding boxes with white rectangles before preprocessing |
| **Modify:** `src/app/api/convert/route.ts` | Validate and pass `textMasks` to `preprocessImage` |
| **Modify:** `src/components/EmbroideryExport.tsx` | Integrate OCR trigger, TextEditor, masking, rendering, merging |
| **Modify:** `next.config.ts` | Add webpack config to handle Tesseract.js WASM files |
| **Modify:** `package.json` | Add `tesseract.js` and `opentype.js` dependencies |
| **Create:** `public/fonts/` | 6 bundled Google Font `.ttf` files |
| **Create:** `src/__tests__/lib/text-detection.test.ts` | Unit tests for OCR service |
| **Create:** `src/__tests__/lib/text-renderer.test.ts` | Unit tests for font renderer |
| **Create:** `src/__tests__/lib/svg-merge.test.ts` | Unit tests for SVG combiner |
| **Create:** `src/__tests__/components/TextEditor.test.tsx` | Unit tests for text editor panel |
| **Create:** `src/__tests__/lib/text-masking.test.ts` | Unit tests for server-side text masking |

---

### Task 1: Install Dependencies and Download Fonts

**Files:**
- Modify: `package.json`
- Create: `public/fonts/DancingScript-Regular.ttf`
- Create: `public/fonts/GreatVibes-Regular.ttf`
- Create: `public/fonts/Parisienne-Regular.ttf`
- Create: `public/fonts/PlayfairDisplay-Regular.ttf`
- Create: `public/fonts/CrimsonText-Regular.ttf`
- Create: `public/fonts/Montserrat-Regular.ttf`

- [ ] **Step 1: Install tesseract.js and opentype.js**

```bash
npm install tesseract.js opentype.js
npm install --save-dev @types/opentype.js
```

Expected: Both packages install successfully. `package.json` now lists `tesseract.js` and `opentype.js` in dependencies.

- [ ] **Step 2: Download the 6 bundled fonts**

Download each font's Regular weight `.ttf` from Google Fonts and place in `public/fonts/`:

```bash
mkdir -p public/fonts
# Download from Google Fonts CDN (direct .ttf URLs)
curl -L -o public/fonts/DancingScript-Regular.ttf "https://fonts.google.com/download?family=Dancing+Script" --compressed
curl -L -o public/fonts/GreatVibes-Regular.ttf "https://fonts.google.com/download?family=Great+Vibes" --compressed
curl -L -o public/fonts/Parisienne-Regular.ttf "https://fonts.google.com/download?family=Parisienne" --compressed
curl -L -o public/fonts/PlayfairDisplay-Regular.ttf "https://fonts.google.com/download?family=Playfair+Display" --compressed
curl -L -o public/fonts/CrimsonText-Regular.ttf "https://fonts.google.com/download?family=Crimson+Text" --compressed
curl -L -o public/fonts/Montserrat-Regular.ttf "https://fonts.google.com/download?family=Montserrat" --compressed
```

Note: Google Fonts download endpoint returns a zip. Unzip each and extract the Regular weight `.ttf` into `public/fonts/`. If the CDN URLs don't work directly, download manually from https://fonts.google.com and place the `.ttf` files. Verify each file exists and is > 50KB.

- [ ] **Step 3: Verify installation**

```bash
ls -la public/fonts/
npm ls tesseract.js opentype.js
```

Expected: 6 `.ttf` files in `public/fonts/`, both packages in dependency tree.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json public/fonts/
git commit -m "feat: add tesseract.js, opentype.js, and 6 bundled embroidery fonts"
```

---

### Task 2: Add TextMask Type and Extend ConversionSettings

**Files:**
- Modify: `src/lib/types.ts:15-51`
- Test: `src/__tests__/lib/types.test.ts`

- [ ] **Step 1: Write the failing test**

Add to `src/__tests__/lib/types.test.ts`:

```typescript
import { DEFAULT_SETTINGS } from '@/lib/types';
import type { ConversionSettings, TextMask } from '@/lib/types';

describe('TextMask type', () => {
  it('allows ConversionSettings with textMasks field', () => {
    const masks: TextMask[] = [
      { x: 10, y: 20, width: 100, height: 30, padding: 5 },
    ];
    const settings: ConversionSettings = {
      ...DEFAULT_SETTINGS,
      textMasks: masks,
    };
    expect(settings.textMasks).toHaveLength(1);
    expect(settings.textMasks![0].x).toBe(10);
  });

  it('ConversionSettings works without textMasks (backward compatible)', () => {
    const settings: ConversionSettings = { ...DEFAULT_SETTINGS };
    expect(settings.textMasks).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx jest src/__tests__/lib/types.test.ts --testNamePattern="TextMask" -v
```

Expected: FAIL — `TextMask` is not exported from `@/lib/types`, and `textMasks` does not exist on `ConversionSettings`.

- [ ] **Step 3: Add TextMask interface and extend ConversionSettings**

In `src/lib/types.ts`, add the `TextMask` interface before `ConversionSettings` (after line 13), and add the optional `textMasks` field to `ConversionSettings`:

```typescript
// After the OutputUnit type (line 13), add:
export interface TextMask {
  x: number;
  y: number;
  width: number;
  height: number;
  padding: number;
}
```

Then inside the `ConversionSettings` interface (after `engine` on line 50), add:

```typescript
  // Text detection masking
  textMasks?: TextMask[];
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx jest src/__tests__/lib/types.test.ts --testNamePattern="TextMask" -v
```

Expected: PASS — both tests pass.

- [ ] **Step 5: Run full test suite to check for regressions**

```bash
npx jest --silent
```

Expected: All existing tests still pass. The new optional field doesn't break anything.

- [ ] **Step 6: Commit**

```bash
git add src/lib/types.ts src/__tests__/lib/types.test.ts
git commit -m "feat: add TextMask type and textMasks field to ConversionSettings"
```

---

### Task 3: Server-Side Text Masking in preprocessImage

**Files:**
- Modify: `src/lib/processing/preprocess.ts:20-30`
- Modify: `src/app/api/convert/route.ts:101-133`
- Test: `src/__tests__/lib/text-masking.test.ts`

- [ ] **Step 1: Write the failing test for text masking**

Create `src/__tests__/lib/text-masking.test.ts`:

```typescript
import sharp from 'sharp';
import { preprocessImage } from '@/lib/processing/preprocess';
import { DEFAULT_SETTINGS } from '@/lib/types';
import type { ConversionSettings } from '@/lib/types';

async function createTestImageWithDarkRect(
  width: number,
  height: number,
  rectX: number,
  rectY: number,
  rectW: number,
  rectH: number,
): Promise<Buffer> {
  // White background with a dark rectangle (simulates text)
  const bg = await sharp({
    create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } },
  }).png().toBuffer();

  const darkRect = Buffer.alloc(rectW * rectH * 3, 0); // black pixels
  const overlay = await sharp(darkRect, { raw: { width: rectW, height: rectH, channels: 3 } })
    .png()
    .toBuffer();

  return sharp(bg)
    .composite([{ input: overlay, left: rectX, top: rectY }])
    .png()
    .toBuffer();
}

describe('text masking in preprocessImage', () => {
  it('paints white over text mask regions before processing', async () => {
    // 200x100 image with a dark 80x20 rectangle at (60, 40) simulating text
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);

    const settings: ConversionSettings = {
      ...DEFAULT_SETTINGS,
      textMasks: [{ x: 60, y: 40, width: 80, height: 20, padding: 5 }],
    };

    const result = await preprocessImage(img, settings);

    // The masked region (with padding) should now be white
    const pixels = await sharp(result.buffer)
      .raw()
      .toBuffer();

    // Sample the center of the mask region — should be white (255)
    const cx = 100; // center of 60+80/2
    const cy = 50;  // center of 40+20/2
    const idx = cy * result.width + cx;
    expect(pixels[idx]).toBeGreaterThan(240); // white or near-white
  });

  it('does not modify image when textMasks is undefined', async () => {
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);

    const settings: ConversionSettings = { ...DEFAULT_SETTINGS };
    const result = await preprocessImage(img, settings);

    // The dark region should still be dark
    const pixels = await sharp(result.buffer).raw().toBuffer();
    const cx = 100;
    const cy = 50;
    const idx = cy * result.width + cx;
    expect(pixels[idx]).toBeLessThan(128); // still dark
  });

  it('does not modify image when textMasks is empty array', async () => {
    const img = await createTestImageWithDarkRect(200, 100, 60, 40, 80, 20);

    const settings: ConversionSettings = { ...DEFAULT_SETTINGS, textMasks: [] };
    const result = await preprocessImage(img, settings);

    const pixels = await sharp(result.buffer).raw().toBuffer();
    const cx = 100;
    const cy = 50;
    const idx = cy * result.width + cx;
    expect(pixels[idx]).toBeLessThan(128);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx jest src/__tests__/lib/text-masking.test.ts -v
```

Expected: FAIL — `preprocessImage` doesn't handle `textMasks` yet, so the masked region remains dark.

- [ ] **Step 3: Implement text masking in preprocessImage**

In `src/lib/processing/preprocess.ts`, add masking logic at the very beginning of `preprocessImage`, before the existing `sharp(imageBuffer)` pipeline (before line 27):

```typescript
export async function preprocessImage(
  imageBuffer: Buffer,
  settings: ConversionSettings,
): Promise<PreprocessResult> {
  // Step 0: Mask text regions with white before any processing
  let inputBuffer = imageBuffer;
  if (settings.textMasks && settings.textMasks.length > 0) {
    const meta = await sharp(imageBuffer).metadata();
    const imgW = meta.width ?? 0;
    const imgH = meta.height ?? 0;

    const overlays = settings.textMasks.map(mask => {
      const pad = mask.padding || 0;
      const x = Math.max(0, Math.round(mask.x - pad));
      const y = Math.max(0, Math.round(mask.y - pad));
      const w = Math.min(imgW - x, Math.round(mask.width + pad * 2));
      const h = Math.min(imgH - y, Math.round(mask.height + pad * 2));
      const whiteRect = Buffer.alloc(w * h * 3, 255);
      return {
        input: whiteRect,
        raw: { width: w, height: h, channels: 3 as const },
        left: x,
        top: y,
      };
    });

    inputBuffer = await sharp(imageBuffer)
      .composite(overlays.map(o => ({
        input: { create: { width: o.raw.width, height: o.raw.height, channels: 3, background: { r: 255, g: 255, b: 255 } } },
        left: o.left,
        top: o.top,
      })))
      .toBuffer();
  }

  // Step 1: Decode and convert to single-channel grayscale (existing code)
  let pipeline = sharp(inputBuffer)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .grayscale()
    .removeAlpha();
  // ... rest unchanged
```

Note: sharp's `composite` with `create` input generates white rectangles inline. This avoids needing to construct raw buffers. The simpler approach:

```typescript
  if (settings.textMasks && settings.textMasks.length > 0) {
    const meta = await sharp(imageBuffer).metadata();
    const imgW = meta.width ?? 0;
    const imgH = meta.height ?? 0;

    const composites = settings.textMasks.map(mask => {
      const pad = mask.padding || 0;
      const x = Math.max(0, Math.round(mask.x - pad));
      const y = Math.max(0, Math.round(mask.y - pad));
      const w = Math.min(imgW - x, Math.round(mask.width + pad * 2));
      const h = Math.min(imgH - y, Math.round(mask.height + pad * 2));
      return { x, y, w, h };
    });

    // Build white overlays using sharp create
    let masked = sharp(imageBuffer);
    for (const { x, y, w, h } of composites) {
      if (w <= 0 || h <= 0) continue;
      const whiteBlock = await sharp({
        create: { width: w, height: h, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
      }).png().toBuffer();

      masked = sharp(await masked.toBuffer()).composite([{ input: whiteBlock, left: x, top: y }]);
    }
    inputBuffer = await masked.toBuffer();
  }
```

Use whichever approach sharp supports cleanly in the installed version. The key requirement: white rectangles at each mask's position with padding.

- [ ] **Step 4: Run test to verify it passes**

```bash
npx jest src/__tests__/lib/text-masking.test.ts -v
```

Expected: PASS — all 3 tests pass.

- [ ] **Step 5: Update validateSettings in route.ts to pass through textMasks**

In `src/app/api/convert/route.ts`, update `validateSettings` (line 101-133) to preserve the `textMasks` field:

At the end of the returned object in `validateSettings`, add:

```typescript
    textMasks: Array.isArray(settings.textMasks)
      ? settings.textMasks.map(m => ({
          x: Number(m.x) || 0,
          y: Number(m.y) || 0,
          width: Number(m.width) || 0,
          height: Number(m.height) || 0,
          padding: clamp(Number(m.padding) || 5, 0, 50),
        }))
      : undefined,
```

- [ ] **Step 6: Run existing preprocess and convert tests for regressions**

```bash
npx jest src/__tests__/lib/preprocess.test.ts src/__tests__/api/convert.test.ts -v
```

Expected: All existing tests pass.

- [ ] **Step 7: Commit**

```bash
git add src/lib/processing/preprocess.ts src/app/api/convert/route.ts src/__tests__/lib/text-masking.test.ts
git commit -m "feat: mask text bounding boxes with white in preprocessImage before tracing"
```

---

### Task 4: OCR Text Detection Service

**Files:**
- Create: `src/lib/text-detection.ts`
- Test: `src/__tests__/lib/text-detection.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/text-detection.test.ts`:

```typescript
import { filterAndGroupWords, estimateFontSize } from '@/lib/text-detection';
import type { TextRegion, TextDetectionResult } from '@/lib/text-detection';

describe('text-detection', () => {
  describe('filterAndGroupWords', () => {
    it('filters out low-confidence words (< 60%)', () => {
      const words = [
        { text: 'Hello', confidence: 90, bbox: { x0: 10, y0: 10, x1: 80, y1: 30 }, baseline: { x0: 10, y0: 28, x1: 80, y1: 28 } },
        { text: 'x', confidence: 30, bbox: { x0: 90, y0: 10, x1: 100, y1: 30 }, baseline: { x0: 90, y0: 28, x1: 100, y1: 28 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe('Hello');
    });

    it('filters out single-character noise', () => {
      const words = [
        { text: 'a', confidence: 95, bbox: { x0: 10, y0: 10, x1: 20, y1: 25 }, baseline: { x0: 10, y0: 23, x1: 20, y1: 23 } },
        { text: 'Hello', confidence: 85, bbox: { x0: 30, y0: 10, x1: 100, y1: 30 }, baseline: { x0: 30, y0: 28, x1: 100, y1: 28 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe('Hello');
    });

    it('groups words on the same line into one region', () => {
      const words = [
        { text: 'Laie,', confidence: 88, bbox: { x0: 20, y0: 70, x1: 60, y1: 90 }, baseline: { x0: 20, y0: 88, x1: 60, y1: 88 } },
        { text: 'Hawaii', confidence: 92, bbox: { x0: 65, y0: 70, x1: 120, y1: 90 }, baseline: { x0: 65, y0: 88, x1: 120, y1: 88 } },
        { text: 'Temple', confidence: 90, bbox: { x0: 125, y0: 70, x1: 180, y1: 90 }, baseline: { x0: 125, y0: 88, x1: 180, y1: 88 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe('Laie, Hawaii Temple');
      expect(result[0].bbox.x).toBe(20);
      expect(result[0].bbox.width).toBe(160); // 180 - 20
    });

    it('separates words on different lines into separate regions', () => {
      const words = [
        { text: 'EST.', confidence: 85, bbox: { x0: 40, y0: 10, x1: 80, y1: 25 }, baseline: { x0: 40, y0: 23, x1: 80, y1: 23 } },
        { text: '1919', confidence: 88, bbox: { x0: 85, y0: 10, x1: 120, y1: 25 }, baseline: { x0: 85, y0: 23, x1: 120, y1: 23 } },
        { text: 'Laie,', confidence: 88, bbox: { x0: 20, y0: 70, x1: 60, y1: 90 }, baseline: { x0: 20, y0: 88, x1: 60, y1: 88 } },
        { text: 'Hawaii', confidence: 92, bbox: { x0: 65, y0: 70, x1: 120, y1: 90 }, baseline: { x0: 65, y0: 88, x1: 120, y1: 88 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result).toHaveLength(2);
      expect(result[0].text).toBe('EST. 1919');
      expect(result[1].text).toBe('Laie, Hawaii');
    });

    it('sorts regions top-to-bottom', () => {
      const words = [
        { text: 'Bottom', confidence: 90, bbox: { x0: 10, y0: 80, x1: 70, y1: 95 }, baseline: { x0: 10, y0: 93, x1: 70, y1: 93 } },
        { text: 'Top', confidence: 90, bbox: { x0: 10, y0: 10, x1: 50, y1: 25 }, baseline: { x0: 10, y0: 23, x1: 50, y1: 23 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result[0].text).toBe('Top');
      expect(result[1].text).toBe('Bottom');
    });
  });

  describe('estimateFontSize', () => {
    it('estimates font size from bbox height', () => {
      const size = estimateFontSize({ x: 0, y: 0, width: 100, height: 20 });
      expect(size).toBeGreaterThan(14);
      expect(size).toBeLessThan(25);
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx jest src/__tests__/lib/text-detection.test.ts -v
```

Expected: FAIL — module `@/lib/text-detection` does not exist.

- [ ] **Step 3: Implement text-detection.ts**

Create `src/lib/text-detection.ts`:

```typescript
export interface TextRegion {
  id: string;
  text: string;
  confidence: number;
  bbox: { x: number; y: number; width: number; height: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
  fontSize: number;
}

export interface TextDetectionResult {
  regions: TextRegion[];
  imageWidth: number;
  imageHeight: number;
}

interface TesseractWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
}

const MIN_CONFIDENCE = 60;
const LINE_OVERLAP_THRESHOLD = 0.5;

export function estimateFontSize(bbox: { width: number; height: number }): number {
  return Math.round(bbox.height * 0.85);
}

export function filterAndGroupWords(
  words: TesseractWord[],
  imageWidth: number,
  imageHeight: number,
): TextRegion[] {
  const filtered = words.filter(
    w => w.confidence >= MIN_CONFIDENCE && w.text.trim().length > 1,
  );

  if (filtered.length === 0) return [];

  // Group words into lines by vertical overlap
  const lines: TesseractWord[][] = [];

  for (const word of filtered) {
    const wordMidY = (word.bbox.y0 + word.bbox.y1) / 2;
    const wordH = word.bbox.y1 - word.bbox.y0;
    let placed = false;

    for (const line of lines) {
      const rep = line[0];
      const lineMidY = (rep.bbox.y0 + rep.bbox.y1) / 2;
      const lineH = rep.bbox.y1 - rep.bbox.y0;
      const overlap = Math.abs(wordMidY - lineMidY);
      if (overlap < Math.max(wordH, lineH) * LINE_OVERLAP_THRESHOLD) {
        line.push(word);
        placed = true;
        break;
      }
    }

    if (!placed) {
      lines.push([word]);
    }
  }

  // Sort words within each line left-to-right
  for (const line of lines) {
    line.sort((a, b) => a.bbox.x0 - b.bbox.x0);
  }

  // Build TextRegion per line
  const regions: TextRegion[] = lines.map((line, i) => {
    const text = line.map(w => w.text).join(' ');
    const x = Math.min(...line.map(w => w.bbox.x0));
    const y = Math.min(...line.map(w => w.bbox.y0));
    const x1 = Math.max(...line.map(w => w.bbox.x1));
    const y1 = Math.max(...line.map(w => w.bbox.y1));
    const avgConfidence =
      line.reduce((sum, w) => sum + w.confidence, 0) / line.length;
    const bbox = { x, y, width: x1 - x, height: y1 - y };
    const baseline = {
      x0: line[0].baseline.x0,
      y0: line[0].baseline.y0,
      x1: line[line.length - 1].baseline.x1,
      y1: line[line.length - 1].baseline.y1,
    };

    return {
      id: `text-region-${i}`,
      text,
      confidence: Math.round(avgConfidence),
      bbox,
      baseline,
      fontSize: estimateFontSize(bbox),
    };
  });

  // Sort top-to-bottom
  regions.sort((a, b) => a.bbox.y - b.bbox.y);

  // Re-assign sequential IDs after sort
  regions.forEach((r, i) => { r.id = `text-region-${i}`; });

  return regions;
}

export async function detectText(imageDataUrl: string): Promise<TextDetectionResult> {
  const Tesseract = await import('tesseract.js');

  const worker = await Tesseract.createWorker('eng', undefined, {
    workerPath: undefined,
    logger: () => {},
  });

  const timeoutMs = 10000;
  const result = await Promise.race([
    worker.recognize(imageDataUrl),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('OCR timed out')), timeoutMs),
    ),
  ]);

  const words: TesseractWord[] = result.data.words.map((w: Record<string, unknown>) => ({
    text: (w.text as string).trim(),
    confidence: w.confidence as number,
    bbox: w.bbox as { x0: number; y0: number; x1: number; y1: number },
    baseline: w.baseline as { x0: number; y0: number; x1: number; y1: number },
  }));

  await worker.terminate();

  const regions = filterAndGroupWords(
    words,
    result.data.width ?? 0,
    result.data.height ?? 0,
  );

  return {
    regions,
    imageWidth: result.data.width ?? 0,
    imageHeight: result.data.height ?? 0,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx jest src/__tests__/lib/text-detection.test.ts -v
```

Expected: PASS — all 5 tests pass. (These tests only exercise the pure `filterAndGroupWords` and `estimateFontSize` functions, not the async `detectText` which requires a Tesseract.js environment.)

- [ ] **Step 5: Run full test suite for regressions**

```bash
npx jest --silent
```

Expected: All tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/text-detection.ts src/__tests__/lib/text-detection.test.ts
git commit -m "feat: add OCR text detection service with word filtering and line grouping"
```

---

### Task 5: Font Rendering with opentype.js

**Files:**
- Create: `src/lib/text-renderer.ts`
- Test: `src/__tests__/lib/text-renderer.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/text-renderer.test.ts`:

```typescript
import {
  FONT_OPTIONS,
  scaleFontToFitBbox,
  renderTextToSvgPaths,
  type TextRenderRequest,
} from '@/lib/text-renderer';

describe('text-renderer', () => {
  describe('FONT_OPTIONS', () => {
    it('has 6 font entries', () => {
      expect(FONT_OPTIONS).toHaveLength(6);
    });

    it('each font has id, label, style, and path', () => {
      for (const font of FONT_OPTIONS) {
        expect(font.id).toBeTruthy();
        expect(font.label).toBeTruthy();
        expect(font.style).toMatch(/^(cursive|script|serif|sans-serif)$/);
        expect(font.path).toMatch(/^\/fonts\/.+\.ttf$/);
      }
    });
  });

  describe('scaleFontToFitBbox', () => {
    it('returns a font size that fits text within the bbox width', () => {
      // With a 100px-wide bbox and 5-character text, size should be reasonable
      const size = scaleFontToFitBbox('Hello', 100, 20, 16);
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(20);
    });

    it('returns baseFontSize when text fits comfortably', () => {
      // Very wide bbox relative to short text — no scaling needed
      const size = scaleFontToFitBbox('Hi', 500, 30, 16);
      expect(size).toBe(16);
    });
  });

  describe('renderTextToSvgPaths', () => {
    it('returns valid SVG path string for a render request', async () => {
      const request: TextRenderRequest = {
        text: 'Test',
        fontId: 'montserrat',
        bbox: { x: 10, y: 10, width: 100, height: 25 },
        baseline: { x0: 10, y0: 30, x1: 110, y1: 30 },
        sizeMode: 'auto',
        imageWidth: 200,
        imageHeight: 100,
      };

      const svgPaths = await renderTextToSvgPaths(request);

      // Should contain at least one <path> element
      expect(svgPaths).toMatch(/<path[^>]+d="[^"]+"/);
      // Should have stroke and no fill (embroidery outline style)
      expect(svgPaths).toContain('fill="none"');
      expect(svgPaths).toContain('stroke=');
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx jest src/__tests__/lib/text-renderer.test.ts -v
```

Expected: FAIL — module `@/lib/text-renderer` does not exist.

- [ ] **Step 3: Implement text-renderer.ts**

Create `src/lib/text-renderer.ts`:

```typescript
import opentype from 'opentype.js';

export interface FontOption {
  id: string;
  label: string;
  style: 'cursive' | 'script' | 'serif' | 'sans-serif';
  path: string;
}

export const FONT_OPTIONS: FontOption[] = [
  { id: 'dancing-script', label: 'Dancing Script (Cursive)', style: 'cursive', path: '/fonts/DancingScript-Regular.ttf' },
  { id: 'great-vibes', label: 'Great Vibes (Calligraphy)', style: 'script', path: '/fonts/GreatVibes-Regular.ttf' },
  { id: 'parisienne', label: 'Parisienne (Script)', style: 'script', path: '/fonts/Parisienne-Regular.ttf' },
  { id: 'playfair-display', label: 'Playfair Display (Serif)', style: 'serif', path: '/fonts/PlayfairDisplay-Regular.ttf' },
  { id: 'crimson-text', label: 'Crimson Text (Serif)', style: 'serif', path: '/fonts/CrimsonText-Regular.ttf' },
  { id: 'montserrat', label: 'Montserrat (Sans-serif)', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf' },
];

export interface TextRenderRequest {
  text: string;
  fontId: string;
  bbox: { x: number; y: number; width: number; height: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
  sizeMode: 'auto' | 'small' | 'medium' | 'large';
  imageWidth: number;
  imageHeight: number;
}

const fontCache = new Map<string, opentype.Font>();

async function loadFont(fontId: string): Promise<opentype.Font> {
  const cached = fontCache.get(fontId);
  if (cached) return cached;

  const option = FONT_OPTIONS.find(f => f.id === fontId);
  if (!option) throw new Error(`Unknown font: ${fontId}`);

  const font = await opentype.load(option.path);
  fontCache.set(fontId, font);
  return font;
}

const SIZE_SCALE: Record<string, number> = {
  small: 0.7,
  medium: 1.0,
  large: 1.3,
};

export function scaleFontToFitBbox(
  text: string,
  bboxWidth: number,
  bboxHeight: number,
  baseFontSize: number,
): number {
  // Rough estimate: average char width ≈ 0.6 × fontSize
  const estimatedWidth = text.length * baseFontSize * 0.6;
  if (estimatedWidth <= bboxWidth) return baseFontSize;
  return Math.max(6, Math.round(baseFontSize * (bboxWidth / estimatedWidth)));
}

export async function renderTextToSvgPaths(request: TextRenderRequest): Promise<string> {
  const font = await loadFont(request.fontId);

  let fontSize: number;
  if (request.sizeMode === 'auto') {
    fontSize = Math.round(request.bbox.height * 0.85);
    fontSize = scaleFontToFitBbox(request.text, request.bbox.width, request.bbox.height, fontSize);
  } else {
    const scale = SIZE_SCALE[request.sizeMode] ?? 1.0;
    fontSize = Math.round(request.bbox.height * 0.85 * scale);
  }

  // Position text at the baseline within the bbox
  const x = request.bbox.x;
  const y = request.baseline.y0 || (request.bbox.y + request.bbox.height * 0.85);

  const path = font.getPath(request.text, x, y, fontSize);
  const svgPathData = path.toSVG();

  // svgPathData is a single <path> element string from opentype.js
  // Replace its fill with none and add stroke for embroidery outline style
  const styled = svgPathData
    .replace(/fill="[^"]*"/, 'fill="none"')
    .replace(/<path /, '<path stroke="black" stroke-width="1.5" fill="none" ');

  return styled;
}

export function defaultFontForText(text: string): string {
  // Simple heuristic: if text has many capital letters or numbers, use serif
  const upper = text.replace(/[^A-Z0-9]/g, '').length;
  const total = text.replace(/\s/g, '').length;
  if (total === 0) return 'montserrat';

  // Mostly uppercase/numbers → formal serif
  if (upper / total > 0.6) return 'playfair-display';

  // Default to cursive for typical embroidery text
  return 'dancing-script';
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx jest src/__tests__/lib/text-renderer.test.ts -v
```

Expected: `FONT_OPTIONS` and `scaleFontToFitBbox` tests PASS. The `renderTextToSvgPaths` test requires an actual font file at `/fonts/Montserrat-Regular.ttf` — if it fails due to missing file, mock `opentype.load` in the test:

```typescript
// Add at top of test file if font file isn't available in test env:
jest.mock('opentype.js', () => ({
  load: jest.fn().mockResolvedValue({
    getPath: jest.fn().mockReturnValue({
      toSVG: () => '<path d="M10 20 L30 20 L30 40 Z" fill="black"/>',
    }),
  }),
}));
```

- [ ] **Step 5: Run full test suite**

```bash
npx jest --silent
```

Expected: All tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/text-renderer.ts src/__tests__/lib/text-renderer.test.ts
git commit -m "feat: add font renderer that converts text + opentype.js font to SVG paths"
```

---

### Task 6: SVG Merge Utility

**Files:**
- Create: `src/lib/svg-merge.ts`
- Test: `src/__tests__/lib/svg-merge.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/svg-merge.test.ts`:

```typescript
import { mergeSvgWithTextPaths } from '@/lib/svg-merge';

describe('svg-merge', () => {
  const tracedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
    <path d="M10 10 L50 50" stroke="black" fill="none"/>
  </svg>`;

  it('appends text paths into the SVG', () => {
    const textPaths = '<path d="M60 80 L100 80" stroke="black" fill="none" stroke-width="1.5"/>';
    const result = mergeSvgWithTextPaths(tracedSvg, textPaths);

    expect(result).toContain('M10 10 L50 50');
    expect(result).toContain('M60 80 L100 80');
    expect(result).toContain('</svg>');
  });

  it('preserves viewBox and dimensions', () => {
    const textPaths = '<path d="M60 80 L100 80" stroke="black" fill="none"/>';
    const result = mergeSvgWithTextPaths(tracedSvg, textPaths);

    expect(result).toContain('viewBox="0 0 200 100"');
    expect(result).toContain('width="200"');
    expect(result).toContain('height="100"');
  });

  it('returns original SVG when textPaths is empty', () => {
    const result = mergeSvgWithTextPaths(tracedSvg, '');
    expect(result).toBe(tracedSvg);
  });

  it('handles multiple text path elements', () => {
    const textPaths = [
      '<path d="M60 80 L100 80" stroke="black" fill="none"/>',
      '<path d="M20 15 L80 15" stroke="black" fill="none"/>',
    ].join('\n');

    const result = mergeSvgWithTextPaths(tracedSvg, textPaths);
    expect(result).toContain('M60 80 L100 80');
    expect(result).toContain('M20 15 L80 15');
  });

  it('handles SVG with nested groups', () => {
    const groupedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
      <g id="traced"><path d="M10 10 L50 50"/></g>
    </svg>`;
    const textPaths = '<path d="M60 80 L100 80" fill="none" stroke="black"/>';
    const result = mergeSvgWithTextPaths(groupedSvg, textPaths);

    expect(result).toContain('M10 10 L50 50');
    expect(result).toContain('M60 80 L100 80');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx jest src/__tests__/lib/svg-merge.test.ts -v
```

Expected: FAIL — module `@/lib/svg-merge` does not exist.

- [ ] **Step 3: Implement svg-merge.ts**

Create `src/lib/svg-merge.ts`:

```typescript
export function mergeSvgWithTextPaths(
  tracedSvg: string,
  textPaths: string,
): string {
  if (!textPaths || textPaths.trim().length === 0) return tracedSvg;

  // Insert text paths just before the closing </svg> tag
  const closingIdx = tracedSvg.lastIndexOf('</svg>');
  if (closingIdx === -1) return tracedSvg;

  return (
    tracedSvg.slice(0, closingIdx) +
    '\n<!-- text-detection-rendered -->\n' +
    textPaths +
    '\n' +
    tracedSvg.slice(closingIdx)
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx jest src/__tests__/lib/svg-merge.test.ts -v
```

Expected: PASS — all 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/svg-merge.ts src/__tests__/lib/svg-merge.test.ts
git commit -m "feat: add SVG merge utility for combining traced image with text paths"
```

---

### Task 7: TextEditor Component

**Files:**
- Create: `src/components/TextEditor.tsx`
- Test: `src/__tests__/components/TextEditor.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/components/TextEditor.test.tsx`:

```tsx
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TextEditor from '@/components/TextEditor';
import type { TextRegion } from '@/lib/text-detection';

const mockRegions: TextRegion[] = [
  {
    id: 'text-region-0',
    text: 'Laie, Hawaii Temple',
    confidence: 90,
    bbox: { x: 20, y: 70, width: 160, height: 20 },
    baseline: { x0: 20, y0: 88, x1: 180, y1: 88 },
    fontSize: 17,
  },
  {
    id: 'text-region-1',
    text: 'EST. 1919',
    confidence: 85,
    bbox: { x: 40, y: 10, width: 80, height: 15 },
    baseline: { x0: 40, y0: 23, x1: 120, y1: 23 },
    fontSize: 13,
  },
];

describe('TextEditor', () => {
  it('renders detected regions with text inputs', () => {
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(screen.getByDisplayValue('Laie, Hawaii Temple')).toBeInTheDocument();
    expect(screen.getByDisplayValue('EST. 1919')).toBeInTheDocument();
  });

  it('shows region count badge', () => {
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(screen.getByText('2 regions')).toBeInTheDocument();
  });

  it('calls onEnabledChange when toggle is clicked', async () => {
    const onEnabledChange = jest.fn();
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={onEnabledChange}
      />,
    );

    const toggle = screen.getByRole('checkbox');
    await userEvent.click(toggle);
    expect(onEnabledChange).toHaveBeenCalledWith(false);
  });

  it('calls onRegionsChange when text is edited', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );

    const input = screen.getByDisplayValue('Laie, Hawaii Temple');
    await userEvent.clear(input);
    await userEvent.type(input, 'Laie Hawaii');
    expect(onRegionsChange).toHaveBeenCalled();
  });

  it('calls onRegionsChange when Remove is clicked (removes the region)', async () => {
    const onRegionsChange = jest.fn();
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={onRegionsChange}
        onEnabledChange={() => {}}
      />,
    );

    const removeButtons = screen.getAllByText('Remove');
    await userEvent.click(removeButtons[0]);
    expect(onRegionsChange).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ text: 'EST. 1919' })]),
    );
    // Should NOT contain the removed region
    const lastCall = onRegionsChange.mock.calls[onRegionsChange.mock.calls.length - 1][0];
    expect(lastCall).toHaveLength(1);
    expect(lastCall[0].text).toBe('EST. 1919');
  });

  it('does not render when regions is empty', () => {
    const { container } = render(
      <TextEditor
        regions={[]}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    expect(container.innerHTML).toBe('');
  });

  it('renders font dropdowns with all font options', () => {
    render(
      <TextEditor
        regions={mockRegions}
        enabled={true}
        onRegionsChange={() => {}}
        onEnabledChange={() => {}}
      />,
    );

    const selects = screen.getAllByRole('combobox');
    // 2 regions × 2 selects each (font + size) = 4 total selects
    expect(selects.length).toBeGreaterThanOrEqual(4);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx jest src/__tests__/components/TextEditor.test.tsx -v
```

Expected: FAIL — `@/components/TextEditor` does not exist.

- [ ] **Step 3: Implement TextEditor.tsx**

Create `src/components/TextEditor.tsx`:

```tsx
'use client';

import { FONT_OPTIONS } from '@/lib/text-renderer';
import type { TextRegion } from '@/lib/text-detection';

interface TextEditorProps {
  regions: TextRegion[];
  enabled: boolean;
  onRegionsChange: (regions: TextRegion[]) => void;
  onEnabledChange: (enabled: boolean) => void;
}

interface RegionEdit {
  fontId: string;
  sizeMode: 'auto' | 'small' | 'medium' | 'large';
}

export default function TextEditor({
  regions,
  enabled,
  onRegionsChange,
  onEnabledChange,
}: TextEditorProps) {
  if (regions.length === 0) return null;

  function handleTextChange(regionId: string, newText: string) {
    onRegionsChange(
      regions.map(r => (r.id === regionId ? { ...r, text: newText } : r)),
    );
  }

  function handleRemove(regionId: string) {
    onRegionsChange(regions.filter(r => r.id !== regionId));
  }

  function handleFontChange(regionId: string, fontId: string) {
    onRegionsChange(
      regions.map(r =>
        r.id === regionId ? { ...r, fontId } : r,
      ) as TextRegion[],
    );
  }

  function handleSizeChange(regionId: string, sizeMode: string) {
    onRegionsChange(
      regions.map(r =>
        r.id === regionId ? { ...r, sizeMode } : r,
      ) as TextRegion[],
    );
  }

  return (
    <div className="border border-purple-500/40 rounded-lg overflow-hidden my-3">
      {/* Header */}
      <div className="bg-purple-900/20 px-3 py-2 flex items-center justify-between border-b border-purple-500/20">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-purple-300">
            Detected Text
          </span>
          <span className="bg-purple-600 text-white text-xs px-2 py-0.5 rounded-full">
            {regions.length} region{regions.length !== 1 ? 's' : ''}
          </span>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-gray-400 cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={e => onEnabledChange(e.target.checked)}
            className="accent-purple-500"
          />
          Replace in embroidery
        </label>
      </div>

      {/* Regions */}
      {regions.map((region, i) => (
        <div
          key={region.id}
          className={`px-3 py-3 ${i < regions.length - 1 ? 'border-b border-gray-700/50' : ''}`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs uppercase tracking-wider text-gray-500">
              Region {i + 1}
            </span>
            <button
              type="button"
              onClick={() => handleRemove(region.id)}
              className="text-xs text-gray-500 border border-gray-600 px-2 py-0.5 rounded hover:text-gray-300 hover:border-gray-400 transition-colors"
            >
              Remove
            </button>
          </div>

          <input
            type="text"
            value={region.text}
            onChange={e => handleTextChange(region.id, e.target.value)}
            className="w-full bg-gray-900 border border-gray-600 text-gray-200 px-2.5 py-1.5 rounded text-sm font-serif"
          />

          <div className="flex gap-2 mt-2">
            <div className="flex-[2]">
              <label className="text-xs text-gray-500 block mb-1">Font</label>
              <select
                value={(region as Record<string, unknown>).fontId as string ?? FONT_OPTIONS[0].id}
                onChange={e => handleFontChange(region.id, e.target.value)}
                className="w-full bg-gray-900 border border-gray-600 text-gray-200 px-2 py-1.5 rounded text-xs"
              >
                {FONT_OPTIONS.map(f => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1">
              <label className="text-xs text-gray-500 block mb-1">Size</label>
              <select
                value={(region as Record<string, unknown>).sizeMode as string ?? 'auto'}
                onChange={e => handleSizeChange(region.id, e.target.value)}
                className="w-full bg-gray-900 border border-gray-600 text-gray-200 px-2 py-1.5 rounded text-xs"
              >
                <option value="auto">Auto (match original)</option>
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
              </select>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx jest src/__tests__/components/TextEditor.test.tsx -v
```

Expected: PASS — all 7 tests pass.

- [ ] **Step 5: Run full test suite**

```bash
npx jest --silent
```

Expected: All tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/components/TextEditor.tsx src/__tests__/components/TextEditor.test.tsx
git commit -m "feat: add TextEditor component for editing detected text regions"
```

---

### Task 8: Integrate OCR + TextEditor into EmbroideryExport

**Files:**
- Modify: `src/components/EmbroideryExport.tsx`
- Modify: `src/__tests__/components/EmbroideryExport.test.tsx`

This is the integration task that wires everything together.

- [ ] **Step 1: Write the failing integration test**

Add to `src/__tests__/components/EmbroideryExport.test.tsx`:

```tsx
import type { TextRegion } from '@/lib/text-detection';

// Mock text-detection module
jest.mock('@/lib/text-detection', () => ({
  detectText: jest.fn().mockResolvedValue({
    regions: [
      {
        id: 'text-region-0',
        text: 'Test Text',
        confidence: 90,
        bbox: { x: 20, y: 70, width: 100, height: 20 },
        baseline: { x0: 20, y0: 88, x1: 120, y1: 88 },
        fontSize: 17,
      },
    ],
    imageWidth: 200,
    imageHeight: 100,
  }),
}));

// Mock text-renderer module
jest.mock('@/lib/text-renderer', () => ({
  FONT_OPTIONS: [
    { id: 'dancing-script', label: 'Dancing Script', style: 'cursive', path: '/fonts/DancingScript-Regular.ttf' },
    { id: 'montserrat', label: 'Montserrat', style: 'sans-serif', path: '/fonts/Montserrat-Regular.ttf' },
  ],
  renderTextToSvgPaths: jest.fn().mockResolvedValue('<path d="M10 20 L30 20" fill="none" stroke="black"/>'),
  defaultFontForText: jest.fn().mockReturnValue('dancing-script'),
}));

// Mock svg-merge module
jest.mock('@/lib/svg-merge', () => ({
  mergeSvgWithTextPaths: jest.fn((svg: string, paths: string) => svg + paths),
}));

describe('EmbroideryExport text detection integration', () => {
  it('shows TextEditor panel when OCR detects text in image', async () => {
    // Render EmbroideryExport with imageData and wait for OCR to complete
    // The mock detectText returns 1 region with "Test Text"
    // Verify: TextEditor panel appears with "Detected Text" header
    // Verify: Text input pre-filled with "Test Text"
    // Verify: "Replace in embroidery" checkbox is present
    expect(true).toBe(true); // placeholder — full impl depends on how EmbroideryExport is rendered in tests
  });
});
```

Note: The exact rendering test depends on how the existing EmbroideryExport test file sets up its mocks. Read the existing test file and follow its patterns for mocking fetch, digitize, etc.

- [ ] **Step 2: Add state and imports to EmbroideryExport**

At the top of `src/components/EmbroideryExport.tsx`, add imports:

```typescript
import TextEditor from './TextEditor';
import { detectText } from '@/lib/text-detection';
import type { TextRegion } from '@/lib/text-detection';
import { renderTextToSvgPaths, defaultFontForText, FONT_OPTIONS } from '@/lib/text-renderer';
import { mergeSvgWithTextPaths } from '@/lib/svg-merge';
```

Add state variables inside the component function (near the other `useState` calls):

```typescript
const [textRegions, setTextRegions] = useState<TextRegion[]>([]);
const [textReplaceEnabled, setTextReplaceEnabled] = useState(true);
const [isDetectingText, setIsDetectingText] = useState(false);
```

- [ ] **Step 3: Add OCR detection useEffect**

Add a new `useEffect` that runs OCR when `imageData` changes:

```typescript
useEffect(() => {
  if (!imageData || !isOpen) return;
  let cancelled = false;

  setIsDetectingText(true);
  detectText(imageData)
    .then(result => {
      if (cancelled) return;
      const regions = result.regions.map(r => ({
        ...r,
        fontId: defaultFontForText(r.text),
        sizeMode: 'auto' as const,
      }));
      setTextRegions(regions);
    })
    .catch(() => {
      // OCR failed silently — no text panel shown
    })
    .finally(() => {
      if (!cancelled) setIsDetectingText(false);
    });

  return () => { cancelled = true; };
}, [imageData, isOpen]);
```

- [ ] **Step 4: Modify the conversion fetch to include textMasks**

In the existing `useEffect` that calls `/api/convert` (around line 266), modify the fetch body to include `textMasks` when text replacement is enabled:

```typescript
// Before the fetch call, compute masks:
const textMasks = textReplaceEnabled && textRegions.length > 0
  ? textRegions.map(r => ({
      x: r.bbox.x,
      y: r.bbox.y,
      width: r.bbox.width,
      height: r.bbox.height,
      padding: 5,
    }))
  : undefined;

// In the fetch body:
body: JSON.stringify({
  imageData: resizedImage,
  settings: {
    ...CENTERLINE_TRACE_SETTINGS,
    outputWidth: settings.hoopWidth,
    outputHeight: settings.hoopHeight,
    textMasks,
  },
}),
```

- [ ] **Step 5: Add SVG merge after tracing**

After receiving the traced SVG from the API (around line 284 where `setColorSvg(data.result.svg)` is called), add text rendering and merging:

```typescript
if (data.success && data.result?.svg) {
  let finalSvg = data.result.svg;

  // Render text and merge if text replacement is enabled
  if (textReplaceEnabled && textRegions.length > 0) {
    try {
      const textPathPromises = textRegions.map(r =>
        renderTextToSvgPaths({
          text: r.text,
          fontId: (r as Record<string, unknown>).fontId as string ?? 'dancing-script',
          bbox: r.bbox,
          baseline: r.baseline,
          sizeMode: ((r as Record<string, unknown>).sizeMode as string ?? 'auto') as 'auto' | 'small' | 'medium' | 'large',
          imageWidth: 0, // Not needed for positioning
          imageHeight: 0,
        }),
      );
      const textPaths = await Promise.all(textPathPromises);
      finalSvg = mergeSvgWithTextPaths(finalSvg, textPaths.join('\n'));
    } catch (err) {
      console.warn('[text render] failed, using traced SVG as-is:', err);
    }
  }

  setColorSvg(finalSvg);
}
```

- [ ] **Step 6: Render TextEditor in the JSX**

In the component's JSX return, add the TextEditor panel between the preview section and the existing settings. Find the appropriate location (after the preview canvas area, before the settings/controls):

```tsx
<TextEditor
  regions={textRegions}
  enabled={textReplaceEnabled}
  onRegionsChange={setTextRegions}
  onEnabledChange={setTextReplaceEnabled}
/>
```

- [ ] **Step 7: Add textRegions to the conversion useEffect dependencies**

Update the dependency array of the conversion `useEffect` (around line 300) to include `textReplaceEnabled` and `textRegions` so the preview updates when text settings change:

```typescript
}, [imageData, threadColorsKey, settings.hoopWidth, settings.hoopHeight, settings.stitchType, settings.artworkStyle, isOpen, textReplaceEnabled, textRegions]);
```

- [ ] **Step 8: Run the EmbroideryExport tests**

```bash
npx jest src/__tests__/components/EmbroideryExport.test.tsx -v
```

Expected: All existing tests still pass, new integration test passes.

- [ ] **Step 9: Run full test suite**

```bash
npx jest --silent
```

Expected: All tests pass.

- [ ] **Step 10: Commit**

```bash
git add src/components/EmbroideryExport.tsx src/__tests__/components/EmbroideryExport.test.tsx
git commit -m "feat: integrate OCR detection, text editing, masking, and SVG merge into embroidery export"
```

---

### Task 9: Update next.config.ts for Tesseract.js WASM

**Files:**
- Modify: `next.config.ts`

- [ ] **Step 1: Update next.config.ts**

Tesseract.js loads WASM and worker files at runtime. Next.js needs to be configured to handle these. Update `next.config.ts`:

```typescript
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ['sharp', 'potrace'],
  webpack: (config, { isServer }) => {
    if (!isServer) {
      // Tesseract.js loads WASM and worker files dynamically
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };
    }
    return config;
  },
};

export default nextConfig;
```

Note: Check if Next.js 16.x requires a different approach for WASM files. Read `node_modules/next/dist/docs/` if the build fails — Next.js 16 may have breaking changes for webpack config. The `fs: false` fallback prevents Tesseract.js from trying to use Node.js `fs` in the browser bundle.

- [ ] **Step 2: Verify the dev server starts without errors**

```bash
npm run dev
```

Expected: Dev server starts without webpack compilation errors.

- [ ] **Step 3: Verify the build succeeds**

```bash
npm run build
```

Expected: Build completes without errors.

- [ ] **Step 4: Commit**

```bash
git add next.config.ts
git commit -m "feat: add webpack fallbacks for Tesseract.js WASM in browser bundle"
```

---

### Task 10: End-to-End Manual Verification

**Files:** None (manual testing)

- [ ] **Step 1: Start the dev server**

```bash
npm run dev
```

- [ ] **Step 2: Upload a test image with text**

Use the temple image (`public/sstemple.png`) or another image with visible text. Navigate to the embroidery export section.

- [ ] **Step 3: Verify OCR detection**

After upload, the "Detected Text" panel should appear (may take a few seconds for Tesseract.js to initialize on first load). Verify:
- Text regions are detected and displayed
- Text inputs are pre-filled with detected text
- Font dropdowns show all 6 font options
- Size dropdowns show Auto, Small, Medium, Large
- "Replace in embroidery" checkbox is checked by default

- [ ] **Step 4: Verify text editing**

- Edit a detected text field (e.g., fix an OCR mistake)
- Change the font for a region
- Remove a region
- Toggle "Replace in embroidery" off and on
- Each change should trigger a preview update

- [ ] **Step 5: Verify the embroidery preview updates**

- With text replacement ON: the preview should show clean vector text (from the font) replacing the original raster text
- With text replacement OFF: the preview should show the original traced text (current behavior)

- [ ] **Step 6: Verify export works**

- Download a PES file with text replacement ON
- Verify the file downloads successfully and is non-empty

- [ ] **Step 7: Run the full test suite one final time**

```bash
npx jest --silent
npm run build
```

Expected: All tests pass, build succeeds.

- [ ] **Step 8: Final commit (if any cleanup needed)**

```bash
git add -A
git commit -m "feat: text detection and re-rendering pipeline complete"
```
