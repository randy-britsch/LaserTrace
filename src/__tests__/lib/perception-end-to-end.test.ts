import fs from 'node:fs';
import path from 'node:path';
import {
  runPerception,
  buildLayeredSvg,
  installBuiltInBuilders,
  installBuiltInDetectors,
  _resetBuiltInDetectorsForTests,
  _resetBuiltInBuildersForTests,
  clearBuilders,
  clearRegistry,
} from '@/lib/perception';

/** Live end-to-end test: runPerception → buildLayeredSvg. Network-gated. */
const liveTest = process.env.GOOGLE_GENERATIVE_AI_API_KEY ? test : test.skip;

const SAMPLES_DIR = process.env.LASER_TRACE_FIXTURES_DIR ?? 'c:/tmp';

interface CategoryCase { file: string; expectedCategory: string }

const CASES: CategoryCase[] = [
  { file: 'BYU_Cougars_logo.svg.png', expectedCategory: 'logo' },
  { file: 'Floyd.png', expectedCategory: 'cartoon' },
  { file: 'temple.png', expectedCategory: 'architecture' },
  { file: 'hibiscus.png', expectedCategory: 'botanical' },
];

describe('Phase 3 end-to-end (perception → bridge → LayeredSVG)', () => {
  beforeEach(() => {
    clearRegistry();
    clearBuilders();
    _resetBuiltInDetectorsForTests();
    _resetBuiltInBuildersForTests();
    installBuiltInDetectors();
    installBuiltInBuilders();
  });

  for (const c of CASES) {
    liveTest(`${c.file} routes to '${c.expectedCategory}' and produces LayeredSVG`, async () => {
      const p = path.join(SAMPLES_DIR, c.file);
      if (!fs.existsSync(p)) {
        console.warn(`Skipping: ${p} not present.`);
        return;
      }
      const bytes = fs.readFileSync(p);
      const result = await runPerception({ imageBytes: bytes });
      expect(result.featureRecord.category).toBe(c.expectedCategory);
      const layered = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, bytes);
      expect(layered.category).toBe(c.expectedCategory);
      expect(layered.svgXml).toMatch(/<svg[^>]*viewBox/);
      expect(Object.keys(layered.metadata).length).toBeGreaterThanOrEqual(1);
      // Each group's fill must be duplicated onto its first child path (the
      // invariant the existing stitch-pipeline parser relies on).
      const gMatch = layered.svgXml.match(/<g[^>]*fill="([^"]+)"[^>]*>\s*<path[^>]*fill="([^"]+)"/);
      if (gMatch) expect(gMatch[1]).toBe(gMatch[2]);
    }, 60_000);
  }
});
