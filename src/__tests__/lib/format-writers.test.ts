import { writePes, writePesV6 } from '@/lib/processing/pes-writer';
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

function readPesPecColorIndices(data: Uint8Array): number[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const pecOffset = view.getUint32(8, true);
  const colorTableStart = pecOffset + 20 + 12 + 4 + 12;
  const colorChangeCount = data[colorTableStart];
  const colorCount = colorChangeCount + 1;

  return Array.from(data.slice(colorTableStart + 1, colorTableStart + 1 + colorCount));
}

function readPecCommand(data: Uint8Array, offset: number): { dx: number; dy: number; trim: boolean; jump: boolean; next: number } {
  const readValue = (pos: number) => {
    const b0 = data[pos];
    if ((b0 & 0x80) === 0) {
      const value = b0 & 0x7f;
      return { value: value > 63 ? value - 128 : value, trim: false, jump: false, next: pos + 1 };
    }

    const raw = ((b0 & 0x0f) << 8) | data[pos + 1];
    return {
      value: raw >= 0x800 ? raw - 0x1000 : raw,
      trim: (b0 & 0x20) !== 0,
      jump: (b0 & 0x10) !== 0,
      next: pos + 2,
    };
  };

  const x = readValue(offset);
  const y = readValue(x.next);
  return { dx: x.value, dy: y.value, trim: x.trim || y.trim, jump: x.jump || y.jump || x.trim || y.trim, next: y.next };
}

function pecStitchStart(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getUint32(8, true) + 512 + 16;
}

