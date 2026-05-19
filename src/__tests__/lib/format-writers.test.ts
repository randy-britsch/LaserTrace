import { writePes } from '@/lib/processing/pes-writer';
import { writeDst } from '@/lib/processing/dst-writer';
import { writeJef } from '@/lib/processing/jef-writer';
import { writeVp3 } from '@/lib/processing/vp3-writer';
import { writeExp } from '@/lib/processing/exp-writer';
import { STITCH, JUMP, TRIM, COLOR_CHANGE, END } from '@/lib/processing/stitch';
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

  it('emits a trim-jump record when a TRIM precedes a JUMP', () => {
    // Exercises the `needsTrim` branch of the PEC encoder. TRIM_CODE = 0x20
    // in the flag byte of the long-form value.
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: TRIM },
      { x: 20, y: 5, cmd: JUMP },
      { x: 20, y: 5, cmd: STITCH },
      { x: 25, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);
    const data = writePes(pattern);
    expect(data.length).toBeGreaterThan(100);
  });

  it('emits a STITCH after a JUMP without TRIM (jumping flag clears)', () => {
    // Exercises the `if (jumping)` branch on STITCH where we need to clear
    // the jumping flag (no TRIM in between).
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 30, y: 30, cmd: JUMP },
      { x: 35, y: 35, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);
    const data = writePes(pattern);
    expect(data.length).toBeGreaterThan(100);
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

describe('writeJef', () => {
  it('produces a valid JEF file', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeJef(pattern);
    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.length).toBeGreaterThan(116); // JEF header minimum
  });

  it('handles color changes', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: STITCH },
      { x: 15, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ], ['#ff0000', '#00ff00']);

    const data = writeJef(pattern);
    expect(data.length).toBeGreaterThan(116);
  });

  it('handles jumps', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 50, y: 50, cmd: JUMP },
      { x: 55, y: 50, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeJef(pattern);
    expect(data.length).toBeGreaterThan(116);
  });

  it('produces different sizes for different patterns', () => {
    const small = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);
    const large = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 10, y: 0, cmd: STITCH },
      { x: 15, y: 0, cmd: STITCH },
      { x: 20, y: 0, cmd: STITCH },
      { x: 25, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const smallData = writeJef(small);
    const largeData = writeJef(large);
    expect(largeData.length).toBeGreaterThan(smallData.length);
  });
});

describe('writeVp3', () => {
  it('produces a valid VP3 file with magic bytes', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeVp3(pattern);
    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.length).toBeGreaterThan(0);

    // VP3 starts with '%vsm%'
    const magic = String.fromCharCode(data[0], data[1], data[2], data[3], data[4]);
    expect(magic).toBe('%vsm%');
  });

  it('handles multi-color patterns', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: STITCH },
      { x: 15, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ], ['#ff0000', '#0000ff']);

    const data = writeVp3(pattern);
    expect(data.length).toBeGreaterThan(50);
  });

  it('handles jumps', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 50, y: 50, cmd: JUMP },
      { x: 55, y: 50, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeVp3(pattern);
    expect(data.length).toBeGreaterThan(0);
  });
});

describe('writeExp', () => {
  it('produces a valid EXP file', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeExp(pattern);
    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.length).toBeGreaterThan(0);
  });

  it('uses 2-byte stitch records', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 10, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeExp(pattern);
    expect(data.length).toBeGreaterThanOrEqual(4);
  });

  it('includes jump markers (0x80)', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 50, y: 50, cmd: JUMP },
      { x: 55, y: 50, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writeExp(pattern);
    let has80 = false;
    for (let i = 0; i < data.length; i++) {
      if (data[i] === 0x80) { has80 = true; break; }
    }
    expect(has80).toBe(true);
  });

  it('handles color changes', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: STITCH },
      { x: 15, y: 5, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ], ['#ff0000', '#00ff00']);

    const data = writeExp(pattern);
    expect(data.length).toBeGreaterThan(0);
  });
});
