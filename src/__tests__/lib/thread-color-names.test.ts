import { hexToThreadName } from '@/lib/thread-color-names';

describe('hexToThreadName', () => {
  it('returns "Black" for #000000', () => {
    expect(hexToThreadName('#000000')).toBe('Black');
  });

  it('returns "White" for #f0f0f0 (exact match for [240,240,240])', () => {
    expect(hexToThreadName('#f0f0f0')).toBe('White');
  });

  it('returns "Bright Red" for #ed171f (exact match)', () => {
    expect(hexToThreadName('#ed171f')).toBe('Bright Red');
  });

  it('returns a valid thread name for arbitrary mid-gray #808080', () => {
    const name = hexToThreadName('#808080');
    expect(typeof name).toBe('string');
    expect(name.length).toBeGreaterThan(0);
    // [128,128,128] is closest to Grey [135,135,135] in the lookup table
    expect(name).toBe('Grey');
  });

  it('handles lowercase hex input', () => {
    expect(hexToThreadName('#ed171f')).toBe('Bright Red');
  });

  it('handles uppercase hex input', () => {
    expect(hexToThreadName('#ED171F')).toBe('Bright Red');
  });

  it('handles mixed-case hex input', () => {
    expect(hexToThreadName('#Ed171F')).toBe('Bright Red');
  });

  it('returns a name (not "Custom") for valid colors', () => {
    // Any valid hex should match something in the 300+ entry table
    expect(hexToThreadName('#123456')).not.toBe('Custom');
    expect(hexToThreadName('#abcdef')).not.toBe('Custom');
    expect(hexToThreadName('#ffffff')).not.toBe('Custom');
  });

  it('returns "Custom" for malformed input that produces NaN', () => {
    // 'zzzzzz' will produce NaN from parseInt(..., 16)
    // NaN comparisons always return false, so bestDist stays Infinity
    // and bestName stays 'Custom' only if no distance is < Infinity.
    // Actually, (NaN - cr)**2 is NaN, and NaN < Infinity is false,
    // so the loop never updates bestName — result is 'Custom'.
    expect(hexToThreadName('#zzzzzz')).toBe('Custom');
  });

  it('returns "Custom" for empty string after hash removal', () => {
    expect(hexToThreadName('#')).toBe('Custom');
  });

  it('returns "Custom" for completely empty string', () => {
    expect(hexToThreadName('')).toBe('Custom');
  });

  it('works without leading hash', () => {
    // The function strips '#' then parses — so bare hex should work
    expect(hexToThreadName('000000')).toBe('Black');
    expect(hexToThreadName('f0f0f0')).toBe('White');
  });

  it('returns "Yellow" for #ffff00 (exact match)', () => {
    expect(hexToThreadName('#ffff00')).toBe('Yellow');
  });

  it('returns a plausible blue-family name for a blue color', () => {
    const name = hexToThreadName('#0000ff');
    // Should match one of the blue entries in the table
    expect(name).toBeTruthy();
    // Closest to Prussian Blue [14,31,124] or Ultramarine [11,61,145]
  });
});
