import {
  FONT_OPTIONS,
  scaleFontToFitBbox,
  renderTextToSvgPaths,
  defaultFontForText,
  clampFontSizeMm,
  getSupportedTextSizeOptions,
  type TextRenderRequest,
} from '@/lib/text-renderer';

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
      expect(FONT_OPTIONS).toHaveLength(3);
      expect(FONT_OPTIONS.map(font => font.id)).toEqual([
        'inkstitch-medium-satin',
        'auberge-small-satin',
        'venezia-satin',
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
        .toEqual([12, 18]);
      expect(getSupportedTextSizeOptions('auberge-small-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([8, 12, 18]);
      expect(getSupportedTextSizeOptions('venezia-satin').map(option => option.textOnlyFontSizeMm))
        .toEqual([12, 18, 26]);
    });

    it('clamps manual heights to each font native range', () => {
      expect(clampFontSizeMm('auberge-small-satin', 50)).toBe(18.7);
      expect(clampFontSizeMm('inkstitch-medium-satin', 8)).toBe(11.43);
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
    it('returns a validated satin font for mostly uppercase text', () => {
      expect(defaultFontForText('EST. 1919')).toBe('inkstitch-medium-satin');
    });

    it('returns a regular-thread satin font for mixed-case text', () => {
      expect(defaultFontForText('Laie, Hawaii Temple')).toBe('inkstitch-medium-satin');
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
      expect(svgPaths).toContain('data-embroidery-text-group="venezia-satin-0-0-word-0"');
      expect(svgPaths).toContain('data-embroidery-text-group="venezia-satin-0-0-word-1"');
      expect(svgPaths).toContain('stroke="#123456"');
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

    it('returns the validated default regardless of letter case', () => {
      expect(defaultFontForText('ABCDx')).toBe('inkstitch-medium-satin');
      expect(defaultFontForText('ABCxx')).toBe('inkstitch-medium-satin');
    });
  });
});
