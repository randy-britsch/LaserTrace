# LaserTrace

Turn any image into **clean, laser-ready SVG** files for engraving, cutting, 3D relief carving, and Ink/Stitch embroidery handoff.

Not just a simple image-to-SVG converter — LaserTrace produces optimized vectors with minimal nodes, no messy overlaps, no tiny artifacts, and correct physical sizing. Ready for LightBurn, LaserGRBL, Inkscape, direct G-code output to GRBL machines, or embroidery preparation through Ink/Stitch.

Built as a lightweight, focused alternative to Inkscape's trace bitmap — with tracing patterns adopted from Inkscape's own C++ source and implemented in TypeScript for the Next.js app.

---

## Features

- **Image Upload** – Drag-and-drop or click to upload PNG, JPG, BMP, WebP images (max 10 MB)
- **Conversion Preview** – Side-by-side comparison of original and converted SVG with quality, path, and node stats
- **Image Quality Analysis** – Scores source resolution, contrast, sharpness, and edge detail before tracing
- **Automatic Upscaling** – Conservatively upscales low-resolution sources before vectorization when it can improve trace quality
- **Multiple Trace Algorithms** – Brightness, Brightness Multi-Scan, Canny Edge, and Deep Relief
- **Engraving-Optimized Controls** – Threshold, detail, smoothing, path simplification, despeckle
- **Dual Engine Support** – Potrace (recommended) and ImageTracerJS
- **Multi-Scan Tracing** – Inkscape-style brightness sweep for grayscale layers from photos
- **Canny Edge Detection** – Dual-threshold edge extraction with Sobel gradients, non-maximum suppression, and hysteresis
- **Centerline Tracing** – Single-pass stroke paths for writing and single-line artwork
- **Engrave Modes** – Outline trace (cut), filled silhouette (engrave), high-contrast stencil, centerline
- **Despeckle / Artifact Removal** – Dedicated control to eliminate tiny noise the laser can't reproduce
- **Physical Dimensions** – Set output size in mm or inches with DPI metadata
- **Closed Path Enforcement** – Fill mode ensures all paths are closed for solid laser engraving
- **SVG Download** – Clean single-color or layered SVG compatible with LightBurn, LaserGRBL, etc.
- **G-code Export** – Convert SVG paths to GRBL-compatible G-code with configurable feed rate, travel speed, and laser power
- **Ink/Stitch Handoff** – Export embroidery-ready SVGs with hoop size, thread colors, stitch intent, and target machine format notes
- **Embroidery Format Targeting** – Prepare files for Ink/Stitch export to PES, DST, JEF, VP3, EXP, PEC, XXX, U01, and TBF
- **Full SVG Path Support** – M, L, C, Q, S, T, A, H, V, Z commands including smooth curves and elliptical arcs

---

## Quick Start

### Prerequisites

- Node.js 18+
- npm

### Installation

```bash
git clone https://github.com/randybritsch/LaserTrace.git
cd LaserTrace
npm install
```

### Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Production Build

```bash
npm run build
npm start
```

---

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── convert/route.ts     # Image → SVG conversion endpoint
│   │   ├── gcode/route.ts       # SVG → G-code endpoint
│   │   └── image-url/route.ts   # Public image URL importer
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx                 # Main application page
├── components/
│   ├── ImageUpload.tsx          # Drag-and-drop file upload
│   ├── SettingsPanel.tsx        # All conversion controls with inline help
│   ├── PreviewPanel.tsx         # Original + SVG preview with quality/stats
│   ├── GcodeExport.tsx          # G-code generation & download UI
│   └── EmbroideryExport.tsx     # Ink/Stitch handoff SVG download UI
├── lib/
│   ├── embroidery.ts            # SVG -> Ink/Stitch handoff SVG transformer
│   ├── types.ts                 # TypeScript interfaces, defaults & validation
│   └── processing/
│       ├── index.ts             # Barrel exports
│       ├── quality.ts           # Image quality scoring and auto-upscaling
│       ├── preprocess.ts        # Image preprocessing (Sharp, Canny, thresholding)
│       ├── vectorize.ts         # Bitmap → vector (Potrace/ImageTracerJS/Multi-Scan)
│       ├── optimize.ts          # SVG cleanup, deduplication & optimization
│       └── gcode.ts             # SVG → G-code with adaptive Bézier subdivision
└── types/
    └── modules.d.ts             # Type declarations for potrace/imagetracerjs
