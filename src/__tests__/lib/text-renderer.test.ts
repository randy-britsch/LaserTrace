import { readFile } from 'node:fs/promises';
import {
  FONT_OPTIONS,
  scaleFontToFitBbox,
  renderTextToSvgPaths,
  defaultFontForText,
  clampFontSizeMm,
  getSupportedTextSizeOptions,
  type TextRenderRequest,
} from '@/lib/text-renderer';
import { measureEmbroideryText } from '@/lib/embroidery-font-renderer';
import { digitize } from '@/lib/processing/stitch-pipeline';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';

jest.mock('opentype.js', () => ({
  parse: jest.fn().mockReturnValue({
    getPath: jest.fn().mockReturnValue({
      toSVG: () => '<path d="M10 20 L30 20 L30 40 Z" fill="black"/>',
    }),
    getAdvanceWidth: jest.fn((text: string, size: number) => text.length * size * 0.6),
  }),
}));

global.fetch = jest.fn().mockResolvedValue({
  arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(8)),
}) as unknown as typeof fetch;

describe('text-renderer', () => {
  describe('FONT_OPTIONS', () => {
    it('offers only authored embroidery fonts', () => {
    expect(FONT_OPTIONS).toHaveLength(14);
    expect(FONT_OPTIONS.map(font => font.id)).toEqual([
      'inkstitch-medium-satin',
      'pacificlo-tiny-satin',
      'pacificlo-satin',
      'auberge-small-satin',
      'magnolia-kor-satin',
      'magnolia-small-satin',
      'mam-script-satin',
      'amitaclo-satin',
        'auberge-marif-satin',
        'venezia-satin',
        'allegria-55-satin',
        'manga-impact-satin',
        'barstitch-bold-satin',
        'bathaus-fi-satin',
      ]);
      expect(FONT_OPTIONS.every(font => font.embroideryAssetPath)).toBe(true);
    });

    it('each font has id, label, style, and path', () => {
      for (const font of FONT_OPTIONS) {
        expect(font.id).toBeTruthy();
        expect(font.label).toBeTruthy();
        expect(font.style).toMatch(/^(cursive|script|serif|sans-serif)$/);
        expect(font.path).toMatch(/^\/fonts\/.+\.ttf$/);
        expect(font.minSizeMm).toBeLessThan(font.maxSizeMm);
      }
    });

    it('exposes only native-supported physical sizes per font', () => {
      expect(getSupportedTextSizeOptions('inkstitch-medium-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([12, 14, 16, 18, 20, 22]);
      expect(getSupportedTextSizeOptions('pacificlo-tiny-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([6, 8]);
      expect(getSupportedTextSizeOptions('auberge-small-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([8, 10, 12, 14, 16, 18]);
      expect(getSupportedTextSizeOptions('magnolia-kor-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([16, 18, 20, 22, 24]);
      expect(getSupportedTextSizeOptions('amitaclo-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([20, 22, 24, 26, 30, 34, 36]);
      expect(getSupportedTextSizeOptions('auberge-marif-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([22, 24, 26, 30, 34, 36, 40, 42, 46]);
      expect(getSupportedTextSizeOptions('venezia-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([12, 14, 16, 18, 20, 22, 24, 26, 30]);
      expect(getSupportedTextSizeOptions('allegria-55-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([16, 18, 20, 22, 24, 26, 30, 34, 36, 40, 42, 46, 50, 60, 70]);
      expect(getSupportedTextSizeOptions('manga-impact-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([10, 12, 14, 16, 18, 20, 22, 24, 26, 30, 34, 36, 40, 42]);
      expect(getSupportedTextSizeOptions('barstitch-bold-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([12, 14, 16, 18, 20, 22, 24, 26]);
      expect(getSupportedTextSizeOptions('bathaus-fi-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([24, 26, 30, 34, 36, 40, 42]);
    });

    it('clamps manual heights to each font native range', () => {
      expect(clampFontSizeMm('auberge-small-satin', 50)).toBe(18.7);
      expect(clampFontSizeMm('pacificlo-tiny-satin', 2)).toBe(4.25);
      expect(clampFontSizeMm('inkstitch-medium-satin', 8)).toBe(11.43);
      expect(clampFontSizeMm('allegria-55-satin', 12)).toBe(16);
      expect(clampFontSizeMm('amitaclo-satin', 50)).toBe(36.8);
      expect(clampFontSizeMm('venezia-satin', 26)).toBe(26);
    });
  });

  describe('scaleFontToFitBbox', () => {
    const mockFont = { getAdvanceWidth: jest.fn((text: string, size: number) => text.length * size * 0.6) } as unknown as import('opentype.js').Font;

    it('returns a font size that fits text within the bbox width', () => {
      const size = scaleFontToFitBbox(mockFont, 'Hello', 100, 16);
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(20);
    });

    it('returns baseFontSize when text fits comfortably', () => {
      const size = scaleFontToFitBbox(mockFont, 'Hi', 500, 16);
      expect(size).toBe(16);
    });

    it('scales down for long text in narrow bbox', () => {
      const size = scaleFontToFitBbox(mockFont, 'This is a really long piece of text', 100, 16);
      expect(size).toBeLessThan(16);
      expect(size).toBeGreaterThanOrEqual(6);
    });
  });

  describe('defaultFontForText', () => {
    it('uses a bold satin font for uppercase display lettering', () => {
      expect(defaultFontForText('TROPHY')).toBe('barstitch-bold-satin');
      expect(defaultFontForText('HUSBAND')).toBe('barstitch-bold-satin');
      expect(defaultFontForText('EST. 1919')).toBe('barstitch-bold-satin');
    });

    it('returns an authored script font for mixed-case temple captions', () => {
      expect(defaultFontForText('Laie, Hawaii Temple')).toBe('auberge-small-satin');
      expect(defaultFontForText('Salt Lake Temple')).toBe('auberge-small-satin');
    });

    it('returns a validated satin font for empty text', () => {
      expect(defaultFontForText('')).toBe('inkstitch-medium-satin');
    });
  });

  describe('renderTextToSvgPaths', () => {
    it('renders embroidery fonts as ordered running and satin geometry', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          defaultAdvance: 10,
          spaceAdvance: 5,
          glyphs: {
            A: {
              advance: 12,
              elements: [
                { type: 'running', paths: [[{ x: 0, y: 0 }, { x: 2, y: 2 }]] },
                { type: 'satin', spacingMm: 0.3, paths: [
                  [{ x: 2, y: 2 }, { x: 10, y: 2 }],
                  [{ x: 2, y: 4 }, { x: 10, y: 4 }],
                ] },
              ],
            },
          },
        }),
      });
      const svgPaths = await renderTextToSvgPaths({
        text: 'A A',
        fontId: 'venezia-satin',
        color: '#123456',
        bbox: { x: 0, y: 0, width: 60, height: 12 },
        baseline: { x0: 0, y0: 10, x1: 60, y1: 10 },
        sizeMode: 'auto',
        imageWidth: 60,
        imageHeight: 12,
      });

      expect(svgPaths).toContain('data-embroidery-text-element="running"');
      expect(svgPaths).toContain('data-embroidery-text-element="satin"');
      expect(svgPaths).toContain('data-embroidery-text-order="1"');
      expect(svgPaths.match(/data-embroidery-text-group="venezia-satin-0-0-word-0"/g)).toHaveLength(2);
      expect(svgPaths.match(/data-embroidery-text-group="venezia-satin-0-0-word-1"/g)).toHaveLength(2);
      expect(svgPaths).toContain('stroke="#123456"');
    });

    it('keeps close authored font components separated in the stitch plan', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          defaultAdvance: 10,
          spaceAdvance: 5,
          glyphs: {
            A: {
              advance: 12,
              elements: [
                { type: 'running', paths: [[{ x: 0, y: 0 }, { x: 4, y: 0 }]] },
                { type: 'running', paths: [[{ x: 4.1, y: 0 }, { x: 8, y: 0 }]] },
              ],
            },
          },
        }),
      });

      const svgPaths = await renderTextToSvgPaths({
        text: 'A',
        fontId: 'amitaclo-satin',
        color: '#ffffff',
        bbox: { x: 0, y: 0, width: 60, height: 12 },
        baseline: { x0: 0, y0: 10, x1: 60, y1: 10 },
        sizeMode: 'auto',
        imageWidth: 60,
        imageHeight: 12,
      });

      const plan = digitize(svgPaths, {
        ...DEFAULT_EMBROIDERY_SETTINGS,
        hoopWidth: 100,
        hoopHeight: 100,
        threadColors: ['#ffffff'],
      });

      expect(plan.blocks).toHaveLength(1);
      expect(plan.blocks[0].stitches.some(stitch => stitch.cmd === 1)).toBe(true);
      expect(plan.blocks[0].stitches.some(stitch => stitch.cmd === 1)).toBe(true);
    });

    it('applies the showcase scale to embroidery font geometry', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          defaultAdvance: 10,
          spaceAdvance: 5,
          glyphs: {
            A: {
              advance: 12,
              elements: [{ type: 'running', paths: [[{ x: 0, y: 0 }, { x: 2, y: 2 }]] }],
            },
          },
        }),
      });

      const svgPaths = await renderTextToSvgPaths({
        text: 'A',
        fontId: 'pacificlo-tiny-satin',
        bbox: { x: 0, y: 0, width: 60, height: 20 },
        baseline: { x0: 0, y0: 10, x1: 60, y1: 10 },
        sizeMode: 'showcase',
        imageWidth: 60,
        imageHeight: 20,
      });

      expect(svgPaths).toContain('M9.6 -10.4 L50.4 30.4');
    });

    it('applies the ultra-jumbo scale when no explicit font height is provided', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          defaultAdvance: 10,
          spaceAdvance: 5,
          glyphs: {
            A: {
              advance: 12,
              elements: [{ type: 'running', paths: [[{ x: 0, y: 0 }, { x: 2, y: 2 }]] }],
            },
          },
        }),
      });

      const svgPaths = await renderTextToSvgPaths({
        text: 'A',
        fontId: 'pacificlo-tiny-satin',
        bbox: { x: 0, y: 0, width: 60, height: 20 },
        baseline: { x0: 0, y0: 10, x1: 60, y1: 10 },
        sizeMode: 'xxxlarge',
        imageWidth: 60,
        imageHeight: 20,
      });

      expect(svgPaths).toContain('M0 -20 L60 40');
    });

    it('does not add jumps or trims to large Allegria lettering', async () => {
      const catalog = JSON.parse(await readFile('public/fonts/embroidery/allegria-55-satin.json', 'utf8'));
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => catalog,
      });

      const travelCounts: Array<{ fontSizeMm: number; jumps: number; trims: number }> = [];
      for (const fontSizeMm of [50, 60, 70]) {
        const boxHeight = fontSizeMm / 0.85;
        const paths = await renderTextToSvgPaths({
          text: 'APRON',
          fontId: 'allegria-55-satin',
          bbox: { x: 0, y: 0, width: 500, height: boxHeight },
          baseline: { x0: 0, y0: fontSizeMm, x1: 500, y1: fontSizeMm },
          sizeMode: fontSizeMm === 70 ? 'xxxlarge' : fontSizeMm === 60 ? 'xxlargePlus' : 'xxlarge',
          fontSize: fontSizeMm,
          imageWidth: 500,
          imageHeight: boxHeight,
        });
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500mm" height="${boxHeight}mm" viewBox="0 0 500 ${boxHeight}">${paths}</svg>`;
        const plan = digitize(svg, {
          ...DEFAULT_EMBROIDERY_SETTINGS,
          threadColors: ['#000000'],
          hoopWidth: 500,
          hoopHeight: 200,
          satinBorder: false,
        });
        const stitches = plan.blocks.flatMap(block => block.stitches);
        travelCounts.push({
          fontSizeMm,
          jumps: stitches.filter(stitch => stitch.cmd === 1).length,
          trims: stitches.filter(stitch => stitch.cmd === 2).length,
        });
      }

      expect(travelCounts).toEqual([
        { fontSizeMm: 50, jumps: 14, trims: 0 },
        { fontSizeMm: 60, jumps: 14, trims: 0 },
        { fontSizeMm: 70, jumps: 14, trims: 0 },
      ]);

      const bounds = await measureEmbroideryText('APRON', '/fonts/embroidery/allegria-55-satin.json');
      expect(bounds).not.toBeNull();
      const maximumHoopFitHeight = (101.6 - 6) * bounds!.height / bounds!.width;
      expect(maximumHoopFitHeight).toBeGreaterThan(24);
      expect(maximumHoopFitHeight).toBeLessThan(26);
    });

    it('throws for unknown font id', async () => {
      const request: TextRenderRequest = {
        text: 'Test',
        fontId: 'nonexistent-font',
        bbox: { x: 0, y: 0, width: 100, height: 25 },
        baseline: { x0: 0, y0: 20, x1: 100, y1: 20 },
        sizeMode: 'auto',
        imageWidth: 200,
        imageHeight: 100,
      };

      await expect(renderTextToSvgPaths(request)).rejects.toThrow('Unknown font');
    });

  });

  describe('defaultFontForText edge cases', () => {
    it('returns the validated default for all-whitespace text', () => {
      expect(defaultFontForText('   ')).toBe('inkstitch-medium-satin');
    });

    it('keeps short mixed-case labels on the validated default', () => {
      expect(defaultFontForText('ABCDx')).toBe('inkstitch-medium-satin');
      expect(defaultFontForText('ABCxx')).toBe('inkstitch-medium-satin');
    });
  });
});
