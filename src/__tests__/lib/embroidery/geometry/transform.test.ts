import { rotatePoint, rotateRing, rotateRings } from '@/lib/embroidery/geometry/transform';

describe('geometry/transform', () => {
  it('rotates a point around origin', () => {
    const out = rotatePoint({ x: 1, y: 0 }, { x: 0, y: 0 }, 90);
    expect(out.x).toBeCloseTo(0, 6);
    expect(out.y).toBeCloseTo(1, 6);
  });

  it('rotates a point around arbitrary center', () => {
    const out = rotatePoint({ x: 3, y: 2 }, { x: 2, y: 2 }, 180);
    expect(out.x).toBeCloseTo(1, 6);
    expect(out.y).toBeCloseTo(2, 6);
  });

  it('rotates rings without changing point count', () => {
    const ring = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 0, y: 1 },
      { x: 0, y: 0 },
    ];
    const rings = [ring, ring.map((p) => ({ x: p.x + 3, y: p.y + 2 }))];

    const rotatedRing = rotateRing(ring, { x: 1, y: 0.5 }, 45);
    const rotatedRings = rotateRings(rings, { x: 1, y: 0.5 }, -30);

    expect(rotatedRing).toHaveLength(ring.length);
    expect(rotatedRings).toHaveLength(rings.length);
    expect(rotatedRings[0]).toHaveLength(rings[0].length);
    expect(rotatedRings[1]).toHaveLength(rings[1].length);
  });
});
