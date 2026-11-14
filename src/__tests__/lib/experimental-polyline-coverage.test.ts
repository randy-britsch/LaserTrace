import { auditPolylineCoverage } from '@/lib/processing/experimental-polyline-coverage';

it('distinguishes overlapping paths from a uniquely extending branch', () => {
  const retained = [[{ x: 0, y: 0 }, { x: 2, y: 0 }]];
  const sources = [
    [{ x: 0.5, y: 0.05 }, { x: 1.5, y: 0.05 }],
    [{ x: 1, y: 0 }, { x: 1, y: 1 }],
  ];
  const [overlap, branch] = auditPolylineCoverage(sources, retained, 0.2, 0.1);
  expect(overlap.samplesBeyondTolerance).toBe(0);
  expect(overlap.maxSampleDistanceMm).toBeCloseTo(0.05);
  expect(branch.samplesBeyondTolerance).toBeGreaterThan(0);
  expect(branch.maxSampleDistanceMm).toBeCloseTo(1);
});

it('measures distance to segments, including zero-length retained segments', () => {
  const source = [[{ x: 1, y: 0 }, { x: 1, y: 1 }]];
  const retained = [[{ x: 0, y: 0 }, { x: 0, y: 0 }]];
  const [coverage] = auditPolylineCoverage(source, retained, 1, 0.5);
  expect(coverage.sampleCount).toBe(3);
  expect(coverage.samplesBeyondTolerance).toBe(2);
  expect(coverage.maxSampleDistanceMm).toBeCloseTo(Math.SQRT2);
});

it('rejects invalid inputs rather than reporting coverage', () => {
  const line = [[{ x: 0, y: 0 }, { x: 1, y: 0 }]];
  expect(() => auditPolylineCoverage(line, [], 0.2, 0.1)).toThrow('at least one retained segment');
  expect(() => auditPolylineCoverage(line, line, 0.2, 0)).toThrow('positive sample spacing');
  expect(() => auditPolylineCoverage(line, line, -1, 0.1)).toThrow('nonnegative tolerance');
  expect(() => auditPolylineCoverage([[{ x: 0, y: 0 }, { x: NaN, y: 0 }]], line, 0.2, 0.1))
    .toThrow('finite paths');
  expect(() => auditPolylineCoverage(line, [[{ x: -1e308, y: 0 }, { x: 1e308, y: 0 }]], 0.2, 0.1))
    .toThrow('magnitude');
  expect(() => auditPolylineCoverage(line, line, 0.2, 0.00000001)).toThrow('comparison limit');
});
