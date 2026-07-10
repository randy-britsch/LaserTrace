import { prepareLogoObjects } from '@/lib/embroidery/logo-object-prep';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeObject(overrides: Partial<EmbroideryObject> = {}): EmbroideryObject {
  return {
    id: 'obj-1',
    source: { kind: 'svg-path', sourceId: 'p-1' },
    role: 'review',
    color: { hex: '#ffffff' },
    geometry: {
      pathData: 'M 0 0 L 100 0 L 100 100 L 0 100',
      bounds: { x: 0, y: 0, width: 100, height: 100 },
      areaMm2: 10000,
      minWidthMm: 100,
      maxWidthMm: 100,
    },
    stitch: {},
    order: 0,
    warnings: [],
    ...overrides,
  };
}

describe('logo object prep background review', () => {
  it('marks huge light logo regions as review when they cover most of the design area', () => {
    const result = prepareLogoObjects([
      makeObject(),
      makeObject({
        id: 'obj-2',
        color: { hex: '#1f4b7a' },
        geometry: {
          pathData: 'M 40 30 L 60 30 L 60 70 L 40 70',
          bounds: { x: 40, y: 30, width: 20, height: 40 },
          areaMm2: 800,
          minWidthMm: 20,
          maxWidthMm: 40,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('review');
    expect(result.objects[0].warnings.some((warning) => warning.includes('possible background'))).toBe(true);
  });

  it('keeps normal logo regions as fill objects', () => {
    const result = prepareLogoObjects([
      makeObject({
        id: 'obj-1',
        color: { hex: '#1f4b7a' },
        geometry: {
          pathData: 'M 10 10 L 60 10 L 60 40 L 10 40',
          bounds: { x: 10, y: 10, width: 50, height: 30 },
          areaMm2: 1500,
          minWidthMm: 30,
          maxWidthMm: 50,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('fill');
  });

  it('keeps large light logo regions below the full-background threshold as fill objects', () => {
    const result = prepareLogoObjects([
      makeObject({
        geometry: {
          pathData: 'M 0 0 L 75 0 L 75 75 L 0 75',
          bounds: { x: 0, y: 0, width: 75, height: 75 },
          areaMm2: 5625,
          minWidthMm: 75,
          maxWidthMm: 75,
        },
      }),
      makeObject({
        id: 'obj-2',
        color: { hex: '#1f4b7a' },
        geometry: {
          pathData: 'M 10 10 L 100 10 L 100 100 L 10 100',
          bounds: { x: 10, y: 10, width: 90, height: 90 },
          areaMm2: 8100,
          minWidthMm: 90,
          maxWidthMm: 90,
        },
      }),
    ]);

    expect(result.objects[0].role).toBe('fill');
  });
});
