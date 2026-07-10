import fs from 'node:fs';
import path from 'node:path';
import {
  runComparisonSnapshots,
} from '@/lib/embroidery/comparison-snapshot';

function loadFixture(fileName: string): string {
  const fixturePath = path.resolve(process.cwd(), 'test-fixtures', 'embroidery', fileName);
  return fs.readFileSync(fixturePath, 'utf8');
}

describe('embroidery comparison snapshots (line-running mode)', () => {
  const lineFixtures = [
    {
      fixtureName: 'line-art-open-paths',
      svg: loadFixture('line-art-open-paths.svg'),
    },
    {
      fixtureName: 'line-art-bold-outline',
      svg: loadFixture('line-art-bold-outline.svg'),
    },
    {
      fixtureName: 'line-art-tiny-specks',
      svg: loadFixture('line-art-tiny-specks.svg'),
    },
    {
      fixtureName: 'line-art-filled-blob',
      svg: loadFixture('line-art-filled-blob.svg'),
    },
  ] as const;

  it('runs line-art fixtures in line-running mode and matches committed snapshot', async () => {
    const snapshots = await runComparisonSnapshots({
      fixtures: [...lineFixtures],
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'line-running',
      },
    });

    expect(snapshots.length).toBe(lineFixtures.length);
    expect(snapshots.some((snapshot) => snapshot.modern.success)).toBe(true);
    expect(snapshots).toMatchSnapshot();
  });
});