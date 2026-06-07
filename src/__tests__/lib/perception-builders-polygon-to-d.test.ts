import { polygonToD, ringToD, circleToD } from '@/lib/perception/builders/utils/polygon-to-d';
import type { PolygonWithHoles } from '@/lib/perception';

describe('builders/utils/polygon-to-d', () => {
  it('ringToD emits M ... L ... Z for a closed ring', () => {
    const ring = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    expect(ringToD(ring)).toBe('M0,0 L10,0 L10,10 Z');
  });

  it('ringToD returns empty string for empty ring', () => {
    expect(ringToD([])).toBe('');
  });

  it('polygonToD emits outer then each hole, each closed', () => {
    const p: PolygonWithHoles = {
      outer: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }],
      holes: [[{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }]],
    };
    expect(polygonToD(p)).toBe('M0,0 L10,0 L10,10 Z M2,2 L4,2 L4,4 Z');
  });

  it('polygonToD with no holes works', () => {
    const p: PolygonWithHoles = {
      outer: [{ x: 0, y: 0 }, { x: 5, y: 5 }],
      holes: [],
    };
    expect(polygonToD(p)).toBe('M0,0 L5,5 Z');
  });

  it('circleToD emits a two-arc approximation', () => {
    const d = circleToD({ cx: 50, cy: 50, r: 10 });
    expect(d).toContain('M40,50');
    expect(d).toContain('a10,10');
    expect(d.endsWith('Z')).toBe(true);
  });

  it('rounds fractional coordinates to 2 decimals', () => {
    const ring = [{ x: 1.23456, y: 2.34567 }];
    expect(ringToD(ring)).toBe('M1.23,2.35 Z');
  });
});
