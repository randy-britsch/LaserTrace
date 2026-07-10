import {
  runComparisonSnapshots,
} from '@/lib/embroidery/comparison-snapshot';

describe('embroidery comparison snapshots (logo-fill mode)', () => {
  const logoFixtures = [
    {
      fixtureName: 'logo-path-block',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M 8 8 L 112 8 L 112 72 L 8 72 Z" fill="#0f172a"/><path d="M 28 24 L 92 24 L 92 56 L 28 56 Z" fill="#e2e8f0"/></svg>',
    },
    {
      fixtureName: 'logo-path-narrow-border',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M 12 12 L 108 12 L 108 18 L 12 18 Z" fill="#0f766e"/><path d="M 12 62 L 108 62 L 108 68 L 12 68 Z" fill="#0f766e"/><path d="M 24 24 L 96 24 L 96 56 L 24 56 Z" fill="#1f2937"/></svg>',
    },
  ] as const;

  it('runs logo fixtures in logo-fill mode and matches committed snapshot', async () => {
    const snapshots = await runComparisonSnapshots({
      fixtures: [...logoFixtures],
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'logo-fill',
      },
    });

    expect(snapshots.length).toBe(logoFixtures.length);
    expect(snapshots.some((snapshot) => snapshot.modern.success)).toBe(true);
    expect(snapshots).toMatchSnapshot();
  });
});
