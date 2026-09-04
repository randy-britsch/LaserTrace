import { readPes, readDst } from '@/lib/processing/embroidery-reader';
import { STITCH, JUMP, TRIM } from '@/lib/processing/stitch-pipeline/types';
import type { StitchPlan } from '@/lib/processing/stitch-pipeline/types';

// ---------------------------------------------------------------------------
// Helpers to build binary test data
// ---------------------------------------------------------------------------

/** Encode a string to bytes */
function strBytes(s: string): number[] {
  return Array.from(s).map((ch) => ch.charCodeAt(0));
}

/** Write a uint32 LE into an array at the given offset */
function writeU32LE(arr: number[], offset: number, value: number) {
  arr[offset] = value & 0xff;
  arr[offset + 1] = (value >> 8) & 0xff;
  arr[offset + 2] = (value >> 16) & 0xff;
  arr[offset + 3] = (value >> 24) & 0xff;
}

/**
 * Build a minimal valid PES file.
 *
 * Layout:
 *   [0..7]   signature "#PES0001"
 *   [8..11]  uint32 LE PEC offset
 *   [pecOffset..pecOffset+19]  PEC label (20 bytes, zeroed)
 *   [+20..+31] padding 12 bytes
 *   [+32..+35] thumbnail metadata 4 bytes
 *   [+36..+47] padding 12 bytes
 *   [+48]      colorChangeCount
 *   [+49..]    color indices (colorChangeCount + 1 entries)
 *   [pecOffset+512..]  stitch data block
 *     [0..15] 16-byte block header (zeroed)
 *     [16..]  encoded PEC stitches
 */
function buildPesFile(options: {
  signature?: string;
  colorIndices?: number[];
  stitchBytes?: number[];
}): Uint8Array {
  const {
    signature = '#PES0001',
    colorIndices = [1],
    stitchBytes = [0xff], // just END marker by default
  } = options;

  const pecOffset = 12; // PEC block starts right after header
  const colorChangeCount = Math.max(0, colorIndices.length - 1);

  // Stitch data starts at pecOffset + 512
  const stitchDataStart = pecOffset + 512;
  const blockHeaderSize = 16;
  const totalSize = stitchDataStart + blockHeaderSize + stitchBytes.length;

  const arr = new Array<number>(totalSize).fill(0);

  // Write signature
  const sigBytes = strBytes(signature.padEnd(8, '\0').slice(0, 8));
  for (let i = 0; i < 8; i++) arr[i] = sigBytes[i];

  // Write PEC offset
  writeU32LE(arr, 8, pecOffset);

  // PEC header: label (20 bytes zeroed) + padding (12) + thumbnail (4) + padding (12) already zeroed
  // Color change count
  arr[pecOffset + 48] = colorChangeCount;

  // Color indices
  for (let i = 0; i < colorIndices.length; i++) {
    arr[pecOffset + 49 + i] = colorIndices[i];
  }

  // Stitch data block header (16 bytes zeroed) - already zeroed
  // Stitch bytes
  for (let i = 0; i < stitchBytes.length; i++) {
    arr[stitchDataStart + blockHeaderSize + i] = stitchBytes[i];
  }

  return new Uint8Array(arr);
}

/**
 * Build a minimal valid DST file.
 *
 * Layout:
 *   [0..511]  512-byte ASCII header (with CO: field)
 *   [512..]   3-byte stitch records
 */
function buildDstFile(options: {
  colorCount?: number;
  stitchRecords?: number[][];
}): Uint8Array {
  const {
    colorCount = 1,
    stitchRecords = [[0x00, 0x00, 0xf3]], // just END marker
  } = options;

  const headerStr = `LA:test               \r\nST:000000\r\nCO:${String(colorCount).padStart(3, ' ')}\r\nMX:+00000\r\nMY:+00000\r\n`;
  const headerBytes = strBytes(headerStr);

  const totalRecordBytes = stitchRecords.length * 3;
  const totalSize = 512 + totalRecordBytes;
  const arr = new Array<number>(totalSize).fill(0x20); // fill header with spaces

  // Write header string
  for (let i = 0; i < headerBytes.length; i++) {
    arr[i] = headerBytes[i];
  }

  // Write stitch records
  for (let i = 0; i < stitchRecords.length; i++) {
    const rec = stitchRecords[i];
    arr[512 + i * 3] = rec[0];
    arr[512 + i * 3 + 1] = rec[1];
    arr[512 + i * 3 + 2] = rec[2];
  }

  return new Uint8Array(arr);
}