```

---

## Processing Pipeline

### 1. Quality Analysis (`quality.ts`)

Before tracing, LaserTrace measures the source image for:

- Pixel dimensions and total image area
- Contrast range
- Edge sharpness
- Edge density

If the image is too small for reliable tracing, it is upscaled with Lanczos resampling and light sharpening before preprocessing. The conversion response includes the quality score, reasons, effective dimensions, and whether upscaling was applied.

### 2. Image Preprocessing (`preprocess.ts`)

| Step | Description |
|------|-------------|
| Grayscale | Convert to single-channel grayscale |
| Smoothing | Gaussian blur for noise reduction |
| Gaussian 5×5 | Inkscape-style kernel (sum=159) for multi-layer smoothing |
| Edge Detection | Canny with Sobel gradients, non-maximum suppression, and hysteresis |
| Brightness Filter | Multi-scan brightness layer extraction with configurable floor |
| Thresholding | Binary (global) or Adaptive (local) |
| Inversion | Optional color inversion |

### 3. Vectorization (`vectorize.ts`)

Converts the preprocessed bitmap into SVG paths using:

- **Potrace** – Produces smooth Bézier curves, preferred for laser work
- **ImageTracerJS** – JavaScript-native alternative
- **Multi-Scan** – Inkscape's `traceBrightnessMulti` pattern: sweeps brightness 0.2→0.9, generates stacked layers with optional background removal
- **Deep Relief** – 4–12 named depth layers with color-coded laser hints
- **Centerline** – Uses Potrace posterize (3 steps) for single-line stroke paths

Post-processing deduplicates paths using endpoint hashing (Inkscape `writePaths` pattern).

### 4. SVG Optimization (`optimize.ts`)

- Strips unnecessary attributes and metadata
- Enforces single-color black paths for standard traces while preserving layer colors for multi-layer output
- Sets proper viewBox with mm-based dimensions
- Adds DPI metadata for downstream software

### 5. G-code Generation (`gcode.ts`)

- Parses all SVG path commands: M, L, C, Q, S, T, A, H, V, Z
- Smooth curve reflection (S/s uses last control point, T/t uses last quadratic CP)
- Full elliptical arc endpoint-to-center parameterization (A/a)
- Adaptive De Casteljau subdivision with flatness test (replaces fixed-step linearization)
- Outputs GRBL-compatible G-code (G0/G1/M4/M5)
- Skips duplicate consecutive points for cleaner output
- Flips Y-axis for CNC coordinate system

### 6. Embroidery Handoff (`embroidery.ts`)

LaserTrace does not directly digitize PES/DST/JEF files in the browser. Instead, it creates an Ink/Stitch handoff SVG:

- Fits the traced design inside a configured hoop size
- Assigns thread colors across traced paths
- Marks paths as either running stitch outlines or auto-fill shapes
- Stores target machine format metadata for PES, DST, JEF, VP3, EXP, PEC, XXX, U01, and TBF workflows
- Keeps SVG as the editable master before final export from Inkscape with Ink/Stitch

---

## Parameter Guide

### Trace Algorithms

| Algorithm | Best For | Description |
|-----------|----------|-------------|
| **Brightness** | Line art, logos, text | Standard single-threshold trace. Fast and clean |
| **Brightness Multi-Scan** | Photos, grayscale | Sweeps multiple brightness levels to build layered output |
| **Canny Edge** | Outlines, sketches | Dual-threshold edge detection for outline-only extraction |
| **Deep Relief** | 3D carving, tonal photos | Builds 4–12 color-coded depth layers with power/speed hints |

### How Each Setting Affects Engraving Quality

| Parameter | Low Value | High Value | Laser Impact |
|-----------|-----------|------------|--------------|
| **Threshold** | More black areas | More white areas | Controls how much material gets engraved |
| **Smoothing** | Preserves noise/texture | Smooth, clean lines | Higher = fewer burns on noise artifacts |
| **Detail Level** | Fewer, simpler paths | More fine detail | Lower = faster engrave, fewer small burns |
| **Path Simplification** | Precise but complex | Smooth but simplified | Higher = smoother curves, faster processing |
| **Min Feature Size** | Keeps tiny details | Removes small features | Higher = prevents laser dwelling on tiny specs |
| **Despeckle** | Minimal cleanup | Aggressive artifact removal | Removes noise and speckles the laser can't reproduce |
| **Edge Detection** | Standard tracing | Outlines only | Good for line art / outline cutting |
| **Brightness Floor** | Include dark tones | Skip dark tones | Controls the darkest brightness level traced |
| **Canny Low Threshold** | More edges detected | Fewer weak edges | Lower = catches faint edges |
| **Canny High Threshold** | More uncertain edges | Only strong edges | Higher = cleaner but fewer edges |
| **Multi-Scan Colors** | Fewer layers | More layers | More layers = finer grayscale but slower engrave |
| **Centerline** | Off (filled paths) | On (stroke paths) | Single-line output for writing/single-line art |
| **Invert** | Dark areas traced | Light areas traced | Swap engrave/skip areas |
| **Quality Upscaling** | No resize when source is sufficient | Automatic resize when source is too small | Gives the vectorizer more pixels around edges |
| **Mode: Line** | — | — | Outline / stroke – for **cutting** |
| **Mode: Fill** | — | — | Filled silhouette – for **engraving** |

### Recommended Presets

**Outline Trace (Cutting):**
- Trace: Brightness, Mode: Outline, Simplification: 7, Smoothing: 2
- Clean outlines for cutting logos, text, and shapes

**Filled Silhouette (Engraving):**
- Trace: Brightness, Mode: Filled, Threshold: 140, Despeckle: 5
- Solid area engraving for icons, badges, and high-contrast artwork

**High-Contrast Stencil:**
- Trace: Brightness, Mode: Filled, Threshold: 180+, Despeckle: 15, Simplification: 8
- Bold stencil output — push threshold to extremes for maximum contrast

**Thresholded Photo Engraving:**
- Trace: Brightness Multi-Scan, 8–12 scans, Mode: Filled, Stack layers ON
- Creates grayscale layers for variable-power engraving

**Centerline / Single-Line Writing:**
- Trace: Brightness, Centerline: ON, Mode: Outline
- Single-line stroke paths for text and pen-plotter style output

**Edge Detection / Sketches:**
- Trace: Canny, or enable Edge Detection toggle
- Extracts outlines only — ideal for sketch-style engraving

---

## G-code Settings

| Parameter | Default | Description |
|-----------|---------|-------------|
| **Feed Rate** | 1000 mm/min | Speed while engraving/cutting. Lower = deeper/darker burn |
| **Travel Speed** | 3000 mm/min | Speed for non-cutting moves (laser off) |
| **Laser Power Max** | 1000 (S-value) | GRBL S-value 0–1000. Start at 300 for testing |
| **Laser Power Min** | 0 (S-value) | Raster mode only: minimum burn power for non-white pixels. White pixels and travel moves stay off |

Output uses G90 (absolute positioning), G21 (mm units), M4/M5 (laser control). Compatible with GRBL 1.1+.

---

## Embroidery Workflow

1. Upload and trace an image.
2. Click **Embroidery Export** in the action bar (or expand **Fine-Tune & Export** and open **Embroidery Export (Ink/Stitch)**).
3. Choose a target machine format, stitch plan, hoop size, and thread colors.
4. Download the Ink/Stitch SVG.
5. Open the SVG in Inkscape with [Ink/Stitch](https://inkstitch.org/) installed.
6. Run `Extensions > Ink/Stitch > Params`, preview the stitch plan, then use `File > Save a copy...` to export PES, DST, JEF, VP3, EXP, or another machine format supported by Ink/Stitch.

Running stitch works best for outlines and sketch art. Auto-fill works best for closed filled shapes, especially when the trace output mode is set to **Filled / Silhouette**.

### Embroidery Settings

| Parameter | Default | Description |
|-----------|---------|-------------|
| **Target Format** | PES | Machine format for Ink/Stitch export (PES, DST, JEF, VP3, EXP, PEC, XXX, U01, TBF) |
| **Stitch Plan** | Running stitch | Running stitch outlines for line art; auto-fill for closed shapes |
| **Hoop Width/Height** | 100 mm | Design is scaled to fit within these hoop dimensions |
| **Thread Colors** | 4 default colors | Assign 1–12 hex colors; paths cycle through the palette |
| **Running Stitch Length** | 2.5 mm | Stitch length for running stitch outlines |
| **Max Stitch Length** | 3.0 mm | Maximum stitch length for auto-fill |
| **Row Spacing** | 0.4 mm | Distance between auto-fill rows |
| **Pull Compensation** | 0.2 mm | Compensates for fabric pull during auto-fill stitching |

---

## Testing

```bash
# Unit tests (Jest)
npm test

