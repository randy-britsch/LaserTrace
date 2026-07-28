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

  it('keeps a full-frame dark chromatic badge base when it contains contrasting artwork', () => {
    const result = prepareLogoObjects([
      makeObject({
        id: 'navy-base',
        color: { hex: '#062539' },
      }),
      makeObject({
        id: 'white-mark',
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 18 27 L 82 27 L 82 76 L 18 76 Z',
          bounds: { x: 18, y: 27, width: 64, height: 49 },
          areaMm2: 1800,
          minWidthMm: 12,
          maxWidthMm: 64,
        },
      }),
    ]);

    expect(result.objects.find((object) => object.id === 'navy-base')?.role).toBe('fill');
    expect(result.objects.find((object) => object.id === 'navy-base')?.warnings)
      .not.toEqual(expect.arrayContaining([expect.stringContaining('possible background')]));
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

  it('ignores overlapping neutral white and grey artifacts in monochrome logos', () => {
    const result = prepareLogoObjects([
      makeObject({
        id: 'white-gap',
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 15 20 L 78 20 L 78 47 L 15 47 Z',
          bounds: { x: 15, y: 20, width: 63, height: 27 },
          areaMm2: 1701,
          minWidthMm: 27,
          maxWidthMm: 63,
        },
      }),
      makeObject({
        id: 'dark-logo',
        color: { hex: '#000000' },
        geometry: {
          pathData: 'M 1 20 L 98 20 L 98 71 L 1 71 Z',
          bounds: { x: 1, y: 20, width: 97, height: 51 },
          areaMm2: 4947,
          minWidthMm: 51,
          maxWidthMm: 97,
        },
      }),
      makeObject({
        id: 'grey-antialias',
        color: { hex: '#c3c7c9' },
        geometry: {
          pathData: 'M 3 21 L 76 21 L 76 25 L 3 25 Z',
          bounds: { x: 3, y: 21, width: 73, height: 4 },
          areaMm2: 292,
          minWidthMm: 4,
          maxWidthMm: 73,
        },
      }),
    ]);

    expect(result.objects.find((object) => object.id === 'white-gap')?.role).toBe('ignore');
    expect(result.objects.find((object) => object.id === 'grey-antialias')?.role).toBe('ignore');
    expect(result.objects.find((object) => object.id === 'dark-logo')?.role).toBe('fill');
  });

  it('keeps broad grayscale logo bands stitchable in monochrome artwork', () => {
    const result = prepareLogoObjects([
      makeObject({
        id: 'gray-band',
        color: { hex: '#aaaaaa' },
        geometry: {
          pathData: 'M 20 20 L 80 20 L 80 80 L 20 80 Z',
          bounds: { x: 20, y: 20, width: 60, height: 60 },
          areaMm2: 3600,
          minWidthMm: 60,
          maxWidthMm: 60,
        },
      }),
      makeObject({
        id: 'dark-ring',
        color: { hex: '#000000' },
        geometry: {
          pathData: 'M 5 5 L 95 5 L 95 95 L 5 95 Z',
          bounds: { x: 5, y: 5, width: 90, height: 90 },
          areaMm2: 8100,
          minWidthMm: 90,
          maxWidthMm: 90,
        },
      }),
    ]);

    expect(result.objects.find((object) => object.id === 'gray-band')?.role).toBe('fill');
    expect(result.objects.find((object) => object.id === 'dark-ring')?.role).toBe('fill');
  });

  it('keeps light neutral regions in chromatic logos stitchable', () => {
    const result = prepareLogoObjects([
      makeObject({
        id: 'light-detail',
        color: { hex: '#c3c7c9' },
        geometry: {
          pathData: 'M 20 20 L 40 20 L 40 35 L 20 35 Z',
          bounds: { x: 20, y: 20, width: 20, height: 15 },
          areaMm2: 300,
          minWidthMm: 15,
          maxWidthMm: 20,
        },
      }),
      makeObject({
        id: 'blue-logo',
        color: { hex: '#224d68' },
        geometry: {
          pathData: 'M 10 10 L 90 10 L 90 80 L 10 80 Z',
          bounds: { x: 10, y: 10, width: 80, height: 70 },
          areaMm2: 5600,
          minWidthMm: 70,
          maxWidthMm: 80,
        },
      }),
    ]);

    expect(result.objects.find((object) => object.id === 'light-detail')?.role).toBe('fill');
  });

  it('ignores pure-white negative-space artifacts over chromatic logo fills', () => {
    const result = prepareLogoObjects([
      makeObject({
        id: 'white-counter',
        color: { hex: '#ffffff' },
        geometry: {
          pathData: 'M 16 38 L 88 38 L 88 62 L 16 62 Z',
          bounds: { x: 16, y: 38, width: 72, height: 24 },
          areaMm2: 1728,
          minWidthMm: 24,
          maxWidthMm: 72,
        },
      }),
      makeObject({
        id: 'red-script',
        color: { hex: '#d11710' },
        geometry: {
          pathData: 'M 2 35 L 97 35 L 97 65 L 2 65 Z',
          bounds: { x: 2, y: 35, width: 95, height: 30 },
          areaMm2: 2850,
          minWidthMm: 30,
          maxWidthMm: 95,
        },
      }),
    ]);

    expect(result.objects.find((object) => object.id === 'white-counter')?.role).toBe('ignore');
    expect(result.objects.find((object) => object.id === 'red-script')?.role).toBe('fill');
  });
});
