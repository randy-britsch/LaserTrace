# Text Detection and Re-rendering for Embroidery Export

**Date:** 2026-05-16
**Status:** Design

## Problem

The centerline tracing pipeline loses small typographic features — dots on i/j letters, punctuation marks, thin serifs — because they collapse during skeletonization. These features are indistinguishable from pixel noise at the binary mask level, so filtering approaches either miss the dots or introduce spurious artifacts. Text needs a fundamentally different approach than raster tracing.

## Solution

Detect text in uploaded images via OCR, let the user confirm/edit the detected text and choose a font, then mask the text from the raster before centerline tracing and re-inject it as clean vector paths rendered from the chosen font. The embroidery pipeline receives a single unified SVG with both traced artwork and vector text.

## Architecture

### Pipeline Flow

```
Image Upload
    |
    v
[1] OCR Detection (client, Tesseract.js Web Worker)
    |  -> text regions with bounding boxes, content, confidence
    v
[2] User Editing (client, inline panel in EmbroideryExport)
    |  -> confirmed text, font choice, size per region
    v
[3] Text Masking (server, /api/convert)
    |  -> white-out text bounding boxes in raster before centerline trace
    v
[4] Font Rendering (client, opentype.js)
    |  -> convert confirmed text + font to SVG <path> elements
    v
[5] SVG Merge (client, before stitch digitization)
    |  -> combine traced image SVG + text SVG paths
    v
[6] Stitch Digitization (existing pipeline, unchanged)
```

### Why This Split

- **OCR on client**: Tesseract.js runs in a Web Worker, no server load, no API latency for detection. The WASM build is ~2MB gzipped, loaded once.
- **Masking on server**: The `/api/convert` endpoint already receives the image buffer and processes it through sharp. Adding bounding-box masking (fill rectangles with white) is a trivial sharp operation before the existing preprocessing step.
- **Font rendering on client**: opentype.js converts font glyphs to SVG path data. This fits naturally on the client where the font picker and text editing live. No server round-trip for font changes.
- **Merge on client**: The existing flow already receives SVG from the API and processes it client-side through the stitch digitizer. Merging text paths into the SVG before digitization requires no pipeline changes downstream.

## Components

### 1. OCR Service (`src/lib/text-detection.ts`)

A thin wrapper around Tesseract.js that runs in a Web Worker.

**Input:** Base64 image data URL

**Output:**
```typescript
interface TextRegion {
  id: string;
  text: string;
  confidence: number;
  bbox: { x: number; y: number; width: number; height: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
  fontSize: number;    // estimated from bbox height
}

interface TextDetectionResult {
  regions: TextRegion[];
  imageWidth: number;
  imageHeight: number;
}
```

**Behavior:**
- Runs `Tesseract.recognize()` with English language data
- Groups detected words into lines/regions using Tesseract's line-level output
- Filters out low-confidence results (< 60%) and single-character noise
- Computes bounding boxes in original image coordinates
- Returns regions sorted top-to-bottom, left-to-right

**Minimum viable detection:** We target printed and clean handwritten/script text on light backgrounds. Heavily stylized, rotated, or overlapping text may not detect well — that's acceptable since the user can always disable text replacement.

### 2. Text Editor Panel (`src/components/TextEditor.tsx`)

An inline collapsible section in the EmbroideryExport component.

**Visibility:** Only renders when `textRegions.length > 0`. Collapses by default if confidence is low (< 70% average).

**Per-region controls:**
- **Text input** — editable, pre-filled with OCR result. Monospace or serif font to show exact characters.
- **Font dropdown** — curated list of 5-8 fonts (see Font Selection below). Default: best visual match based on OCR metadata (serif vs. sans-serif, script vs. block).
- **Size dropdown** — "Auto (match original)" default. Manual options: Small, Medium, Large, which scale relative to the detected bounding box.
- **Remove button** — removes this region from replacement. The original image text stays as-is for that area.

**Master toggle:** "Replace text in embroidery" checkbox at the panel header. Off = entire feature disabled, image processed as-is (current behavior). On = text regions are masked and re-rendered.

**State management:** Text regions stored in component state, initialized from OCR result. User edits update the state. On export/preview, the state feeds into the masking and rendering pipeline.

### 3. Text Masking (server-side addition to `/api/convert`)

**Request change:** The existing `ConversionSettings` gains an optional field:

```typescript
interface TextMask {
  x: number;
  y: number;
  width: number;
  height: number;
  padding: number;  // extra pixels around bbox to catch anti-aliased edges
}

// Added to ConversionSettings
textMasks?: TextMask[];
```

**Server behavior:** In `preprocessImage()`, before any other processing, if `textMasks` is present, use sharp's `composite()` to paint white rectangles over each mask region. This erases the text from the raster so the centerline trace doesn't see it.

**Padding:** Each mask gets 5px of padding around the detected bounding box to catch anti-aliased text edges and slight OCR bbox inaccuracy. The padding value is fixed — not user-configurable.

### 4. Font Rendering (`src/lib/text-renderer.ts`)

Uses opentype.js to convert text + font + position into SVG path elements.

**Input:**
```typescript
interface TextRenderRequest {
  text: string;
  fontId: string;       // key into bundled font map
  bbox: { x: number; y: number; width: number; height: number };
  baseline: { x0: number; y0: number; x1: number; y1: number };
  sizeMode: 'auto' | 'small' | 'medium' | 'large';
  imageWidth: number;
  imageHeight: number;
}
```

**Output:** SVG `<path>` elements as a string, positioned to match the original text location.

