/**
 * Embroidery File Reader
 *
 * Reads PES and DST embroidery files back into stitch plans
 * for display and re-export.
 */

import { STITCH, JUMP, TRIM, COLOR_CHANGE, END, type StitchBlock, type StitchPlan } from './stitch';

// Standard Brother PEC palette (same as pes-writer.ts)
const PEC_COLORS: [number, number, number][] = [
  [14, 31, 124], [10, 85, 163], [0, 135, 119], [75, 107, 175],
  [237, 23, 31], [209, 92, 0], [145, 54, 151], [228, 154, 203],
  [145, 95, 172], [158, 214, 125], [232, 169, 0], [254, 186, 53],
  [255, 255, 0], [112, 188, 31], [186, 152, 0], [168, 168, 168],
  [125, 111, 0], [255, 255, 179], [79, 85, 86], [0, 0, 0],
  [11, 61, 145], [119, 1, 118], [41, 49, 51], [42, 19, 1],
  [246, 74, 138], [178, 118, 36], [252, 187, 197], [254, 55, 15],
  [240, 240, 240], [106, 28, 138], [168, 221, 196], [37, 132, 187],
  [254, 179, 67], [255, 243, 107], [208, 166, 96], [209, 84, 0],
  [102, 186, 73], [19, 74, 70], [135, 135, 135], [216, 204, 198],
  [67, 86, 7], [253, 217, 222], [249, 147, 188], [0, 56, 34],
  [178, 175, 212], [104, 106, 176], [239, 227, 185], [247, 56, 102],
  [181, 75, 100], [19, 43, 26], [199, 1, 86], [254, 158, 50],
  [168, 222, 235], [0, 103, 62], [78, 41, 144], [47, 126, 32],
  [255, 204, 204], [255, 217, 17], [9, 91, 166], [240, 249, 112],
  [227, 243, 91], [255, 153, 0], [255, 240, 141], [255, 200, 200],
];

