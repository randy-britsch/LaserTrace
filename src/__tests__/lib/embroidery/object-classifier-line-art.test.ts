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

function classifyLine(object: EmbroideryObject) {
  return classifyEmbroideryObject(object, {
    mode: 'line-running' satisfies EmbroideryObjectClassificationMode,
  });
}

describe('object-classifier line-running mode', () => {
  it('classifies thin open paths as running', () => {
    const classified = classifyLine(makeObject({
      geometry: {
        pathData: 'M 0 0 L 24 2 L 42 3',
        bounds: { x: 0, y: 0, width: 42, height: 3 },
        areaMm2: 9,
        minWidthMm: 0.9,
        maxWidthMm: 42,
      },
    }));

    expect(classified.role).toBe('running');
  });

  it('classifies centerline sources as running', () => {
    const classified = classifyLine(makeObject({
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

  it('ignores tiny specks', () => {
    const classified = classifyLine(makeObject({
      geometry: {
        pathData: 'M 0 0 L 0.8 0 L 0.8 0.8 L 0 0.8 Z',
        bounds: { x: 0, y: 0, width: 0.8, height: 0.8 },
        areaMm2: 0.64,
        minWidthMm: 0.8,
        maxWidthMm: 0.8,
      },
    }));

    expect(classified.role).toBe('ignore');
  });

  it('marks large closed filled regions as review', () => {
    const classified = classifyLine(makeObject({
      geometry: {
        pathData: 'M 0 0 L 12 0 L 12 6 L 0 6 Z',
        bounds: { x: 0, y: 0, width: 12, height: 6 },
        areaMm2: 72,
        minWidthMm: 6,
        maxWidthMm: 12,
      },
    }));

    expect(classified.role).toBe('review');
    expect(classified.warnings.some((warning) => warning.includes('Large filled region'))).toBe(true);
  });

  it('classifies narrow closed bold strokes as satin', () => {
    const classified = classifyLine(makeObject({
      geometry: {
        pathData: 'M 0 0 L 7 0 L 7 2 L 0 2 Z',
        bounds: { x: 0, y: 0, width: 7, height: 2 },
        areaMm2: 14,
        minWidthMm: 2,
        maxWidthMm: 7,
      },
    }));

    expect(classified.role).toBe('satin');
  });

  it('does not inherit logo-fill behavior for open thin paths', () => {
    const openThin = makeObject({
      geometry: {
        pathData: 'M 0 0 L 20 2 L 40 3',
        bounds: { x: 0, y: 0, width: 40, height: 3 },
        areaMm2: 9,
        minWidthMm: 1,
        maxWidthMm: 40,
      },
    });

    const line = classifyLine(openThin);
    const logo = classifyEmbroideryObject(openThin, {
      mode: 'logo-fill' satisfies EmbroideryObjectClassificationMode,
    });

    expect(line.role).toBe('running');
    expect(logo.role).toBe('review');
  });

  it('adds line-art summary warnings for running/tiny/review/satin counts', () => {
    const running = classifyLine(makeObject({
      id: 'running',
      geometry: {
        pathData: 'M 0 0 L 24 2 L 40 3',
        bounds: { x: 0, y: 0, width: 40, height: 3 },
        areaMm2: 9,
        minWidthMm: 1,
        maxWidthMm: 40,
      },
    }));

    const tiny = classifyLine(makeObject({
      id: 'tiny',
      geometry: {
        pathData: 'M 0 0 L 0.8 0 L 0.8 0.8 L 0 0.8 Z',
        bounds: { x: 0, y: 0, width: 0.8, height: 0.8 },
        areaMm2: 0.64,
        minWidthMm: 0.8,
        maxWidthMm: 0.8,
      },
    }));

    const review = classifyLine(makeObject({
      id: 'review',
      geometry: {
        pathData: 'M 0 0 L 12 0 L 12 6 L 0 6 Z',
        bounds: { x: 0, y: 0, width: 12, height: 6 },
        areaMm2: 72,
        minWidthMm: 6,
        maxWidthMm: 12,
      },
    }));

    const satin = classifyLine(makeObject({
      id: 'satin',
      geometry: {
        pathData: 'M 0 0 L 7 0 L 7 2 L 0 2 Z',
        bounds: { x: 0, y: 0, width: 7, height: 2 },
        areaMm2: 14,
        minWidthMm: 2,
        maxWidthMm: 7,
      },
    }));

    const summary = summarizeEmbroideryObjects([running, tiny, review, satin], {
      mode: 'line-running',
    });

    expect(summary.warnings).toContain('1 thin line-art paths were converted to running stitches.');
    expect(summary.warnings).toContain('1 tiny specks were ignored.');
    expect(summary.warnings).toContain('1 large filled regions need review.');
    expect(summary.warnings).toContain('1 bold narrow strokes were converted to satin candidates.');
  });
});