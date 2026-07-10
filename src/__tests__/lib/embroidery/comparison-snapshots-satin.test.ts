import fs from 'node:fs';
import path from 'node:path';
import {
  runComparisonSnapshots,
} from '@/lib/embroidery/comparison-snapshot';

function loadFixture(fileName: string): string {
  const fixturePath = path.resolve(process.cwd(), 'test-fixtures', 'embroidery', fileName);
  return fs.readFileSync(fixturePath, 'utf8');
}

describe('embroidery comparison snapshots (satin quality baseline)', () => {
  const satinFixtures = [
    {
      fixtureName: 'narrow-satin-shapes',
      svg: loadFixture('narrow-satin-shapes.svg'),
    },
    {
      fixtureName: 'patch-narrow-outlines',
      svg: loadFixture('patch-narrow-outlines.svg'),
    },
  ] as const;

  it('runs satin-focused fixtures and matches committed snapshot', async () => {
    const snapshots = await runComparisonSnapshots({
      fixtures: [...satinFixtures],
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'logo-fill',
      },
    });

    expect(snapshots.length).toBe(satinFixtures.length);
    expect(snapshots.some((snapshot) => snapshot.modern.success)).toBe(true);
    expect(snapshots).toMatchSnapshot();
  });
});
