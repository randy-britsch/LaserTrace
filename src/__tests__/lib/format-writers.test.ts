import { writePes } from '@/lib/processing/pes-writer';
import { writeDst } from '@/lib/processing/dst-writer';
import { STITCH, JUMP, COLOR_CHANGE, END } from '@/lib/processing/stitch';
import type { EncodedPattern } from '@/lib/processing/stitch-encoder';

function makePattern(stitches: { x: number; y: number; cmd: number }[], colors: string[] = ['#ff0000']): EncodedPattern {
  return {
    stitches,
    colors,
    width: 50,
    height: 50,
  };
}

describe('writePes', () => {
  it('produces a valid PES file with correct signature', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writePes(pattern);
    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.length).toBeGreaterThan(100);

    // Check PES signature: #PES0001
    const sig = String.fromCharCode(...data.slice(0, 8));
    expect(sig).toBe('#PES0001');
  });

  it('includes PEC end marker (0xFF)', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writePes(pattern);
    // Should contain 0xFF (PEC end marker) somewhere
    expect(data.includes(0xFF)).toBe(true);
  });

  it('handles multiple colors', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: STITCH },
      { x: 10, y: 0, cmd: END },
    ], ['#ff0000', '#00ff00']);

    const data = writePes(pattern);
    expect(data.length).toBeGreaterThan(100);
    // Color change marker in PEC: 0xFE 0xB0
    const hasCc = data.some((_, i) => data[i] === 0xFE && data[i + 1] === 0xB0);
    expect(hasCc).toBe(true);
  });

  it('handles empty pattern', () => {
    const pattern = makePattern([{ x: 0, y: 0, cmd: END }]);
    const data = writePes(pattern);
    expect(data.length).toBeGreaterThan(8);
  });
});

describe('writeDst', () => {
  it('produces a valid DST file with correct header', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeDst(pattern);
    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.length).toBeGreaterThan(512); // Header is 512 bytes

    // Check header starts with LA:
    const headerStart = String.fromCharCode(...data.slice(0, 3));
    expect(headerStart).toBe('LA:');
  });

  it('has 512-byte header', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeDst(pattern);
    // Byte 0x1A (end-of-header marker) should be in the header area
    expect(data.slice(0, 512)).toContain(0x1A);
  });

  it('encodes stitches as 3-byte records', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
      { x: 2, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeDst(pattern);
    // After 512-byte header, stitch data in 3-byte records
    const stitchDataLen = data.length - 512;
    expect(stitchDataLen % 3).toBe(0);
  });

  it('ends with end record (0xF3)', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeDst(pattern);
    // End record: last 3 bytes, b2 = 0b11110011 = 0xF3
    const lastRecord = data.slice(-3);
    expect(lastRecord[2]).toBe(0xF3);
  });

  it('handles color change', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ], ['#ff0000', '#00ff00']);

    const data = writeDst(pattern);
    // Color change record: b2 = 0b11000011 = 0xC3
    const stitchData = data.slice(512);
    let hasCc = false;
    for (let i = 0; i < stitchData.length; i += 3) {
      if (stitchData[i + 2] === 0xC3) { hasCc = true; break; }
    }
    expect(hasCc).toBe(true);
  });
});
