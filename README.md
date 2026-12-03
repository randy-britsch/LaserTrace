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
- **Lettering & Graphics Treatment** – Manually select this treatment for flat-color designs dominated by lettering; it traces filled shapes and starts with 0.25 mm fill rows and staggered needle penetrations on longer rows. Short jumps between shapes may leave visible connecting threads, and very small details may not have trim locks. White regions on a detected white background are left unstitched; use transparent artwork when white areas need thread. Dense fill may need adjustment for the fabric and thread; review the preview and test-sew at the intended size.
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

For satin traced lines, clearance checks may retain narrow details as running
stitches to avoid crowding nearby contours. A contour's own detail region does
not override its approved satin width; nearby detail regions can still affect
it. Outlined lettering may remain running-stitch outlines rather than becoming
filled satin letters. Review small openings and junctions in the stitch preview:
these geometric checks do not establish sewability.

An internal `fillOutlinedLetterMask` research helper can reconstruct filled
glyph areas from an explicitly isolated, binary mask of closed outline
strokes while preserving nested counters. It rejects clipped, open, or
ambiguous outlines rather than guessing; it is not connected to image tracing
or exports. Reconstructed shapes still need centerline generation, clearance
checks, routing, and professional review.
The internal `auditPolylineCoverage` helper samples source paths against
retained centerlines and reports distances above a caller-selected tolerance.
It is a bounded research diagnostic: sampling is approximate and comparing
centerlines does not prove stitch coverage, detail retention, or sewability.

The internal `digitizeExperimentalSatinTrial` API tests a running-stitch
fallback for traced satin fragments that produced no satin stitches. It reports
each attempted fragment by SVG path and subpath index, rejects short or
geometrically divergent candidates, disables direct bridges, and reports the
experimental whole-plan trim-lock check. For open paths of at most 256 points,
the fallback also tries a simplified centerline and a longest-chord candidate
and reports the chosen strategy; closed or larger paths are not simplified.
Both source-to-stitch and
stitch-to-source sampled distances must pass. Its plan is analysis-only, may still
contain unrepresented fragments, and is not connected to the export UI. The
0.2 mm sampled centerline tolerance and 0.5 mm lock boundary are experiment
criteria, not physical safety thresholds; neither a successful fallback nor a
passed lock check proves stitch coverage, fabric suitability, or sewability.
The trial checks the plan before any later inset or PES quantization, so those
changes require separate validation.

### PES stitch diagnostics

Run `npm run audit:pes -- path/to/design.pes` to report the file hash, decoded
stitch and command counts, stitch-length distribution, repeated exact segments,
continuous sewing runs, their short or missing boundary segments, concentrated
50-stitch windows, and the busiest fixed
1 mm grid cells. Counts include intentional locks and
repeated stitches; grid cells do not capture all nearby penetrations or segment
overlaps. This diagnostic is not a sewability or machine-compatibility
certification. Inspect the stitch sequence and perform a supervised test sew-out.
Run boundaries include jumps, trims, and color changes; a segment under 0.5 mm
is a diagnostic marker, not a universal safety threshold or a lock-stitch test.

Normal PES exports of plain v1 line-art running stitches now use limited-retrace
routing, a 0.6 mm trim gap, corner-preserving samples, and `lockTrimmedRuns`.
The preview and download use the same routed stitch plan. The encoder adds tie
stitches around trims and rejects runs that lack a sufficiently long segment
to orient a requested lock. This routing has passed file-level checks on the
Lindon fixture but has not been validated on Karen's Brother PE770 or any
particular material; review the design and test-sew before use. Other stitch
types and machine formats keep their existing routing.
The running-stitch router also has an internal `experimental-cycle-aware`
strategy for research; it is not connected to exports. It reduces unnecessary
cycle retracing in the Lindon fixture, but output detail and physical sewing
behavior remain unvalidated.
The `experimentalPreferCorners` digitizer option can replace nearby regular
samples with selected corners, but may still skip closely spaced corners.
The internal `experimentalComponentRouting` option connects graph components
using short sewn links and keeps longer links as jumps. Its
`experimentalMaxSewnGapMm` limit defaults to 3 mm and is measured before hoop
fitting; links can add visible thread outside the artwork. This independently
implemented research mode is not identical to Ink/Stitch, preserves neither
Ink/Stitch's exact stitch settings nor all of its routing choices, and is not
connected to the UI. It rejects invalid limits and overly large component
comparisons rather than silently changing the route. Inspect and validate
the output before any supervised sew-out. Disconnected components are
routed separately after short links are added, avoiding repeated long-gap
travel. Isolated runs shorter than 0.5 mm after fitting retain their source
geometry in this experimental mode, but may be too short to secure and can
collapse at format precision. The experimental `lockTrimmedRuns` encoder
rejects runs without a sufficiently long boundary segment; retaining the
geometry does not make those runs sewable. The default global tie stitches
may extend beyond a shorter segment and are not an alternative to that check.
The Lindon regression compares decoded stitches both with the original PES and
with its fitted source polylines. Its raster tolerance and coverage floors are
regression checks, not proof that every feature or machine operation is safe.
Run `node scripts/export-lindon-test-sew.cjs /path/to/new-file.pes` to reproduce
the PES limited-retrace test candidate with file-level diagnostic gates.
For controlled research only, run
`node scripts/export-experimental-lindon.cjs /path/to/new-file.pes` to produce
the fixture-specific Lindon test file. The script refuses to overwrite files
and checks diagnostic gates. It does not validate machine cutting behavior or
replace professional review and a supervised sew-out.

For research comparisons, `node scripts/compare-autorouting.cjs /path/to/new-output-directory`
converts six synthetic running-stitch fixtures with the v1 baseline, the internal
experimental router, and Ink/Stitch Auto-Route. It requires `xvfb-run` and
Ink/Stitch (default `/opt/inkstitch/bin/inkstitch`, configurable with
`INKSTITCH_BIN`). The output directory must not already exist. Optionally append
paths to the supplied Lindon SVG and its Ink/Stitch Auto-Route PES to include
that pair in the report. LaserTrace analysis files have tie-on, tie-off and
per-trim locking explicitly disabled; a separate check records whether the
experimental trim-lock policy accepts each design. The generated JSON records settings, hashes, decoded
commands, trim-lock acceptance and approximate raster proximity; the PES
files are analysis artifacts and are not recommended for sewing. These
conversions do not replace inspection or supervised, matched-material sew-outs.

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
