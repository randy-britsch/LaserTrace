import { assemblePlan, computePlanStats } from '@/lib/processing/stitch-pipeline/plan-assembler';
import type { StitchElement, Stitch, StitchBlock } from '@/lib/processing/stitch-pipeline/types';
import { STITCH, JUMP, TRIM } from '@/lib/processing/stitch-pipeline/types';
import type { EmbroiderySettings } from '@/lib/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import { RunningStitchElement } from '@/lib/processing/stitch-pipeline/elements/running-stitch';
import { AuthoredRunningTextElement } from '@/lib/processing/stitch-pipeline/elements/authored-satin-text';

// ---------------------------------------------------------------------------
// Helper: create a mock StitchElement
// ---------------------------------------------------------------------------
function mockElement(
  stitches: Stitch[],
  color: string,
  routeRunsIndependently = false,
  renderLayer?: number,
  preserveSequence = false,
  reversible = false,
  directBridgeMaxMm?: number,
): StitchElement {
  return {
    type: 'test',
    polylines: [],
    color,
    routeRunsIndependently,
    renderLayer,
    preserveSequence,
    reversible,
    directBridgeMaxMm,
    digitize: () => stitches,
  };
}

const settings: EmbroiderySettings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  stitchType: 'running_stitch',
};

// ---------------------------------------------------------------------------
// assemblePlan
// ---------------------------------------------------------------------------
describe('assemblePlan', () => {
  it('produces a single block from a single element', () => {
    const stitches: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
      { x: 2, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan([mockElement(stitches, '#ff0000')], settings);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].color).toBe('#ff0000');
    expect(blocks[0].stitches.length).toBeGreaterThanOrEqual(3);
  });

  it('merges multiple elements of the same color into one block', () => {
    const s1: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const s2: Stitch[] = [
      { x: 1, y: 1, cmd: STITCH },
      { x: 2, y: 1, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [mockElement(s1, '#ff0000'), mockElement(s2, '#ff0000')],
      settings,
    );

    expect(blocks).toHaveLength(1);
    // All stitches merged into one block
    const stitchCmds = blocks[0].stitches.filter(s => s.cmd === STITCH);
    expect(stitchCmds).toHaveLength(4);
  });

  it('merges adjacent same-color blocks after render-layer ordering', () => {
    const lower: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const upper: Stitch[] = [
      { x: 4, y: 4, cmd: STITCH },
      { x: 5, y: 4, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [
        mockElement(lower, '#000000', false, 1),
        mockElement(upper, '#000000', false, 2),
      ],
      settings,
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0].color).toBe('#000000');
    expect(blocks[0].stitches.filter(s => s.cmd === STITCH)).toHaveLength(4);
    expect(computePlanStats(blocks).colorChanges).toBe(0);
  });

  it('does not let a long first element strand same-color routing', () => {
    const groups: Stitch[][] = [
      [{ x: 6, y: 0, cmd: STITCH }, { x: 100, y: 0, cmd: STITCH }],
      [{ x: 0, y: 0, cmd: STITCH }, { x: 1, y: 0, cmd: STITCH }],
      [{ x: 2, y: 0, cmd: STITCH }, { x: 3, y: 0, cmd: STITCH }],
      [{ x: 4, y: 0, cmd: STITCH }, { x: 5, y: 0, cmd: STITCH }],
    ];
    const blocks = assemblePlan(
      groups.map(group => mockElement(group, '#ff0000')),
      settings,
    );

    let previous = blocks[0].stitches[0];
    const jumpDistances: number[] = [];
    for (const stitch of blocks[0].stitches.slice(1)) {
      if (stitch.cmd === JUMP) {
        jumpDistances.push(Math.hypot(stitch.x - previous.x, stitch.y - previous.y));
      }
      if (stitch.cmd === STITCH || stitch.cmd === JUMP) previous = stitch;
    }

    expect(Math.max(...jumpDistances)).toBeLessThan(2);
  });

  it('uses route lookahead to avoid a greedy long transfer', () => {
    const points = [[2, 17], [19, 1], [0, 1], [15, 12], [18, 16], [7, 4], [5, 16]];
    const blocks = assemblePlan(
      points.map(([x, y]) => mockElement([{ x, y, cmd: STITCH }], '#ff0000')),
      settings,
    );

    let previous: Stitch | undefined;
    const jumpDistances: number[] = [];
    for (const stitch of blocks[0].stitches) {
      if (stitch.cmd === JUMP && previous) {
        jumpDistances.push(Math.hypot(stitch.x - previous.x, stitch.y - previous.y));
      }
      if (stitch.cmd === STITCH || stitch.cmd === JUMP) previous = stitch;
    }

    expect(Math.max(...jumpDistances)).toBeCloseTo(13);
  });

  it('reverses an open disconnected run when its end is nearer', () => {
    const first: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 5, y: 0, cmd: STITCH },
    ];
    const second: Stitch[] = [
      { x: 20, y: 0, cmd: STITCH },
      { x: 6, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [
        mockElement(first, '#ff0000', true),
        mockElement(second, '#ff0000', true),
      ],
      settings,
    );

    const stitches = blocks[0].stitches.filter(stitch => stitch.cmd === STITCH);
    expect(stitches.map(stitch => stitch.x)).toEqual([0, 5, 6, 20]);
  });

  it('autoroutes separate same-color running-stitch elements as one source graph', () => {
    const blocks = assemblePlan(
      [
        new RunningStitchElement([[{ x: 0, y: 5 }, { x: 5, y: 5 }]], '#ff0000'),
        new RunningStitchElement([[{ x: 5, y: 5 }, { x: 10, y: 5 }]], '#ff0000'),
        new RunningStitchElement([[{ x: 5, y: 0 }, { x: 5, y: 5 }]], '#ff0000'),
      ],
      settings,
    );

    expect(blocks[0].stitches.some(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toBe(false);
    expect(blocks[0].stitches.every(stitch => stitch.x === 5 || stitch.y === 5)).toBe(true);
  });

  it('keeps a jump between disconnected direct running-stitch elements', () => {
    const blocks = assemblePlan(
      [
        new RunningStitchElement([[{ x: 0, y: 0 }, { x: 5, y: 0 }]], '#ff0000'),
        new RunningStitchElement([[{ x: 20, y: 10 }, { x: 25, y: 10 }]], '#ff0000'),
      ],
      settings,
    );

    expect(blocks[0].stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(1);
  });

  it('preserves the experimental component route and its long-gap jumps', () => {
    const element = new RunningStitchElement([
      [{ x: 0, y: 0 }, { x: 5, y: 0 }],
      [{ x: 6, y: 0 }, { x: 10, y: 0 }],
      [{ x: 30, y: 0 }, { x: 35, y: 0 }],
    ], '#000000');
    const options = {
      experimentalComponentRouting: true,
      experimentalMaxSewnGapMm: 3,
      experimentalCycleAware: true,
    };
    const routed = element.digitize(settings, options);
    const blocks = assemblePlan([element], settings, options);
    expect(blocks[0].stitches).toEqual(routed);
    expect(blocks[0].stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(1);
    expect(blocks[0].stitches.some(stitch => stitch.cmd === TRIM)).toBe(true);
  });

  it('sews short gaps between source-outline elements without a jump or trim', () => {
    const first: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const second: Stitch[] = [
      { x: 5.4, y: 0, cmd: STITCH },
      { x: 6.4, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [
        mockElement(first, '#24384a', false, 100, false, false, 4.5),
        mockElement(second, '#24384a', false, 100, false, false, 4.5),
      ],
      settings,
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0].stitches.some(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toBe(false);
    expect(blocks[0].stitches.filter(stitch => stitch.cmd === STITCH)).toHaveLength(4);
  });

  it('keeps authored font components separated even when their endpoints are close', () => {
    const first: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const second: Stitch[] = [
      { x: 1.1, y: 0, cmd: STITCH },
      { x: 2.1, y: 0, cmd: STITCH },
    ];

    const blocks = assemblePlan(
      [
        mockElement(first, '#ffffff', false, undefined, true, false, 0.5),
        mockElement(second, '#ffffff', false, undefined, true, false, 0.5),
      ].map((element, index) => ({ ...element, routeGroupKey: `font-element-${index}` })),
      settings,
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0].stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(1);
  });

  it('sews short gaps between authored script strokes within a word', () => {
    const element = new AuthoredRunningTextElement([
      [{ x: 0, y: 0 }, { x: 2, y: 0 }],
      [{ x: 3.5, y: 0 }, { x: 5.5, y: 0 }],
    ], '#000000', 'word-0');
    const blocks = assemblePlan([element], settings);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].stitches.some(stitch => stitch.cmd === JUMP)).toBe(false);
    expect(blocks[0].stitches.some(stitch => stitch.cmd === TRIM)).toBe(false);
  });

  it('reverses authored satin columns without changing their glyph order', () => {
    const first: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 2, y: 0, cmd: STITCH },
    ];
    const second: Stitch[] = [
      { x: 6, y: 0, cmd: STITCH },
      { x: 4, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [
        mockElement(first, '#000000', false, undefined, true, true, 2.25),
        mockElement(second, '#000000', false, undefined, true, true, 2.25),
      ].map(element => ({ ...element, routeGroupKey: 'word-0' })),
      settings,
    );

    expect(blocks[0].stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.x))
      .toEqual([0, 2, 4, 6]);
    expect(blocks[0].stitches.some(stitch => stitch.cmd === JUMP)).toBe(false);
  });

  it('keeps a trim for long travel between authored script strokes', () => {
    const element = new AuthoredRunningTextElement([
      [{ x: 0, y: 0 }, { x: 2, y: 0 }],
      [{ x: 6, y: 0 }, { x: 8, y: 0 }],
    ], '#000000', 'word-0');
    const blocks = assemblePlan([element], settings);

    expect(blocks[0].stitches.some(stitch => stitch.cmd === JUMP)).toBe(true);
    expect(blocks[0].stitches.some(stitch => stitch.cmd === TRIM)).toBe(true);
  });

  it('produces multiple blocks for different colors, sorted lightest-first', () => {
    const dark: Stitch[] = [{ x: 0, y: 0, cmd: STITCH }, { x: 1, y: 0, cmd: STITCH }];
    const light: Stitch[] = [{ x: 5, y: 5, cmd: STITCH }, { x: 6, y: 5, cmd: STITCH }];

    const blocks = assemblePlan(
      [
        mockElement(dark, '#000000'),  // black — darkest
        mockElement(light, '#ffffff'), // white — lightest
      ],
      settings,
    );

    expect(blocks).toHaveLength(2);
    // Lightest first
    expect(blocks[0].color).toBe('#ffffff');
    expect(blocks[1].color).toBe('#000000');
  });

  it('top-stitches tiny light detail after regular fills but before dark outlines', () => {
    const redFill: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 24, y: 0, cmd: STITCH },
      { x: 24, y: 24, cmd: STITCH },
      { x: 0, y: 24, cmd: STITCH },
    ];
    const eyeWhite: Stitch[] = [
      { x: 8, y: 8, cmd: STITCH },
      { x: 10, y: 8, cmd: STITCH },
      { x: 10, y: 10, cmd: STITCH },
      { x: 8, y: 10, cmd: STITCH },
    ];
    const blackLine: Stitch[] = [
      { x: 7, y: 7, cmd: STITCH },
      { x: 11, y: 11, cmd: STITCH },
    ];

    const blocks = assemblePlan(
      [
        mockElement(eyeWhite, '#ffffff'),
        mockElement(blackLine, '#000000'),
        mockElement(redFill, '#ff0000'),
      ],
      settings,
    );

    expect(blocks.map(block => block.color)).toEqual(['#ff0000', '#ffffff', '#000000']);
  });

  it('uses hoop-fit scale compensation when identifying tiny light detail', () => {
    const scaledSettings: EmbroiderySettings = {
      ...settings,
      stitchScaleCompensation: 10,
    };
    const redFill: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 240, y: 0, cmd: STITCH },
      { x: 240, y: 240, cmd: STITCH },
      { x: 0, y: 240, cmd: STITCH },
    ];
    const eyeWhiteBeforeHoopFit: Stitch[] = [
      { x: 80, y: 80, cmd: STITCH },
      { x: 110, y: 80, cmd: STITCH },
      { x: 110, y: 110, cmd: STITCH },
      { x: 80, y: 110, cmd: STITCH },
    ];
    const blackLine: Stitch[] = [
      { x: 78, y: 78, cmd: STITCH },
      { x: 112, y: 112, cmd: STITCH },
    ];

    const blocks = assemblePlan(
      [
        mockElement(eyeWhiteBeforeHoopFit, '#ffffff'),
        mockElement(blackLine, '#000000'),
        mockElement(redFill, '#ff0000'),
      ],
      scaledSettings,
    );

    expect(blocks.map(block => block.color)).toEqual(['#ff0000', '#ffffff', '#000000']);
  });

  it('top-stitches large light neutral patches after colored fills', () => {
    const redFill: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 40, y: 0, cmd: STITCH },
      { x: 40, y: 40, cmd: STITCH },
      { x: 0, y: 40, cmd: STITCH },
    ];
    const gloveWhite: Stitch[] = [
      { x: 50, y: 0, cmd: STITCH },
      { x: 90, y: 0, cmd: STITCH },
      { x: 90, y: 40, cmd: STITCH },
      { x: 50, y: 40, cmd: STITCH },
    ];
    const blackLine: Stitch[] = [
      { x: 45, y: 0, cmd: STITCH },
      { x: 45, y: 40, cmd: STITCH },
    ];

    const blocks = assemblePlan(
      [
        mockElement(gloveWhite, '#ffffff'),
        mockElement(blackLine, '#000000'),
        mockElement(redFill, '#ff0000'),
      ],
      settings,
    );

    expect(blocks.map(block => block.color)).toEqual(['#ff0000', '#ffffff', '#000000']);
  });

  it('stitches cartoon black outlines after light neutral topstitch details', () => {
    const fill: Stitch[] = [{ x: 0, y: 0, cmd: STITCH }, { x: 20, y: 0, cmd: STITCH }];
    const hairDetail: Stitch[] = [{ x: 1, y: 1, cmd: STITCH }, { x: 2, y: 1, cmd: STITCH }];
    const earringDetail: Stitch[] = [{ x: 3, y: 1, cmd: STITCH }, { x: 4, y: 1, cmd: STITCH }];
    const blackLine: Stitch[] = [{ x: 5, y: 1, cmd: STITCH }, { x: 6, y: 1, cmd: STITCH }];
    const hardwareHighlight: Stitch[] = [{ x: 7, y: 1, cmd: STITCH }, { x: 8, y: 1, cmd: STITCH }];

    const blocks = assemblePlan(
      [
        mockElement(hardwareHighlight, '#c3c7c9'),
        mockElement(blackLine, '#050605'),
        mockElement(earringDetail, '#1f4a65'),
        mockElement(hairDetail, '#61193e'),
        mockElement(fill, '#bd3e72'),
      ],
      { ...settings, artworkStyle: 'cartoon_render' },
    );

    expect(blocks.map(block => block.color)).toEqual(['#bd3e72', '#61193e', '#1f4a65', '#c3c7c9', '#050605']);
  });

  it('inserts JUMP between groups of the same color when gap > 3mm', () => {
    // Two groups 10mm apart — should get a JUMP
    const g1: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const g2: Stitch[] = [
      { x: 20, y: 0, cmd: STITCH },
      { x: 21, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [mockElement(g1, '#ff0000'), mockElement(g2, '#ff0000')],
      settings,
    );

    expect(blocks).toHaveLength(1);
    const jumps = blocks[0].stitches.filter(s => s.cmd === JUMP);
    expect(jumps).toHaveLength(1);
    expect(jumps[0].x).toBeCloseTo(20, 1);
  });

  it('inserts JUMP when same-color groups are closer than 3mm', () => {
    const g1: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const g2: Stitch[] = [
      { x: 2, y: 0, cmd: STITCH },
      { x: 3, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [mockElement(g1, '#ff0000'), mockElement(g2, '#ff0000')],
      settings,
    );

    expect(blocks).toHaveLength(1);
    const jumps = blocks[0].stitches.filter(s => s.cmd === JUMP);
    expect(jumps).toHaveLength(1);
    expect(jumps[0].x).toBeCloseTo(2, 1);
  });

  it('preserves flat outlined travel thresholds after hoop scaling', () => {
    const firstGroup: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const shortGapGroup: Stitch[] = [
      { x: 1.8, y: 0, cmd: STITCH },
      { x: 2.8, y: 0, cmd: STITCH },
    ];
    const travelGroup: Stitch[] = [
      { x: 10.8, y: 0, cmd: STITCH },
      { x: 11.8, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [
        mockElement(firstGroup, '#ff0000'),
        mockElement(shortGapGroup, '#ff0000'),
        mockElement(travelGroup, '#ff0000'),
      ],
      {
        ...settings,
        flatOutlinedIllustration: true,
        stitchScaleCompensation: 2,
      },
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0].stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(1);
    expect(blocks[0].stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(0);
  });

  it('adds TRIM between color blocks', () => {
    const red: Stitch[] = [{ x: 0, y: 0, cmd: STITCH }];
    const blue: Stitch[] = [{ x: 5, y: 5, cmd: STITCH }];
    const blocks = assemblePlan(
      [mockElement(red, '#ff0000'), mockElement(blue, '#0000ff')],
      settings,
    );

    expect(blocks).toHaveLength(2);
    // The first block (lightest) should have a TRIM at the end
    const firstBlock = blocks[0];
    const lastCmd = firstBlock.stitches[firstBlock.stitches.length - 1].cmd;
    expect(lastCmd).toBe(TRIM);

    // The last block should NOT have a trailing TRIM
    const secondBlock = blocks[1];
    const secondLastCmd = secondBlock.stitches[secondBlock.stitches.length - 1].cmd;
    expect(secondLastCmd).toBe(STITCH);
  });

  it('filters out elements that produce empty stitch arrays', () => {
    const empty: Stitch[] = [];
    const real: Stitch[] = [{ x: 0, y: 0, cmd: STITCH }];
    const blocks = assemblePlan(
      [mockElement(empty, '#ff0000'), mockElement(real, '#0000ff')],
      settings,
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0].color).toBe('#0000ff');
  });

  it('returns empty array when all elements are empty', () => {
    const blocks = assemblePlan(
      [mockElement([], '#ff0000'), mockElement([], '#0000ff')],
      settings,
    );
    expect(blocks).toHaveLength(0);
  });

  it('bridges sub-0.5mm gaps without inserting a JUMP', () => {
    const g1: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const g2: Stitch[] = [
      { x: 1.3, y: 0, cmd: STITCH },
      { x: 2, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [mockElement(g1, '#ff0000'), mockElement(g2, '#ff0000')],
      settings,
    );

    expect(blocks).toHaveLength(1);
    const jumps = blocks[0].stitches.filter(s => s.cmd === JUMP);
    expect(jumps).toHaveLength(0);
    const stitchCmds = blocks[0].stitches.filter(s => s.cmd === STITCH);
    expect(stitchCmds).toHaveLength(4);
  });

  it('uses one JUMP instead of synthetic stitches across wide preserved text boundaries', () => {
    const first: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const second: Stitch[] = [
      { x: 10, y: 0, cmd: STITCH },
      { x: 11, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [
        mockElement(first, '#000000', false, undefined, true),
        mockElement(second, '#000000', false, undefined, true),
      ],
      settings,
    );

    expect(blocks[0].stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.x))
      .toEqual([0, 1, 10, 11]);
    expect(blocks[0].stitches.filter(stitch => stitch.cmd === JUMP)).toEqual([
      { x: 10, y: 0, cmd: JUMP },
    ]);
  });

  it('honors a tighter direct-bridge limit for authored lettering', () => {
    const first: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const second: Stitch[] = [
      { x: 1.75, y: 0, cmd: STITCH },
      { x: 2.75, y: 0, cmd: STITCH },
    ];

    const blocks = assemblePlan(
      [
        mockElement(first, '#000000', false, undefined, true, false, 0.5),
        mockElement(second, '#000000', false, undefined, true, false, 0.5),
      ],
      settings,
    );

    expect(blocks[0].stitches.filter(stitch => stitch.cmd === JUMP)).toEqual([
      { x: 1.75, y: 0, cmd: JUMP },
    ]);
    expect(blocks[0].stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.x))
      .toEqual([0, 1, 1.75, 2.75]);
  });

  it('reverses authored running connectors to minimize fixed-order text travel', () => {
    const connector: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 10, y: 0, cmd: STITCH },
    ];
    const followingSatin: Stitch[] = [
      { x: 0.1, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [
        mockElement(connector, '#000000', false, undefined, true, true),
        mockElement(followingSatin, '#000000', false, undefined, true),
      ],
      settings,
    );

    expect(blocks[0].stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.x))
      .toEqual([10, 0, 0.1, 1]);
    expect(blocks[0].stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(0);
  });

  it('reorders same-color groups by nearest-neighbor to minimize travel', () => {
    const g1: Stitch[] = [
      { x: 0, y: 0, cmd: STITCH },
      { x: 1, y: 0, cmd: STITCH },
    ];
    const gFar: Stitch[] = [
      { x: 50, y: 50, cmd: STITCH },
      { x: 51, y: 50, cmd: STITCH },
    ];
    const gNear: Stitch[] = [
      { x: 2, y: 0, cmd: STITCH },
      { x: 3, y: 0, cmd: STITCH },
    ];
    const blocks = assemblePlan(
      [mockElement(g1, '#ff0000'), mockElement(gFar, '#ff0000'), mockElement(gNear, '#ff0000')],
      settings,
    );

    expect(blocks).toHaveLength(1);
    const stitches = blocks[0].stitches.filter(s => s.cmd === STITCH);
    expect(stitches[0].x).toBeCloseTo(0, 1);
    expect(stitches[1].x).toBeCloseTo(1, 1);
    expect(stitches[2].x).toBeCloseTo(2, 1);
    expect(stitches[3].x).toBeCloseTo(3, 1);
    expect(stitches[4].x).toBeCloseTo(50, 1);
    expect(stitches[5].x).toBeCloseTo(51, 1);
  });
});

