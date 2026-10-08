/**
 * PES v6 Truncated Writer Tests
 *
 * Validates that writePesV6 produces files which:
 *   1. Carry the v6 signature (#PES0060) so compatible readers detect v6.
 *   2. Embed the supplied design name + per-thread label strings as
 *      length-prefixed UTF-8 inside the header.
 *   3. Round-trip through readPes (which only decodes the PEC block)
 *      with the same stitch geometry as writePes (v1 truncated).
 */

import fs from 'fs';
import path from 'path';

import { readPes } from '@/lib/processing/embroidery-reader';
import { writePes, writePesV6 } from '@/lib/processing/pes-writer';
import { encode } from '@/lib/processing/stitch-encoder';
import {
  STITCH,
  COLOR_CHANGE,
  type StitchPlan,
} from '@/lib/processing/stitch';

const SAMPLES_DIR = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  'e2e',
  'fixtures',
  'embroidery-samples',
);

function readSamplePlan(name: string): StitchPlan {
  const buf = fs.readFileSync(path.join(SAMPLES_DIR, name));
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  return readPes(bytes);
}

/** Locate a length-prefixed UTF-8 string `value` in the byte stream. */
function containsPesString(bytes: Uint8Array, value: string): boolean {
  const needle = new TextEncoder().encode(value);
  if (needle.length === 0 || needle.length > 255) return false;
  for (let i = 0; i < bytes.length - needle.length; i++) {
    if (bytes[i] !== needle.length) continue;
    let match = true;
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + 1 + j] !== needle[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

function buildTrivialPlan(): StitchPlan {
  // 2-color square outline + center: gives us 2 thread entries to validate.
  return {
    blocks: [
      {
        color: '#ff0000',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 10, y: 0, cmd: STITCH },
          { x: 10, y: 10, cmd: STITCH },
          { x: 0, y: 10, cmd: STITCH },
          { x: 0, y: 0, cmd: STITCH },
        ],
      },
      {
        color: '#0000ff',
        stitches: [
          { x: 5, y: 5, cmd: COLOR_CHANGE },
          { x: 5, y: 5, cmd: STITCH },
          { x: 7, y: 7, cmd: STITCH },
        ],
      },
    ],
    width: 10,
    height: 10,
    stitchCount: 8,
    colorChanges: 1,
  };
}

describe('writePesV6', () => {
  describe('synthetic 2-color plan', () => {
    const plan = buildTrivialPlan();
    const encoded = encode(plan);

    it('emits the #PES0060 v6 signature', () => {
      const bytes = writePesV6(encoded);
      const sig = String.fromCharCode(...bytes.slice(0, 8));
      expect(sig).toBe('#PES0060');
    });

    it('embeds the supplied design name string', () => {
      const bytes = writePesV6(encoded, { designName: 'TestDesign42' });
      expect(containsPesString(bytes, 'TestDesign42')).toBe(true);
    });

    it('embeds per-thread brand / catalog / description strings', () => {
      const bytes = writePesV6(encoded, {
        threads: [
          {
            catalogNumber: 'A100',
            description: 'Crimson',
            brand: 'Madeira',
            chart: 'Polyneon',
          },
          {
            catalogNumber: 'A200',
            description: 'Royal Blue',
            brand: 'Isacord',
            chart: 'Polyester40',
          },
        ],
      });
      expect(containsPesString(bytes, 'A100')).toBe(true);
      expect(containsPesString(bytes, 'Crimson')).toBe(true);
      expect(containsPesString(bytes, 'Madeira')).toBe(true);
      expect(containsPesString(bytes, 'A200')).toBe(true);
      expect(containsPesString(bytes, 'Isacord')).toBe(true);
    });

    it('omits strings cleanly when none provided (no crash, valid file)', () => {
      const bytes = writePesV6(encoded);
      expect(bytes.length).toBeGreaterThan(0);
      // Must still round-trip the PEC stitch block.
      const replan = readPes(bytes);
      expect(replan.blocks.length).toBe(2);
    });

    it('produces v6 output where PEC stitch block round-trips identically to v1', () => {
      const v1 = writePes(encoded);
      const v6 = writePesV6(encoded);

      const planV1 = readPes(v1);
      const planV6 = readPes(v6);

      expect(planV6.blocks.length).toBe(planV1.blocks.length);
      expect(planV6.stitchCount).toBe(planV1.stitchCount);
      // Per-block stitch count parity
      for (let i = 0; i < planV1.blocks.length; i++) {
        expect(planV6.blocks[i].stitches.length).toBe(
          planV1.blocks[i].stitches.length,
        );
      }
    });

    it('preserves explicit RGB thread colors when read back from the v6 thread chart', () => {
      const bytes = writePesV6(encoded);
      const replan = readPes(bytes);

      expect(replan.blocks.map((block) => block.color)).toEqual(['#ff0000', '#0000ff']);
    });

    it('preserves source-like flower colors instead of reducing them to PEC palette values', () => {
      const flowerPlan: StitchPlan = {
        ...plan,
        blocks: [
          { ...plan.blocks[0], color: '#9475ce' },
          { ...plan.blocks[1], color: '#74ac48' },
        ],
      };
      const bytes = writePesV6(encode(flowerPlan));
      const replan = readPes(bytes);

      expect(replan.blocks.map((block) => block.color)).toEqual(['#9475ce', '#74ac48']);
      expect(replan.blocks.map((block) => block.color)).not.toEqual(['#686ab0', '#70bc1f']);
    });

    it('truncates strings longer than 255 bytes without throwing', () => {
      const longName = 'X'.repeat(500);
      const bytes = writePesV6(encoded, { designName: longName });
      // Should still be a valid v6 file
      const sig = String.fromCharCode(...bytes.slice(0, 8));
      expect(sig).toBe('#PES0060');
      // Should contain a 255-byte chunk of X's
      expect(containsPesString(bytes, 'X'.repeat(255))).toBe(true);
    });
  });

  describe('round-trip against committed sample fixtures', () => {
    const samples = [
      '14447.pes',
      'CD0453.pes',
      'CSL20051255.pes',
      'FKEK622.pes',
      'SodaShop.PES',
    ];

    for (const file of samples) {
      it(`${file} round-trips PEC block via v6 wrapper`, () => {
        const plan = readSamplePlan(file);
        const encoded = encode(plan);

        const v1Bytes = writePes(encoded);
        const v6Bytes = writePesV6(encoded, {
          designName: path.basename(file, path.extname(file)),
        });

        const planV1 = readPes(v1Bytes);
        const planV6 = readPes(v6Bytes);

        expect(planV6.blocks.length).toBe(planV1.blocks.length);
        // Stitch counts inside PEC block should match exactly.
        let totalV1 = 0;
        let totalV6 = 0;
        for (const b of planV1.blocks) totalV1 += b.stitches.length;
        for (const b of planV6.blocks) totalV6 += b.stitches.length;
        expect(totalV6).toBe(totalV1);

        // v6 file should contain the design name string we passed in.
        const designName = path.basename(file, path.extname(file));
        expect(containsPesString(v6Bytes, designName)).toBe(true);
      });
    }
  });
});
