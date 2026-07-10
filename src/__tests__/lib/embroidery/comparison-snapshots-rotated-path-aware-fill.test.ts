import {
  runComparisonSnapshots,
} from '@/lib/embroidery/comparison-snapshot';

describe('embroidery comparison snapshots (rotated path-aware fill opt-in)', () => {
  const fixtures = [
    {
      fixtureName: 'rotated-path-aware-fill-rectangle',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M 8 8 L 112 8 L 112 72 L 8 72 Z" fill="#111827"/></svg>',
    },
    {
      fixtureName: 'rotated-path-aware-fill-triangle',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M 10 70 L 110 70 L 60 10 Z" fill="#111827"/></svg>',
    },
  ] as const;

  it('runs rotated path-aware fixtures with option enabled and matches committed snapshot', async () => {
    const snapshots = await runComparisonSnapshots({
      fixtures: [...fixtures],
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'logo-fill',
        pathAwareFill: true,
        defaultFillAngleDeg: 45,
        fillAngleOverrideDeg: 45,
      },
    });

    expect(snapshots.length).toBe(fixtures.length);
    expect(snapshots.some((snapshot) => snapshot.modern.success)).toBe(true);
    expect(snapshots).toMatchSnapshot();
  });
});
