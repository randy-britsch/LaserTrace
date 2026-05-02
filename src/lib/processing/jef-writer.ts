/**
 * JEF Binary Writer (Janome Embroidery Format)
 *
 * Writes Janome/Elna/Kenmore JEF embroidery files.
 * Based on pyembroidery's JefWriter.
 *
 * JEF uses a fixed-size header followed by a color table,
 * then 2-byte stitch records (signed int8 dx/dy pairs).
 *
 * Units: 1/10mm internally. Stitch coordinates are signed bytes.
 */

import { STITCH, JUMP, TRIM, COLOR_CHANGE, END } from './stitch';
import type { EncodedPattern } from './stitch-encoder';

// JEF thread color palette (Janome standard, 78 colors)
const JEF_COLORS: [number, number, number][] = [
  [0, 0, 0],         // 1  Black
  [0, 0, 0],         // 2  Black
  [255, 255, 255],   // 3  White
  [255, 255, 23],    // 4  Yellow
  [250, 160, 96],    // 5  Orange
  [92, 118, 73],     // 6  Olive Green
  [64, 192, 48],     // 7  Green
  [101, 194, 200],   // 8  Sky
  [172, 128, 190],   // 9  Purple
  [245, 188, 203],   // 10 Pink
  [255, 0, 0],       // 11 Red
  [192, 128, 0],     // 12 Brown
  [0, 0, 240],       // 13 Blue
  [228, 195, 93],    // 14 Gold
  [165, 42, 42],     // 15 Dark Brown
  [213, 176, 212],   // 16 Pale Violet
  [252, 242, 148],   // 17 Pale Yellow
  [240, 208, 192],   // 18 Pale Pink
  [255, 192, 0],     // 19 Peach
  [201, 164, 128],   // 20 Beige
  [155, 61, 75],     // 21 Wine Red
  [160, 184, 204],   // 22 Pale Sky
  [127, 194, 28],    // 23 Yellow Green
  [185, 185, 185],   // 24 Silver Grey
  [160, 160, 160],   // 25 Grey
  [152, 214, 189],   // 26 Pale Aqua
  [184, 240, 240],   // 27 Baby Blue
  [54, 139, 160],    // 28 Powder Blue
  [79, 131, 171],    // 29 Bright Blue
  [56, 106, 145],    // 30 Slate Blue
  [0, 32, 107],      // 31 Navy Blue
  [229, 197, 202],   // 32 Salmon Pink
  [249, 103, 107],   // 33 Coral
  [227, 49, 31],     // 34 Burnt Orange
  [226, 161, 136],   // 35 Cinnamon
  [181, 148, 116],   // 36 Umber
  [228, 207, 153],   // 37 Blonde
  [225, 203, 0],     // 38 Sunflower
  [225, 173, 212],   // 39 Orchid Pink
  [195, 0, 126],     // 40 Peony Purple
  [128, 0, 75],      // 41 Burgundy
  [160, 96, 176],    // 42 Royal Purple
  [192, 64, 32],     // 43 Cardinal Red
  [202, 224, 192],   // 44 Opal Green
  [137, 152, 86],    // 45 Moss Green
  [0, 170, 0],       // 46 Meadow Green
  [33, 138, 33],     // 47 Dark Green
  [93, 174, 148],    // 48 Aquamarine
  [76, 191, 143],    // 49 Emerald Green
  [0, 119, 114],     // 50 Peacock Green
  [112, 112, 112],   // 51 Dark Grey
  [242, 255, 255],   // 52 Ivory White
  [177, 88, 24],     // 53 Hazel
  [203, 138, 7],     // 54 Toast
  [247, 146, 123],   // 55 Salmon
  [152, 105, 45],    // 56 Cocoa Brown
  [162, 113, 72],    // 57 Sienna
  [123, 85, 74],     // 58 Sepia
  [79, 57, 70],      // 59 Dark Sepia
  [82, 58, 151],     // 60 Violet Blue
  [0, 0, 160],       // 61 Blue Ink
  [0, 150, 222],     // 62 Solar Blue
  [178, 221, 83],    // 63 Green Dust
  [250, 143, 187],   // 64 Crimson
  [222, 100, 158],   // 65 Floral Pink
  [181, 80, 102],    // 66 Wine
  [94, 87, 71],      // 67 Olive Drab
  [76, 136, 31],     // 68 Meadow
  [228, 220, 121],   // 69 Canary
  [203, 138, 26],    // 70 Toffee
  [198, 170, 135],   // 71 Desert Sand
  [182, 166, 143],   // 72 Cream Brown
  [121, 68, 59],     // 73 Brandy
  [161, 35, 107],    // 74 Decorative Pink
  [155, 35, 65],     // 75 Berries
  [0, 0, 49],        // 76 Midnight
  [25, 0, 49],       // 77 Dark Blue
  [0, 0, 49],        // 78 Dark Navy
];

