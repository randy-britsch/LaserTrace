import fs from 'node:fs';
import {
  runPerception,
  buildLayeredSvg,
  installBuiltInBuilders,
} from '../src/lib/perception';

async function main(): Promise<void> {
  installBuiltInBuilders();
  const bytes = fs.readFileSync('c:/tmp/slc-temple.png');
  const result = await runPerception({ imageBytes: bytes });
  const layered = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, bytes);
  const outPath = 'C:/Users/randy.britsch/svg-engraver-converter/test-results/category-sweep/slc-temple_png.svg';
  fs.writeFileSync(outPath, layered.svgXml);
  fs.copyFileSync('c:/tmp/slc-temple.png', 'C:/Users/randy.britsch/svg-engraver-converter/test-results/category-sweep/slc-temple.png');
  console.log(`category: ${result.featureRecord.category}`);
  console.log(`layers: ${Object.keys(layered.metadata).length}`);
}
main().catch(e => { console.error(e); process.exit(1); });
