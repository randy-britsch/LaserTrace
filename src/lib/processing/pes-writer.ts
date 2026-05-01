/**
 * PES Binary Writer (v1 truncated format)
 *
 * Writes Brother/Baby Lock PES embroidery files.
 * Based on the pystitch PesWriter + PecWriter.
 *
 * PES v1 truncated = PES header (signature + PEC offset) + PEC block.
 * The PEC block contains the actual stitch data.
 *
 * Units: pystitch uses 1/10mm internally. PEC coordinates are in 1/10mm.
 */

import { STITCH, JUMP, TRIM, COLOR_CHANGE, END } from './stitch';
import type { EncodedPattern } from './stitch-encoder';

// ─── PEC Thread Color Palette (Brother) ─────────────────────────────────────
// Subset of the standard PEC palette (64 colors). Index used in PEC color table.

const PEC_COLORS: [number, number, number][] = [
  [0, 0, 0],       // 1 - Black
  [0, 0, 255],     // 2 - Blue
  [0, 127, 0],     // 3 - Green
  [255, 0, 0],     // 4 - Red
  [128, 0, 128],   // 5 - Purple
  [255, 165, 0],   // 6 - Orange
  [255, 255, 0],   // 7 - Yellow
  [0, 128, 0],     // 8 - Lime Green
  [0, 255, 255],   // 9 - Teal
  [0, 191, 255],   // 10 - Aqua
  [255, 127, 80],  // 11 - Salmon
  [255, 20, 147],  // 12 - Pink
  [139, 69, 19],   // 13 - Brown
  [255, 255, 255], // 14 - White
  [128, 128, 128], // 15 - Grey
  [192, 192, 192], // 16 - Silver
  [255, 215, 0],   // 17 - Gold
  [70, 130, 180],  // 18 - Steel Blue
  [127, 255, 0],   // 19 - Chartreuse
  [220, 20, 60],   // 20 - Crimson
  [75, 0, 130],    // 21 - Indigo
  [0, 100, 0],     // 22 - Dark Green
  [139, 0, 0],     // 23 - Dark Red
  [0, 0, 139],     // 24 - Dark Blue
  [85, 107, 47],   // 25 - Dark Olive
  [148, 103, 189], // 26 - Medium Purple
  [255, 99, 71],   // 27 - Tomato
  [0, 206, 209],   // 28 - Dark Turquoise
  [186, 85, 211],  // 29 - Medium Orchid
  [244, 164, 96],  // 30 - Sandy Brown
  [32, 178, 170],  // 31 - Light Sea Green
  [176, 196, 222], // 32 - Light Steel Blue
];

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Write an encoded pattern to PES v1 truncated format.
 * Returns a Uint8Array containing the complete PES file.
 */
