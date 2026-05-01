/**
 * DST Binary Writer (Tajima format)
 *
 * Writes Tajima DST embroidery files — the most widely supported
 * commercial embroidery format.
 *
 * Based on pystitch's DstWriter.
 *
 * DST encoding uses 3-byte records with ternary-encoded dx/dy values.
 * Max stitch/jump distance per record: ±121 (in 1/10mm = 12.1mm).
 */

import { STITCH, JUMP, TRIM, COLOR_CHANGE, END } from './stitch';
import type { EncodedPattern } from './stitch-encoder';

const DST_HEADER_SIZE = 512;

/**
 * Write an encoded pattern to DST format.
 * Returns a Uint8Array containing the complete DST file.
 */
export function writeDst(pattern: EncodedPattern): Uint8Array {
  const headerBuf = writeDstHeader(pattern);
  const stitchBuf = writeDstStitches(pattern);

  const result = new Uint8Array(headerBuf.length + stitchBuf.length);
  result.set(headerBuf, 0);
  result.set(stitchBuf, headerBuf.length);
  return result;
}

// ─── Header ─────────────────────────────────────────────────────────────────

function writeDstHeader(pattern: EncodedPattern): Uint8Array {
  const header = new Uint8Array(DST_HEADER_SIZE).fill(0x20); // space-filled
  let pos = 0;

  const bounds = computeBounds(pattern);
  const stitchCount = pattern.stitches.filter((s) => s.cmd === STITCH).length;
  const colorChanges = pattern.stitches.filter((s) => s.cmd === COLOR_CHANGE).length;

  // Last stitch position
  let ax = 0, ay = 0;
  if (pattern.stitches.length > 0) {
    const last = pattern.stitches[pattern.stitches.length - 1];
    ax = Math.round(last.x * 10);
    ay = -Math.round(last.y * 10);
  }

  const lines = [
    `LA:${'LaserTrace'.padEnd(16, ' ').slice(0, 16)}\r`,
    `ST:${String(stitchCount).padStart(7, ' ')}\r`,
    `CO:${String(colorChanges).padStart(3, ' ')}\r`,
    `+X:${String(Math.abs(Math.round(bounds.maxX))).padStart(5, ' ')}\r`,
    `-X:${String(Math.abs(Math.round(bounds.minX))).padStart(5, ' ')}\r`,
    `+Y:${String(Math.abs(Math.round(bounds.maxY))).padStart(5, ' ')}\r`,
    `-Y:${String(Math.abs(Math.round(bounds.minY))).padStart(5, ' ')}\r`,
    `AX:${ax >= 0 ? '+' : '-'}${String(Math.abs(ax)).padStart(5, ' ')}\r`,
    `AY:${ay >= 0 ? '+' : '-'}${String(Math.abs(ay)).padStart(5, ' ')}\r`,
    `MX:+    0\r`,
    `MY:+    0\r`,
    `PD:******\r`,
  ];

  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      header[pos++] = line.charCodeAt(i);
    }
  }

  // End-of-header marker
  header[pos] = 0x1A;

  return header;
}

// ─── Stitch Data ────────────────────────────────────────────────────────────

function writeDstStitches(pattern: EncodedPattern): Uint8Array {
  const records: number[] = [];
  let xx = 0;
  let yy = 0;

  for (const stitch of pattern.stitches) {
    const x = stitch.x * 10; // mm to 1/10mm
    const y = stitch.y * 10;
    const dx = Math.round(x - xx);
    const dy = Math.round(y - yy);
    xx += dx;
    yy += dy;

    switch (stitch.cmd) {
      case STITCH:
      case JUMP:
        encodeRecord(records, dx, dy, stitch.cmd);
        break;
      case TRIM: {
        // Trim is encoded as a small back-and-forth jump sequence
        const delta = -4;
        encodeRecord(records, -delta / 2, -delta / 2, JUMP);
        encodeRecord(records, delta, delta, JUMP);
        encodeRecord(records, -delta, -delta, JUMP);
        encodeRecord(records, delta / 2, delta / 2, JUMP);
        break;
      }
      case COLOR_CHANGE:
        encodeColorChange(records);
        break;
      case END:
        encodeEnd(records);
        break;
    }
  }

  return new Uint8Array(records);
}

// ─── DST 3-Byte Record Encoding ────────────────────────────────────────────

function bit(b: number): number {
  return 1 << b;
}

function encodeRecord(out: number[], x: number, y: number, flags: number): void {
  y = -y; // DST flips Y

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;

  if (flags === JUMP) {
    b2 += bit(7); // jump flag
  }

  if (flags === STITCH || flags === JUMP) {
    b2 += bit(0);
    b2 += bit(1);

    // Encode X (ternary: 81, 27, 9, 3, 1)
    if (x > 40) { b2 += bit(2); x -= 81; }
    if (x < -40) { b2 += bit(3); x += 81; }
    if (x > 13) { b1 += bit(2); x -= 27; }
    if (x < -13) { b1 += bit(3); x += 27; }
    if (x > 4) { b0 += bit(2); x -= 9; }
    if (x < -4) { b0 += bit(3); x += 9; }
    if (x > 1) { b1 += bit(0); x -= 3; }
    if (x < -1) { b1 += bit(1); x += 3; }
    if (x > 0) { b0 += bit(0); x -= 1; }
    if (x < 0) { b0 += bit(1); x += 1; }

    // Encode Y (ternary: 81, 27, 9, 3, 1)
    if (y > 40) { b2 += bit(5); y -= 81; }
    if (y < -40) { b2 += bit(4); y += 81; }
    if (y > 13) { b1 += bit(5); y -= 27; }
    if (y < -13) { b1 += bit(4); y += 27; }
    if (y > 4) { b0 += bit(5); y -= 9; }
    if (y < -4) { b0 += bit(4); y += 9; }
    if (y > 1) { b1 += bit(7); y -= 3; }
    if (y < -1) { b1 += bit(6); y += 3; }
    if (y > 0) { b0 += bit(7); y -= 1; }
    if (y < 0) { b0 += bit(6); y += 1; }
  }

  out.push(b0, b1, b2);
}

function encodeColorChange(out: number[]): void {
  out.push(0, 0, 0b11000011);
}

function encodeEnd(out: number[]): void {
  out.push(0, 0, 0b11110011);
}

// ─── Bounds ─────────────────────────────────────────────────────────────────

function computeBounds(pattern: EncodedPattern): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (const s of pattern.stitches) {
    const x = s.x * 10;
    const y = s.y * 10;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}
