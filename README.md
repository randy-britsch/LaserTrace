# SVG Engraver Converter

A web application that converts raster images (PNG, JPG, BMP) into optimized SVG vector files specifically designed for **laser engraving and cutting workflows**.

Built as a lightweight, focused alternative to Inkscape's trace bitmap — optimized for clean vector paths over visual fidelity.

---

## Features

- **Image Upload** – Drag-and-drop or click to upload PNG, JPG, BMP, WebP images
- **Real-time Preview** – Side-by-side comparison of original and converted SVG
- **Engraving-Optimized Controls** – Threshold, detail, smoothing, path simplification, minimum feature size
- **Dual Engine Support** – Potrace (recommended) and ImageTracerJS
- **Line & Fill Modes** – Stroke-only for cutting, fill for engraving
- **Physical Dimensions** – Set output size in mm with DPI control
- **SVG Download** – Clean, single-color SVG compatible with LightBurn, LaserGRBL, etc.
- **G-code Export** – Convert SVG paths to GRBL-compatible G-code with configurable feed rate and laser power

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
│   ├── SettingsPanel.tsx        # All conversion controls
│   ├── PreviewPanel.tsx         # Original + SVG preview
│   └── GcodeExport.tsx          # G-code generation UI
├── lib/
│   ├── types.ts                 # TypeScript interfaces & defaults
│   └── processing/
│       ├── index.ts             # Barrel exports
│       ├── preprocess.ts        # Image preprocessing (Sharp)
│       ├── vectorize.ts         # Bitmap → vector (Potrace/ImageTracerJS)
│       ├── optimize.ts          # SVG cleanup & optimization
│       └── gcode.ts             # SVG → G-code converter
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
| Edge Detection | Optional Sobel-based edge extraction |
| Thresholding | Binary (global) or Adaptive (local) |
| Inversion | Optional color inversion |

### 2. Vectorization (`vectorize.ts`)

Converts the preprocessed bitmap into SVG paths using either:

- **Potrace** – Produces smooth Bézier curves, preferred for laser work
- **ImageTracerJS** – JavaScript-native alternative

### 3. SVG Optimization (`optimize.ts`)

- Strips unnecessary attributes and metadata
- Enforces single-color black paths
- Sets proper viewBox with mm-based dimensions
- Adds DPI metadata for scaling

### 4. G-code Generation (`gcode.ts`)

- Parses SVG path data (M, L, C, Q, Z commands)
- Linearizes Bézier curves for CNC compatibility
- Outputs GRBL-compatible G-code (G0/G1/M4/M5)
- Flips Y-axis for CNC coordinate system

---

## Parameter Guide

### How Each Setting Affects Engraving Quality

| Parameter | Low Value | High Value | Laser Impact |
|-----------|-----------|------------|--------------|
| **Threshold** | More black areas | More white areas | Controls how much material gets engraved |
| **Smoothing** | Preserves noise/texture | Smooth, clean lines | Higher = fewer burns on noise artifacts |
| **Detail Level** | Fewer, simpler paths | More fine detail | Lower = faster engrave, fewer small burns |
| **Path Simplification** | Precise but complex | Smooth but simplified | Higher = smoother curves, faster processing |
| **Min Feature Size** | Keeps tiny details | Removes small features | Higher = prevents laser dwelling on tiny specs |
| **Edge Detection** | Standard tracing | Outlines only | Good for line art / outline cutting |
| **Invert** | Dark areas traced | Light areas traced | Swap engrave/skip areas |
| **Mode: Line** | — | — | Outlines only – for **cutting** |
| **Mode: Fill** | — | — | Solid areas – for **engraving** |

### Recommended Presets

**Clean Line Art / Logos:**
- Threshold: 128, Detail: 3, Simplification: 7, Smoothing: 2, Mode: Line

**Photo Engraving:**
- Threshold: 140, Detail: 7, Simplification: 4, Smoothing: 1, Mode: Fill, Adaptive threshold

**Simple Cutout:**
- Threshold: 100, Detail: 2, Simplification: 8, Smoothing: 3, Mode: Line, Edge Detection ON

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

### Modularity

The processing pipeline is designed for easy extension:

```typescript
// Swap in a different vectorization engine:
import { vectorize } from '@/lib/processing/vectorize';

// Add Inkscape CLI integration:
// vectorizeWithInkscape(buffer, settings) → SVG
```

### Future Extensibility

The system is structured so you can later add:
- **Inkscape CLI integration** for advanced tracing (autotrace/potrace via CLI)
- **Dithering modes** (Floyd-Steinberg, ordered) for grayscale photo engraving
- **Halftone patterns** for simulating grayscale with line density
- **Multi-pass engraving** with different power levels per layer
- **DXF export** for CNC routers
- **Path ordering optimization** to minimize laser travel time

---

## Future Improvements

1. **Dithering / Halftone** – Convert grayscale images to dot patterns for photo-quality engraving
2. **Path Ordering** – Optimize path sequence to minimize non-cutting travel
3. **Multi-layer SVG** – Separate cut and engrave layers with different colors
4. **Batch Processing** – Convert multiple images at once
5. **Preview with Material** – Simulate how the engrave will look on wood/acrylic
6. **Inkscape CLI** – Use Inkscape's autotrace for higher-quality vectorization
7. **WebAssembly Potrace** – Client-side processing for faster feedback

---

## License

MIT