/**
 * Encode a 7-bit PEC stitch value (signed, -64..63).
 * Returns a single byte.
 */
function encode7bit(value: number): number {
  if (value < 0) return (value + 0x80) & 0x7f;
  return value & 0x7f;
}

/**
 * Encode a 12-bit PEC stitch value (signed, -2048..2047), optionally a jump.
 * Returns two bytes [b0, b1].
 */
function encode12bit(value: number, isJump: boolean = false): [number, number] {
  let v = value;
  if (v < 0) v += 0x1000;
  const b0 = 0x80 | ((v >> 8) & 0x0f) | (isJump ? 0x10 : 0);
  const b1 = v & 0xff;
  return [b0, b1];
}

// ---------------------------------------------------------------------------
// Helper to assert valid StitchPlan shape
// ---------------------------------------------------------------------------

function expectValidStitchPlan(plan: StitchPlan) {
  expect(plan).toHaveProperty('blocks');
  expect(plan).toHaveProperty('width');
  expect(plan).toHaveProperty('height');
  expect(plan).toHaveProperty('stitchCount');
  expect(plan).toHaveProperty('colorChanges');
  expect(Array.isArray(plan.blocks)).toBe(true);
  expect(typeof plan.width).toBe('number');
  expect(typeof plan.height).toBe('number');
  expect(typeof plan.stitchCount).toBe('number');
  expect(typeof plan.colorChanges).toBe('number');
  expect(plan.width).toBeGreaterThanOrEqual(0);
  expect(plan.height).toBeGreaterThanOrEqual(0);
  expect(plan.stitchCount).toBeGreaterThanOrEqual(0);
  expect(plan.colorChanges).toBeGreaterThanOrEqual(0);
}

