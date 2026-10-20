import {
  classifyEmbroideryObject,
  type EmbroideryObjectClassificationMode,
} from '@/lib/embroidery/object-classifier';
import { prepareLogoObjects } from '@/lib/embroidery/logo-object-prep';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path', sourceId: 'p-1' },
    role: 'review',
    color: { hex: '#224466' },
    geometry: {
      pathData: 'M 0 0 L 20 0 L 20 12 L 0 12',
      bounds: { x: 0, y: 0, width: 20, height: 12 },
      areaMm2: 240,
      minWidthMm: 12,
      maxWidthMm: 20,
    },
    stitch: {},
    order: 0,
    warnings: [],
    ...overrides,
  };
}

function makeDesignExtent(): EmbroideryObject {
  return {
    id: 'extent',
    source: { kind: 'manual', sourceId: 'extent' },
    role: 'ignore',
    color: { hex: '#000000' },
    geometry: {
      bounds: { x: 0, y: 0, width: 100, height: 100 },
      areaMm2: 1,
      minWidthMm: 1,
      maxWidthMm: 1,
    },
    stitch: {},
    order: 99,
    warnings: [],
  };
}

function classifyLogo(object: EmbroideryObject) {
  return classifyEmbroideryObject(object, {
    mode: 'logo-fill' satisfies EmbroideryObjectClassificationMode,
  });
}

describe('logo prep after object classification', () => {
  it('preserves explicit source outlines through logo classification and prep', () => {
    const classified = classifyLogo(makeObject({
      source: { kind: 'svg-path', sourceId: 'mountain-outline', sourceRegionRole: 'outline' },
      geometry: {
        pathData: 'M 0 0 L 20 0 L 20 12 L 0 12 Z',
        bounds: { x: 0, y: 0, width: 20, height: 12 },
        areaMm2: 240,
        minWidthMm: 12,
        maxWidthMm: 20,
      },
    }));
    const prepared = prepareLogoObjects([classified]);

    expect(classified.role).toBe('running');
    expect(prepared.objects[0].role).toBe('running');
  });

  it('promotes fillable logo svg paths after logo classification marks them review', () => {
    const classified = classifyLogo(makeObject());
    const prepared = prepareLogoObjects([classified, makeDesignExtent()]);

    expect(classified.role).toBe('review');
    expect(prepared.objects[0].role).toBe('fill');
  });

  it('suppresses logo running-stitch dominance after classification', () => {
    const classified = classifyLogo(makeObject({
      source: { kind: 'centerline', sourceId: 'line-1' },
      role: 'running',
      geometry: {
        pathData: 'M 0 0 L 16 0',
        bounds: { x: 0, y: 0, width: 16, height: 0.9 },
        areaMm2: 14.4,
        minWidthMm: 0.9,
        maxWidthMm: 16,
      },
    }));
    const prepared = prepareLogoObjects([classified]);

    expect(classified.role).toBe('running');
    expect(prepared.objects[0].role).not.toBe('running');
  });

  it('does not affect non-logo modes when the fallback is not applied', () => {
    const generic = classifyEmbroideryObject(makeObject(), {
      mode: 'generic' satisfies EmbroideryObjectClassificationMode,
    });

    expect(generic.role).toBe('review');
  });
});