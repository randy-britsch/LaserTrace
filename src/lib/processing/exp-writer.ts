/**
 * EXP Binary Writer (Melco / Bernina)
 *
 * Writes Melco EXP embroidery files — a very simple format.
 * Based on pyembroidery's ExpWriter.
 *
 * Each stitch is a 2-byte record: signed int8 dx, signed int8 dy.
 * Special commands use 0x80 prefix byte.
 * Max delta per record: ±127 (12.7mm in 1/10mm units).
 */

import { STITCH, JUMP, TRIM, COLOR_CHANGE, END } from './stitch';
import type { EncodedPattern } from './stitch-encoder';

/** Write an encoded pattern to EXP format. */
export function writeExp(pattern: EncodedPattern): Uint8Array {
  const records: number[] = [];
  let xx = 0;
  let yy = 0;

  for (const stitch of pattern.stitches) {
    const x = stitch.x * 10; // mm to 1/10mm
    const y = stitch.y * 10;
    const dx = Math.round(x - xx);
    const dy = Math.round(y - yy);

    switch (stitch.cmd) {
      case STITCH:
        writeExpDelta(records, dx, -dy);
        xx += dx;
        yy += dy;
        break;
      case JUMP:
        // Jump: 0x80, 0x04, dx, dy (repeated for long jumps)
        writeExpJump(records, dx, -dy);
        xx += dx;
        yy += dy;
        break;
      case TRIM:
        // Trim is represented as a jump with zero delta
        records.push(0x80, 0x02, 0x00, 0x00);
        break;
      case COLOR_CHANGE:
        // Color change: 0x80, 0x01, 0x00, 0x00
        records.push(0x80, 0x01, 0x00, 0x00);
        break;
      case END:
        // End of file: 0x80, 0x10
        // Some readers expect trailing zeros
        records.push(0x80, 0x10);
        break;
    }
  }

  return new Uint8Array(records);
}

function writeExpDelta(out: number[], dx: number, dy: number): void {
  // Split long stitches into ±127 segments
  while (Math.abs(dx) > 127 || Math.abs(dy) > 127) {
    const sx = clamp(dx, -127, 127);
    const sy = clamp(dy, -127, 127);
    out.push(sx & 0xFF, sy & 0xFF);
    dx -= sx;
    dy -= sy;
  }
  out.push(dx & 0xFF, dy & 0xFF);
}

function writeExpJump(out: number[], dx: number, dy: number): void {
  while (Math.abs(dx) > 127 || Math.abs(dy) > 127) {
    const sx = clamp(dx, -127, 127);
    const sy = clamp(dy, -127, 127);
    out.push(0x80, 0x04, sx & 0xFF, sy & 0xFF);
    dx -= sx;
    dy -= sy;
  }
  out.push(0x80, 0x04, dx & 0xFF, dy & 0xFF);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
