import { decideLineArtTrim } from '@/lib/embroidery/line-art-trim-policy';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeRecoveredRunning(
  id: string,
  points: Array<{ x: number; y: number }>,
): EmbroideryObject {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  return {
    id,
    source: { kind: 'centerline', sourceId: `${id}:subpath:1` },
    role: 'running',
    color: { hex: '#111111' },
    geometry: {
      points,
      bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      areaMm2: 0,
      minWidthMm: Math.min(maxX - minX, maxY - minY),
      maxWidthMm: Math.max(maxX - minX, maxY - minY),
    },
    recovery: { recoveredAs: 'line-art-running', reason: 'test' },
    stitch: { density: 1, underlay: false },
    order: 0,
    warnings: [],
  };
}

describe('line-art trim policy', () => {
  it('suppresses trim and prefers jump for nearby recovered running paths', () => {
    const previous = makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]);
    const next = makeRecoveredRunning('b', [{ x: 12, y: 0 }, { x: 20, y: 0 }]);

    const decision = decideLineArtTrim(previous, next);

    expect(decision.shouldTrim).toBe(false);
    expect(decision.shouldJump).toBe(true);
    expect(decision.shouldTravelStitch).toBe(false);
  });

  it('still trims for far recovered running paths', () => {
    const previous = makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]);
    const next = makeRecoveredRunning('b', [{ x: 25, y: 0 }, { x: 35, y: 0 }]);

    const decision = decideLineArtTrim(previous, next);

    expect(decision.shouldTrim).toBe(true);
    expect(decision.shouldJump).toBe(false);
  });

  it('is deterministic at the threshold boundary', () => {
    const previous = makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]);
    const next = makeRecoveredRunning('b', [{ x: 16, y: 0 }, { x: 20, y: 0 }]);

    const decision = decideLineArtTrim(previous, next, {
      maxJumpWithoutTrimMm: 6,
    });

    expect(decision.distanceMm).toBe(6);
    expect(decision.shouldTrim).toBe(false);
    expect(decision.shouldJump).toBe(true);
  });
});