// ===========================================================================
// readPes
// ===========================================================================
describe('readPes', () => {
  // ── Error handling ──────────────────────────────────────────────────────

  it('throws on files too small (< 12 bytes)', () => {
    expect(() => readPes(new Uint8Array(5))).toThrow('File too small');
  });

  it('throws on an empty Uint8Array', () => {
    expect(() => readPes(new Uint8Array(0))).toThrow('File too small');
  });

  it('throws on an 11-byte file', () => {
    expect(() => readPes(new Uint8Array(11))).toThrow('File too small');
  });

  it('throws on invalid PES signature', () => {
    const data = new Uint8Array(100).fill(0);
    const sig = strBytes('NOTAPES!');
    for (let i = 0; i < 8; i++) data[i] = sig[i];
    expect(() => readPes(data)).toThrow('Not a PES file');
  });

  it('throws on signature that starts with wrong prefix', () => {
    const data = new Uint8Array(100).fill(0);
    const sig = strBytes('XPES0001');
    for (let i = 0; i < 8; i++) data[i] = sig[i];
    expect(() => readPes(data)).toThrow('Not a PES file');
  });

  it('throws on PEC offset beyond file size', () => {
    const arr = new Array<number>(20).fill(0);
    const sig = strBytes('#PES0001');
    for (let i = 0; i < 8; i++) arr[i] = sig[i];
    // PEC offset = 99999 (way beyond file)
    writeU32LE(arr, 8, 99999);
    expect(() => readPes(new Uint8Array(arr))).toThrow('PEC offset beyond file size');
  });

  // ── Minimal valid file ─────────────────────────────────────────────────

  it('reads a minimal valid PES file with just an END marker', () => {
    const data = buildPesFile({ stitchBytes: [0xff] });
    const plan = readPes(data);

    expectValidStitchPlan(plan);
    expect(plan.blocks).toHaveLength(0);
    expect(plan.stitchCount).toBe(0);
    expect(plan.colorChanges).toBe(0);
    expect(plan.width).toBe(0);
    expect(plan.height).toBe(0);
  });

  // ── 7-bit stitch encoding ──────────────────────────────────────────────

  it('decodes 7-bit positive stitch offsets', () => {
    // Move right 10, down 20 (7-bit encoding: values 0..63 are positive)
    const stitchBytes = [
      encode7bit(10), encode7bit(20), // stitch at (10,20) in 1/10mm
      0xff, // END
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expectValidStitchPlan(plan);
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches).toHaveLength(1);

    const s = plan.blocks[0].stitches[0];
    expect(s.x).toBeCloseTo(1.0, 5); // 10 / 10 = 1.0
    expect(s.y).toBeCloseTo(2.0, 5); // 20 / 10 = 2.0
    expect(s.cmd).toBe(STITCH);
  });

  it('decodes 7-bit negative stitch offsets', () => {
    // Negative values: 64..127 map to -64..-1
    // encode7bit(-5) => (-5 + 128) & 0x7F = 123 & 0x7F = 123
    // Decoder: 123 >= 64 so 123 - 128 = -5
    const stitchBytes = [
      encode7bit(-5), encode7bit(-10),
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches).toHaveLength(1);

    const s = plan.blocks[0].stitches[0];
    expect(s.x).toBeCloseTo(-0.5, 5); // -5 / 10
    expect(s.y).toBeCloseTo(-1.0, 5); // -10 / 10
    expect(s.cmd).toBe(STITCH);
  });

  it('decodes multiple 7-bit stitches with cumulative positions', () => {
    const stitchBytes = [
      encode7bit(10), encode7bit(0),   // (10, 0)
      encode7bit(10), encode7bit(0),   // (20, 0)
      encode7bit(0),  encode7bit(10),  // (20, 10)
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    const stitches = plan.blocks[0].stitches;
    expect(stitches).toHaveLength(3);

    expect(stitches[0].x).toBeCloseTo(1.0, 5);
    expect(stitches[0].y).toBeCloseTo(0.0, 5);

    expect(stitches[1].x).toBeCloseTo(2.0, 5);
    expect(stitches[1].y).toBeCloseTo(0.0, 5);

    expect(stitches[2].x).toBeCloseTo(2.0, 5);
    expect(stitches[2].y).toBeCloseTo(1.0, 5);
  });

  // ── 12-bit stitch encoding ─────────────────────────────────────────────

  it('decodes 12-bit positive stitch offsets', () => {
    // 12-bit encoding for dx=200, dy=300
    const [dx0, dx1] = encode12bit(200);
    const [dy0, dy1] = encode12bit(300);
    const stitchBytes = [dx0, dx1, dy0, dy1, 0xff];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches).toHaveLength(1);

    const s = plan.blocks[0].stitches[0];
    expect(s.x).toBeCloseTo(20.0, 5); // 200 / 10
    expect(s.y).toBeCloseTo(30.0, 5); // 300 / 10
    expect(s.cmd).toBe(STITCH);
  });

  it('decodes 12-bit negative stitch offsets', () => {
    const [dx0, dx1] = encode12bit(-200);
    const [dy0, dy1] = encode12bit(-300);
    const stitchBytes = [dx0, dx1, dy0, dy1, 0xff];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    const s = plan.blocks[0].stitches[0];
    expect(s.x).toBeCloseTo(-20.0, 5);
    expect(s.y).toBeCloseTo(-30.0, 5);
    expect(s.cmd).toBe(STITCH);
  });

  // ── Jump detection ─────────────────────────────────────────────────────

  it('detects jump stitches in 12-bit mode (bit 4 set)', () => {
    const [dx0, dx1] = encode12bit(100, true);
    const [dy0, dy1] = encode12bit(100);
    const stitchBytes = [dx0, dx1, dy0, dy1, 0xff];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches[0].cmd).toBe(JUMP);
  });

  it('preserves a trim before a PEC trim-jump', () => {
    const [dx0, dx1] = encode12bit(100, true);
    const [dy0, dy1] = encode12bit(50, true);
    const stitchBytes = [dx0 | 0x20, dx1, dy0 | 0x20, dy1, 0xff];

    const plan = readPes(buildPesFile({ stitchBytes, colorIndices: [1] }));

    expect(plan.blocks[0].stitches).toEqual([
      { x: 0, y: 0, cmd: TRIM },
      { x: 10, y: 5, cmd: JUMP },
    ]);
  });

  it('detects jump stitches when bit 4 is set on dy byte', () => {
    // Normal dx (12-bit, no jump)
    const [dx0, dx1] = encode12bit(50);
    // dy with bit 4 set (jump)
    const dyValue = 50;
    let v = dyValue;
    if (v < 0) v += 0x1000;
    const dy0 = 0x80 | ((v >> 8) & 0x0f) | 0x10; // bit 4 set for jump
    const dy1 = v & 0xff;

    const stitchBytes = [dx0, dx1, dy0, dy1, 0xff];
    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches[0].cmd).toBe(JUMP);
  });

  // ── Color change handling ──────────────────────────────────────────────

  it('handles FE color change byte', () => {
    // stitch, color change, stitch
    const stitchBytes = [
      encode7bit(10), encode7bit(10), // first stitch
      0xfe, 0xb0, 0x01,              // color change (FE + B0 + color number)
      encode7bit(20), encode7bit(20), // second stitch (different color block)
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1, 5] });
    const plan = readPes(data);

    expectValidStitchPlan(plan);
    expect(plan.blocks).toHaveLength(2);
    expect(plan.colorChanges).toBe(1);
  });

  it('creates separate blocks for each color', () => {
    const stitchBytes = [
      encode7bit(10), encode7bit(0),
      encode7bit(20), encode7bit(0),
      0xfe, 0xb0, 0x01,               // color change
      encode7bit(5), encode7bit(5),
      encode7bit(10), encode7bit(10),
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [3, 7] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(2);
    expect(plan.blocks[0].stitches).toHaveLength(2);
    expect(plan.blocks[1].stitches).toHaveLength(2);
    // Colors should differ
    expect(plan.blocks[0].color).not.toBe(plan.blocks[1].color);
  });

  it('handles multiple color changes', () => {
    const stitchBytes = [
      encode7bit(10), encode7bit(0),
      0xfe, 0xb0, 0x01,                // change 1
      encode7bit(10), encode7bit(0),
      0xfe, 0xb0, 0x02,                // change 2
      encode7bit(10), encode7bit(0),
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1, 5, 10] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(3);
    expect(plan.colorChanges).toBe(2);
  });

  // ── Color index mapping ────────────────────────────────────────────────

  it('maps color indices to PEC palette hex colors', () => {
    const stitchBytes = [
      encode7bit(10), encode7bit(10),
      0xff,
    ];
    // PEC palette index 1 = [14, 31, 124] = "#0e1f7c"
    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].color).toBe('#0e1f7c');
  });

  it('uses fallback color when colorIndices entry is missing', () => {
    // Build with empty colorIndices array.
    // buildPesFile writes colorChangeCount = max(0, 0-1) = 0, so the PEC
    // header loop reads one byte from the zeroed buffer => colorIndices[0] = 0.
    // pecColor(0) => i = max(0, min(-1, 63)) = 0 => PEC_COLORS[0] = [14,31,124]
    const stitchBytes = [
      encode7bit(10), encode7bit(10),
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    // Reads the zeroed byte (0) as color index, pecColor(0) => PEC_COLORS[0]
    expect(plan.blocks[0].color).toBe('#0e1f7c');
  });

  // ── Bounds calculation ─────────────────────────────────────────────────

  it('calculates width and height from stitch positions', () => {
    // Two stitches: (0,0) via 7-bit encoding, then (100, 50)
    const [dx0, dx1] = encode12bit(100);
    const [dy0, dy1] = encode12bit(50);
    const stitchBytes = [
      encode7bit(0), encode7bit(0),   // stitch at (0, 0)
      dx0, dx1, dy0, dy1,             // stitch at (10, 5) in mm
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.width).toBeCloseTo(10.0, 5);   // 100/10 - 0
    expect(plan.height).toBeCloseTo(5.0, 5);   // 50/10 - 0
  });

  // ── Stitch count ───────────────────────────────────────────────────────

  it('counts only STITCH commands, not JUMPs', () => {
    const [jdx0, jdx1] = encode12bit(100, true); // jump
    const [jdy0, jdy1] = encode12bit(100);
    const stitchBytes = [
      jdx0, jdx1, jdy0, jdy1,                    // JUMP
      encode7bit(10), encode7bit(10),              // STITCH
      encode7bit(10), encode7bit(10),              // STITCH
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.stitchCount).toBe(2); // 2 normal stitches, 1 jump not counted
  });

  // ── Mixed 7-bit and 12-bit ─────────────────────────────────────────────

  it('handles mixed 7-bit and 12-bit encoding in same block', () => {
    const [dx0, dx1] = encode12bit(500);
    const [dy0, dy1] = encode12bit(500);
    const stitchBytes = [
      encode7bit(10), encode7bit(10),   // 7-bit stitch
      dx0, dx1, dy0, dy1,               // 12-bit stitch
      encode7bit(5), encode7bit(5),     // 7-bit stitch
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches).toHaveLength(3);
  });

  // ── End marker ─────────────────────────────────────────────────────────

  it('stops reading at END marker (0xFF) even if more data follows', () => {
    const stitchBytes = [
      encode7bit(10), encode7bit(10),
      0xff,
      encode7bit(20), encode7bit(20), // should be ignored
      encode7bit(30), encode7bit(30), // should be ignored
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches).toHaveLength(1);
  });

  // ── Return structure ───────────────────────────────────────────────────

  it('returns valid StitchPlan structure', () => {
    const stitchBytes = [
      encode7bit(10), encode7bit(10),
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1] });
    const plan = readPes(data);

    expectValidStitchPlan(plan);
    for (const block of plan.blocks) {
      expect(block).toHaveProperty('stitches');
      expect(block).toHaveProperty('color');
      expect(typeof block.color).toBe('string');
      expect(block.color).toMatch(/^#[0-9a-f]{6}$/);
      for (const s of block.stitches) {
        expect(s).toHaveProperty('x');
        expect(s).toHaveProperty('y');
        expect(s).toHaveProperty('cmd');
        expect(typeof s.x).toBe('number');
        expect(typeof s.y).toBe('number');
        expect([STITCH, JUMP]).toContain(s.cmd);
      }
    }
  });

  // ── Version variants ───────────────────────────────────────────────────

  it('accepts different PES version strings (#PES0040)', () => {
    const data = buildPesFile({
      signature: '#PES0040',
      stitchBytes: [encode7bit(10), encode7bit(10), 0xff],
      colorIndices: [1],
    });
    const plan = readPes(data);
    expectValidStitchPlan(plan);
    expect(plan.blocks).toHaveLength(1);
  });

  // ── Edge case: color change with no stitches before it ──────────────

  it('handles color change at the start (no stitches in first block)', () => {
    const stitchBytes = [
      0xfe, 0xb0, 0x01,               // immediate color change
      encode7bit(10), encode7bit(10),
      0xff,
    ];

    const data = buildPesFile({ stitchBytes, colorIndices: [1, 5] });
    const plan = readPes(data);

    // First block is empty (no stitches before color change), so only 1 block
    expect(plan.blocks).toHaveLength(1);
  });

  // ── Edge case: stitch data offset at exact boundary ─────────────────

  it('throws when stitch data offset is beyond file', () => {
    // Build a PES file that is too small for the stitch data at pecOffset+512
    const pecOffset = 12;
    const arr = new Array<number>(pecOffset + 100).fill(0); // not enough for +512
    const sig = strBytes('#PES0001');
    for (let i = 0; i < 8; i++) arr[i] = sig[i];
    writeU32LE(arr, 8, pecOffset);

    expect(() => readPes(new Uint8Array(arr))).toThrow('Stitch data offset beyond file size');
  });
});

