import { filterAndGroupWords, estimateFontSize } from '@/lib/text-detection';

describe('text-detection', () => {
  describe('filterAndGroupWords', () => {
    it('filters out low-confidence words (< 60%)', () => {
      const words = [
        { text: 'Hello', confidence: 90, bbox: { x0: 10, y0: 10, x1: 80, y1: 30 }, baseline: { x0: 10, y0: 28, x1: 80, y1: 28 } },
        { text: 'x', confidence: 30, bbox: { x0: 90, y0: 10, x1: 100, y1: 30 }, baseline: { x0: 90, y0: 28, x1: 100, y1: 28 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe('Hello');
    });

    it('filters out single-character noise', () => {
      const words = [
        { text: 'a', confidence: 95, bbox: { x0: 10, y0: 10, x1: 20, y1: 25 }, baseline: { x0: 10, y0: 23, x1: 20, y1: 23 } },
        { text: 'Hello', confidence: 85, bbox: { x0: 30, y0: 10, x1: 100, y1: 30 }, baseline: { x0: 30, y0: 28, x1: 100, y1: 28 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe('Hello');
    });

    it('filters short mixed letter-number OCR fragments while keeping plausible text', () => {
      const words = [
        { text: '4S', confidence: 98, bbox: { x0: 10, y0: 10, x1: 32, y1: 30 }, baseline: { x0: 10, y0: 28, x1: 32, y1: 28 } },
        { text: 'XL', confidence: 92, bbox: { x0: 40, y0: 10, x1: 68, y1: 30 }, baseline: { x0: 40, y0: 28, x1: 68, y1: 28 } },
        { text: '2024', confidence: 90, bbox: { x0: 80, y0: 10, x1: 120, y1: 30 }, baseline: { x0: 80, y0: 28, x1: 120, y1: 28 } },
      ];

      const result = filterAndGroupWords(words, 200, 100);

      expect(result).toHaveLength(1);
      expect(result[0].text).toBe('XL 2024');
    });

    it('groups words on the same line into one region', () => {
      const words = [
        { text: 'Laie,', confidence: 88, bbox: { x0: 20, y0: 70, x1: 60, y1: 90 }, baseline: { x0: 20, y0: 88, x1: 60, y1: 88 } },
        { text: 'Hawaii', confidence: 92, bbox: { x0: 65, y0: 70, x1: 120, y1: 90 }, baseline: { x0: 65, y0: 88, x1: 120, y1: 88 } },
        { text: 'Temple', confidence: 90, bbox: { x0: 125, y0: 70, x1: 180, y1: 90 }, baseline: { x0: 125, y0: 88, x1: 180, y1: 88 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe('Laie, Hawaii Temple');
      expect(result[0].bbox.x).toBe(20);
      expect(result[0].bbox.width).toBe(160);
    });

    it('separates words on different lines into separate regions', () => {
      const words = [
        { text: 'EST.', confidence: 85, bbox: { x0: 40, y0: 10, x1: 80, y1: 25 }, baseline: { x0: 40, y0: 23, x1: 80, y1: 23 } },
        { text: '1919', confidence: 88, bbox: { x0: 85, y0: 10, x1: 120, y1: 25 }, baseline: { x0: 85, y0: 23, x1: 120, y1: 23 } },
        { text: 'Laie,', confidence: 88, bbox: { x0: 20, y0: 70, x1: 60, y1: 90 }, baseline: { x0: 20, y0: 88, x1: 60, y1: 88 } },
        { text: 'Hawaii', confidence: 92, bbox: { x0: 65, y0: 70, x1: 120, y1: 90 }, baseline: { x0: 65, y0: 88, x1: 120, y1: 88 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result).toHaveLength(2);
      expect(result[0].text).toBe('EST. 1919');
      expect(result[1].text).toBe('Laie, Hawaii');
    });

    it('sorts regions top-to-bottom', () => {
      const words = [
        { text: 'Bottom', confidence: 90, bbox: { x0: 10, y0: 80, x1: 70, y1: 95 }, baseline: { x0: 10, y0: 93, x1: 70, y1: 93 } },
        { text: 'Top', confidence: 90, bbox: { x0: 10, y0: 10, x1: 50, y1: 25 }, baseline: { x0: 10, y0: 23, x1: 50, y1: 23 } },
      ];
      const result = filterAndGroupWords(words, 200, 100);
      expect(result[0].text).toBe('Top');
      expect(result[1].text).toBe('Bottom');
    });
  });

  describe('estimateFontSize', () => {
    it('estimates font size from bbox height', () => {
      const size = estimateFontSize({ width: 100, height: 20 });
      expect(size).toBeGreaterThan(14);
      expect(size).toBeLessThan(25);
    });
  });
});
