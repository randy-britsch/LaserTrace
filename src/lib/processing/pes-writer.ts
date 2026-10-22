/**
 * PES Binary Writer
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

/**
 * Write a complete PES v1 file for older Brother 130 × 180 mm machines.
 * The PEC palette stores the stitch colors; v1 has no RGB thread chart.
 */
export function writePesV1Full(pattern: EncodedPattern): Uint8Array {
  const bounds = computeBounds(pattern);
  resolvePesHoop(bounds, { hoopWidthMm: 130, hoopHeightMm: 180 });
  const buf = new GrowableBuffer();
  buf.writeString('#PES0001');
  const pecOffsetPos = buf.position;
  buf.writeUint32LE(0);

  const hasStitches = pattern.stitches.some(stitch => stitch.cmd === STITCH);
  buf.writeUint16LE(1); // scale to fit
  buf.writeUint16LE(1); // 130 × 180 mm hoop selector
  buf.writeUint16LE(hasStitches ? 1 : 0);
  buf.writeUint16LE(hasStitches ? 0xFFFF : 0);
  buf.writeUint16LE(0);
  if (hasStitches) {
    const colorCodes = findNearestPecColors(pattern.colors).map(index => index - 1);
    writePesDesignBlocks(buf, pattern, bounds, colorCodes);
  }

  buf.patchUint32LE(pecOffsetPos, buf.position);
  writePec(buf, pattern);
  return buf.toUint8Array();
}

/** Translate a stitch sequence into a physical hoop without changing stitch lengths. */
export function centerPesPatternInHoop(
  pattern: EncodedPattern,
  hoopWidthMm: number,
  hoopHeightMm: number,
): EncodedPattern {
  const bounds = computeBounds(pattern);
  const designWidth = (bounds.maxX - bounds.minX) / 10;
  const designHeight = (bounds.maxY - bounds.minY) / 10;
  if (designWidth > hoopWidthMm + 0.05 || designHeight > hoopHeightMm + 0.05) {
    throw new Error(`Design ${designWidth.toFixed(1)} × ${designHeight.toFixed(1)} mm does not fit the ${hoopWidthMm} × ${hoopHeightMm} mm hoop.`);
  }
  const offsetX = (hoopWidthMm - designWidth) / 2 - bounds.minX / 10;
  const offsetY = (hoopHeightMm - designHeight) / 2 - bounds.minY / 10;
  return {
    ...pattern,
    stitches: pattern.stitches.map(stitch => ({
      ...stitch,
      x: stitch.x + offsetX,
      y: stitch.y + offsetY,
    })),
    width: designWidth,
    height: designHeight,
  };
}

// ─── PES v6 Writer ──────────────────────────────────────────────────────────

/**
 * Per-thread metadata for PES v6 thread chart entries.
 * All fields optional; when supplied they are embedded as length-prefixed
 * UTF-8 strings inside the PES v6 thread table so machines / software like
 * PE-Design can display the original thread brand/catalog code instead of
 * just the nearest PEC palette color.
 */
export interface PesThreadInfo {
  catalogNumber?: string;
  description?: string;
  brand?: string;
  chart?: string;
}

/**
 * Options for writing a complete PES v6 file with design records, a PEC
 * stitch block, machine thumbnail, and thread chart.
 */
export interface PesV6Options {
  designName?: string;
  category?: string;
  author?: string;
  keywords?: string;
  comments?: string;
  /** One entry per `pattern.colors` color, in order. Missing entries get defaults. */
  threads?: PesThreadInfo[];
  /** Physical embroidery field selected by the user. Defaults to the smallest field that contains the stitches. */
  hoopWidthMm?: number;
  hoopHeightMm?: number;
}

/**
 * Write an encoded pattern to PES v6 with CEmbOne/CSewSeg design records.
 *
 * Compatible readers will surface the embedded design name and per-thread
 * brand/code/description strings. The PEC stitch block remains the source of
 * machine stitches; the design records and graphics make the file readable by
 * machines that reject the shortened PES wrapper.
 */
