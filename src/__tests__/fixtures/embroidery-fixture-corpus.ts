import fs from 'node:fs';
import path from 'node:path';
import {
  embroideryFamilyFixtures,
  type EmbroideryFamilyFixture,
} from './embroidery-family-fixtures';

export interface EmbroideryFixtureCorpus {
  dir: string;
  explicit: boolean;
  fixtures: EmbroideryFamilyFixture[];
}

export function resolveEmbroideryFixtureCorpus(): EmbroideryFixtureCorpus {
  const explicitDir = process.env.LASER_TRACE_FIXTURES_DIR?.trim();
  if (explicitDir) {
    return {
      dir: explicitDir,
      explicit: true,
      fixtures: availableFixturesInDir(explicitDir),
    };
  }

  const candidates = [
    path.join(process.cwd(), 'test-fixtures', 'embroidery'),
    path.resolve(process.cwd(), '..', 'examples', 'tmp'),
    path.resolve(process.cwd(), '..', 'examples'),
    'c:/tmp',
  ];

  for (const dir of candidates) {
    const fixtures = availableFixturesInDir(dir);
    if (fixtures.length > 0) {
      return { dir, explicit: false, fixtures };
    }
  }

  return { dir: candidates[0], explicit: false, fixtures: [] };
}

function availableFixturesInDir(dir: string): EmbroideryFamilyFixture[] {
  return embroideryFamilyFixtures.filter((fixture) =>
    fs.existsSync(path.join(dir, fixture.fixture)),
  );
}
