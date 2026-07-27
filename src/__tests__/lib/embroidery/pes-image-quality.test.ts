import sharp from 'sharp';
import { evaluatePesImageQuality } from '@/lib/embroidery/pes-image-quality';

async function makeBlocksImage(blocks: Array<{ x: number; y: number; width: number; height: number; color: string }>): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><rect width="120" height="80" fill="#ffffff"/>${blocks.map((block) => `<rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="${block.color}"/>`).join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

describe('PES image quality verification', () => {
  it('passes when an EZStitch render preserves source shape and shades', async () => {
    const source = await makeBlocksImage([
      { x: 15, y: 15, width: 35, height: 40, color: '#d82020' },
      { x: 55, y: 15, width: 25, height: 40, color: '#f5a040' },
      { x: 85, y: 15, width: 20, height: 40, color: '#2050d0' },
    ]);

    const report = await evaluatePesImageQuality({ sourceImage: source, ezstitchRender: source });

    expect(report.status).toBe('pass');
    expect(report.metrics.shapeIou).toBe(1);
    expect(report.metrics.meanColorDelta).toBe(0);
    expect(report.shades.every((shade) => shade.status === 'pass')).toBe(true);
  });

  it('fails and recommends fixes when shades collapse and shapes are missing', async () => {
    const source = await makeBlocksImage([
      { x: 15, y: 15, width: 35, height: 40, color: '#d82020' },
      { x: 55, y: 15, width: 25, height: 40, color: '#f5a040' },
      { x: 85, y: 15, width: 20, height: 40, color: '#2050d0' },
    ]);
    const converted = await makeBlocksImage([
      { x: 15, y: 15, width: 35, height: 40, color: '#111111' },
      { x: 85, y: 15, width: 20, height: 40, color: '#111111' },
    ]);

    const report = await evaluatePesImageQuality({ sourceImage: source, ezstitchRender: converted });

    expect(report.status).toBe('fail');
    expect(report.metrics.missingForegroundRatio).toBeGreaterThan(0.2);
    expect(report.shades.some((shade) => shade.status === 'fail')).toBe(true);
    expect(report.recommendations.join(' ')).toMatch(/Color mismatch|Missing or shifted source shades|Converted output is darker/);
  });
});