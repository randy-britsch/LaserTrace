import {
  defaultFillParams,
  defaultRunningParams,
  defaultSatinParams,
  emptyRegionGraph,
  resolveEngine,
  DEFAULT_ENGINE,
  type DesignIR,
} from '@/lib/embroidery-v2';

describe('embroidery-v2 / IR foundation', () => {
  it('exports default param helpers with sane mm-scale values', () => {
    const fill = defaultFillParams();
    expect(fill.rowSpacing).toBeGreaterThan(0);
    expect(fill.rowSpacing).toBeLessThan(1);
    expect(fill.maxStitchLength).toBeGreaterThan(fill.rowSpacing);
    expect(fill.staggers).toBeGreaterThanOrEqual(2);

    const satin = defaultSatinParams();
    expect(satin.zigzagSpacing).toBeGreaterThan(0);
    expect(satin.pullCompensationMm).toHaveLength(2);

    const running = defaultRunningParams();
    expect(running.stitchLengthMm).toBeGreaterThan(0);
    expect(running.beanRepeats).toBeGreaterThanOrEqual(1);
  });

  it('emptyRegionGraph yields a valid empty graph', () => {
    const g = emptyRegionGraph();
    expect(Object.keys(g.adjacency)).toHaveLength(0);
    expect(Object.keys(g.parent)).toHaveLength(0);
  });

  it('a minimal DesignIR object type-checks and round-trips through JSON', () => {
    const ir: DesignIR = {
      schemaVersion: 1,
      units: 'mm',
      hoop: { widthMm: 100, heightMm: 100 },
      threads: [
        {
          id: 't0',
          designColorName: 'Test Black',
          rgb: [0, 0, 0],
        },
      ],
      regions: [],
      topology: emptyRegionGraph(),
      meta: { sourceKind: 'svg', pipelineVersion: 'v2-m0' },
    };

    const cloned = JSON.parse(JSON.stringify(ir)) as DesignIR;
    expect(cloned.schemaVersion).toBe(1);
    expect(cloned.threads[0].id).toBe('t0');
  });

  it('feature flag defaults to v1 and respects explicit overrides', () => {
    expect(DEFAULT_ENGINE).toBe('v1');
    expect(resolveEngine('v2')).toBe('v2');
    expect(resolveEngine('v1')).toBe('v1');
    expect(resolveEngine(undefined)).toBe('v1');
    expect(resolveEngine('garbage')).toBe('v1');
  });

  it('feature flag honours EMBROIDERY_ENGINE env var when no override given', () => {
    const prev = process.env.EMBROIDERY_ENGINE;
    process.env.EMBROIDERY_ENGINE = 'v2';
    try {
      expect(resolveEngine()).toBe('v2');
      // Explicit override still wins over env.
      expect(resolveEngine('v1')).toBe('v1');
    } finally {
      if (prev === undefined) delete process.env.EMBROIDERY_ENGINE;
      else process.env.EMBROIDERY_ENGINE = prev;
    }
  });
});
