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
    color: { hex: '#111111' },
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

function classifyPatch(object: EmbroideryObject) {
  return classifyEmbroideryObject(object, {
    mode: 'patch-simplified' satisfies EmbroideryObjectClassificationMode,
  });
}

describe('object-classifier patch-simplified mode', () => {
  it('classifies large closed illustration regions as fill', () => {
    const classified = classifyPatch(makeObject({
      geometry: {
        pathData: 'M 0 0 L 16 0 L 16 10 L 0 10 Z',
        bounds: { x: 0, y: 0, width: 16, height: 10 },
        areaMm2: 160,
        minWidthMm: 10,
        maxWidthMm: 16,
      },
    }));

    expect(classified.role).toBe('fill');
  });

  it('classifies narrow closed decorative regions as satin', () => {
    const classified = classifyPatch(makeObject({
      geometry: {
        pathData: 'M 0 0 L 8 0 L 8 2 L 0 2 Z',
        bounds: { x: 0, y: 0, width: 8, height: 2 },
        areaMm2: 16,
        minWidthMm: 2,
        maxWidthMm: 8,
      },
    }));

    expect(classified.role).toBe('satin');
  });

  it('ignores tiny fragments', () => {
    const classified = classifyPatch(makeObject({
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

  it('sends small closed highlights to review', () => {
    const classified = classifyPatch(makeObject({
      geometry: {
        pathData: 'M 0 0 L 2.8 0 L 2.8 1.2 L 0 1.2 Z',
        bounds: { x: 0, y: 0, width: 2.8, height: 1.2 },
        areaMm2: 3.36,
        minWidthMm: 1.2,
        maxWidthMm: 2.8,
      },
    }));

    expect(classified.role).toBe('review');
    expect(classified.warnings.some((warning) => warning.includes('Small illustration detail'))).toBe(true);
  });

  it('sends open ambiguous paths to review', () => {
    const classified = classifyPatch(makeObject({
      geometry: {
        pathData: 'M 0 0 L 12 6 L 4 10',
        bounds: { x: 0, y: 0, width: 12, height: 10 },
        areaMm2: 40,
        minWidthMm: 3,
        maxWidthMm: 12,
      },
    }));

    expect(classified.role).toBe('review');
    expect(classified.warnings.some((warning) => warning.includes('Open illustration path'))).toBe(true);
  });

  it('uses running only for explicit centerline-like input', () => {
    const centerline = classifyPatch(makeObject({
      source: { kind: 'centerline', sourceId: 'c-1' },
      geometry: {
        pathData: 'M 0 0 L 30 0',
        bounds: { x: 0, y: 0, width: 30, height: 0.8 },
        areaMm2: 24,
        minWidthMm: 0.8,
        maxWidthMm: 30,
      },
    }));

    const openSvgPath = classifyPatch(makeObject({
      source: { kind: 'svg-path', sourceId: 'p-open' },
      geometry: {
        pathData: 'M 0 0 L 30 0',
        bounds: { x: 0, y: 0, width: 30, height: 0.8 },
        areaMm2: 24,
        minWidthMm: 0.8,
        maxWidthMm: 30,
      },
    }));

    expect(centerline.role).toBe('running');
    expect(openSvgPath.role).toBe('review');
  });

  it('adds patch summary warnings for review/tiny/satin/open counts', () => {
    const fill = classifyPatch(makeObject({
      id: 'fill',
      geometry: {
        pathData: 'M 0 0 L 14 0 L 14 10 L 0 10 Z',
        bounds: { x: 0, y: 0, width: 14, height: 10 },
        areaMm2: 140,
        minWidthMm: 10,
        maxWidthMm: 14,
      },
    }));

    const tiny = classifyPatch(makeObject({
      id: 'tiny',
      geometry: {
        pathData: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
        bounds: { x: 0, y: 0, width: 1, height: 1 },
        areaMm2: 1,
        minWidthMm: 1,
        maxWidthMm: 1,
      },
    }));

    const detail = classifyPatch(makeObject({
      id: 'detail',
      geometry: {
        pathData: 'M 0 0 L 2.8 0 L 2.8 1.2 L 0 1.2 Z',
        bounds: { x: 0, y: 0, width: 2.8, height: 1.2 },
        areaMm2: 3.36,
        minWidthMm: 1.2,
        maxWidthMm: 2.8,
      },
    }));

    const satin = classifyPatch(makeObject({
      id: 'satin',
      geometry: {
        pathData: 'M 0 0 L 8 0 L 8 2 L 0 2 Z',
        bounds: { x: 0, y: 0, width: 8, height: 2 },
        areaMm2: 16,
        minWidthMm: 2,
        maxWidthMm: 8,
      },
    }));

    const open = classifyPatch(makeObject({
      id: 'open',
      geometry: {
        pathData: 'M 0 0 L 12 6 L 4 10',
        bounds: { x: 0, y: 0, width: 12, height: 10 },
        areaMm2: 40,
        minWidthMm: 3,
        maxWidthMm: 12,
      },
    }));

    const summary = summarizeEmbroideryObjects([fill, tiny, detail, satin, open], {
      mode: 'patch-simplified',
    });

    expect(summary.warnings).toContain('1 small illustration details need review.');
    expect(summary.warnings).toContain('1 tiny fragments were ignored.');
    expect(summary.warnings).toContain('1 narrow decorative regions were converted to satin candidates.');
    expect(summary.warnings).toContain('1 open illustration paths need review.');
  });
});