export function writePesV6(
  pattern: EncodedPattern,
  options: PesV6Options = {},
): Uint8Array {
  const buf = new GrowableBuffer();

  // Signature
  buf.writeString('#PES0060');

  // Placeholder for PEC block offset (patched after header)
  const pecOffsetPos = buf.position;
  buf.writeUint32LE(0);

  const bounds = computeBounds(pattern);
  const hoop = resolvePesHoop(bounds, options);
  const hasStitches = pattern.stitches.some(stitch => stitch.cmd === STITCH);
  writePesHeaderV6(buf, pattern, options, hoop, hasStitches ? 1 : 0);

  let colorLog: Array<[number, number]> = [];
  if (hasStitches) {
    buf.writeUint16LE(0xFFFF);
    buf.writeUint16LE(0);
    colorLog = writePesDesignBlocks(buf, pattern, bounds);
    buf.writeUint32LE(0);
    buf.writeUint32LE(0);
    for (let i = 0; i < colorLog.length; i++) {
      buf.writeUint32LE(i);
      buf.writeUint32LE(0);
    }
  } else {
    buf.writeUint16LE(0);
    buf.writeUint16LE(0);
  }

  // Patch PEC offset to point here
  const pecStart = buf.position;
  buf.patchUint32LE(pecOffsetPos, pecStart);

  // PEC block (identical to v1)
  writePec(buf, pattern);

  // The addendum carries the PEC palette indices and true RGB thread values.
  const pecIndices = findNearestPecColors(pattern.colors);
  const colorInfo = [Math.max(0, pecIndices.length - 1), ...pecIndices];
  buf.writeBytes(Uint8Array.from(colorInfo));
  buf.writeBytes(new Uint8Array(Math.max(0, 128 - colorInfo.length)).fill(0x20));
  for (let i = 0; i < pattern.colors.length; i++) buf.writeBytes(new Uint8Array(0x90));
  for (const hex of pattern.colors) {
    buf.writeUint8(parseInt(hex.slice(5, 7), 16));
    buf.writeUint8(parseInt(hex.slice(3, 5), 16));
    buf.writeUint8(parseInt(hex.slice(1, 3), 16));
  }

  // Trailing 0x0000 (v6-only; not present in v5/v4)
  buf.writeUint16LE(0x0000);

  return buf.toUint8Array();
}

function writePesHeaderV6(
  buf: GrowableBuffer,
  pattern: EncodedPattern,
  options: PesV6Options,
  hoop: { width: number; height: number },
  distinctBlockObjects: number,
): void {
  // Hoop selector
  buf.writeUint16LE(0x01);

  // 2-digit ASCII version sub-tag
  buf.writeString('02');

  // Design metadata (length-prefixed UTF-8 strings, max 255 bytes each)
  writePesString8(buf, options.designName);
  writePesString8(buf, options.category);
  writePesString8(buf, options.author);
  writePesString8(buf, options.keywords);
  writePesString8(buf, options.comments);

  // Page / hoop layout fields. These must describe the actual sewing field.
  buf.writeUint16LE(0);       // OptimizeHoopChange = false
  buf.writeUint16LE(0);       // Design Page Is Custom = false
  buf.writeUint16LE(hoop.width);
  buf.writeUint16LE(hoop.height);
  buf.writeUint16LE(0);       // Use Existing Design Area = false
  buf.writeUint16LE(Math.max(200, hoop.width));
  buf.writeUint16LE(Math.max(200, hoop.height));
  buf.writeUint16LE(hoop.width);
  buf.writeUint16LE(hoop.height);
  buf.writeUint16LE(hoop.width);
  buf.writeUint16LE(0x07);    // designPageBackgroundColor
  buf.writeUint16LE(0x13);    // designPageForegroundColor
  buf.writeUint16LE(0x01);    // ShowGrid
  buf.writeUint16LE(0x01);    // WithAxes
  buf.writeUint16LE(0x00);    // SnapToGrid
  buf.writeUint16LE(100);     // GridInterval
  buf.writeUint16LE(0x01);    // curves
  buf.writeUint16LE(0x00);    // OptimizeEntryExitPoints

  // fromImageStringLength = 0 (no FromImageFilename string)
  buf.writeUint8(0);

  // 6 floats: affine matrix (identity + zero translation)
  buf.writeFloat32LE(1);
  buf.writeFloat32LE(0);
  buf.writeFloat32LE(0);
  buf.writeFloat32LE(1);
  buf.writeFloat32LE(0);
  buf.writeFloat32LE(0);

  // Pattern counts (none of these are used in truncated form)
  buf.writeUint16LE(0); // numberOfProgrammableFillPatterns
  buf.writeUint16LE(0); // numberOfMotifPatterns
  buf.writeUint16LE(0); // featherPatternCount

  // Thread chart
  const threadCount = pattern.colors.length;
  buf.writeUint16LE(threadCount);
  for (let i = 0; i < threadCount; i++) {
    const hex = pattern.colors[i];
    const info = options.threads?.[i];
    writePesThread(buf, hex, info, i + 1);
  }

  buf.writeUint16LE(distinctBlockObjects);
}

