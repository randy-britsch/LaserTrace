import {
  classifyEmbroideryObject,
  type EmbroideryObjectClassificationMode,
} from '@/lib/embroidery/object-classifier';
import { summarizeEmbroideryObjects } from '@/lib/embroidery/stitchability';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path', sourceId: 'p-1' },
    role: 'review',
    color: { hex: '#112233' },
    geometry: {
      pathData: 'M 0 0 L 12 0 L 12 10 L 0 10 Z',
      bounds: { x: 0, y: 0, width: 12, height: 10 },
      areaMm2: 120,
      minWidthMm: 10,
      maxWidthMm: 12,
    },
    stitch: {},
    order: 0,
    warnings: [],
    ...overrides,
  };
}

function classifyLogo(object: EmbroideryObject) {
  return classifyEmbroideryObject(object, {
    mode: 'logo-fill' satisfies EmbroideryObjectClassificationMode,
  });
}

describe('object-classifier logo-fill mode', () => {
  it('classifies closed large regions as fill', () => {
    const classified = classifyLogo(makeObject());
    expect(classified.role).toBe('fill');
  });

  it('classifies narrow closed regions as satin', () => {
    const classified = classifyLogo(makeObject({
      geometry: {
        pathData: 'M 0 0 L 6 0 L 6 2 L 0 2 Z',
        bounds: { x: 0, y: 0, width: 6, height: 2 },
        areaMm2: 12,
        minWidthMm: 2,
        maxWidthMm: 6,
      },
    }));

    expect(classified.role).toBe('satin');
  });

  it('does not auto-classify open svg paths as running by default', () => {
    const classified = classifyLogo(makeObject({
      geometry: {
        pathData: 'M 0 0 L 12 6 L 4 10',
        bounds: { x: 0, y: 0, width: 12, height: 10 },
        areaMm2: 90,
        minWidthMm: 10,
        maxWidthMm: 12,
      },
    }));

    expect(classified.role).toBe('review');
  });

  it('allows running stitches for explicit centerline/open-line sources', () => {
    const classified = classifyLogo(makeObject({
      source: { kind: 'centerline', sourceId: 'c-1' },
      geometry: {
        pathData: 'M 0 0 L 24 0',
        bounds: { x: 0, y: 0, width: 24, height: 0.4 },
        areaMm2: 9.6,
        minWidthMm: 0.4,
        maxWidthMm: 24,
      },
    }));

    expect(classified.role).toBe('running');
  });

  it('ignores very tiny regions', () => {
    const classified = classifyLogo(makeObject({
      geometry: {
        pathData: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
        bounds: { x: 0, y: 0, width: 1, height: 1 },
        areaMm2: 1,
        minWidthMm: 1,
        maxWidthMm: 1,
      },
    }));

    expect(classified.role).toBe('ignore');
  });

  it('adds logo summary warnings for tiny/satin/review counts', () => {
    const tinyIgnored = classifyLogo(makeObject({
      id: 'tiny',
      geometry: {
        pathData: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
        bounds: { x: 0, y: 0, width: 1, height: 1 },
        areaMm2: 1,
        minWidthMm: 1,
        maxWidthMm: 1,
      },
    }));
    const satin = classifyLogo(makeObject({
      id: 'satin',
      geometry: {
        pathData: 'M 0 0 L 7 0 L 7 2 L 0 2 Z',
        bounds: { x: 0, y: 0, width: 7, height: 2 },
        areaMm2: 14,
        minWidthMm: 2,
        maxWidthMm: 7,
      },
    }));
    const review = classifyLogo(makeObject({
      id: 'review',
      geometry: {
        pathData: 'M 0 0 L 10 4 L 5 9',
        bounds: { x: 0, y: 0, width: 10, height: 9 },
        areaMm2: 70,
        minWidthMm: 9,
        maxWidthMm: 10,
      },
    }));

    const summary = summarizeEmbroideryObjects(
      [tinyIgnored, satin, review],
      { mode: 'logo-fill' },
    );

    expect(summary.warnings).toContain('1 tiny logo details were ignored.');
    expect(summary.warnings).toContain('1 narrow shapes were converted to satin candidates.');
    expect(summary.warnings).toContain('1 open paths need review.');
  });
});
