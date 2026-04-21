# LaserTrace

Turn any image into **clean, laser-ready SVG** files for engraving, cutting, and 3D relief carving.

Not just a simple image-to-SVG converter — LaserTrace produces optimized vectors with minimal nodes, no messy overlaps, no tiny artifacts, and correct physical sizing. Ready for LightBurn, LaserGRBL, Inkscape, or direct G-code output to GRBL machines.

Built as a lightweight, focused alternative to Inkscape's trace bitmap — with tracing patterns adopted from Inkscape's own C++ source, ported to TypeScript for the browser.

---

## Features

- **Image Upload** – Drag-and-drop or click to upload PNG, JPG, BMP, WebP images (max 10 MB)
- **Real-time Preview** – Side-by-side comparison of original and converted SVG with path/node stats
- **Multiple Trace Algorithms** – Brightness, Brightness Multi-Scan, Canny Edge, Quantized Color, Quantized Mono
- **Engraving-Optimized Controls** – Threshold, detail, smoothing, path simplification, despeckle
- **Dual Engine Support** – Potrace (recommended) and ImageTracerJS
- **Multi-Scan Tracing** – Inkscape-style brightness sweep for grayscale layers from photos
- **Canny Edge Detection** – Dual-threshold edge extraction with 5×5 Gaussian smoothing and non-maximum suppression
- **Centerline Tracing** – Single-pass stroke paths for writing and single-line artwork
- **Engrave Modes** – Outline trace (cut), filled silhouette (engrave), high-contrast stencil, centerline
- **Despeckle / Artifact Removal** – Dedicated control to eliminate tiny noise the laser can't reproduce
- **Physical Dimensions** – Set output size in mm or inches with DPI control
- **Closed Path Enforcement** – Fill mode ensures all paths are closed for solid laser engraving
- **SVG Download** – Clean, single-color SVG compatible with LightBurn, LaserGRBL, etc.
- **G-code Export** – Convert SVG paths to GRBL-compatible G-code with configurable feed rate, travel speed, and laser power
- **Full SVG Path Support** – M, L, C, Q, S, T, A, H, V, Z commands including smooth curves and elliptical arcs

---

## Quick Start

### Prerequisites

- Node.js 18+
- npm

### Installation

```bash
git clone https://github.com/randybritsch/svg-engraver-converter.git
cd svg-engraver-converter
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
│   │   └── gcode/route.ts       # SVG → G-code endpoint
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx                 # Main application page
├── components/
│   ├── ImageUpload.tsx          # Drag-and-drop file upload
│   ├── SettingsPanel.tsx        # All conversion controls with inline help
│   ├── PreviewPanel.tsx         # Original + SVG preview with stats
│   └── GcodeExport.tsx          # G-code generation & download UI
├── lib/
│   ├── types.ts                 # TypeScript interfaces, defaults & validation
│   └── processing/
│       ├── index.ts             # Barrel exports
│       ├── preprocess.ts        # Image preprocessing (Sharp, Canny, Gaussian)
│       ├── vectorize.ts         # Bitmap → vector (Potrace/ImageTracerJS/Multi-Scan)
│       ├── optimize.ts          # SVG cleanup, deduplication & optimization
│       └── gcode.ts             # SVG → G-code with adaptive Bézier subdivision
└── types/
    └── modules.d.ts             # Type declarations for potrace/imagetracerjs
```

---

## Processing Pipeline

### 1. Image Preprocessing (`preprocess.ts`)

| Step | Description |
|------|-------------|
| Grayscale | Convert to single-channel grayscale |
| Smoothing | Gaussian blur for noise reduction |
| Gaussian 5×5 | Inkscape-style kernel (sum=159) for Canny edge preparation |
| Edge Detection | Canny (dual-threshold with non-maximum suppression) or Sobel |
| Brightness Filter | Multi-scan brightness layer extraction with configurable floor |
| Thresholding | Binary (global) or Adaptive (local) |
| Inversion | Optional color inversion |

### 2. Vectorization (`vectorize.ts`)

Converts the preprocessed bitmap into SVG paths using:

- **Potrace** – Produces smooth Bézier curves, preferred for laser work
- **ImageTracerJS** – JavaScript-native alternative
- **Multi-Scan** – Inkscape's `traceBrightnessMulti` pattern: sweeps brightness 0.2→0.9, generates stacked layers with optional background removal
- **Centerline** – Uses Potrace posterize (3 steps) for single-line stroke paths

Post-processing deduplicates paths using endpoint hashing (Inkscape `writePaths` pattern).

### 3. SVG Optimization (`optimize.ts`)

- Strips unnecessary attributes and metadata
- Enforces single-color black paths
- Sets proper viewBox with mm-based dimensions
- Adds DPI metadata for scaling
- Deduplicates overlapping paths

### 4. G-code Generation (`gcode.ts`)

- Parses all SVG path commands: M, L, C, Q, S, T, A, H, V, Z
- Smooth curve reflection (S/s uses last control point, T/t uses last quadratic CP)
- Full elliptical arc endpoint-to-center parameterization (A/a)
- Adaptive De Casteljau subdivision with flatness test (replaces fixed-step linearization)
- Outputs GRBL-compatible G-code (G0/G1/M4/M5)
- Skips duplicate consecutive points for cleaner output
- Flips Y-axis for CNC coordinate system

---

## Parameter Guide

### Trace Algorithms

| Algorithm | Best For | Description |
|-----------|----------|-------------|
| **Brightness** | Line art, logos, text | Standard single-threshold trace. Fast and clean |
| **Brightness Multi-Scan** | Photos, grayscale | Sweeps multiple brightness levels to build layered output |
| **Canny Edge** | Outlines, sketches | Dual-threshold edge detection for outline-only extraction |
| **Quantized Color** | Color images | Reduces to N colors before tracing |
| **Quantized Mono** | Detailed B&W | Quantizes to grayscale levels before mono trace |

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
| **Laser Power Min** | 0 (S-value) | Power during travel moves. Usually 0 |

Output uses G90 (absolute positioning), G21 (mm units), M4/M5 (laser control). Compatible with GRBL 1.1+.

---

## Testing

```bash
# Unit tests (Jest)
npm test

# Unit tests with coverage
npm run test:coverage

# End-to-end tests (Playwright)
npx playwright test

# Linting
npx eslint .

# Type checking
npx tsc --noEmit
```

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

---

## Architecture Notes

### Inkscape-Derived Patterns

Key algorithms were ported from Inkscape's C++ source to TypeScript:

- **Canny edge detection** – Gaussian 5×5 smoothing → Sobel gradients → non-maximum suppression → hysteresis thresholding (from `filterset.cpp`)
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
