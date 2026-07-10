import fs from 'node:fs';
import path from 'node:path';

export interface EmbroideryComparisonFixture {
  fixtureName: string;
  svg: string;
}

const CORE_FIXTURE_FILES = [
  'logo-simple.svg',
  'line-art-simple.svg',
  'multi-color-logo.svg',
  'tiny-details.svg',
  'narrow-satin-shapes.svg',
] as const;

export function loadCoreEmbroideryFixtures(): EmbroideryComparisonFixture[] {
  const fixtureDir = path.resolve(process.cwd(), 'test-fixtures', 'embroidery');

  return CORE_FIXTURE_FILES.map((fileName) => {
    const filePath = path.join(fixtureDir, fileName);
    const svg = fs.readFileSync(filePath, 'utf8');

    return {
      fixtureName: fileName.replace(/\.svg$/i, ''),
      svg,
    };
  });
}

export const coreEmbroideryFixtureNames = CORE_FIXTURE_FILES.map((name) => name.replace(/\.svg$/i, ''));
