import { digitize } from '@/lib/processing/stitch-pipeline';
import { digitizeExperimentalRailTrial } from '@/lib/processing/stitch-pipeline/experimental-satin-trial';
import { ExperimentalRailSatinElement, joinContiguousRailSections, joinRailSectionsAtSharedCenter, type ExperimentalRailReplacement, type RailStation } from '@/lib/processing/stitch-pipeline/experimental-rail-satin';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import { JUMP, STITCH } from '@/lib/processing/stitch-pipeline/types';

const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  stitchType: 'satin_traced_lines' as const,
  satinLineScope: 'all' as const,
  hoopWidth: 100,
  hoopHeight: 100,
  rowSpacing: 0.35,
  pullCompensation: 0,
};
const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100"><path d="${d}" fill="none" stroke="#111111"/></svg>`;
const station = (lx: number, ly: number, rx: number, ry: number): RailStation => ({
  left: { x: lx, y: ly }, right: { x: rx, y: ry },
});

describe('opt-in authored rail satin', () => {
  it('sews a segmented arch while retaining its opening in decoded PES', () => {
    const opening = { id: 'arch-counter', polygon: [
      { x: 13, y: 26 }, { x: 27, y: 26 }, { x: 27, y: 40 }, { x: 13, y: 40 },
    ] };
    const replacement: ExperimentalRailReplacement = {
      sourcePathIndex: 0,
      protectedOpenings: [opening],
      sections: [
        { id: 'left-jamb', stations: [station(9.4, 40, 10.6, 40), station(9.4, 27, 10.6, 27)] },
        { id: 'arch', stations: [
          station(9.4, 27, 10.6, 27), station(11.5, 21.5, 12.5, 22.5),
          station(20, 17.4, 20, 18.6), station(28.5, 21.5, 27.5, 22.5),
          station(30.6, 27, 29.4, 27),
        ] },
        { id: 'right-jamb', stations: [station(30.6, 27, 29.4, 27), station(30.6, 40, 29.4, 40)] },
      ],
    };
    const design = svg('M10 40 L10 27 L12 22 L20 18 L28 22 L30 27 L30 40');
    const baseline = digitize(design, settings, { fitToHoop: false });
    const trial = digitizeExperimentalRailTrial(design, settings, [replacement], { fitToHoop: false });
    expect(digitize(design, settings, { fitToHoop: false })).toEqual(baseline);
    expect(trial.analysisOnly).toBe(true);
    expect(trial.pes.slice(0, 8)).toEqual(Uint8Array.from(Buffer.from('#PES0060')));
    expect(trial.pesDiagnostics.commandCounts.stitches).toBeGreaterThan(50);
    expect(trial.pesDiagnostics.commandCounts.trims).toBeLessThanOrEqual(2);
    expect(trial.pesDiagnostics.sewingRuns.oneStitch).toBe(0);
    expect(trial.decoded.blocks.some(block => block.stitches.some(stitch => stitch.cmd === STITCH))).toBe(true);
  });

  it('judges adjacent window boundaries against one protected counter', () => {
    const opening = { id: 'window', polygon: [
      { x: 1.5, y: 1 }, { x: 3.5, y: 1 }, { x: 3.5, y: 9 }, { x: 1.5, y: 9 },
    ] };
    const left = new ExperimentalRailSatinElement({ id: 'window-left', stations: [
      station(0, 0, 1.2, 0), station(0, 10, 1.2, 10),
    ] }, [opening], '#111111');
    const right = new ExperimentalRailSatinElement({ id: 'window-right', stations: [
      station(3.8, 0, 5, 0), station(3.8, 10, 5, 10),
    ] }, [opening], '#111111');
    expect(left.digitize(settings).length).toBeGreaterThan(10);
    expect(right.digitize(settings).length).toBeGreaterThan(10);
    const unsafe = new ExperimentalRailSatinElement({ id: 'window-right-wide', stations: [
      station(3.4, 0, 5, 0), station(3.4, 10, 5, 10),
    ] }, [opening], '#111111');
    expect(() => unsafe.digitize(settings)).toThrow(/protected opening window/);
  });

  it('rejects a rail that lands in an opening only after 0.1 mm rounding', () => {
    const element = new ExperimentalRailSatinElement({ id: 'grid-edge', stations: [
      station(0.5, 0, 1.46, 0), station(0.5, 5, 1.46, 5),
    ] }, [{ id: 'counter', polygon: [
      { x: 1.47, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 3 }, { x: 1.47, y: 3 },
    ] }], '#111111');
    expect(() => element.digitize(settings)).toThrow(/grid rounding/);
  });

  it('accepts a machine-grid column exactly 0.5 mm wide despite floating-point rounding', () => {
    const element = new ExperimentalRailSatinElement({ id: 'grid-minimum', stations: [
      station(10, 20, 10, 20.5), station(15, 20, 15, 20.5),
    ] }, [], '#111111');
    expect(element.digitize(settings).length).toBeGreaterThan(3);
  });

  it('holds underlay and satin within one section without a retracing run', () => {
    const element = new ExperimentalRailSatinElement({ id: 'steeple-side', stations: [
      station(1, 2, 2.2, 2), station(2, 12, 3.2, 12),
    ] }, [], '#111111');
    const stitches = element.digitize(settings);
    expect(stitches.every(stitch => stitch.cmd === STITCH)).toBe(true);
    expect(stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(0);
    expect(stitches.at(-1)).toEqual({ x: 1.6, y: 2, cmd: STITCH });
  });

  it('offers opposite-end entry without reversing the underlay and satin stitch order', () => {
    const element = new ExperimentalRailSatinElement({ id: 'reversible-side', stations: [
      station(1, 2, 2.2, 2), station(2, 12, 3.2, 12),
    ] }, [], '#111111', true);
    const [forward, reverse] = element.digitizeVariants(settings);
    expect(forward).toEqual(element.digitize(settings));
    expect(forward[0]).toEqual({ x: 1.6, y: 2, cmd: STITCH });
    expect(reverse[0]).toEqual({ x: 2.6, y: 12, cmd: STITCH });
    expect(reverse.every(stitch => stitch.cmd === STITCH)).toBe(true);
    expect(reverse.length).toBe(forward.length);
  });

  it('joins a shared corner once and leaves a reversed branch separate', () => {
    const sections = [
      { id: 'leg', stations: [station(0, 0, 1, 0), station(0, 5, 1, 5)] },
      { id: 'lintel', stations: [station(0, 5, 1, 5), station(5, 5, 5, 6)] },
      { id: 'opposite-branch', stations: [station(5, 6, 5, 5), station(10, 6, 10, 5)] },
    ];
    const joined = joinContiguousRailSections(sections);
    expect(joined).toHaveLength(2);
    expect(joined[0].stations).toHaveLength(3);
    expect(joined[0].id).toBe('leg + lintel');
    expect(sections[0].stations).toHaveLength(2);
  });

  it('joins an explicitly selected turned corner with one underlay-first sewing run', () => {
    const horizontal = { id: 'base', stations: [
      station(1, 4, 1, 5), station(5, 4, 5, 5),
    ] };
    const upright = { id: 'upright', stations: [
      station(4.5, 1, 5.5, 1), station(4.5, 4.5, 5.5, 4.5),
    ] };
    const joined = joinRailSectionsAtSharedCenter(horizontal, upright, false, true);
    expect(joined.stations).toHaveLength(4);
    expect(new ExperimentalRailSatinElement(joined, [], '#111111').digitize(settings)
      .every(stitch => stitch.cmd === STITCH)).toBe(true);
    expect(() => joinRailSectionsAtSharedCenter(horizontal, {
      id: 'distant', stations: [station(8, 1, 9, 1), station(8, 4, 9, 4)],
    })).toThrow(/does not share a center/);
  });

  it('avoids a sub-0.5 mm return to the midpoint at a narrow endpoint', () => {
    const element = new ExperimentalRailSatinElement({ id: 'narrow-tip', stations: [
      station(0, 0, 0.52, 0), station(0, 4, 0.52, 4),
    ] }, [], '#111111');
    const stitches = element.digitize(settings);
    expect(stitches.at(-1)).toEqual({ x: 0, y: 0, cmd: STITCH });
  });

  it('rejects an extra source path unless the same rails cover its geometry', () => {
    const design = '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">'
      + '<path d="M10 10 L10 20" stroke="#111111"/>'
      + '<path d="M50 10 L50 20" stroke="#111111"/></svg>';
    const replacement: ExperimentalRailReplacement = {
      sourcePathIndex: 0,
      coveredSourcePathIndices: [1],
      protectedOpenings: [],
      sections: [{ id: 'one-outline', stations: [station(9.5, 10, 10.5, 10), station(9.5, 20, 10.5, 20)] }],
    };
    expect(() => digitize(design, settings, {
      fitToHoop: false, experimentalRailReplacements: [replacement],
    })).toThrow(/replacement 1 leaves .* source samples/);
    expect(() => digitize(design, settings, {
      fitToHoop: false, experimentalRailReplacements: [{ ...replacement, coveredSourcePathIndices: [0] }],
    })).toThrow(/duplicate experimental rail replacement path 0/);
    const differentColor = design.replace('M50 10 L50 20" stroke="#111111"',
      'M10 10 L10 20" stroke="#ff0000"');
    expect(() => digitize(differentColor, settings, {
      fitToHoop: false, experimentalRailReplacements: [replacement],
    })).toThrow(/different source color/);
  });
});