const PES_HOOPS: ReadonlyArray<readonly [number, number]> = [
  [40, 60], [50, 50], [60, 40], [80, 80], [100, 100],
  [100, 170], [130, 130], [130, 180], [180, 130], [160, 260],
  [260, 160], [200, 200], [200, 300], [300, 200],
];

function resolvePesHoop(
  bounds: ReturnType<typeof computeBounds>,
  options: PesV6Options,
): { width: number; height: number } {
  const requiredWidth = Math.max(0, bounds.maxX / 10);
  const requiredHeight = Math.max(0, bounds.maxY / 10);
  if (bounds.minX < -0.5 || bounds.minY < -0.5) {
    throw new Error('PES stitches extend outside the upper-left edge of the hoop. Recenter the design before export.');
  }

  let width = options.hoopWidthMm;
  let height = options.hoopHeightMm;
  if (width === undefined && height === undefined) {
    const fitting = PES_HOOPS
      .filter(([w, h]) => w + 0.05 >= requiredWidth && h + 0.05 >= requiredHeight)
      .sort((a, b) => a[0] * a[1] - b[0] * b[1])[0];
    width = fitting?.[0] ?? Math.ceil(requiredWidth);
    height = fitting?.[1] ?? Math.ceil(requiredHeight);
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width === undefined || height === undefined
    || width <= 0 || height <= 0 || width > 65535 || height > 65535) {
    throw new Error('PES hoop dimensions must be positive and finite.');
  }
  if (requiredWidth > width + 0.05 || requiredHeight > height + 0.05) {
    throw new Error(`Design extends to ${requiredWidth.toFixed(1)} × ${requiredHeight.toFixed(1)} mm, outside the selected ${width} × ${height} mm hoop.`);
  }
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

function writePesString16(buf: GrowableBuffer, value: string): void {
  const bytes = encodeUtf8(value);
  buf.writeUint16LE(bytes.length);
  buf.writeBytes(bytes);
}

/** Full PES design records corresponding to the PEC stitch stream. */
function writePesDesignBlocks(
  buf: GrowableBuffer,
  pattern: EncodedPattern,
  bounds: ReturnType<typeof computeBounds>,
  colorCodes?: readonly number[],
): Array<[number, number]> {
  const width = Math.round(bounds.maxX - bounds.minX);
  const height = Math.round(bounds.maxY - bounds.minY);
  writePesString16(buf, 'CEmbOne');
  for (let i = 0; i < 8; i++) buf.writeUint16LE(0);
  buf.writeFloat32LE(1);
  buf.writeFloat32LE(0);
  buf.writeFloat32LE(0);
  buf.writeFloat32LE(1);
  buf.writeFloat32LE(1000 - width / 2);
  buf.writeFloat32LE(1000 + height / 2);
  buf.writeUint16LE(1);
  buf.writeUint16LE(0);
  buf.writeUint16LE(0);
  buf.writeUint16LE(width);
  buf.writeUint16LE(height);
  buf.writeBytes(new Uint8Array(8));
  const sectionCountPosition = buf.position;
  buf.writeUint16LE(0);
  buf.writeUint16LE(0xFFFF);
  buf.writeUint16LE(0);
  writePesString16(buf, 'CSewSeg');

  let colorIndex = 0;
  let stitchedX = 0;
  let stitchedY = 0;
  let sectionCount = 0;
  let previousColor = -1;
  const colorLog: Array<[number, number]> = [];
  let group: typeof pattern.stitches = [];
  let groupCommand = -1;

  const flush = () => {
    if (group.length === 0) return;
    if (sectionCount >= 65535) throw new Error('PES design contains too many sew segments.');
    if (sectionCount > 0) buf.writeUint16LE(0x8003);
    const color = colorCodes?.[colorIndex]
      ?? Math.min(colorIndex, Math.max(0, pattern.colors.length - 1));
    if (color !== previousColor) {
      colorLog.push([sectionCount, color]);
      previousColor = color;
    }
    const points = groupCommand === JUMP
      ? [{ x: stitchedX, y: stitchedY }, group[group.length - 1]]
      : group;
    if (points.length > 65535) throw new Error('PES sew segment contains too many points.');
    buf.writeUint16LE(groupCommand === JUMP ? 1 : 0);
    buf.writeUint16LE(color);
    buf.writeUint16LE(points.length);
    for (const point of points) {
      buf.writeUint16LE(Math.round(point.x * 10 - bounds.minX));
      buf.writeUint16LE(Math.round(point.y * 10 - bounds.maxY));
    }
    sectionCount++;
    group = [];
  };

  for (const stitch of pattern.stitches) {
    if (stitch.cmd === STITCH || stitch.cmd === JUMP) {
      if (stitch.cmd !== groupCommand) flush();
      groupCommand = stitch.cmd;
      group.push(stitch);
      if (stitch.cmd === STITCH) {
        stitchedX = stitch.x;
        stitchedY = stitch.y;
      }
    } else {
      flush();
      groupCommand = -1;
      if (stitch.cmd === COLOR_CHANGE) colorIndex++;
      if (stitch.cmd === END) break;
    }
  }
  flush();
  buf.writeUint16LE(colorLog.length);
  for (const [section, color] of colorLog) {
    buf.writeUint16LE(section);
    buf.writeUint16LE(color);
  }
  buf.writeUint16LE(0);
  buf.writeUint16LE(0);
  buf.patchUint16LE(sectionCountPosition, sectionCount);
  return colorLog;
}

function writePesThread(
  buf: GrowableBuffer,
  hex: string,
  info: PesThreadInfo | undefined,
  customIndex: number,
): void {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  // pyembroidery-compatible defaults: viewers (incl. EZ Stitch) treat threads
  // with empty metadata strings as malformed and fall back to the PEC palette
  // index, which has no pure-white slot (29 = [240,240,240]) and so renders
  // white as gray. Populating all four strings keeps viewers on the explicit
  // RGB carried in the chart.
  const catalogNumber = info?.catalogNumber && info.catalogNumber.length > 0
    ? info.catalogNumber
    : String(customIndex);
  const description = info?.description && info.description.length > 0
    ? info.description
    : 'Custom';
  const brand = info?.brand && info.brand.length > 0 ? info.brand : 'PES';
  const chart = info?.chart && info.chart.length > 0
    ? info.chart
    : 'Embroidery_Thread';

  writePesString8(buf, catalogNumber);
  buf.writeUint8(r);
  buf.writeUint8(g);
  buf.writeUint8(b);
  buf.writeUint8(0);          // unknown
  buf.writeUint32LE(0xA);     // 0xA = custom color marker
  writePesString8(buf, description);
  writePesString8(buf, brand);
  writePesString8(buf, chart);
}

const TEXT_ENCODER: { current: TextEncoder | null } = { current: null };

function encodeUtf8(value: string): Uint8Array {
  if (typeof TextEncoder === 'undefined') {
    return Uint8Array.from(Buffer.from(value, 'utf8'));
  }
  if (TEXT_ENCODER.current === null) {
    TEXT_ENCODER.current = new TextEncoder();
  }
  return TEXT_ENCODER.current.encode(value);
}

function writePesString8(
  buf: GrowableBuffer,
  value: string | undefined,
): void {
  if (value === undefined || value === null || value.length === 0) {
    buf.writeUint8(0);
    return;
  }
  let bytes = encodeUtf8(value);
  if (bytes.length > 255) {
    bytes = bytes.slice(0, 255);
  }
  buf.writeUint8(bytes.length);
  buf.writeBytes(bytes);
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

  // Map thread colors to PEC palette indices. PEC has a small fixed palette;
  // choosing the nearest color independently can collapse several source
  // threads (e.g. cartoon magentas/browns) onto one palette slot, so prefer
  // unique nearby indices for distinct source colors.
  const pecIndices = findNearestPecColors(pattern.colors);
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
  // PEC layout constants used by Brother's reader (not design dimensions).
  buf.writeUint16LE(0x1E0);
  buf.writeUint16LE(0x1B0);

  // Encode stitches
  pecEncode(buf, pattern);

  // Patch block length
  const blockLength = buf.position - blockStartPos;
  buf.patchUint24LE(blockStartPos + 2, blockLength);
}

function writePecGraphics(buf: GrowableBuffer, pattern: EncodedPattern): void {
  const bounds = computeBounds(pattern);
  const overview = new Uint8Array(228);
  const perColor = pattern.colors.map(() => new Uint8Array(228));
  const scale = Math.min(
    42 / Math.max(1, bounds.maxX - bounds.minX),
    32 / Math.max(1, bounds.maxY - bounds.minY),
  );
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const toPixel = (stitch: { x: number; y: number }) => ({
    x: Math.floor(24 + (stitch.x * 10 - centerX) * scale),
    y: Math.floor(19 + (stitch.y * 10 - centerY) * scale),
  });
  const mark = (graphic: Uint8Array, x: number, y: number) => {
    if (x >= 0 && x < 48 && y >= 0 && y < 38) {
      graphic[y * 6 + Math.floor(x / 8)] |= 1 << (x % 8);
    }
  };
  const line = (graphic: Uint8Array, from: { x: number; y: number }, to: { x: number; y: number }) => {
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
    for (let i = 0; i <= steps; i++) {
      mark(graphic,
        Math.round(from.x + (to.x - from.x) * i / steps),
        Math.round(from.y + (to.y - from.y) * i / steps));
    }
  };

  let colorIndex = 0;
  let previous: { x: number; y: number } | null = null;
  for (const stitch of pattern.stitches) {
    if (stitch.cmd === COLOR_CHANGE) {
      colorIndex++;
      previous = null;
      continue;
    }
    if (stitch.cmd !== STITCH) {
      previous = null;
      continue;
    }
    const point = toPixel(stitch);
    const graphic = perColor[colorIndex];
    if (previous) {
      line(overview, previous, point);
      if (graphic) line(graphic, previous, point);
    } else {
      mark(overview, point.x, point.y);
      if (graphic) mark(graphic, point.x, point.y);
    }
    previous = point;
  }
  buf.writeBytes(overview);
  for (const graphic of perColor) buf.writeBytes(graphic);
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
          writePecTrimJump(buf, 0, 0);
          writePecJump(buf, dx, dy);
          needsTrim = false;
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

function findNearestPecColors(colors: readonly string[]): number[] {
  const used = new Set<number>();
  const exactColorToIndex = new Map<string, number>();

  return colors.map((hex) => {
    const normalized = hex.toLowerCase();
    const exactMatch = exactColorToIndex.get(normalized);
    if (exactMatch !== undefined) return exactMatch;

    const preferred = findNearestPecColor(hex);
    if (!used.has(preferred)) {
      used.add(preferred);
      exactColorToIndex.set(normalized, preferred);
      return preferred;
    }

    const alternative = findNearestAvailablePecColor(hex, used) ?? preferred;
    used.add(alternative);
    exactColorToIndex.set(normalized, alternative);
    return alternative;
  });
}

function findNearestPecColor(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const source = colorStats(r, g, b);

  if (source.luminance > 232 && source.saturation < 0.16) return 29; // White
  if (source.luminance < 38 && source.chroma < 24) return 20; // Black
  if (
    source.hue !== null
    && source.hue >= 15
    && source.hue < 38
    && source.luminance < 105
    && source.saturation < 0.5
  ) {
    return 24; // Dark Brown, keeps muted cartoon clothing shadows from turning gold.
  }

  const candidateIndices = getPecCandidateIndices(r, g, b, source);
  return findBestPecCandidate(r, g, b, source, candidateIndices);
}

function findNearestAvailablePecColor(hex: string, used: ReadonlySet<number>): number | null {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const source = colorStats(r, g, b);
  const preferred = findNearestPecColor(hex);
  const [preferredR, preferredG, preferredB] = PEC_COLORS[preferred - 1];
  const preferredScore = pecColorScore(r, g, b, source, preferredR, preferredG, preferredB);
  const candidates = getPecCandidateIndices(r, g, b, source) ?? PEC_COLORS.map((_, i) => i + 1);
  const availableCandidates = candidates.filter(index => !used.has(index));
  if (availableCandidates.length > 0) {
    const alternative = findBestPecCandidate(r, g, b, source, availableCandidates);
    const [alternativeR, alternativeG, alternativeB] = PEC_COLORS[alternative - 1];
    const alternativeScore = pecColorScore(r, g, b, source, alternativeR, alternativeG, alternativeB);
    if (isGrayLike(r, g, b, source) && alternative !== preferred) {
      return alternative;
    }
    if (isAcceptablePecAlternative(preferredScore, alternativeScore)) {
      return alternative;
    }
    return null;
  }

  const availablePalette = PEC_COLORS.map((_, i) => i + 1).filter(index => !used.has(index));
  if (availablePalette.length === 0) return null;

  const alternative = findBestPecCandidate(r, g, b, source, availablePalette);
  const [alternativeR, alternativeG, alternativeB] = PEC_COLORS[alternative - 1];
  const alternativeScore = pecColorScore(r, g, b, source, alternativeR, alternativeG, alternativeB);
  if (isGrayLike(r, g, b, source) && alternative !== preferred) {
    return alternative;
  }
  return isAcceptablePecAlternative(preferredScore, alternativeScore)
    ? alternative
    : null;
}

function isGrayLike(_r: number, _g: number, _b: number, source: ColorStats): boolean {
  return source.saturation < 0.16 || (source.chroma <= 22 && source.saturation < 0.2 && source.luminance > 40);
}

function isAcceptablePecAlternative(preferredScore: number, alternativeScore: number): boolean {
  return alternativeScore <= preferredScore * 1.6 && alternativeScore <= preferredScore + 80;
}

function getPecCandidateIndices(
  r: number,
  g: number,
  b: number,
  source: ColorStats,
): number[] | undefined {
  if (source.saturation < 0.16 || source.hue === null || source.chroma < 16) {
    return [16, 19, 20, 23, 29, 39, 40];
  }

  const h = source.hue;

  if (r >= g && g >= b && h >= 15 && h < 38) {
    if (source.luminance > 190 && source.saturation < 0.65) {
      return [33, 34, 35, 42, 47, 52, 57, 62, 63, 64];
    }
    if (source.saturation > 0.45) {
      return [6, 11, 12, 26, 33, 35, 36, 47, 52, 62];
    }
    return [6, 17, 24, 26, 35, 36, 47];
  }

  if (r >= g && g >= b && h >= 38 && h <= 70) {
    if (source.luminance < 90) {
      return [11, 15, 17, 24, 35, 41, 50, 58];
    }
    if (source.saturation > 0.35 || source.luminance > 170) {
      return [11, 12, 13, 15, 18, 33, 34, 35, 47, 58, 60, 62, 63];
    }
    return [6, 17, 24, 26, 35, 36, 47];
  }

  if (h >= 175 && h <= 255) {
    return [1, 2, 4, 21, 32, 38, 46, 53, 59];
  }

  if (h >= 255 && h < 320) {
    return [7, 8, 9, 22, 30, 45, 46, 55];
  }

  if (h >= 320 || h < 15) {
    return [5, 7, 25, 27, 28, 43, 48, 49, 51, 57];
  }

  if (h >= 65 && h <= 175) {
    return [3, 10, 14, 37, 38, 41, 44, 50, 54, 56, 61];
  }

  return undefined;
}

interface ColorStats {
  hue: number | null;
  saturation: number;
  luminance: number;
  chroma: number;
}

function colorStats(r: number, g: number, b: number): ColorStats {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const saturation = max > 0 ? chroma / max : 0;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;

  if (chroma === 0) {
    return { hue: null, saturation, luminance, chroma };
  }

  let hue: number;
  if (max === r) {
    hue = ((g - b) / chroma) % 6;
  } else if (max === g) {
    hue = (b - r) / chroma + 2;
  } else {
    hue = (r - g) / chroma + 4;
  }
  hue *= 60;
  if (hue < 0) hue += 360;

  return { hue, saturation, luminance, chroma };
}

function findBestPecCandidate(
  r: number,
  g: number,
  b: number,
  source: ColorStats,
  candidateIndices?: readonly number[],
): number {
  const candidates = candidateIndices ?? PEC_COLORS.map((_, i) => i + 1);

  let bestIndex = 0;
  let bestScore = Infinity;

  for (const index of candidates) {
    const [pr, pg, pb] = PEC_COLORS[index - 1];
    const score = pecColorScore(r, g, b, source, pr, pg, pb);

    if (score < bestScore) {
      bestScore = score;
      bestIndex = index - 1;
    }
  }

  return bestIndex + 1; // PEC indices are 1-based
}

function pecColorScore(
  r: number,
  g: number,
  b: number,
  source: ColorStats,
  pr: number,
  pg: number,
  pb: number,
): number {
  const target = colorStats(pr, pg, pb);
  const rgbDistance = Math.sqrt((r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2);
  const huePenalty = source.hue !== null && target.hue !== null
    ? hueDistance(source.hue, target.hue) * 6
    : 0;
  return rgbDistance * 0.7
    + Math.abs(source.luminance - target.luminance) * 2
    + Math.abs(source.saturation - target.saturation) * 45
    + huePenalty;
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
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

  writeFloat32LE(value: number): void {
    const ab = new ArrayBuffer(4);
    new DataView(ab).setFloat32(0, value, true);
    const bytes = new Uint8Array(ab);
    this.data.push(bytes[0], bytes[1], bytes[2], bytes[3]);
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

  patchUint16LE(offset: number, value: number): void {
    this.data[offset] = value & 0xFF;
    this.data[offset + 1] = (value >> 8) & 0xFF;
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.data);
  }
}
