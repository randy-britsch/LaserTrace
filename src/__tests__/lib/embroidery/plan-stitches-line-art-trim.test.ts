import { createStitchPlan } from '@/lib/embroidery/plan-stitches';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function makeRecoveredRunning(
  id: string,
  points: Array<{ x: number; y: number }>,
  recovery = true,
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
    recovery: recovery ? { recoveredAs: 'line-art-running', reason: 'test' } : undefined,
    stitch: { density: 1, underlay: false },
    order: 0,
    warnings: [],
  };
}

describe('plan-stitches line-art trim policy', () => {
  it('uses jump instead of trim for nearby recovered running transitions', () => {
    const plan = createStitchPlan([
      makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
      makeRecoveredRunning('b', [{ x: 12, y: 0 }, { x: 20, y: 0 }]),
    ], {
      trimDistanceMm: 8,
      groupByColor: false,
      classificationMode: 'generic',
    });

    expect(plan.operations.some((op) => op.type === 'trim')).toBe(false);
    expect(plan.operations.some((op) => op.type === 'jump')).toBe(true);
    expect(plan.warnings).toContain('Suppressed 1 trims between nearby line-art running paths.');
  });

  it('still trims for far recovered running transitions', () => {
    const plan = createStitchPlan([
      makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
      makeRecoveredRunning('b', [{ x: 25, y: 0 }, { x: 35, y: 0 }]),
    ], {
      trimDistanceMm: 8,
      groupByColor: false,
      classificationMode: 'generic',
    });

    expect(plan.operations.some((op) => op.type === 'trim')).toBe(true);
  });

  it('leaves non-line-art running behavior unchanged', () => {
    const plan = createStitchPlan([
      makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }], false),
      makeRecoveredRunning('b', [{ x: 12, y: 0 }, { x: 20, y: 0 }], false),
    ], {
      trimDistanceMm: 8,
      groupByColor: false,
      classificationMode: 'generic',
    });

    expect(plan.operations.some((op) => op.type === 'trim')).toBe(true);
    expect(plan.operations.some((op) => op.type === 'jump')).toBe(false);
  });

  it('reduces trim count on a scattered recovered line-art sequence', () => {
    const objects = [
      makeRecoveredRunning('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
      makeRecoveredRunning('b', [{ x: 14, y: 0 }, { x: 22, y: 0 }]),
      makeRecoveredRunning('c', [{ x: 40, y: 0 }, { x: 50, y: 0 }]),
      makeRecoveredRunning('d', [{ x: 54, y: 0 }, { x: 60, y: 0 }]),
    ];

    const plan = createStitchPlan(objects, {
      trimDistanceMm: 8,
      groupByColor: false,
      classificationMode: 'generic',
    });

    expect(plan.summary.trimCount).toBeLessThan(3);
    expect(plan.operations.filter((op) => op.type === 'jump').length).toBeGreaterThan(0);
  });
});