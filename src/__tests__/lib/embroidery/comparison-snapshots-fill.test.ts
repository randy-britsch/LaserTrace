import {
  runComparisonSnapshots,
} from '@/lib/embroidery/comparison-snapshot';

describe('embroidery comparison snapshots (fill quality baseline)', () => {
  const fillFixtures = [
    {
      fixtureName: 'fill-angle-0',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M 8 8 L 112 8 L 112 72 L 8 72 Z" fill="#111827"/></svg>',
    },
    {
      fixtureName: 'fill-inner-block',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M 8 8 L 112 8 L 112 72 L 8 72 Z" fill="#111827"/><path d="M 28 24 L 92 24 L 92 56 L 28 56 Z" fill="#e2e8f0"/></svg>',
    },
  ] as const;

  it('runs fill-focused fixtures in logo-fill mode and matches committed snapshot', async () => {
    const snapshots = await runComparisonSnapshots({
      fixtures: [...fillFixtures],
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'logo-fill',
      },
    });

    expect(snapshots.length).toBe(fillFixtures.length);
    expect(snapshots.every((snapshot) => snapshot.modern.success)).toBe(true);
    expect(snapshots).toMatchSnapshot();
  });
});
