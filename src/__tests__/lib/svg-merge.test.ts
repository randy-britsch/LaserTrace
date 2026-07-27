import { mergeSvgWithTextPaths } from '@/lib/svg-merge';

describe('svg-merge', () => {
  const tracedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
    <path d="M10 10 L50 50" stroke="black" fill="none"/>
  </svg>`;

  it('appends text paths into the SVG', () => {
    const textPaths = '<path d="M60 80 L100 80" stroke="black" fill="none" stroke-width="1.5"/>';
    const result = mergeSvgWithTextPaths(tracedSvg, textPaths);
    expect(result).toContain('M10 10 L50 50');
    expect(result).toContain('M60 80 L100 80');
    expect(result).toContain('</svg>');
  });

  it('preserves viewBox and dimensions', () => {
    const textPaths = '<path d="M60 80 L100 80" stroke="black" fill="none"/>';
    const result = mergeSvgWithTextPaths(tracedSvg, textPaths);
    expect(result).toContain('viewBox="0 0 200 100"');
    expect(result).toContain('width="200"');
    expect(result).toContain('height="100"');
  });

  it('returns original SVG when textPaths is empty', () => {
    const result = mergeSvgWithTextPaths(tracedSvg, '');
    expect(result).toBe(tracedSvg);
  });

  it('handles multiple text path elements', () => {
    const textPaths = [
      '<path d="M60 80 L100 80" stroke="black" fill="none"/>',
      '<path d="M20 15 L80 15" stroke="black" fill="none"/>',
    ].join('\n');
    const result = mergeSvgWithTextPaths(tracedSvg, textPaths);
    expect(result).toContain('M60 80 L100 80');
    expect(result).toContain('M20 15 L80 15');
  });

  it('handles SVG with nested groups', () => {
    const groupedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
      <g id="traced"><path d="M10 10 L50 50"/></g>
    </svg>`;
    const textPaths = '<path d="M60 80 L100 80" fill="none" stroke="black"/>';
    const result = mergeSvgWithTextPaths(groupedSvg, textPaths);
    expect(result).toContain('M10 10 L50 50');
    expect(result).toContain('M60 80 L100 80');
  });

  it('expands viewBox height when expandHeight is provided', () => {
    const textPaths = '<path d="M60 120 L100 120" stroke="black" fill="none"/>';
    const result = mergeSvgWithTextPaths(tracedSvg, textPaths, 50);
    expect(result).toContain('viewBox="0 0 200 150"');
    expect(result).toContain('height="150"');
    expect(result).toContain('M60 120 L100 120');
  });

  it('scales physical mm height when adding below-image text', () => {
    const mmSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="80mm" height="40mm">
      <path d="M10 10 L50 50" stroke="black" fill="none"/>
    </svg>`;
    const result = mergeSvgWithTextPaths(mmSvg, '<path d="M60 120 L100 120"/>', 50);
    expect(result).toContain('viewBox="0 0 200 150"');
    expect(result).toContain('height="60mm"');
    expect(result).not.toContain('height="100%"');
  });

  it('does not expand viewBox when expandHeight is 0', () => {
    const textPaths = '<path d="M60 80 L100 80" stroke="black" fill="none"/>';
    const result = mergeSvgWithTextPaths(tracedSvg, textPaths, 0);
    expect(result).toContain('viewBox="0 0 200 100"');
  });

  it('returns original SVG when textPaths is empty AND no expandHeight (early-return branch)', () => {
    // Exercises the early-return: empty text + no expand height → unchanged SVG.
    const result = mergeSvgWithTextPaths(tracedSvg, '');
    expect(result).toBe(tracedSvg);
  });

  it('returns original SVG when textPaths is whitespace-only', () => {
    // Exercises the trim() branch.
    const result = mergeSvgWithTextPaths(tracedSvg, '   \n\t  ');
    expect(result).toBe(tracedSvg);
  });

  it('expands viewBox even when textPaths is empty', () => {
    // Empty text + non-zero expandHeight: viewBox should still grow.
    const result = mergeSvgWithTextPaths(tracedSvg, '', 50);
    expect(result).toContain('viewBox="0 0 200 150"');
  });

  it('returns input unchanged when SVG has no closing </svg> tag', () => {
    // Exercises `if (closingIdx === -1) return svg`.
    const broken = '<svg viewBox="0 0 10 10"><path d="M0 0"/>';
    const result = mergeSvgWithTextPaths(broken, '<path d="M5 5"/>');
    expect(result).toBe(broken);
  });

  it('leaves viewBox unchanged when no viewBox attribute exists', () => {
    // Exercises the `if (vbMatch)` false branch.
    const noViewbox = '<svg width="100" height="100"><path d="M0 0"/></svg>';
    const result = mergeSvgWithTextPaths(noViewbox, '', 50);
    // No viewBox to grow; SVG comes back without a synthesized viewBox.
    expect(result).not.toContain('viewBox=');
  });
});