/** Write an encoded pattern to JEF format. */
export function writeJef(pattern: EncodedPattern): Uint8Array {
  const stitchData = encodeJefStitches(pattern);
  const colorCount = pattern.colors.length;
  const stitchCount = pattern.stitches.filter(s => s.cmd === STITCH || s.cmd === JUMP).length;
  const bounds = computeBounds(pattern);

  const headerSize = 116 + colorCount * 8;
  const totalSize = headerSize + stitchData.length;
  const buf = new Uint8Array(totalSize);
  const view = new DataView(buf.buffer);

  // Header
  view.setUint32(0x00, headerSize, true);            // Stitch data offset
  view.setUint32(0x04, 0x00000014, true);             // Format flags
  // Date string "20260501" at offset 0x08
  const dateStr = '20260501';
  for (let i = 0; i < 8; i++) buf[0x08 + i] = dateStr.charCodeAt(i);

  view.setUint32(0x10, colorCount, true);              // Thread count
  view.setUint32(0x14, stitchCount, true);             // Stitch count

  // Hoop: 0 = no hoop, 1 = Hoop A (126x110), 2 = Hoop C (50x50), etc.
  const hoopId = getJefHoopId(pattern.width, pattern.height);
  view.setUint32(0x18, hoopId, true);

  // Extent bounds (in 1/10mm)
  const extW = Math.round((bounds.maxX - bounds.minX));
  const extH = Math.round((bounds.maxY - bounds.minY));
  view.setInt32(0x1C, Math.round(-extW / 2), true);    // left
  view.setInt32(0x20, Math.round(-extH / 2), true);    // top
  view.setInt32(0x24, Math.round(extW / 2), true);     // right
  view.setInt32(0x28, Math.round(extH / 2), true);     // bottom

  // Repeat extent (same)
  view.setInt32(0x2C, Math.round(-extW / 2), true);
  view.setInt32(0x30, Math.round(-extH / 2), true);
  view.setInt32(0x34, Math.round(extW / 2), true);
  view.setInt32(0x38, Math.round(extH / 2), true);

  // More extent (same)
  view.setInt32(0x3C, Math.round(-extW / 2), true);
  view.setInt32(0x40, Math.round(-extH / 2), true);
  view.setInt32(0x44, Math.round(extW / 2), true);
  view.setInt32(0x48, Math.round(extH / 2), true);

  // Fourth extent
  view.setInt32(0x4C, Math.round(-extW / 2), true);
  view.setInt32(0x50, Math.round(-extH / 2), true);
  view.setInt32(0x54, Math.round(extW / 2), true);
  view.setInt32(0x58, Math.round(extH / 2), true);

  // Fifth extent
  view.setInt32(0x5C, Math.round(-extW / 2), true);
  view.setInt32(0x60, Math.round(-extH / 2), true);
  view.setInt32(0x64, Math.round(extW / 2), true);
  view.setInt32(0x68, Math.round(extH / 2), true);

  // Padding to 0x74 (116)
  // Color table starts at offset 116
  let offset = 116;
  for (let i = 0; i < colorCount; i++) {
    const idx = findNearestJefColor(pattern.colors[i]);
    view.setInt32(offset, idx, true);
    offset += 4;
    // Stitch type (0 = normal)
    view.setInt32(offset, 0, true);
    offset += 4;
  }

  // Copy stitch data
  buf.set(stitchData, headerSize);

  return buf;
}

function encodeJefStitches(pattern: EncodedPattern): Uint8Array {
  const records: number[] = [];
  let xx = 0;
  let yy = 0;

  for (const stitch of pattern.stitches) {
    const x = stitch.x * 10;
    const y = stitch.y * 10;
    const dx = Math.round(x - xx);
    const dy = Math.round(y - yy);

    switch (stitch.cmd) {
      case STITCH:
        writeJefDelta(records, dx, -dy);
        xx += dx;
        yy += dy;
        break;
      case JUMP:
        writeJefMove(records, dx, -dy);
        xx += dx;
        yy += dy;
        break;
      case TRIM:
        records.push(0x80, 0x02, 0x00, 0x00);
        break;
      case COLOR_CHANGE:
        records.push(0x80, 0x01, 0x00, 0x00);
        break;
      case END:
        records.push(0x80, 0x10, 0x00, 0x00);
        break;
    }
  }

  return new Uint8Array(records);
}

function writeJefDelta(out: number[], dx: number, dy: number): void {
  // Split into max ±127 segments
  while (Math.abs(dx) > 127 || Math.abs(dy) > 127) {
    const sx = clamp(dx, -127, 127);
    const sy = clamp(dy, -127, 127);
    out.push(sx & 0xFF, sy & 0xFF);
    dx -= sx;
    dy -= sy;
  }
  out.push(dx & 0xFF, dy & 0xFF);
}

function writeJefMove(out: number[], dx: number, dy: number): void {
  while (Math.abs(dx) > 127 || Math.abs(dy) > 127) {
    const sx = clamp(dx, -127, 127);
    const sy = clamp(dy, -127, 127);
    out.push(0x80, 0x02);
    out.push(sx & 0xFF, sy & 0xFF);
    dx -= sx;
    dy -= sy;
  }
  out.push(0x80, 0x02);
  out.push(dx & 0xFF, dy & 0xFF);
}

function getJefHoopId(widthMm: number, heightMm: number): number {
  if (widthMm <= 50 && heightMm <= 50) return 2;    // Hoop C (50×50)
  if (widthMm <= 126 && heightMm <= 110) return 1;  // Hoop A (126×110)
  if (widthMm <= 140 && heightMm <= 200) return 4;  // Hoop D (140×200)
  return 0;
}

function findNearestJefColor(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  let best = 0, bestDist = Infinity;
  for (let i = 0; i < JEF_COLORS.length; i++) {
    const [cr, cg, cb] = JEF_COLORS[i];
    const dist = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (dist < bestDist) { bestDist = dist; best = i; }
  }
  return best;
}

function computeBounds(pattern: EncodedPattern) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of pattern.stitches) {
    const x = s.x * 10, y = s.y * 10;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
