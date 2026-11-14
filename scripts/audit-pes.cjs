const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');

require('ts-node').register({
  transpileOnly: true,
  compilerOptions: { module: 'CommonJS', moduleResolution: 'node' },
});
const { analyzePesStitches } = require('../src/lib/embroidery/pes-stitch-diagnostics');
const { readPes } = require('../src/lib/processing/embroidery-reader');

const filename = process.argv[2];
if (!filename || process.argv.length !== 3) {
  throw new Error('Usage: npm run audit:pes -- <file.pes>');
}
const bytes = readFileSync(filename);
const report = {
  sha256: createHash('sha256').update(bytes).digest('hex'),
  signature: bytes.subarray(0, 8).toString('ascii'),
  ...analyzePesStitches(readPes(bytes)),
};
console.log(JSON.stringify(report, null, 2));
