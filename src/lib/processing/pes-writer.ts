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

// Standard Brother PEC thread palette (64 colors)
// Index 1-64 as defined in the PEC specification
const PEC_COLORS: [number, number, number][] = [
  [14, 31, 124],     // 1 - Prussian Blue
  [10, 85, 163],     // 2 - Blue
  [0, 135, 119],     // 3 - Teal Green
  [75, 107, 175],    // 4 - Cornflower Blue
  [237, 23, 31],     // 5 - Red
  [209, 92, 0],      // 6 - Reddish Brown
  [145, 54, 151],    // 7 - Magenta
  [228, 154, 203],   // 8 - Light Lilac
  [145, 95, 172],    // 9 - Lilac
  [158, 214, 125],   // 10 - Mint Green
  [232, 169, 0],     // 11 - Deep Gold
  [254, 186, 53],    // 12 - Orange
  [255, 255, 0],     // 13 - Yellow
  [112, 188, 31],    // 14 - Lime Green
  [186, 152, 0],     // 15 - Brass
  [168, 168, 168],   // 16 - Silver
  [125, 111, 0],     // 17 - Russet Brown
  [255, 255, 179],   // 18 - Cream Brown
  [79, 85, 86],      // 19 - Pewter
  [0, 0, 0],         // 20 - Black
  [11, 61, 145],     // 21 - Ultramarine
  [119, 1, 118],     // 22 - Royal Purple
  [41, 49, 51],      // 23 - Dark Gray
  [42, 19, 1],       // 24 - Dark Brown
  [246, 74, 138],    // 25 - Deep Rose
  [178, 118, 36],    // 26 - Light Brown
  [252, 187, 197],   // 27 - Salmon Pink
  [254, 55, 15],     // 28 - Vermillion
  [240, 240, 240],   // 29 - White
  [106, 28, 138],    // 30 - Violet
  [168, 221, 196],   // 31 - Seacrest
  [37, 132, 187],    // 32 - Sky Blue
  [254, 179, 67],    // 33 - Pumpkin
  [255, 243, 107],   // 34 - Cream Yellow
  [208, 166, 96],    // 35 - Khaki
  [209, 84, 0],      // 36 - Clay Brown
  [102, 186, 73],    // 37 - Leaf Green
  [19, 74, 70],      // 38 - Peacock Blue
  [135, 135, 135],   // 39 - Gray
  [216, 204, 198],   // 40 - Warm Gray
  [67, 86, 7],       // 41 - Dark Olive
  [253, 217, 222],   // 42 - Flesh Pink
  [249, 147, 188],   // 43 - Pink
  [0, 56, 34],       // 44 - Deep Green
  [178, 175, 212],   // 45 - Lavender
  [104, 106, 176],   // 46 - Wisteria Blue
  [239, 227, 185],   // 47 - Beige
  [247, 56, 102],    // 48 - Carmine
  [181, 75, 100],    // 49 - Amber Red
  [19, 43, 26],      // 50 - Olive Green
  [199, 1, 86],      // 51 - Dark Fuchsia
  [254, 158, 50],    // 52 - Tangerine
  [168, 222, 235],   // 53 - Light Blue
  [0, 103, 62],      // 54 - Emerald Green
  [78, 41, 144],     // 55 - Purple
  [47, 126, 32],     // 56 - Moss Green
  [255, 204, 204],   // 57 - Flesh Pink (lt)
  [255, 217, 17],    // 58 - Harvest Gold
  [9, 91, 166],      // 59 - Electric Blue
  [240, 249, 112],   // 60 - Lemon Yellow
  [227, 243, 91],    // 61 - Fresh Green
  [255, 153, 0],     // 62 - Applique Material
  [255, 240, 141],   // 63 - Applique Position
  [255, 200, 200],   // 64 - Applique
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
  // Label: 20 bytes total ("LA:" + 16-char name + "\r")
  const name = 'LaserTrace'.padEnd(16, ' ').slice(0, 16);
  buf.writeString(`LA:${name}\r`);

  // 12 bytes padding
  buf.writeBytes(new Uint8Array(12).fill(0x20));

  // Thumbnail metadata (required for 512-byte header alignment)
  buf.writeUint8(0xFF);
  buf.writeUint8(0x00);
  buf.writeUint8(0x06);  // thumbnail width in bytes (6 × 8 = 48 pixels)
  buf.writeUint8(0x26);  // thumbnail height (38 pixels)

  // 12 bytes padding
  buf.writeBytes(new Uint8Array(12).fill(0x20));

  // Color change count
  const colorChangeCount = Math.max(0, pattern.colors.length - 1);
  if (colorChangeCount > 255) {
    throw new Error(`Too many color changes: ${colorChangeCount}`);
  }
  buf.writeUint8(colorChangeCount);

  // Map each thread color to nearest PEC palette index
  const pecIndices = pattern.colors.map((hex) => findNearestPecColor(hex));
  for (const idx of pecIndices) {
    buf.writeUint8(idx);
  }

  // Pad color table to 463 bytes (total header = 512 bytes)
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
  buf.writeUint16LE(0); // thumbnail image offset (placeholder)
  buf.writeUint24LE(0); // placeholder for block byte count
  buf.writeBytes(new Uint8Array([0x31, 0xFF, 0xF0]));
  buf.writeUint16LE(Math.round(width));
  buf.writeUint16LE(Math.round(height));
  // Design center offsets (half-width/height + 350 standard needle offset)
  buf.writeUint16LE(Math.round(width / 2) + 0x9C);
  buf.writeUint16LE(Math.round(height / 2) + 0x9C);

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
  let needsTrim = false;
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
        init = false;
        needsTrim = false;
        writePecStitch(buf, dx, dy);
        break;
      case JUMP:
        jumping = true;
        if (init) {
          writePecJump(buf, dx, dy);
        } else if (needsTrim) {
          writePecTrimJump(buf, dx, dy);
        } else {
          writePecJump(buf, dx, dy);
        }
        break;
      case COLOR_CHANGE:
        if (jumping) {
          writePecStitch(buf, 0, 0);
        }
        jumping = false;
        needsTrim = false;
        buf.writeUint8(0xFE);
        buf.writeUint8(0xB0);
        buf.writeUint8(colorTwo ? 0x02 : 0x01);
        colorTwo = !colorTwo;
        break;
      case TRIM:
        needsTrim = true;
        break;
      case END:
        buf.writeUint8(0xFF);
        break;
    }

  }
}

// ─── PEC Stitch Value Encoding ──────────────────────────────────────────────

const MASK_07_BIT = 0b01111111;
const JUMP_CODE = 0b00010000;
const TRIM_CODE = 0b00100000;

function writePecValue(buf: GrowableBuffer, value: number, forceLong: boolean, flag: number): void {
  if (!forceLong && value >= -64 && value <= 63) {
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
    if (s.cmd !== STITCH) continue;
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
