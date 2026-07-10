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

  it('warns cleanly for unsupported path commands', () => {
    const result = clipPathDataToScanlineSegments('M 0 0 A 5 5 0 0 1 10 0 Z', {
      spacingMm: 1,
    });

    expect(result.warnings.some((warning) => warning.includes('Unsupported path command'))).toBe(true);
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
