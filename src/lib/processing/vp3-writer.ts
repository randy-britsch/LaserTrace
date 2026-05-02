/**
 * VP3 Binary Writer (Husqvarna Viking / Pfaff)
 *
 * Writes VP3 embroidery files — used by Husqvarna Viking and Pfaff machines.
 * Based on pyembroidery's Vp3Writer.
 *
 * VP3 uses a hierarchical structure:
 *   File → Design → Color Section → Stitch Data
 * All multi-byte integers are big-endian.
 * Coordinates in 1/10mm, Y is inverted.
 */

import { STITCH, JUMP, TRIM, COLOR_CHANGE, END } from './stitch';
import type { EncodedPattern } from './stitch-encoder';

/** Write an encoded pattern to VP3 format. */
export function writeVp3(pattern: EncodedPattern): Uint8Array {
  const buf = new Vp3Buffer();

  // File header magic
  buf.writeString('%vsm%');

  // Null byte
  buf.writeUint8(0);

  // File header block
  writeFileHeader(buf, pattern);

  // Design block
  writeDesignBlock(buf, pattern);

  return buf.toUint8Array();
}

function writeFileHeader(buf: Vp3Buffer, pattern: EncodedPattern): void {
  const bounds = computeBounds(pattern);
  const centerX = Math.round((bounds.minX + bounds.maxX) / 2);
  const centerY = Math.round((bounds.minY + bounds.maxY) / 2);

  // Producer string
  writeString16(buf, 'LaserTrace');
  buf.writeUint8(0); // null separator

  // Design size (extent)
  buf.writeInt32BE(Math.round(bounds.maxX - bounds.minX));
  buf.writeInt32BE(Math.round(bounds.maxY - bounds.minY));

  // Center offsets
  buf.writeInt32BE(centerX);
  buf.writeInt32BE(centerY);

  // Unknown bytes
  buf.writeUint8(0);
  buf.writeInt32BE(0);
  buf.writeInt32BE(0);
  buf.writeInt32BE(0);

  // Color count
  buf.writeInt32BE(pattern.colors.length);
}

function writeDesignBlock(buf: Vp3Buffer, pattern: EncodedPattern): void {
  // Group stitch data by color
  const colorBlocks = splitByColor(pattern);

  for (let ci = 0; ci < colorBlocks.length; ci++) {
    const block = colorBlocks[ci];
    writeColorSection(buf, block.stitches, block.color, ci);
  }
}

interface ColorBlock {
  color: string;
  stitches: { x: number; y: number; cmd: number }[];
}

function splitByColor(pattern: EncodedPattern): ColorBlock[] {
  const blocks: ColorBlock[] = [];
  let currentColor = pattern.colors[0] || '#000000';
  let currentStitches: { x: number; y: number; cmd: number }[] = [];
  let colorIdx = 0;

  for (const s of pattern.stitches) {
    if (s.cmd === COLOR_CHANGE) {
      if (currentStitches.length > 0) {
        blocks.push({ color: currentColor, stitches: currentStitches });
      }
      colorIdx++;
      currentColor = pattern.colors[colorIdx] || currentColor;
      currentStitches = [];
      continue;
    }
    if (s.cmd === END) continue;
    currentStitches.push(s);
  }

  if (currentStitches.length > 0) {
    blocks.push({ color: currentColor, stitches: currentStitches });
  }

  return blocks;
}

function writeColorSection(
  buf: Vp3Buffer,
  stitches: { x: number; y: number; cmd: number }[],
  color: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _index: number,
): void {
  // Color section start marker
  buf.writeUint8(0);
  buf.writeUint8(5);

  // Thread color info
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);

  buf.writeUint8(r);
  buf.writeUint8(g);
  buf.writeUint8(b);

  // Padding + thread index
  buf.writeUint8(0);
  buf.writeUint8(0);
  buf.writeUint8(0);

  // Thread catalog info
  writeString16(buf, '');  // catalog
  writeString16(buf, '');  // description

  // Thread brand
  writeString16(buf, 'LaserTrace');

  // Stitch count for this section
  const stitchCount = stitches.filter(s => s.cmd === STITCH || s.cmd === JUMP).length;
  buf.writeInt32BE(stitchCount);

  // Encode stitch deltas
  let lastX = 0, lastY = 0;
  for (const s of stitches) {
    const dx = Math.round(s.x * 10 - lastX);
    const dy = Math.round(-(s.y * 10 - lastY)); // VP3 inverts Y

    if (s.cmd === STITCH) {
      writeVp3Delta(buf, dx, dy);
    } else if (s.cmd === JUMP) {
      // Large move: flag + 16-bit values
      buf.writeUint8(0x80);
      buf.writeUint8(0x03);
      buf.writeInt16BE(dx);
      buf.writeInt16BE(dy);
    } else if (s.cmd === TRIM) {
      buf.writeUint8(0x80);
      buf.writeUint8(0x03);
      buf.writeInt16BE(0);
      buf.writeInt16BE(0);
    }

    lastX = Math.round(s.x * 10);
    lastY = Math.round(s.y * 10);
  }

  // Section end marker
  buf.writeUint8(0x80);
  buf.writeUint8(0x00);
}

function writeVp3Delta(buf: Vp3Buffer, dx: number, dy: number): void {
  // VP3 stitch: if fits in signed byte, write 2 bytes; else use 16-bit form
  if (dx >= -127 && dx <= 127 && dy >= -127 && dy <= 127) {
    buf.writeInt8(dx);
    buf.writeInt8(dy);
  } else {
    // Large stitch: use multi-byte encoding
    buf.writeUint8(0x80);
    buf.writeUint8(0x01);
    buf.writeInt16BE(dx);
    buf.writeInt16BE(dy);
  }
}

function writeString16(buf: Vp3Buffer, s: string): void {
  buf.writeInt16BE(s.length);
  buf.writeString(s);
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

// ─── Big-endian buffer (VP3 is big-endian) ──────────────────────────────────

class Vp3Buffer {
  private data: number[] = [];

  writeUint8(v: number): void { this.data.push(v & 0xFF); }

  writeInt8(v: number): void { this.data.push(v & 0xFF); }

  writeInt16BE(v: number): void {
    this.data.push((v >> 8) & 0xFF);
    this.data.push(v & 0xFF);
  }

  writeInt32BE(v: number): void {
    this.data.push((v >> 24) & 0xFF);
    this.data.push((v >> 16) & 0xFF);
    this.data.push((v >> 8) & 0xFF);
    this.data.push(v & 0xFF);
  }

  writeString(s: string): void {
    for (let i = 0; i < s.length; i++) this.data.push(s.charCodeAt(i) & 0xFF);
  }

  toUint8Array(): Uint8Array { return new Uint8Array(this.data); }
}
