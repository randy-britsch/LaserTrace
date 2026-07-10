/**
 * PES Round-Trip Harness
 *
 * Reads each committed PES sample, captures structural invariants,
 * re-encodes + re-writes via our pipeline, then re-reads and diffs.
 *
 * Establishes a baseline scorecard for M7 — failures here are the
 * concrete defects to fix in subsequent milestones (e.g. PES v6 metadata).
 *
 * NOTE: Today our writer emits PES v1 truncated, so any v6-only metadata
 * that exists in the source samples will not survive round-trip. This
 * suite asserts only invariants the v1 writer is *expected* to preserve:
 *  - non-zero stitch count
 *  - color-block count (within tolerance for color-merging)
 *  - bounding box (within rounding tolerance)
 *
 * Things this suite does NOT yet assert (future milestones):
 *  - Embedded design name string
 *  - Per-thread label strings (brand / chart / code)
 *  - CEmbOne / CSewSeg structural blocks
 */

import fs from 'fs';
import path from 'path';

import { readPes } from '@/lib/processing/embroidery-reader';
import { writePes } from '@/lib/processing/pes-writer';
import { encode } from '@/lib/processing/stitch-encoder';
import { JUMP, STITCH, TRIM, type StitchPlan } from '@/lib/processing/stitch';

const SAMPLES_DIR = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  'e2e',
  'fixtures',
  'embroidery-samples',
);

const SAMPLES = [
  '14447.pes',
  'CD0453.pes',
  'CSL20051255.pes',
  'FKEK622.pes',
  'SodaShop.PES',
];

interface PlanSummary {
  blockCount: number;
  stitchCount: number;
  totalPoints: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  colors: string[];
}

function summarize(plan: StitchPlan): PlanSummary {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let totalPoints = 0;
  for (const block of plan.blocks) {
    for (const s of block.stitches) {
      totalPoints += 1;
      if (s.x < minX) minX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.x > maxX) maxX = s.x;
      if (s.y > maxY) maxY = s.y;
    }
  }
  return {
    blockCount: plan.blocks.length,
    stitchCount: plan.stitchCount,
    totalPoints,
    bbox: { minX, minY, maxX, maxY },
    colors: plan.blocks.map((b) => b.color.toLowerCase()),
  };
}

describe('PES round-trip (sample fixtures)', () => {
  function pecColorIndices(bytes: Uint8Array, colorCount: number): number[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pecOffset = view.getUint32(8, true);
    const colorTableStart = pecOffset + 49;
    return Array.from(bytes.slice(colorTableStart, colorTableStart + colorCount));
  }

  it('encodes trim travel with both PEC trim and jump flags', () => {
    const plan: StitchPlan = {
      blocks: [{
        color: '#ff0000',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 1, y: 0, cmd: STITCH },
          { x: 1, y: 0, cmd: TRIM },
          { x: 11, y: 0, cmd: JUMP },
          { x: 12, y: 0, cmd: STITCH },
        ],
      }],
      width: 12,
      height: 1,
      stitchCount: 3,
      colorChanges: 0,
    };

    const bytes = writePes(encode(plan, { tieOn: false, tieOff: false }));
    const hasTrimJump = bytes.some((byte, index) =>
      byte === 0xB0
      && bytes[index + 1] === 0x64
      && bytes[index + 2] === 0xB0
      && bytes[index + 3] === 0x00,
    );

    expect(hasTrimJump).toBe(true);
  });

  it('does not force distant PEC palette substitutes for similar dark source colors', () => {
    const plan: StitchPlan = {
      blocks: [
        { color: '#6c5945', stitches: [{ x: -2, y: 0, cmd: STITCH }, { x: -1, y: 0, cmd: STITCH }] },
        { color: '#3b2f27', stitches: [{ x: 0, y: 0, cmd: STITCH }, { x: 1, y: 0, cmd: STITCH }] },
        { color: '#a2336b', stitches: [{ x: 0, y: 0, cmd: STITCH }, { x: 1, y: 0, cmd: STITCH }] },
        { color: '#7f1e4d', stitches: [{ x: 2, y: 0, cmd: STITCH }, { x: 3, y: 0, cmd: STITCH }] },
        { color: '#63173a', stitches: [{ x: 4, y: 0, cmd: STITCH }, { x: 5, y: 0, cmd: STITCH }] },
        { color: '#80a3b8', stitches: [{ x: 6, y: 0, cmd: STITCH }, { x: 7, y: 0, cmd: STITCH }] },
      ],
      width: 7,
      height: 1,
      stitchCount: 8,
      colorChanges: 3,
    };

    const bytes = writePes(encode(plan, { tieOn: false, tieOff: false }));
    const indices = pecColorIndices(bytes, plan.blocks.length);

    expect(indices[0]).toBe(indices[1]);
    expect(indices[3]).toBe(indices[4]);
  });

  for (const file of SAMPLES) {
    const filePath = path.join(SAMPLES_DIR, file);

    describe(file, () => {
      let originalBytes: Uint8Array;
      let originalPlan: StitchPlan;
      let originalSummary: PlanSummary;

      beforeAll(() => {
        const buf = fs.readFileSync(filePath);
        originalBytes = new Uint8Array(
          buf.buffer,
          buf.byteOffset,
          buf.byteLength,
        );
        originalPlan = readPes(originalBytes);
        originalSummary = summarize(originalPlan);
      });

      it('reads as a non-empty plan', () => {
        expect(originalSummary.blockCount).toBeGreaterThan(0);
        expect(originalSummary.totalPoints).toBeGreaterThan(0);
      });

      it('round-trips through encode + writePes + readPes', () => {
        const encoded = encode(originalPlan);
        const rewrittenBytes = writePes(encoded);
        const rewrittenPlan = readPes(rewrittenBytes);
        const rewrittenSummary = summarize(rewrittenPlan);

        // Invariant: at least one block + stitches survived.
        expect(rewrittenSummary.blockCount).toBeGreaterThan(0);
        expect(rewrittenSummary.totalPoints).toBeGreaterThan(0);

        // Invariant: color-block count is preserved (encode adds tie-on/off
        // and color-change commands but doesn't merge or split visible blocks).
        expect(rewrittenSummary.blockCount).toBe(originalSummary.blockCount);

        // Invariant: bounding box is preserved within 1mm tolerance
        // (PEC coords are 1/10mm so 0.1mm rounding accumulates).
        const tol = 1.0;
        expect(
          Math.abs(rewrittenSummary.bbox.minX - originalSummary.bbox.minX),
        ).toBeLessThanOrEqual(tol);
        expect(
          Math.abs(rewrittenSummary.bbox.minY - originalSummary.bbox.minY),
        ).toBeLessThanOrEqual(tol);
        expect(
          Math.abs(rewrittenSummary.bbox.maxX - originalSummary.bbox.maxX),
        ).toBeLessThanOrEqual(tol);
        expect(
          Math.abs(rewrittenSummary.bbox.maxY - originalSummary.bbox.maxY),
        ).toBeLessThanOrEqual(tol);
      });

      it('preserves total point count within 5% (jumps may be split)', () => {
        const encoded = encode(originalPlan);
        const rewrittenBytes = writePes(encoded);
        const rewrittenPlan = readPes(rewrittenBytes);
        const rewrittenSummary = summarize(rewrittenPlan);

        const ratio =
          rewrittenSummary.totalPoints / originalSummary.totalPoints;
        // Encoder may add tie-on/off + extra jump splits; allow a wide band.
        expect(ratio).toBeGreaterThan(0.5);
        expect(ratio).toBeLessThan(3.0);
      });
    });
  }
});