function pecColor(index: number): string {
  const i = Math.max(0, Math.min(index - 1, PEC_COLORS.length - 1));
  const [r, g, b] = PEC_COLORS[i];
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

// ─── PES Reader ─────────────────────────────────────────────────────────────

/**
 * Read a PES file and return a StitchPlan.
 * Supports PES v1 truncated format (most common).
 */
export function readPes(data: Uint8Array): StitchPlan {
  if (data.length < 12) throw new Error('File too small to be a PES file');

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

  // Verify PES signature
  const sig = String.fromCharCode(...data.slice(0, 8));
  if (!sig.startsWith('#PES')) throw new Error('Not a PES file (invalid signature)');

  // Read PEC offset
  const pecOffset = view.getUint32(8, true);
  if (pecOffset >= data.length) throw new Error('PEC offset beyond file size');

  const threadColors = parsePesV6ThreadColors(data, pecOffset);
  return readPecBlock(data, pecOffset, threadColors);
}

function parsePesV6ThreadColors(data: Uint8Array, pecOffset: number): string[] | null {
  const sig = String.fromCharCode(...data.slice(0, 8));
  if (sig !== '#PES0060') return null;

  try {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let pos = 12;
    if (pos + 4 > pecOffset) return null;
    pos += 2; // hoop selector
    pos += 2; // version sub-tag

    for (let index = 0; index < 5; index++) {
      pos = skipPesString8(data, pos, pecOffset);
    }

    pos += 36; // page / hoop layout uint16 fields
    if (pos >= pecOffset) return null;
    const fromImageLength = data[pos];
    pos += 1 + fromImageLength;
    pos += 24; // affine matrix floats
    pos += 6; // pattern count uint16 fields
    if (pos + 2 > pecOffset) return null;

    const threadCount = view.getUint16(pos, true);
    pos += 2;
    const colors: string[] = [];
    for (let index = 0; index < threadCount; index++) {
      pos = skipPesString8(data, pos, pecOffset);
      if (pos + 8 > pecOffset) return null;
      const r = data[pos];
      const g = data[pos + 1];
      const b = data[pos + 2];
      colors.push(rgbToHex(r, g, b));
      pos += 4; // rgb + unknown byte
      pos += 4; // custom color marker
      pos = skipPesString8(data, pos, pecOffset);
      pos = skipPesString8(data, pos, pecOffset);
      pos = skipPesString8(data, pos, pecOffset);
    }
    return colors.length > 0 ? colors : null;
  } catch {
    return null;
  }
}

function skipPesString8(data: Uint8Array, pos: number, end: number): number {
  if (pos >= end) throw new Error('PES string offset beyond header');
  const length = data[pos];
  const next = pos + 1 + length;
  if (next > end) throw new Error('PES string extends beyond header');
  return next;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function readPecBlock(data: Uint8Array, offset: number, threadColors: string[] | null = null): StitchPlan {
  // PEC header: label (20 bytes) + padding (12) + thumbnail meta (4) + padding (12) + colorChangeCount (1) + colorIndices
  const headerStart = offset;

  // Skip label (20 bytes)
  let pos = headerStart + 20;

  // Skip 12 bytes padding
  pos += 12;

  // Skip 4 bytes thumbnail metadata
  pos += 4;

  // Skip 12 bytes padding
  pos += 12;

  // Color change count
  const colorChangeCount = data[pos];
  pos += 1;

  // Read color indices
  const colorIndices: number[] = [];
  for (let i = 0; i <= colorChangeCount; i++) {
    if (pos < data.length) {
      colorIndices.push(data[pos]);
      pos++;
    }
  }

  // Skip to stitch data (at header + 512)
  const stitchDataStart = headerStart + 512;
  if (stitchDataStart >= data.length) throw new Error('Stitch data offset beyond file size');

  // Read PEC stitch data header
  pos = stitchDataStart;

  // Skip block header (2 + 3 + 3 + 2 + 2 + 2 + 2 = 16 bytes)
  pos += 16;

  // Decode PEC stitches
  const rawStitches = decodePecStitches(data, pos);

  // Build stitch blocks by color
  return buildStitchPlan(rawStitches, colorIndices, threadColors);
}

interface RawStitch {
  x: number;
  y: number;
  cmd: number;
}

function decodePecStitches(data: Uint8Array, startPos: number): RawStitch[] {
  const stitches: RawStitch[] = [];
  let pos = startPos;
  let x = 0, y = 0;

  while (pos < data.length) {
    const b0 = data[pos];

    if (b0 === 0xFF) {
      // End
      stitches.push({ x, y, cmd: END });
      break;
    }

    if (b0 === 0xFE && pos + 1 < data.length) {
      // Color change
      pos += 2; // skip FE + B0
      pos += 1; // skip color number
      stitches.push({ x, y, cmd: COLOR_CHANGE });
      continue;
    }

    // Decode dx
    let dx: number;
    let isJump = false;
    let isTrim = false;

    if (b0 & 0x80) {
      // 12-bit value
      if (pos + 1 >= data.length) break;
      const b1 = data[pos + 1];
      pos += 2;

      isJump = !!(b0 & 0x20) || !!(b0 & 0x10);
      isTrim = !!(b0 & 0x20);
      dx = ((b0 & 0x0F) << 8) | b1;
      if (dx >= 0x800) dx -= 0x1000;
    } else {
      // 7-bit value
      pos += 1;
      dx = b0;
      if (dx >= 0x40) dx -= 0x80;
    }

    // Decode dy
    if (pos >= data.length) break;
    const c0 = data[pos];
    let dy: number;

    if (c0 & 0x80) {
      if (pos + 1 >= data.length) break;
      const c1 = data[pos + 1];
      pos += 2;

      isJump = isJump || !!(c0 & 0x20) || !!(c0 & 0x10);
      isTrim = isTrim || !!(c0 & 0x20);
      dy = ((c0 & 0x0F) << 8) | c1;
      if (dy >= 0x800) dy -= 0x1000;
    } else {
      pos += 1;
      dy = c0;
      if (dy >= 0x40) dy -= 0x80;
    }

    const previousX = x;
    const previousY = y;
    x += dx;
    y += dy;

    if (isTrim) {
      stitches.push({ x: previousX / 10, y: previousY / 10, cmd: TRIM });
    }

    stitches.push({
      x: x / 10,  // 1/10mm to mm
      y: y / 10,
      cmd: isJump ? JUMP : STITCH,
    });
  }

  return stitches;
}

function buildStitchPlan(rawStitches: RawStitch[], colorIndices: number[], threadColors: string[] | null = null): StitchPlan {
  const blocks: StitchBlock[] = [];
  let colorIdx = 0;
  let currentBlock: RawStitch[] = [];

  for (const s of rawStitches) {
    if (s.cmd === COLOR_CHANGE) {
      if (currentBlock.length > 0) {
        const color = threadColors?.[colorIdx] ?? pecColor(colorIndices[colorIdx] ?? 20);
        blocks.push({ stitches: currentBlock.map(st => ({ x: st.x, y: st.y, cmd: st.cmd })), color });
      }
      colorIdx++;
      currentBlock = [];
      continue;
    }
    if (s.cmd === END) break;
    currentBlock.push(s);
  }

  // Push final block
  if (currentBlock.length > 0) {
    const color = threadColors?.[colorIdx] ?? pecColor(colorIndices[colorIdx] ?? 20);
    blocks.push({ stitches: currentBlock.map(st => ({ x: st.x, y: st.y, cmd: st.cmd })), color });
  }

  // Compute bounds
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let stitchCount = 0;
  for (const block of blocks) {
    for (const s of block.stitches) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
      if (s.cmd === STITCH) stitchCount++;
    }
  }

  return {
    blocks,
    width: isFinite(maxX) ? maxX - minX : 0,
    height: isFinite(maxY) ? maxY - minY : 0,
    stitchCount,
    colorChanges: Math.max(0, blocks.length - 1),
  };
}

// ─── DST Reader ─────────────────────────────────────────────────────────────

/**
 * Read a DST (Tajima) file and return a StitchPlan.
 */
export function readDst(data: Uint8Array): StitchPlan {
  if (data.length < 512) throw new Error('File too small to be a DST file');

  // Decode stitch data starting at byte 512
  const rawStitches = decodeDstStitches(data, 512);

  // DST doesn't have color info — assign alternating colors
  const defaultColors = [
    '#000000', '#FF0000', '#0000FF', '#00FF00', '#FF00FF',
    '#00FFFF', '#FFD700', '#800080', '#FF4500', '#228B22',
    '#FF1493', '#4169E1',
  ];

  const blocks: StitchBlock[] = [];
  let colorIdx = 0;
  let currentStitches: RawStitch[] = [];

  for (const s of rawStitches) {
    if (s.cmd === COLOR_CHANGE) {
      if (currentStitches.length > 0) {
        blocks.push({
          stitches: currentStitches.map(st => ({ x: st.x, y: st.y, cmd: st.cmd })),
          color: defaultColors[colorIdx % defaultColors.length],
        });
      }
      colorIdx++;
      currentStitches = [];
      continue;
    }
    if (s.cmd === END) break;
    currentStitches.push(s);
  }

  if (currentStitches.length > 0) {
    blocks.push({
      stitches: currentStitches.map(st => ({ x: st.x, y: st.y, cmd: st.cmd })),
      color: defaultColors[colorIdx % defaultColors.length],
    });
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let stitchCount = 0;
  for (const block of blocks) {
    for (const s of block.stitches) {
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
      if (s.cmd === STITCH) stitchCount++;
    }
  }

  return {
    blocks,
    width: isFinite(maxX) ? maxX - minX : 0,
    height: isFinite(maxY) ? maxY - minY : 0,
    stitchCount,
    colorChanges: Math.max(0, blocks.length - 1),
  };
}

function decodeDstStitches(data: Uint8Array, startPos: number): RawStitch[] {
  const stitches: RawStitch[] = [];
  let pos = startPos;
  let x = 0, y = 0;

  while (pos + 2 < data.length) {
    const b0 = data[pos];
    const b1 = data[pos + 1];
    const b2 = data[pos + 2];
    pos += 3;

    // End marker
    if (b0 === 0x00 && b1 === 0x00 && b2 === 0xF3) {
      stitches.push({ x: x / 10, y: y / 10, cmd: END });
      break;
    }

    // Decode ternary dx/dy
    let dx = 0, dy = 0;

    // X components
    if (b2 & 0x04) dx += 81;
    if (b2 & 0x08) dx -= 81;
    if (b1 & 0x04) dx += 27;
    if (b1 & 0x08) dx -= 27;
    if (b0 & 0x04) dx += 9;
    if (b0 & 0x08) dx -= 9;
    if (b1 & 0x01) dx += 3;
    if (b1 & 0x02) dx -= 3;
    if (b0 & 0x01) dx += 1;
    if (b0 & 0x02) dx -= 1;

    // Y components (inverted)
    if (b2 & 0x20) dy += 81;
    if (b2 & 0x10) dy -= 81;
    if (b1 & 0x20) dy += 27;
    if (b1 & 0x10) dy -= 27;
    if (b0 & 0x20) dy += 9;
    if (b0 & 0x10) dy -= 9;
    if (b1 & 0x80) dy += 3;
    if (b1 & 0x40) dy -= 3;
    if (b0 & 0x80) dy += 1;
    if (b0 & 0x40) dy -= 1;

    dy = -dy; // DST Y is inverted

    x += dx;
    y += dy;

    // Determine command type
    const isJump = !!(b2 & 0x80);
    const isColorChange = !!(b2 & 0x40) && !isJump;

    if (isColorChange) {
      stitches.push({ x: x / 10, y: y / 10, cmd: COLOR_CHANGE });
    } else {
      stitches.push({ x: x / 10, y: y / 10, cmd: isJump ? JUMP : STITCH });
    }
  }

  return stitches;
}
