import { extractOpenSubpathsFromPathData } from '@/lib/embroidery/geometry/path-subpaths';

describe('path subpath extraction', () => {
  it('extracts multiple open subpaths from one compound path', () => {
    const pathData = 'M 0 0 L 10 0 M 0 10 L 12 10 L 20 10';

    const subpaths = extractOpenSubpathsFromPathData(pathData);

    expect(subpaths).toHaveLength(2);
    expect(subpaths[0].id).toBe('subpath:1');
    expect(subpaths[1].id).toBe('subpath:2');
    expect(subpaths.every((subpath) => subpath.isClosed === false)).toBe(true);
  });

  it('filters tiny subpaths when minLengthMm is provided', () => {
    const pathData = 'M 0 0 L 0.4 0 M 0 10 L 10 10';

    const subpaths = extractOpenSubpathsFromPathData(pathData, {
      minLengthMm: 1,
    });

    expect(subpaths).toHaveLength(1);
    expect(subpaths[0].lengthMm).toBeGreaterThan(1);
  });

  it('preserves curve-flattened open subpaths', () => {
    const pathData = 'M 0 0 C 5 8, 10 8, 15 0';

    const subpaths = extractOpenSubpathsFromPathData(pathData, {
      curveToleranceMm: 0.5,
    });

    expect(subpaths).toHaveLength(1);
    expect(subpaths[0].points.length).toBeGreaterThan(2);
    expect(subpaths[0].lengthMm).toBeGreaterThan(15);
  });

  it('does not return closed ring subpaths as open running candidates', () => {
    const pathData = 'M 0 0 L 10 0 L 10 10 L 0 10 Z M 20 0 L 30 0';

    const subpaths = extractOpenSubpathsFromPathData(pathData);

    expect(subpaths).toHaveLength(1);
    expect(subpaths[0].points[0]).toEqual({ x: 20, y: 0 });
  });
});