**Sizing logic:**
- **Auto:** Scale the font so the rendered text fits within the detected bounding box. Use the baseline coordinates for vertical alignment.
- **Manual sizes:** Scale relative to the bounding box height (small=0.7x, medium=1.0x, large=1.3x).

**Rendering steps:**
1. Load the font file (cached after first load)
2. Call `font.getPath(text, x, y, fontSize)` to get a Path object
3. Convert to SVG path data via `path.toSVG()`
4. Apply transforms to position within the original image coordinate space
5. Return as SVG `<path>` elements with `fill="none"` and `stroke="black"` with a stroke-width matching the traced image line weight (~1-2px). For script/cursive fonts, the glyph outline closely follows the pen stroke and produces natural-looking running stitches. For block/serif fonts, the outline traces the letter perimeter, producing a hollow letter effect — this is a valid embroidery style and acceptable for v1

### 5. SVG Merge (`src/lib/svg-merge.ts`)

Combines the traced image SVG (from API) with rendered text SVG paths.

**Logic:**
1. Parse the traced image SVG
2. Append text `<path>` elements into the SVG's root `<g>` or `<svg>` element
3. Ensure viewBox and dimensions are preserved
4. Return the combined SVG string

This combined SVG feeds into the existing `digitize()` call unchanged.

## Font Selection

Bundle 6 font files as static assets in `public/fonts/`:

| Font | Style | Good For |
|------|-------|----------|
| Dancing Script | Cursive/script | Calligraphic text like "Laie, Hawaii Temple" |
| Great Vibes | Formal calligraphy | Elegant script text |
| Parisienne | Light script | Delicate cursive |
| Playfair Display | Serif | Formal titles, dates |
| Crimson Text | Serif | Body text, subtitles |
| Montserrat | Sans-serif | Modern block text, labels |

All are Google Fonts with OFL licenses (free for bundling). Total size: ~600KB uncompressed, served as static assets from `public/fonts/`.

**Default font selection heuristic:** If Tesseract reports the text as likely serif → default to Playfair Display. If the text has flowing/connected characters (detected via character spacing analysis) → default to Dancing Script. Otherwise → Montserrat.

## Data Flow Detail

### On Image Upload (automatic)

```
ImageUpload.onImageSelected(dataUrl)
  -> page.tsx stores originalImage
  -> EmbroideryExport receives imageData prop
  -> useEffect triggers:
     1. Existing: POST to /api/convert or /api/color-trace
     2. New: detectText(imageData) via Web Worker
        -> Tesseract.recognize()
        -> filter + group into TextRegion[]
        -> setTextRegions(regions)
        -> TextEditor panel appears if regions.length > 0
```

### On Preview Update (when user edits text or toggles replacement)

```
User changes text/font/size/toggle
  -> textRegions state updates
  -> useEffect triggers re-conversion:
     1. If textReplace enabled:
        POST to /api/convert with textMasks (bbox + padding for each region)
     2. Else:
        POST to /api/convert without textMasks (current behavior)
  -> On API response (tracedSvg):
     1. If textReplace enabled:
        renderTextPaths(textRegions, fonts) -> textSvgPaths
        mergeSvg(tracedSvg, textSvgPaths) -> combinedSvg
        digitize(combinedSvg, settings) -> stitchPlan
     2. Else:
        digitize(tracedSvg, settings) -> stitchPlan (current behavior)
```

### On Export

Same as preview but generates the final machine file from the stitch plan. No additional changes needed — the downstream export pipeline (encode → writePes/writeDst) is unchanged.

## Dependencies

| Package | Purpose | Size | Where |
|---------|---------|------|-------|
| tesseract.js | OCR text detection | ~2MB WASM (loaded async) | Client |
| opentype.js | Font parsing + SVG path generation | ~200KB | Client |

Both are well-maintained, MIT/Apache licensed, and run entirely client-side.

## Error Handling

- **OCR fails or times out (>10s):** Silently skip. Text panel doesn't appear. Image processes normally.
- **OCR returns empty/low-confidence:** Panel appears collapsed with a note: "No text detected with high confidence."
- **Font file fails to load:** Fall back to rendering text as simple SVG `<text>` elements (less precise but functional).
- **opentype.js path generation fails:** Skip text replacement for that region, log warning.
- **User disables text replacement:** Everything reverts to current behavior. The textMasks field is omitted from the API request.

## Testing Strategy

- **OCR service:** Unit tests with fixture images containing known text. Verify region detection, bbox accuracy, confidence filtering.
- **Text masking:** Unit test that sharp composites white rectangles at correct coordinates. Verify masked image has white regions where text was.
- **Font rendering:** Unit test that opentype.js produces valid SVG path data for each bundled font. Verify positioning matches input bbox.
- **SVG merge:** Unit test combining a traced SVG with text paths. Verify combined SVG is valid and contains both sets of paths.
- **Integration:** E2E test uploading an image with known text, verifying the text panel appears, editing text, and verifying the combined SVG output.
- **Target:** 80%+ coverage on new modules.

## Scope Boundaries

**In scope:**
- English text detection (single language)
- Horizontal text only (no rotated/curved text)
- 6 bundled fonts
- Inline editing panel in EmbroideryExport
- Server-side text masking via white rectangles
- Client-side font rendering to SVG paths
- SVG merge before digitization

**Out of scope (future):**
- Multi-language OCR
- Rotated/curved text detection
- Font auto-matching via AI
- Custom font upload
- Text on a path (curved baselines)
- Per-character styling (mixed fonts in one region)