// ---------------------------------------------------------------------------
// computePlanStats
// ---------------------------------------------------------------------------
describe('computePlanStats', () => {
  it('counts STITCH commands with tie-on/off, skipping JUMP/TRIM', () => {
    const blocks: StitchBlock[] = [
      {
        color: '#ff0000',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 1, y: 0, cmd: STITCH },
          { x: 2, y: 0, cmd: JUMP },
          { x: 5, y: 0, cmd: STITCH },
          { x: 5, y: 0, cmd: TRIM },
        ],
      },
    ];
    const stats = computePlanStats(blocks);
    // 3 stitches + 4 tie-on + 3 tie-off = 10
    expect(stats.stitchCount).toBe(10);
  });

  it('computes colorChanges as blocks.length - 1', () => {
    const blocks: StitchBlock[] = [
      { color: '#ff0000', stitches: [{ x: 0, y: 0, cmd: STITCH }] },
      { color: '#0000ff', stitches: [{ x: 1, y: 1, cmd: STITCH }] },
      { color: '#00ff00', stitches: [{ x: 2, y: 2, cmd: STITCH }] },
    ];
    const stats = computePlanStats(blocks);
    expect(stats.colorChanges).toBe(2);
  });

  it('returns 0 colorChanges for a single block', () => {
    const blocks: StitchBlock[] = [
      { color: '#ff0000', stitches: [{ x: 0, y: 0, cmd: STITCH }] },
    ];
    const stats = computePlanStats(blocks);
    expect(stats.colorChanges).toBe(0);
  });

  it('returns 0 stitchCount and 0 colorChanges for empty blocks', () => {
    const stats = computePlanStats([]);
    expect(stats.stitchCount).toBe(0);
    expect(stats.colorChanges).toBe(0);
  });

  it('counts stitches across multiple blocks including tie-on/off', () => {
    const blocks: StitchBlock[] = [
      {
        color: '#ff0000',
        stitches: [
          { x: 0, y: 0, cmd: STITCH },
          { x: 1, y: 0, cmd: STITCH },
        ],
      },
      {
        color: '#0000ff',
        stitches: [
          { x: 5, y: 5, cmd: STITCH },
          { x: 6, y: 5, cmd: STITCH },
          { x: 7, y: 5, cmd: STITCH },
        ],
      },
    ];
    const stats = computePlanStats(blocks);
    // 2 stitches + 7 tie = 9, 3 stitches + 7 tie = 10
    expect(stats.stitchCount).toBe(19);
    expect(stats.colorChanges).toBe(1);
  });
});
