import {
  normalizeThreadColor,
  validThreadColors,
  singleThreadColor,
  hasMultipleThreadColors,
  safeFileName,
} from '@/lib/thread-color-utils';

describe('normalizeThreadColor', () => {
  it('returns trimmed hex for a valid 6-digit hex color', () => {
    expect(normalizeThreadColor('#ff0000')).toBe('#ff0000');
  });

  it('returns the color with whitespace trimmed', () => {
    expect(normalizeThreadColor('  #00ff00  ')).toBe('#00ff00');
  });

  it('returns null for invalid hex (too short)', () => {
    expect(normalizeThreadColor('#fff')).toBeNull();
  });

  it('returns null for invalid hex (too long)', () => {
    expect(normalizeThreadColor('#ff00ff00')).toBeNull();
  });

  it('returns null for missing hash', () => {
    expect(normalizeThreadColor('ff0000')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(normalizeThreadColor('')).toBeNull();
  });

  it('returns null for non-hex characters', () => {
    expect(normalizeThreadColor('#gggggg')).toBeNull();
  });

  it('accepts uppercase hex digits', () => {
    expect(normalizeThreadColor('#ABCDEF')).toBe('#ABCDEF');
  });

  it('accepts mixed-case hex digits', () => {
    expect(normalizeThreadColor('#aAbBcC')).toBe('#aAbBcC');
  });
});

describe('validThreadColors', () => {
  it('keeps valid hex colors', () => {
    expect(validThreadColors(['#ff0000', '#00ff00', '#0000ff'])).toEqual([
      '#ff0000',
      '#00ff00',
      '#0000ff',
    ]);
  });

  it('filters out invalid colors', () => {
    expect(validThreadColors(['#ff0000', 'red', '#00ff00', '', '#xyz'])).toEqual([
      '#ff0000',
      '#00ff00',
    ]);
  });

  it('returns empty array when all colors are invalid', () => {
    expect(validThreadColors(['red', 'blue', 'not-a-color'])).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(validThreadColors([])).toEqual([]);
  });

  it('trims whitespace before validating', () => {
    expect(validThreadColors([' #aabbcc '])).toEqual(['#aabbcc']);
  });
});

describe('singleThreadColor', () => {
  it('returns the color when all entries are the same', () => {
    expect(singleThreadColor(['#ff0000', '#ff0000', '#ff0000'])).toBe('#ff0000');
  });

  it('returns the color case-insensitively (same color, different case)', () => {
    const result = singleThreadColor(['#FF0000', '#ff0000', '#Ff0000']);
    expect(result).toBe('#FF0000'); // returns first valid entry
  });

  it('returns null when colors differ', () => {
    expect(singleThreadColor(['#ff0000', '#00ff00'])).toBeNull();
  });

  it('returns null for empty array', () => {
    expect(singleThreadColor([])).toBeNull();
  });

  it('returns null when all entries are invalid', () => {
    expect(singleThreadColor(['red', 'blue'])).toBeNull();
  });

  it('returns the single valid color ignoring invalid entries', () => {
    expect(singleThreadColor(['invalid', '#aabbcc', 'nope', '#aabbcc'])).toBe('#aabbcc');
  });

  it('returns null when valid colors differ', () => {
    expect(singleThreadColor(['#aabbcc', 'invalid', '#ddeeff'])).toBeNull();
  });
});

describe('hasMultipleThreadColors', () => {
  it('returns true when there are 2+ unique valid colors', () => {
    expect(hasMultipleThreadColors(['#ff0000', '#00ff00'])).toBe(true);
  });

  it('returns false for a single color repeated', () => {
    expect(hasMultipleThreadColors(['#ff0000', '#ff0000'])).toBe(false);
  });

  it('returns false for empty array', () => {
    expect(hasMultipleThreadColors([])).toBe(false);
  });

  it('returns false when only one valid color among invalid ones', () => {
    expect(hasMultipleThreadColors(['#ff0000', 'invalid', '#ff0000'])).toBe(false);
  });

  it('treats colors case-insensitively', () => {
    expect(hasMultipleThreadColors(['#FF0000', '#ff0000'])).toBe(false);
  });

  it('returns true for different valid colors with some invalid mixed in', () => {
    expect(hasMultipleThreadColors(['#ff0000', 'red', '#00ff00'])).toBe(true);
  });
});

describe('safeFileName', () => {
  it('returns a simple alphanumeric filename unchanged', () => {
    expect(safeFileName('my-design')).toBe('my-design');
  });

  it('replaces special characters with dashes', () => {
    expect(safeFileName('my design!@#file')).toBe('my-design-file');
  });

  it('trims leading and trailing dashes after replacement', () => {
    expect(safeFileName('!!!hello!!!')).toBe('hello');
  });

  it('trims whitespace before processing', () => {
    expect(safeFileName('  test  ')).toBe('test');
  });

  it('returns fallback for empty string', () => {
    expect(safeFileName('')).toBe('embroidery-design');
  });

  it('returns fallback for string of only special characters', () => {
    expect(safeFileName('!@#$%^&*()')).toBe('embroidery-design');
  });

  it('preserves underscores', () => {
    expect(safeFileName('my_design_v2')).toBe('my_design_v2');
  });

  it('preserves digits', () => {
    expect(safeFileName('design123')).toBe('design123');
  });

  it('collapses multiple special chars into a single dash', () => {
    expect(safeFileName('a   b...c')).toBe('a-b-c');
  });
});
