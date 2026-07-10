import fs from 'node:fs';
import path from 'node:path';
import {
  runComparisonSnapshots,
} from '@/lib/embroidery/comparison-snapshot';

function loadFixture(fileName: string): string {
  const fixturePath = path.resolve(process.cwd(), 'test-fixtures', 'embroidery', fileName);
  return fs.readFileSync(fixturePath, 'utf8');
}

describe('embroidery comparison snapshots (patch-simplified mode)', () => {
  const patchFixtures = [
    {
      fixtureName: 'patch-large-color-regions',
      svg: loadFixture('patch-large-color-regions.svg'),
    },
    {
      fixtureName: 'patch-small-highlights',
      svg: loadFixture('patch-small-highlights.svg'),
    },
    {
      fixtureName: 'patch-narrow-outlines',
      svg: loadFixture('patch-narrow-outlines.svg'),
    },
    {
      fixtureName: 'patch-open-ambiguous-paths',
      svg: loadFixture('patch-open-ambiguous-paths.svg'),
    },
  ] as const;

  it('runs patch fixtures in patch-simplified mode and matches committed snapshot', async () => {
    const snapshots = await runComparisonSnapshots({
      fixtures: [...patchFixtures],
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'patch-simplified',
      },
    });

    expect(snapshots.length).toBe(patchFixtures.length);
    expect(snapshots.some((snapshot) => snapshot.modern.success)).toBe(true);
    expect(snapshots).toMatchSnapshot();
  });
});
