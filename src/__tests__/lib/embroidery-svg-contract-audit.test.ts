import fs from 'node:fs';
import path from 'node:path';
import { EMBROIDERY_SVG_ATTR } from '@/lib/embroidery-svg-contract';

const SOURCE_ROOT = path.resolve(process.cwd(), 'src');
const CONTRACT_PATH = path.resolve(process.cwd(), 'src/lib/embroidery-svg-contract.ts');
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '.cjs']);

function listSourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') files.push(...listSourceFiles(absolutePath));
      continue;
    }
    if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(absolutePath);
    }
  }
  return files;
}

describe('embroidery SVG contract audit', () => {
  it('keeps production embroidery SVG attribute references centralized in the contract module', () => {
    const contractAttributes = Object.values(EMBROIDERY_SVG_ATTR);
    const offenders: string[] = [];

    for (const filePath of listSourceFiles(SOURCE_ROOT)) {
      if (filePath === CONTRACT_PATH) continue;
      const text = fs.readFileSync(filePath, 'utf8');
      const matches = contractAttributes.filter(attribute => text.includes(attribute));
      if (matches.length > 0) {
        offenders.push(`${path.relative(process.cwd(), filePath)}: ${matches.join(', ')}`);
      }
    }

    expect(offenders).toEqual([]);
  });
});