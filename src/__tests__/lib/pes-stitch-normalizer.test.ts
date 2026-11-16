import { analyzePesStitches } from '@/lib/embroidery/pes-stitch-diagnostics';
import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';
import { readPes } from '@/lib/processing/embroidery-reader';
import { writePes, writePesV6 } from '@/lib/processing/pes-writer';
import { normalizePesStitches } from '@/lib/processing/pes-stitch-normalizer';
import type { EncodedPattern } from '@/lib/processing/stitch-encoder';
import { COLOR_CHANGE, END, JUMP, STITCH, TRIM } from '@/lib/processing/stitch';

function denseContourPattern(): EncodedPattern {
  const contour = Array.from({ length: 101 }, (_, index) => ({
    x: 5 + index / 10,
    y: 5 + Math.round(3 * Math.sin(index / 20)) / 10,
    cmd: STITCH,
  }));
  return {
    width: 20,
    height: 20,
    colors: ['#ff0000'],
    stitches: [
      { x: 5, y: 5, cmd: JUMP },
      { x: 5, y: 5, cmd: STITCH },
      ...contour,
      { x: 15, y: 5, cmd: END },
    ],
  };
}

describe('PES stitch normalization', () => {
  it('compresses a dense contour on the PEC grid without changing its sewn extent', () => {
    const input = denseContourPattern();
    const normalized = normalizePesStitches(input);
    const sewn = normalized.stitches.filter((stitch) => stitch.cmd === STITCH);
    let last = { x: 5, y: 5 };

    expect(sewn.length).toBeLessThan(input.stitches.length / 2);
    for (const stitch of sewn) {
      expect(Math.hypot(stitch.x - last.x, stitch.y - last.y)).toBeGreaterThanOrEqual(0.5 - 1e-9);
      last = stitch;
    }
    expect(sewn.at(-1)?.x).toBe(15);
    expect(input.stitches[1]).toEqual({ x: 5, y: 5, cmd: STITCH });

    for (const writer of [writePes, writePesV6]) {
      const report = analyzePesStitches(readPes(writer(input)));
      expect(report.stitchLengths.zero).toBe(0);
      expect(report.stitchLengths.underHalfMm).toBe(0);
      expect(report.sewnBounds?.maxX).toBe(15);
    }
  });

  it('keeps isolated short stitches, short-run anchors, and command boundaries', () => {
    const input: EncodedPattern = {
      width: 20,
      height: 20,
      colors: ['#ff0000', '#0000ff'],
      stitches: [
        { x: 1, y: 1, cmd: JUMP },
        { x: 1, y: 1, cmd: STITCH },
        { x: 2, y: 1, cmd: STITCH },
        { x: 2.3, y: 1, cmd: STITCH },
        { x: 2, y: 1, cmd: STITCH },
        { x: 2, y: 1, cmd: TRIM },
        { x: 10, y: 10, cmd: JUMP },
        { x: 10, y: 10, cmd: COLOR_CHANGE },
        { x: 10, y: 10, cmd: STITCH },
        { x: 11, y: 10, cmd: STITCH },
        { x: 11, y: 10, cmd: END },
      ],
    };
    const normalized = normalizePesStitches(input);

    expect(normalized.colors).toEqual(input.colors);
    expect(normalized.stitches.filter((stitch) => stitch.cmd === STITCH).map((stitch) => [stitch.x, stitch.y])).toEqual([
      [2, 1], [2.3, 1], [2, 1], [10, 10], [11, 10],
    ]);
    expect(normalized.stitches.filter((stitch) => stitch.cmd !== STITCH).map((stitch) => stitch.cmd)).toEqual([
      JUMP, TRIM, JUMP, COLOR_CHANGE, END,
    ]);
    expect(normalized.stitches.at(-1)).toEqual({ x: 11, y: 10, cmd: END });
  });

  it('does not insert a zero needle penetration after diagonal travel', () => {
    const input: EncodedPattern = {
      width: 20,
      height: 20,
      colors: ['#ff0000'],
      stitches: [
        { x: 5, y: 5, cmd: JUMP },
        { x: 6, y: 6, cmd: STITCH },
        { x: 8, y: 6, cmd: STITCH },
        { x: 8, y: 6, cmd: END },
      ],
    };

    for (const writer of [writePes, writePesV6]) {
      const report = analyzePesStitches(readPes(writer(input)));
      expect(report.commandCounts.stitches).toBe(2);
      expect(report.stitchLengths.zero).toBe(0);
    }
  });

  it('does not thin a dense zigzag satin column', () => {
    const zigzag = Array.from({ length: 40 }, (_, index) => ({
      x: index % 2 === 0 ? 5.3 : 5,
      y: 5 + index / 10,
      cmd: STITCH,
    }));
    const input: EncodedPattern = {
      width: 10,
      height: 10,
      colors: ['#ff0000'],
      stitches: [
        { x: 5, y: 5, cmd: JUMP },
        ...zigzag,
        { x: 5, y: 9, cmd: END },
      ],
    };

    expect(normalizePesStitches(input).stitches.filter((stitch) => stitch.cmd === STITCH)).toHaveLength(40);
  });

  it('exports a sized heart through the modern LaserTrace PES path without a dense outline', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
      + '<path d="M 50 80 C 42 72 20 55 20 35 C 20 15 40 13 50 30 C 60 13 80 15 80 35 C 80 55 58 72 50 80 Z" fill="#e00000"/>'
      + '</svg>';
    const result = await runModernPipelineSafely({
      svg,
      format: 'pes',
      options: {
        widthMm: 100,
        heightMm: 100,
        designWidthMm: 50,
        fitArtworkToHoop: true,
        classificationMode: 'logo-fill',
        pathAwareFill: true,
        defaultFillAngleDeg: 45,
      },
    });

    expect(result.success).toBe(true);
    expect(result.fileBase64).toBeDefined();
    const report = analyzePesStitches(readPes(Buffer.from(result.fileBase64!, 'base64')));
    expect(report.sewnBounds).not.toBeNull();
    expect(report.sewnBounds!.maxX - report.sewnBounds!.minX).toBeCloseTo(50, 0);
    expect(report.stitchLengths.zero).toBe(0);
    expect(report.stitchLengths.maxConsecutiveUnderHalfMm).toBeLessThan(20);
    expect(report.consecutiveWindows.matchingWindows).toBe(0);
  });
});
