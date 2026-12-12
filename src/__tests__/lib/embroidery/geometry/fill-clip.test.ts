import { clipPathDataToScanlineSegments } from '@/lib/embroidery/geometry/fill-clip';

describe('geometry/fill-clip', () => {
  it('produces clipped fill segments from rectangle path', () => {
    const result = clipPathDataToScanlineSegments('M 0 0 L 12 0 L 12 6 L 0 6 Z', {
      spacingMm: 2,
    });

    expect(result.rings).toHaveLength(1);
    expect(result.segments.length).toBeGreaterThan(0);
    expect(result.warnings.length).toBe(0);
  });

  it('insets each row edge to preserve narrow gaps between adjacent monochrome fills', () => {
    const result = clipPathDataToScanlineSegments('M 0 0 L 12 0 L 12 6 L 0 6 Z', {
      spacingMm: 2,
      edgeInsetMm: 0.22,
    });

    expect(result.segments[0]).toMatchObject({ x1: 0.22, x2: 11.78 });
  });

  it('keeps thin positive details intact when they are narrower than the inset', () => {
    const result = clipPathDataToScanlineSegments('M 0 0 L 0.3 0 L 0.3 6 L 0 6 Z', {
      spacingMm: 2,
      edgeInsetMm: 0.22,
    });

    expect(result.segments.length).toBeGreaterThan(0);
    expect(result.segments[0]).toMatchObject({ x1: 0, x2: 0.3 });
  });

  it('clips standard arc commands', () => {
    const result = clipPathDataToScanlineSegments('M 0 0 A 5 5 0 0 1 10 0 Z', {
      spacingMm: 1,
    });

    expect(result.warnings).toHaveLength(0);
    expect(result.segments.length).toBeGreaterThan(0);
  });

  it('warns for compound paths treated independently', () => {
    const result = clipPathDataToScanlineSegments(
      'M 0 0 L 12 0 L 12 6 L 0 6 Z M 20 0 L 30 0 L 30 6 L 20 6 Z',
      { spacingMm: 2 },
    );

    expect(result.rings).toHaveLength(2);
    expect(result.warnings).toContain('Compound paths are approximated as independent filled rings.');
  });
});