export function writePes(pattern: EncodedPattern): Uint8Array {
  const buf = new GrowableBuffer();

  // PES v1 signature
  buf.writeString('#PES0001');

  // Placeholder for PEC block offset (will be patched)
  const pecOffsetPos = buf.position;
  buf.writeUint32LE(0);

  // Minimal PES header (truncated v1)
  // 0x16 bytes of zeros + the PEC block follows immediately
  buf.writeBytes(new Uint8Array([0x16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));

  // Patch PEC offset
  const pecStart = buf.position;
  buf.patchUint32LE(pecOffsetPos, pecStart);

  // Write PEC block
  writePec(buf, pattern);

  return buf.toUint8Array();
}

// ─── PEC Writer ─────────────────────────────────────────────────────────────

function writePec(buf: GrowableBuffer, pattern: EncodedPattern): void {
  writePecHeader(buf, pattern);
  writePecBlock(buf, pattern);
  writePecGraphics(buf, pattern);
}

function writePecHeader(buf: GrowableBuffer, pattern: EncodedPattern): void {
  // Label
  const name = 'LaserTrace'.padEnd(16, ' ').slice(0, 16);
  buf.writeString(`LA:${name}\r`);

  // 12 bytes padding
  buf.writeBytes(new Uint8Array(12).fill(0x20));

  // Color change count
  const colorChangeCount = Math.max(0, pattern.colors.length - 1);
  if (colorChangeCount > 255) {
    throw new Error(`Too many color changes: ${colorChangeCount}`);
  }

  // PEC color list
  buf.writeBytes(new Uint8Array(12).fill(0x20));
  buf.writeUint8(colorChangeCount);

  // Map each thread color to nearest PEC palette index
  const pecIndices = pattern.colors.map((hex) => findNearestPecColor(hex));
  for (const idx of pecIndices) {
    buf.writeUint8(idx);
  }

  // Pad to 463 total color slots
  const remaining = 463 - pecIndices.length;
  for (let i = 0; i < remaining; i++) {
    buf.writeUint8(0x20);
  }
}

function writePecBlock(buf: GrowableBuffer, pattern: EncodedPattern): void {
  const bounds = computeBounds(pattern);
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;

  const blockStartPos = buf.position;

  // PEC block header
  buf.writeUint16LE(0); // placeholder
  buf.writeUint24LE(0); // placeholder for block length
  buf.writeBytes(new Uint8Array([0x31, 0xFF, 0xF0]));
  buf.writeUint16LE(Math.round(width));
  buf.writeUint16LE(Math.round(height));
  buf.writeUint16LE(0x1E0);
  buf.writeUint16LE(0x1B0);

  // Initial jump to offset from origin
  writePecJump(buf, -Math.round(bounds.minX), -Math.round(bounds.minY));

  // Encode stitches
  pecEncode(buf, pattern);

  // Patch block length
  const blockLength = buf.position - blockStartPos;
  buf.patchUint24LE(blockStartPos + 2, blockLength);
}

function writePecGraphics(buf: GrowableBuffer, _pattern: EncodedPattern): void {
  // Write a blank 48x38 1-bit icon (6 bytes per row × 38 rows = 228 bytes)
  const blankIcon = new Uint8Array(228).fill(0);
  buf.writeBytes(blankIcon);

  // Per-color icons (also blank)
  for (let i = 0; i < _pattern.colors.length; i++) {
    buf.writeBytes(new Uint8Array(228).fill(0));
  }
}

function pecEncode(buf: GrowableBuffer, pattern: EncodedPattern): void {
  let colorTwo = true;
  let jumping = true;
  let init = true;
  let xx = 0;
  let yy = 0;

  for (const stitch of pattern.stitches) {
    // Convert mm to 1/10mm
    const x = stitch.x * 10;
    const y = stitch.y * 10;
    const dx = Math.round(x - xx);
    const dy = Math.round(y - yy);
    xx += dx;
    yy += dy;

    switch (stitch.cmd) {
      case STITCH:
        if (jumping) {
          if (dx !== 0 && dy !== 0) {
            writePecStitch(buf, 0, 0);
          }
          jumping = false;
        }
        writePecStitch(buf, dx, dy);
        break;
      case JUMP:
        jumping = true;
        if (init) {
          writePecJump(buf, dx, dy);
        } else {
          writePecTrimJump(buf, dx, dy);
        }
        break;
      case COLOR_CHANGE:
        if (jumping) {
          writePecStitch(buf, 0, 0);
        }
        jumping = false;
        buf.writeUint8(0xFE);
        buf.writeUint8(0xB0);
        buf.writeUint8(colorTwo ? 0x02 : 0x01);
        colorTwo = !colorTwo;
        break;
      case TRIM:
        // Trims are handled by jump encoding
        break;
      case END:
        buf.writeUint8(0xFF);
        break;
    }

    init = false;
  }
}

// ─── PEC Stitch Value Encoding ──────────────────────────────────────────────

const MASK_07_BIT = 0b01111111;
const JUMP_CODE = 0b00010000;
const TRIM_CODE = 0b00100000;

function writePecValue(buf: GrowableBuffer, value: number, forceLong: boolean, flag: number): void {
  if (!forceLong && value > -64 && value < 63) {
    buf.writeUint8(value & MASK_07_BIT);
  } else {
    let v = value & 0b0000111111111111;
    v |= 0b1000000000000000;
    v |= (flag << 8);
    buf.writeUint8((v >> 8) & 0xFF);
    buf.writeUint8(v & 0xFF);
  }
}

function writePecStitch(buf: GrowableBuffer, dx: number, dy: number): void {
  writePecValue(buf, dx, false, 0);
  writePecValue(buf, dy, false, 0);
}

function writePecJump(buf: GrowableBuffer, dx: number, dy: number): void {
  writePecValue(buf, dx, true, JUMP_CODE);
  writePecValue(buf, dy, true, JUMP_CODE);
}

function writePecTrimJump(buf: GrowableBuffer, dx: number, dy: number): void {
  writePecValue(buf, dx, true, TRIM_CODE);
  writePecValue(buf, dy, true, TRIM_CODE);
}

// ─── Color Matching ─────────────────────────────────────────────────────────

function findNearestPecColor(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  let bestIndex = 0;
  let bestDist = Infinity;

  for (let i = 0; i < PEC_COLORS.length; i++) {
    const [pr, pg, pb] = PEC_COLORS[i];
    const dist = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }

  return bestIndex + 1; // PEC indices are 1-based
}

// ─── Bounds ─────────────────────────────────────────────────────────────────

function computeBounds(pattern: EncodedPattern): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (const s of pattern.stitches) {
    const x = s.x * 10; // mm to 1/10mm
    const y = s.y * 10;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

// ─── Growable Binary Buffer ─────────────────────────────────────────────────

class GrowableBuffer {
  private data: number[] = [];

  get position(): number {
    return this.data.length;
  }

  writeUint8(value: number): void {
    this.data.push(value & 0xFF);
  }

  writeUint16LE(value: number): void {
    this.data.push(value & 0xFF);
    this.data.push((value >> 8) & 0xFF);
  }

  writeUint24LE(value: number): void {
    this.data.push(value & 0xFF);
    this.data.push((value >> 8) & 0xFF);
    this.data.push((value >> 16) & 0xFF);
  }

  writeUint32LE(value: number): void {
    this.data.push(value & 0xFF);
    this.data.push((value >> 8) & 0xFF);
    this.data.push((value >> 16) & 0xFF);
    this.data.push((value >> 24) & 0xFF);
  }

  writeString(s: string): void {
    for (let i = 0; i < s.length; i++) {
      this.data.push(s.charCodeAt(i) & 0xFF);
    }
  }

  writeBytes(bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) {
      this.data.push(bytes[i]);
    }
  }

  patchUint32LE(offset: number, value: number): void {
    this.data[offset] = value & 0xFF;
    this.data[offset + 1] = (value >> 8) & 0xFF;
    this.data[offset + 2] = (value >> 16) & 0xFF;
    this.data[offset + 3] = (value >> 24) & 0xFF;
  }

  patchUint24LE(offset: number, value: number): void {
    this.data[offset] = value & 0xFF;
    this.data[offset + 1] = (value >> 8) & 0xFF;
    this.data[offset + 2] = (value >> 16) & 0xFF;
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.data);
  }
}