// ===========================================================================
// readDst
// ===========================================================================
describe('readDst', () => {
  // ── Error handling ──────────────────────────────────────────────────────

  it('throws on files too small (< 512 bytes)', () => {
    expect(() => readDst(new Uint8Array(100))).toThrow('File too small');
  });

  it('throws on an empty Uint8Array', () => {
    expect(() => readDst(new Uint8Array(0))).toThrow('File too small');
  });

  it('throws on a 511-byte file', () => {
    expect(() => readDst(new Uint8Array(511))).toThrow('File too small');
  });

  // ── Minimal valid file with END marker ──────────────────────────────────

  it('reads a minimal DST file with just an END marker', () => {
    const data = buildDstFile({ stitchRecords: [[0x00, 0x00, 0xf3]] });
    const plan = readDst(data);

    expectValidStitchPlan(plan);
    expect(plan.blocks).toHaveLength(0);
    expect(plan.stitchCount).toBe(0);
    expect(plan.colorChanges).toBe(0);
    expect(plan.width).toBe(0);
    expect(plan.height).toBe(0);
  });

  // ── Header parsing ─────────────────────────────────────────────────────

  it('parses CO: field from header', () => {
    // The color count is parsed but used only indirectly -- verify no crash
    const data = buildDstFile({ colorCount: 5 });
    const plan = readDst(data);
    expectValidStitchPlan(plan);
  });

  it('handles header without CO: field gracefully', () => {
    // Build with a header that lacks CO:
    const headerStr = 'LA:test               \r\nST:000000\r\n';
    const headerBytes = strBytes(headerStr);
    const totalSize = 512 + 3; // +3 for end marker
    const arr = new Array<number>(totalSize).fill(0x20);
    for (let i = 0; i < headerBytes.length; i++) arr[i] = headerBytes[i];
    arr[512] = 0x00;
    arr[513] = 0x00;
    arr[514] = 0xf3;

    const plan = readDst(new Uint8Array(arr));
    expectValidStitchPlan(plan);
  });

  // ── Ternary dx/dy decoding ─────────────────────────────────────────────

  it('decodes positive X movement (+1)', () => {
    // dx=+1: set bit 0 of b0 (0x01)
    // dy=0: no bits set
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x00], // dx=+1, dy=0
        [0x00, 0x00, 0xf3], // END
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches).toHaveLength(1);
    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(0.1, 5); // 1/10
    expect(plan.blocks[0].stitches[0].y).toBeCloseTo(0.0, 5);
    expect(plan.blocks[0].stitches[0].cmd).toBe(STITCH);
  });

  it('decodes negative X movement (-1)', () => {
    // dx=-1: set bit 1 of b0 (0x02)
    const data = buildDstFile({
      stitchRecords: [
        [0x02, 0x00, 0x00], // dx=-1, dy=0
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(-0.1, 5);
    expect(plan.blocks[0].stitches[0].y).toBeCloseTo(0.0, 5);
  });

  it('decodes positive Y movement (+1, inverted)', () => {
    // dy=+1 raw: set bit 7 of b0 (0x80)
    // But DST inverts Y, so result should be -1/10 = -0.1
    const data = buildDstFile({
      stitchRecords: [
        [0x80, 0x00, 0x00], // dx=0, dy_raw=+1
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(0.0, 5);
    expect(plan.blocks[0].stitches[0].y).toBeCloseTo(-0.1, 5); // inverted
  });

  it('decodes negative Y movement (-1, inverted)', () => {
    // dy=-1 raw: set bit 6 of b0 (0x40)
    // Inverted -> result is +1/10 = +0.1
    const data = buildDstFile({
      stitchRecords: [
        [0x40, 0x00, 0x00], // dx=0, dy_raw=-1
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(0.0, 5);
    expect(plan.blocks[0].stitches[0].y).toBeCloseTo(0.1, 5); // inverted
  });

  it('decodes larger ternary X value (+9, +3, +1 = +13)', () => {
    // dx=+9: bit 2 of b0 (0x04)
    // dx=+3: bit 0 of b1 (b1 0x01)
    // dx=+1: bit 0 of b0 (0x01)
    // Total dx = 9 + 3 + 1 = 13
    const data = buildDstFile({
      stitchRecords: [
        [0x04 | 0x01, 0x01, 0x00], // dx=9+1+3=13, dy=0
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(1.3, 5); // 13/10
  });

  it('decodes ternary with large components from b2', () => {
    // dx=+81: bit 2 of b2 (0x04)
    const data = buildDstFile({
      stitchRecords: [
        [0x00, 0x00, 0x04], // dx=+81, dy=0
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(8.1, 5); // 81/10
  });

  it('decodes ternary with negative large component dx=-81', () => {
    // dx=-81: bit 3 of b2 (0x08)
    const data = buildDstFile({
      stitchRecords: [
        [0x00, 0x00, 0x08], // dx=-81, dy=0
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(-8.1, 5);
  });

  it('decodes ternary Y components from b1 and b2', () => {
    // dy=+81 raw: bit 5 of b2 (0x20), inverted -> -81
    // dy=+27 raw: bit 5 of b1 (0x20), inverted -> -27
    // Total raw dy = 81+27 = 108, inverted = -108
    const data = buildDstFile({
      stitchRecords: [
        [0x00, 0x20, 0x20], // dx=0, dy_raw=81+27=108, inverted=-108
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].y).toBeCloseTo(-10.8, 5);
  });

  it('accumulates positions across multiple stitch records', () => {
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x00], // dx=+1
        [0x01, 0x00, 0x00], // dx=+1 (cumulative: x=2)
        [0x01, 0x00, 0x00], // dx=+1 (cumulative: x=3)
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches).toHaveLength(3);
    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(0.1, 5);
    expect(plan.blocks[0].stitches[1].x).toBeCloseTo(0.2, 5);
    expect(plan.blocks[0].stitches[2].x).toBeCloseTo(0.3, 5);
  });

  // ── Jump detection ─────────────────────────────────────────────────────

  it('detects jump stitches (bit 7 of b2)', () => {
    // Jump: bit 7 of b2 = 0x80
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x80], // jump with dx=+1
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches).toHaveLength(1);
    expect(plan.blocks[0].stitches[0].cmd).toBe(JUMP);
  });

  // ── Color change detection ─────────────────────────────────────────────

  it('detects color change (bit 6 of b2, no jump)', () => {
    // Color change: bit 6 of b2 = 0x40, bit 7 NOT set
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x00],  // normal stitch
        [0x00, 0x00, 0x40],  // color change
        [0x01, 0x00, 0x00],  // normal stitch (new color)
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks).toHaveLength(2);
    expect(plan.colorChanges).toBe(1);
  });

  it('treats bit 6 + bit 7 as jump, not color change', () => {
    // Both bit 7 and bit 6 set: isJump = true, isColorChange = false (because of !isJump guard)
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0xc0], // 0xC0 = bit 7 + bit 6: treated as JUMP
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches[0].cmd).toBe(JUMP);
  });

  // ── Multiple color blocks ──────────────────────────────────────────────

  it('creates multiple blocks with color changes', () => {
    const data = buildDstFile({
      colorCount: 3,
      stitchRecords: [
        [0x01, 0x00, 0x00],  // stitch in block 0
        [0x01, 0x00, 0x00],  // stitch in block 0
        [0x00, 0x00, 0x40],  // color change 1
        [0x01, 0x00, 0x00],  // stitch in block 1
        [0x00, 0x00, 0x40],  // color change 2
        [0x01, 0x00, 0x00],  // stitch in block 2
        [0x01, 0x00, 0x00],  // stitch in block 2
        [0x01, 0x00, 0x00],  // stitch in block 2
        [0x00, 0x00, 0xf3],  // END
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks).toHaveLength(3);
    expect(plan.blocks[0].stitches).toHaveLength(2);
    expect(plan.blocks[1].stitches).toHaveLength(1);
    expect(plan.blocks[2].stitches).toHaveLength(3);
    expect(plan.colorChanges).toBe(2);
  });

  it('assigns alternating default colors to blocks', () => {
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x00],
        [0x00, 0x00, 0x40],  // color change
        [0x01, 0x00, 0x00],
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks).toHaveLength(2);
    expect(plan.blocks[0].color).toBe('#000000'); // first default color
    expect(plan.blocks[1].color).toBe('#FF0000'); // second default color
  });

  // ── End marker ─────────────────────────────────────────────────────────

  it('stops reading at END marker (0x00, 0x00, 0xF3)', () => {
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x00],
        [0x00, 0x00, 0xf3],  // END
        [0x01, 0x00, 0x00],  // should be ignored
        [0x01, 0x00, 0x00],  // should be ignored
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches).toHaveLength(1);
  });

  // ── Bounds calculation ─────────────────────────────────────────────────

  it('calculates width and height from stitch positions', () => {
    // First stitch at origin, then move right, then move down.
    // This ensures a spread in both x and y.
    const data = buildDstFile({
      stitchRecords: [
        [0x00, 0x00, 0x00],  // dx=0, dy=0 -> stitch at origin
        [0x00, 0x00, 0x04],  // dx=+81 -> stitch at (81, 0)
        [0x80, 0x00, 0x00],  // dy_raw=+1, inverted=-1 -> stitch at (81, -1)
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    // x range: 0 to 8.1 => width 8.1
    // y range: -0.1 to 0 => height 0.1
    expect(plan.width).toBeCloseTo(8.1, 4);
    expect(plan.height).toBeCloseTo(0.1, 4);
  });

  // ── Stitch count ───────────────────────────────────────────────────────

  it('counts only STITCH commands, not JUMPs', () => {
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x80], // JUMP
        [0x01, 0x00, 0x00], // STITCH
        [0x01, 0x00, 0x00], // STITCH
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.stitchCount).toBe(2);
  });

  // ── Empty stitch data ──────────────────────────────────────────────────

  it('handles file with only END marker gracefully', () => {
    const data = buildDstFile({
      stitchRecords: [[0x00, 0x00, 0xf3]],
    });
    const plan = readDst(data);

    expectValidStitchPlan(plan);
    expect(plan.blocks).toHaveLength(0);
    expect(plan.width).toBe(0);
    expect(plan.height).toBe(0);
  });

  // ── Return structure ───────────────────────────────────────────────────

  it('returns valid StitchPlan structure', () => {
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x00],
        [0x01, 0x00, 0x00],
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expectValidStitchPlan(plan);
    for (const block of plan.blocks) {
      expect(block).toHaveProperty('stitches');
      expect(block).toHaveProperty('color');
      expect(typeof block.color).toBe('string');
      for (const s of block.stitches) {
        expect(s).toHaveProperty('x');
        expect(s).toHaveProperty('y');
        expect(s).toHaveProperty('cmd');
      }
    }
  });

  // ── Inverted Y axis ────────────────────────────────────────────────────

  it('inverts Y axis: positive raw dy produces negative final y', () => {
    // raw dy: +9 (bit 5 of b0 = 0x20) => inverted = -9
    const data = buildDstFile({
      stitchRecords: [
        [0x20, 0x00, 0x00], // dy_raw=+9, dx=0
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].y).toBeCloseTo(-0.9, 5); // -9/10
    expect(plan.blocks[0].stitches[0].x).toBeCloseTo(0.0, 5);
  });

  it('inverts Y axis: negative raw dy produces positive final y', () => {
    // raw dy: -9 (bit 4 of b0 = 0x10) => inverted = +9
    const data = buildDstFile({
      stitchRecords: [
        [0x10, 0x00, 0x00], // dy_raw=-9, dx=0
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks[0].stitches[0].y).toBeCloseTo(0.9, 5); // +9/10
  });

  // ── Color change with no stitches before ───────────────────────────────

  it('handles color change at the very start gracefully', () => {
    const data = buildDstFile({
      stitchRecords: [
        [0x00, 0x00, 0x40],  // color change right away
        [0x01, 0x00, 0x00],  // stitch
        [0x00, 0x00, 0xf3],
      ],
    });
    const plan = readDst(data);

    // Empty first block is discarded, so only 1 block
    expect(plan.blocks).toHaveLength(1);
  });

  // ── Comprehensive combined test ────────────────────────────────────────

  it('handles a complex DST with stitches, jumps, and color changes', () => {
    const data = buildDstFile({
      colorCount: 2,
      stitchRecords: [
        [0x01, 0x00, 0x80],  // JUMP dx=+1
        [0x01, 0x00, 0x00],  // STITCH dx=+1
        [0x04, 0x00, 0x00],  // STITCH dx=+9
        [0x00, 0x00, 0x40],  // COLOR CHANGE
        [0x01, 0x00, 0x00],  // STITCH dx=+1
        [0x02, 0x00, 0x00],  // STITCH dx=-1
        [0x00, 0x00, 0xf3],  // END
      ],
    });
    const plan = readDst(data);

    expect(plan.blocks).toHaveLength(2);
    expect(plan.colorChanges).toBe(1);
    // Block 0: jump + 2 stitches
    expect(plan.blocks[0].stitches).toHaveLength(3);
    // Block 1: 2 stitches
    expect(plan.blocks[1].stitches).toHaveLength(2);
    // Stitch count = only STITCH commands (not jumps)
    expect(plan.stitchCount).toBe(4); // 2 in block 0 + 2 in block 1
  });

  // ── Data without end marker ────────────────────────────────────────────

  it('handles DST data that ends without an explicit END marker', () => {
    // File just runs out of data -- no 0x00,0x00,0xF3
    const data = buildDstFile({
      stitchRecords: [
        [0x01, 0x00, 0x00],
        [0x01, 0x00, 0x00],
        // No END marker, file just ends
      ],
    });

    // Should not throw -- loop just ends when pos + 2 >= data.length
    const plan = readDst(data);

    expectValidStitchPlan(plan);
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].stitches).toHaveLength(2);
  });
});

// ===========================================================================
// Shared behavior
// ===========================================================================
describe('readPes and readDst shared behavior', () => {
  it('both return zero-dimension plan for single-point data', () => {
    // PES: single stitch at origin
    const pesData = buildPesFile({
      stitchBytes: [encode7bit(0), encode7bit(0), 0xff],
      colorIndices: [1],
    });
    const pesPlan = readPes(pesData);
    expect(pesPlan.width).toBe(0);
    expect(pesPlan.height).toBe(0);

    // DST: single stitch at origin (dx=0, dy=0)
    const dstData = buildDstFile({
      stitchRecords: [
        [0x00, 0x00, 0x00], // dx=0, dy=0
        [0x00, 0x00, 0xf3],
      ],
    });
    const dstPlan = readDst(dstData);
    expect(dstPlan.width).toBe(0);
    expect(dstPlan.height).toBe(0);
  });

  it('both handle empty stitch data producing empty blocks', () => {
    const pesPlan = readPes(buildPesFile({ stitchBytes: [0xff] }));
    expect(pesPlan.blocks).toHaveLength(0);

    const dstPlan = readDst(buildDstFile({ stitchRecords: [[0x00, 0x00, 0xf3]] }));
    expect(dstPlan.blocks).toHaveLength(0);
  });
});
