/**
 * Stitch Encoder
 *
 * Transforms a StitchPlan into a format-ready encoded stitch sequence.
 * Handles:
 * - Maximum stitch length enforcement (split long stitches)
 * - Jump stitch insertion for travel moves
 * - Trim commands before color changes
 * - Tie-on / tie-off stitch sequences
 * - Color change commands between blocks
 * - END command
 *
 * Modeled after pystitch's encoder — converts high-level stitch plans
 * into low-level command sequences that format writers can consume directly.
 */

import {
  STITCH, JUMP, TRIM, COLOR_CHANGE, END,
  type StitchPlan,
} from './stitch';

export interface EncoderSettings {
  maxStitchLength: number;   // mm — stitches longer than this are split
  maxJumpLength: number;     // mm — jumps longer than this are split
  trimJumpDistance: number;  // mm — jumps at or above this distance trim first
  tieOn: boolean;            // Insert tie-on stitches at start of each block
  tieOff: boolean;           // Insert tie-off stitches at end of each block
}

const EZSTITCH_LONG_STITCH_LIMIT_MM = 7.5;
const DEFAULT_MAX_TRAVEL_MM = 7.0;
const DEFAULT_TRIM_JUMP_DISTANCE_MM = 3.0;
const DEFAULT_LOCK_STITCH_MM = 0.6;

export const DEFAULT_ENCODER_SETTINGS: EncoderSettings = {
  maxStitchLength: DEFAULT_MAX_TRAVEL_MM,
  maxJumpLength: DEFAULT_MAX_TRAVEL_MM,
  trimJumpDistance: DEFAULT_TRIM_JUMP_DISTANCE_MM,
  tieOn: true,
  tieOff: true,
};

export interface EncodedStitch {
  x: number;
  y: number;
  cmd: number;
}

export interface EncodedPattern {
  stitches: EncodedStitch[];
  colors: string[];          // hex colors in order of use
  width: number;
  height: number;
}

/**
 * Encode a stitch plan into a low-level command sequence ready for format writers.
 */
export function encode(plan: StitchPlan, settings: Partial<EncoderSettings> = {}): EncodedPattern {
  const cfg: EncoderSettings = { ...DEFAULT_ENCODER_SETTINGS, ...settings };
  const encoded: EncodedStitch[] = [];
  const colors: string[] = [];

  let lastX = 0;
  let lastY = 0;

  for (let bi = 0; bi < plan.blocks.length; bi++) {
    const block = plan.blocks[bi];
    if (block.stitches.length === 0) continue;

    colors.push(block.color);

    // Color change between blocks (not before the first)
    if (bi > 0) {
      encoded.push({ x: lastX, y: lastY, cmd: TRIM });
      encoded.push({ x: lastX, y: lastY, cmd: COLOR_CHANGE });
    }

    const blockStitches = block.stitches;

    // Jump to the start of this block
    const first = blockStitches[0];
    insertJumps(encoded, lastX, lastY, first.x, first.y, cfg.maxJumpLength);
    lastX = first.x;
    lastY = first.y;

    // Tie-on
    if (cfg.tieOn && blockStitches.length >= 2) {
      const s0 = blockStitches[0];
      const s1 = blockStitches[1];
      const tieStitches = generateTieOn(s0.x, s0.y, s1.x, s1.y);
      for (const ts of tieStitches) {
        encoded.push(ts);
      }
      lastX = tieStitches[tieStitches.length - 1].x;
      lastY = tieStitches[tieStitches.length - 1].y;
    }

    // Main stitches
    for (const s of blockStitches) {
      if (s.cmd === STITCH) {
        insertSplitStitches(encoded, lastX, lastY, s.x, s.y, cfg.maxStitchLength);
        lastX = s.x;
        lastY = s.y;
      } else if (s.cmd === JUMP) {
        const jumpDistance = Math.hypot(s.x - lastX, s.y - lastY);
        if (jumpDistance >= cfg.trimJumpDistance && encoded[encoded.length - 1]?.cmd !== TRIM) {
          encoded.push({ x: lastX, y: lastY, cmd: TRIM });
        }
        insertJumps(encoded, lastX, lastY, s.x, s.y, cfg.maxJumpLength);
        lastX = s.x;
        lastY = s.y;
      } else if (s.cmd === TRIM) {
        encoded.push({ x: lastX, y: lastY, cmd: TRIM });
      }
    }

    // Tie-off
    if (cfg.tieOff && blockStitches.length >= 2) {
      const last = blockStitches[blockStitches.length - 1];
      const prev = blockStitches[blockStitches.length - 2];
      const tieStitches = generateTieOff(last.x, last.y, prev.x, prev.y);
      for (const ts of tieStitches) {
        encoded.push(ts);
        lastX = ts.x;
        lastY = ts.y;
      }
    }
  }

  // End command
  encoded.push({ x: lastX, y: lastY, cmd: END });

  return {
    stitches: encoded,
    colors,
    width: plan.width,
    height: plan.height,
  };
}

// ─── Stitch Splitting ───────────────────────────────────────────────────────

/**
 * Insert intermediate STITCH commands to split a long stitch into segments
 * not exceeding maxLength.
 */
function insertSplitStitches(
  out: EncodedStitch[], x1: number, y1: number, x2: number, y2: number, maxLength: number,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy);

  if (len <= maxLength) {
    out.push({ x: x2, y: y2, cmd: STITCH });
    return;
  }

  const segments = Math.ceil(len / maxLength);
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    out.push({
      x: x1 + dx * t,
      y: y1 + dy * t,
      cmd: STITCH,
    });
  }
}

/**
 * Insert JUMP commands, splitting if distance exceeds maxLength.
 */
function insertJumps(
  out: EncodedStitch[], x1: number, y1: number, x2: number, y2: number, maxLength: number,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy);

  if (len <= maxLength) {
    out.push({ x: x2, y: y2, cmd: JUMP });
    return;
  }

  const segments = Math.ceil(len / maxLength);
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    out.push({
      x: x1 + dx * t,
      y: y1 + dy * t,
      cmd: JUMP,
    });
  }
}

// ─── Tie-On / Tie-Off ───────────────────────────────────────────────────────

/**
 * Three small stitches forward and back to lock the thread at the start.
 * Matches pystitch's CONTINGENCY_TIE_ON_THREE_SMALL.
 */
function generateTieOn(x: number, y: number, nextX: number, nextY: number): EncodedStitch[] {
  const dx = nextX - x;
  const dy = nextY - y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 0.1) return [{ x, y, cmd: STITCH }];

  const scale = DEFAULT_LOCK_STITCH_MM / len;
  const sx = dx * scale;
  const sy = dy * scale;

  return [
    { x, y, cmd: STITCH },
    { x: x + sx, y: y + sy, cmd: STITCH },
    { x, y, cmd: STITCH },
    { x: x + sx, y: y + sy, cmd: STITCH },
  ];
}

/**
 * Three small stitches to lock the thread at the end.
 * Matches pystitch's CONTINGENCY_TIE_OFF_THREE_SMALL.
 */
function generateTieOff(x: number, y: number, prevX: number, prevY: number): EncodedStitch[] {
  const dx = prevX - x;
  const dy = prevY - y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 0.1) return [];

  const scale = DEFAULT_LOCK_STITCH_MM / len;
  const sx = dx * scale;
  const sy = dy * scale;

  return [
    { x: x + sx, y: y + sy, cmd: STITCH },
    { x, y, cmd: STITCH },
    { x: x + sx, y: y + sy, cmd: STITCH },
  ];
}