function findBytes(data: Uint8Array, needle: number[]): number {
  for (let i = 0; i <= data.length - needle.length; i++) {
    if (needle.every((value, offset) => data[i + offset] === value)) {
      return i;
    }
  }
  return -1;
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

  it('preserves Floyd-like color families in the PEC palette table', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: COLOR_CHANGE },
      { x: 15, y: 0, cmd: COLOR_CHANGE },
      { x: 20, y: 0, cmd: COLOR_CHANGE },
      { x: 25, y: 0, cmd: COLOR_CHANGE },
      { x: 30, y: 0, cmd: COLOR_CHANGE },
      { x: 35, y: 0, cmd: COLOR_CHANGE },
      { x: 35, y: 0, cmd: END },
    ], [
      '#ffffff', // eye white
      '#80a3b8', // blue skin
      '#6c5945', // warm shorts shadow
      '#63173a', // deep magenta hair shadow
      '#3b2f27', // dark brown clothing detail
      '#1d1c1c', // black outline/fabric
      '#32455c', // dark blue skin shadow
      '#454343', // neutral gray buckle/detail
    ]);

    expect(readPesPecColorIndices(writePes(pattern))).toEqual([
      29, // White
      32, // Sky Blue
      24, // Dark Brown
      51, // Dark Fuchsia
      24, // Dark Brown
      20, // Black
      2, // Blue
      39, // Gray
    ]);
  });

  it('writes true RGB white in the PES v6 thread chart', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ], ['#ffffff', '#111827']);

    const data = writePesV6(pattern, {
      designName: 'white-test',
      threads: [
        { description: 'White' },
        { description: 'Dark Navy' },
      ],
    });

    expect(String.fromCharCode(...data.slice(0, 8))).toBe('#PES0060');
    expect(readPesPecColorIndices(data)[0]).toBe(29);

    const whiteThreadOffset = findBytes(data, [0xff, 0xff, 0xff, 0x00, 0x0a, 0x00, 0x00, 0x00]);
    expect(whiteThreadOffset).toBeGreaterThan(-1);
    expect(findBytes(data, Array.from(new TextEncoder().encode('White')))).toBeGreaterThan(-1);
    expect(findBytes(data, Array.from(new TextEncoder().encode('PES')))).toBeGreaterThan(-1);
    expect(findBytes(data, Array.from(new TextEncoder().encode('Embroidery_Thread')))).toBeGreaterThan(-1);
  });

  it('can embed Isacord white thread metadata for Bernette workflows', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ], ['#ffffff']);

    const data = writePesV6(pattern, {
      designName: 'isacord-white',
      threads: [{
        catalogNumber: '0015',
        description: 'White',
        brand: 'Isacord',
        chart: 'Polyester',
      }],
    });

    expect(findBytes(data, Array.from(new TextEncoder().encode('0015')))).toBeGreaterThan(-1);
    expect(findBytes(data, Array.from(new TextEncoder().encode('White')))).toBeGreaterThan(-1);
    expect(findBytes(data, Array.from(new TextEncoder().encode('Isacord')))).toBeGreaterThan(-1);
    expect(findBytes(data, Array.from(new TextEncoder().encode('Polyester')))).toBeGreaterThan(-1);
  });

  it('keeps the first PES design jump inside its declared bounds for offset artwork', () => {
    // A Brother machine rejected an earlier file whose first CSewSeg point
    // started at the pattern origin, outside the CEmbOne design rectangle.
    const pattern = makePattern([
      { x: 50, y: 100, cmd: JUMP },
      { x: 50, y: 100, cmd: STITCH },
      { x: 70, y: 120, cmd: STITCH },
      { x: 70, y: 120, cmd: END },
    ]);
    const data = writePesV6(pattern, { hoopWidthMm: 130, hoopHeightMm: 180 });
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const embOne = findBytes(data, Array.from(new TextEncoder().encode('CEmbOne')));
    const sewSeg = findBytes(data, Array.from(new TextEncoder().encode('CSewSeg')));

    expect(embOne).toBeGreaterThan(0);
    expect(sewSeg).toBeGreaterThan(embOne);
    const width = view.getUint16(embOne + 53, true);
    const height = view.getUint16(embOne + 55, true);
    const firstX = view.getUint16(sewSeg + 13, true);
    const firstY = view.getInt16(sewSeg + 15, true);

    expect([width, height]).toEqual([200, 200]);
    expect([firstX, firstY]).toEqual([100, -100]);
    expect(firstX).toBeGreaterThanOrEqual(0);
    expect(firstX).toBeLessThanOrEqual(width);
    expect(firstY).toBeGreaterThanOrEqual(-height);
    expect(firstY).toBeLessThanOrEqual(0);
  });

  it('keeps bright cartoon warm colors from collapsing to one PEC color', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: COLOR_CHANGE },
      { x: 15, y: 0, cmd: COLOR_CHANGE },
      { x: 20, y: 0, cmd: COLOR_CHANGE },
      { x: 20, y: 0, cmd: END },
    ], [
      '#fdca89', // peach/tan highlight
      '#fdcf08', // saturated yellow
      '#f89a4f', // orange accent
      '#575b63', // neutral dark grey
      '#e81215', // red
    ]);

    const indices = readPesPecColorIndices(writePes(pattern));
    expect(new Set(indices.slice(0, 3)).size).toBe(3);
    expect([18, 33, 34, 35, 42, 47, 52, 57, 62, 63, 64]).toContain(indices[0]);
    expect([11, 12, 13, 34, 58, 60, 63]).toContain(indices[1]);
    expect([6, 11, 12, 26, 33, 36, 52, 62]).toContain(indices[2]);
    expect([16, 19, 23, 39, 40]).toContain(indices[3]);
    expect([5, 25, 28, 48, 49, 51]).toContain(indices[4]);
  });

  it('keeps distinct neutral grays on different PEC slots', () => {
    const pattern = makePattern([
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: COLOR_CHANGE },
      { x: 10, y: 0, cmd: STITCH },
      { x: 15, y: 0, cmd: END },
    ], ['#a8a8a8', '#9ca3af']);

    const indices = readPesPecColorIndices(writePes(pattern));
    expect(new Set(indices).size).toBe(2);
    expect(indices[0]).not.toBe(indices[1]);
  });

  it('handles empty pattern', () => {
    const pattern = makePattern([{ x: 0, y: 0, cmd: END }]);
    const data = writePes(pattern);
    expect(data.length).toBeGreaterThan(8);
  });

  it('carries an explicit trim on the travel jump', () => {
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
    let trimOffset = pecStitchStart(data);
    for (let index = 0; index < 4 && !readPecCommand(data, trimOffset).trim; index++) {
      trimOffset = readPecCommand(data, trimOffset).next;
    }
    const trimJump = readPecCommand(data, trimOffset);
    const next = readPecCommand(data, trimJump.next);

    expect(trimJump.trim).toBe(true);
    expect(trimJump.jump).toBe(true);
    expect(trimJump.dx).toBe(150);
    expect(trimJump.dy).toBe(50);
    expect(data[trimOffset] & 0x30).toBe(0x20);
    expect(next.trim).toBe(false);
    expect(next.jump).toBe(false);
  });

  it('starts pre-stitch travel with an ordinary jump', () => {
    const pattern = makePattern([
      { x: 22, y: 0, cmd: JUMP },
      { x: 33.6, y: 52.2, cmd: JUMP },
      { x: 33.6, y: 52.2, cmd: STITCH },
      { x: 0, y: 0, cmd: END },
    ]);

    const data = writePes(pattern);
    const first = readPecCommand(data, pecStitchStart(data));

    expect(first.dx).toBe(220);
    expect(first.dy).toBe(0);
    expect(first.trim).toBe(false);
    expect(first.jump).toBe(true);
    expect(data[pecStitchStart(data)] & 0x30).toBe(0x10);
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