# Embroidery consolidation guardrails (recommended before merge)
npm run test:embroidery-guards

# Unit tests with coverage
npm run test:coverage

# End-to-end tests (Playwright)
npx playwright test

# Linting
npx eslint .

# Type checking
npx tsc --noEmit
```

### Embroidery Guardrails

- Run `npm run test:embroidery-guards` before merge when touching modern embroidery contracts, scoring, QA schema, or related docs.
- This aggregate command runs both:
    - `npm run test:embroidery-doc-contracts`
    - `npm run test:embroidery-contracts`
- Contract command composition:
    - `npm run test:embroidery-core-contracts`
    - `npm run test:embroidery-gate-b-policy`
- Manual QA guard artifact command:
    - `npx tsx scripts/manual-qa-pass.mts`
- Broader evidence step:
    - expand representative family fixtures through `src/__tests__/fixtures/embroidery-family-fixtures.ts`
    - this is evidence-governance only and does not change embroidery routing behavior
- Tiny edge-case stress step:
    - keep a small stress-edge representative set per family in the same fixture manifest/policy model
    - enforce stress floors in governance tests and score evaluation, with no routing/prepare/coordinate/writer/default-export behavior changes
- Family beta-readiness thresholds:
    - define explicit per-family thresholds in `src/__tests__/fixtures/embroidery-beta-readiness-policy.ts` (coverage floor, stress floor, allowed pipeline/bands, required-field maximum missing count, policy-drift maximum)
    - readiness snapshot/scorecard surfaces these thresholds as diagnostic governance evidence only
- Manual QA guard artifacts written by the runner:
    - `test-results/manual-qa/qa-pass-YYYY-MM-DD.json`
    - `test-results/manual-qa/qa-guard-summary-YYYY-MM-DD.json`
    - `test-results/manual-qa/qa-guard-trend-YYYY-MM-DD.json`
    - `test-results/manual-qa/qa-guard-trend-report-YYYY-MM-DD.txt`
    - `test-results/manual-qa/qa-guard-trend-digest-YYYY-MM-DD.txt`
    - `test-results/manual-qa/qa-family-readiness-snapshot-YYYY-MM-DD.txt`
    - `test-results/manual-qa/qa-family-readiness-delta-YYYY-MM-DD.txt`
    - `test-results/manual-qa/qa-family-readiness-scorecard-YYYY-MM-DD.txt`
    - `test-results/manual-qa/qa-family-readiness-decision-matrix-YYYY-MM-DD.txt`
    - `test-results/manual-qa/qa-family-beta-workflow-YYYY-MM-DD.txt`
- Quickest readiness checkpoint:
    - `test-results/manual-qa/qa-family-readiness-snapshot-YYYY-MM-DD.txt`
- Fastest what-changed-since-last-run checkpoint:
    - `test-results/manual-qa/qa-family-readiness-delta-YYYY-MM-DD.txt`
- Quickest one-glance operational checkpoint:
    - `test-results/manual-qa/qa-family-readiness-scorecard-YYYY-MM-DD.txt`
- Family-level go/no-go checkpoint:
    - `test-results/manual-qa/qa-family-readiness-decision-matrix-YYYY-MM-DD.txt`
- Canonical family beta gate:
    - the family readiness decision matrix is the canonical family beta gate and the authoritative go/no-go checkpoint per family
    - verdict legend: `beta-ready=go`, `not-yet-ready=hold`, `blocked=no-go`, `manual-review-only=no-go by design`
    - `logo-flat`, `line-art`, and `patch-illustration` are gated on thresholds plus readiness evidence; `photo-like/manual-review` stays blocked by design as `manual-review-only`
    - this is a governance interpretation only and does not change embroidery routing/prepare/coordinate/writer/default-export behavior
- logo-flat family beta path:
    - `test-results/manual-qa/qa-family-beta-workflow-YYYY-MM-DD.txt` renders an opt-in diagnostic-first beta workflow for the strongest family (`logo-flat`)
    - it reuses the canonical decision matrix verdicts as the go/no-go checkpoint; `logo-flat` is the active beta candidate only when its verdict is `beta-ready`
    - the workflow stays opt-in and diagnostic-first: `analyze -> prepare -> digitize -> coordinates -> compare -> export-debug` is for diagnostics only and the default export path is unchanged
    - no other family is promoted, and `photo-like/manual-review` stays blocked by design; this is a workflow description, not a behavior change
- UI beta harness for logo-flat conversions:
    - opt-in route `src/app/embroidery-beta/page.tsx` renders the thin `LogoFlatBetaHarness` component to test conversions end-to-end in the browser
    - it reuses the existing modern pipeline (`analyze -> prepare -> compare`) and the canonical decision matrix as the go/no-go checkpoint; it is not a new conversion engine
    - the harness is family-gated to `logo-flat` only and stays opt-in; export is unlocked only when the logo-flat beta gate verdict is `beta-ready`
    - `logo-flat` is the only beta conversion path; `line-art` and `patch-illustration` are compare-only/manual-review evidence and are never beta conversion candidates
    - non-logo examples like Floyd remain stress/compare evidence, not beta candidates; `photo-like/manual-review` stays blocked by design and the default/legacy export path is unchanged and primary
- Required branch protection checks (exact job names):
    - `core-contracts`
    - `gate-b-policy`
    - `docs-contract-sync`
- CI workflow mirror: `.github/workflows/embroidery-contracts.yml`

---

## Compatibility

### Tested Laser Software
- **LightBurn** – Full SVG import support
- **LaserGRBL** – SVG and G-code import
- **Inkscape** – SVG editing and re-export
- **gSender** – G-code execution

### Output Format
- SVG with mm-based dimensions
- Single-color (#000000) paths
- Clean path data with minimal nodes
- No embedded raster data

### Embroidery Handoff
- Ink/Stitch-ready SVG with hoop metadata
- Running stitch or auto-fill path intent
- Thread color swatches stored in SVG path styles
- Final machine file export performed by Ink/Stitch in Inkscape

---

## Architecture Notes

### Inkscape-Derived Patterns

Key algorithms were ported from Inkscape's C++ source to TypeScript:

- **Canny edge detection** – Sobel gradients → non-maximum suppression → hysteresis thresholding (from `filterset.cpp`)
- **Multi-scan brightness tracing** – Brightness sweep with stacked layers and background removal (from `trace.cpp`)
- **Path deduplication** – Endpoint hashing to remove overlapping paths (from `writePaths` in trace output)
- **Adaptive Bézier subdivision** – De Casteljau with flatness test instead of fixed step count

### Future Extensibility

The system is structured so you can later add:
- **Dithering modes** (Floyd-Steinberg, ordered) for grayscale photo engraving
- **Halftone patterns** for simulating grayscale with line density
- **DXF export** for CNC routers
- **Path ordering optimization** to minimize laser travel time
- **Batch processing** for multiple images
- **WebAssembly Potrace** for client-side processing

---

## License

MIT
