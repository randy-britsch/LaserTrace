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
  lockTrimmedRuns: boolean;  // Experimental: lock each run on both sides of trims
  lockTrimmedRunsWhenPossible: boolean; // Lock sewable runs while preserving sub-0.5 mm details
}

const DEFAULT_MAX_TRAVEL_MM = 7.0;
const DEFAULT_TRIM_JUMP_DISTANCE_MM = 3.0;
const DEFAULT_LOCK_STITCH_MM = 0.6;
const LOCK_BOUNDARY_EPSILON_MM = 1e-9;

export const DEFAULT_ENCODER_SETTINGS: EncoderSettings = {
  maxStitchLength: DEFAULT_MAX_TRAVEL_MM,
  maxJumpLength: DEFAULT_MAX_TRAVEL_MM,
  trimJumpDistance: DEFAULT_TRIM_JUMP_DISTANCE_MM,
  tieOn: true,
  tieOff: true,
  lockTrimmedRuns: false,
  lockTrimmedRunsWhenPossible: false,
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
  if (cfg.lockTrimmedRuns || cfg.lockTrimmedRunsWhenPossible) {
    if (!Number.isFinite(cfg.maxStitchLength) || cfg.maxStitchLength < 0.5
      || !Number.isFinite(cfg.maxJumpLength) || cfg.maxJumpLength <= 0) {
      throw new Error('Trimmed-run locking requires a stitch limit of at least 0.5 mm and a positive jump limit.');
    }
    const base = encode(plan, { ...cfg, tieOn: false, tieOff: false,
      lockTrimmedRuns: false, lockTrimmedRunsWhenPossible: false });
    if (!cfg.tieOn && !cfg.tieOff) return base;
    return { ...base, stitches: lockTrimmedRuns(base.stitches, cfg) };
  }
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

function lockTrimmedRuns(stitches: EncodedStitch[], cfg: EncoderSettings): EncodedStitch[] {
  const out: EncodedStitch[] = [];
  let x = 0;
  let y = 0;
  let lastSewn: EncodedStitch | null = null;
  let runStitches: EncodedStitch[] = [];
  let needsTieOn = true;

  const append = (stitch: EncodedStitch) => {
    out.push(stitch);
    x = stitch.x;
    y = stitch.y;
  };
  const tieOff = () => {
    if (!cfg.tieOff || !lastSewn) return;
    const endpoint = lastSewn;
    const priorSewn = runStitches.slice(0, -1).reverse().find(stitch =>
      Math.hypot(endpoint.x - stitch.x, endpoint.y - stitch.y) + LOCK_BOUNDARY_EPSILON_MM >= 0.5);
    if (!priorSewn) {
      if (cfg.lockTrimmedRunsWhenPossible && !cfg.lockTrimmedRuns) return;
      throw new Error('Cannot place a tie-off lock on a sewing run without a stitch of at least 0.5 mm.');
    }
    const length = Math.min(DEFAULT_LOCK_STITCH_MM, cfg.maxStitchLength, Math.hypot(lastSewn.x - priorSewn.x, lastSewn.y - priorSewn.y));
    for (const stitch of generateTieOff(lastSewn.x, lastSewn.y, priorSewn.x, priorSewn.y, length)) append(stitch);
  };

  for (let index = 0; index < stitches.length; index++) {
    const stitch = stitches[index];
    if (stitch.cmd === STITCH) {
      if (needsTieOn && cfg.tieOn) {
        let next: EncodedStitch | undefined;
        for (let cursor = index + 1; cursor < stitches.length && stitches[cursor].cmd === STITCH; cursor++) {
          if (Math.hypot(stitches[cursor].x - stitch.x, stitches[cursor].y - stitch.y)
            + LOCK_BOUNDARY_EPSILON_MM >= 0.5) {
            next = stitches[cursor];
            break;
          }
        }
        if (!next || Math.hypot(next.x - stitch.x, next.y - stitch.y) + LOCK_BOUNDARY_EPSILON_MM < 0.5) {
          if (!cfg.lockTrimmedRunsWhenPossible || cfg.lockTrimmedRuns) {
            throw new Error('Cannot place a tie-on lock on a sewing run without a stitch of at least 0.5 mm.');
          }
        } else {
          const length = Math.min(DEFAULT_LOCK_STITCH_MM, cfg.maxStitchLength, Math.hypot(next.x - stitch.x, next.y - stitch.y));
          for (const lock of generateTieOn(stitch.x, stitch.y, next.x, next.y, length)) append(lock);
        }
      }
      needsTieOn = false;
      append(stitch);
      runStitches.push(stitch);
      lastSewn = stitch;
    } else if (stitch.cmd === JUMP) {
      let nextIndex = index + 1;
      while (nextIndex < stitches.length && stitches[nextIndex].cmd === JUMP) nextIndex++;
      if (lastSewn && stitches[nextIndex]?.cmd !== STITCH) tieOff();
      insertJumps(out, x, y, stitch.x, stitch.y, cfg.maxJumpLength);
      x = stitch.x;
      y = stitch.y;
      lastSewn = null;
      runStitches = [];
    } else if (stitch.cmd === TRIM || stitch.cmd === COLOR_CHANGE || stitch.cmd === END) {
      tieOff();
      append({ x, y, cmd: stitch.cmd });
      lastSewn = null;
      runStitches = [];
      if (stitch.cmd !== END) needsTieOn = true;
    } else {
      throw new Error(`Unsupported command ${stitch.cmd} in trimmed-run locking.`);
    }
  }
  return out;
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
function generateTieOn(x: number, y: number, nextX: number, nextY: number, lockLength = DEFAULT_LOCK_STITCH_MM): EncodedStitch[] {
  const dx = nextX - x;
  const dy = nextY - y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 0.1) return [{ x, y, cmd: STITCH }];

  const scale = lockLength / len;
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
function generateTieOff(x: number, y: number, prevX: number, prevY: number, lockLength = DEFAULT_LOCK_STITCH_MM): EncodedStitch[] {
  const dx = prevX - x;
  const dy = prevY - y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 0.1) return [];

  const scale = lockLength / len;
  const sx = dx * scale;
  const sy = dy * scale;

  return [
    { x: x + sx, y: y + sy, cmd: STITCH },
    { x, y, cmd: STITCH },
    { x: x + sx, y: y + sy, cmd: STITCH },
  ];
}
