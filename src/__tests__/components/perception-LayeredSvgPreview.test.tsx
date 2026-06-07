import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { LayeredSvgPreview } from '@/components/perception/LayeredSvgPreview';
import type { LayeredSVG } from '@/lib/perception';

function fixture(): LayeredSVG {
  return {
    svgXml:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100mm" height="100mm">' +
      '<g id="petals" fill="#c85082" data-thread-color="#c85082" data-stitch-order="10">' +
      '<path d="M0,0 L10,0 Z" fill="#c85082" /></g></svg>',
    metadata: {
      petals: { id: 'petals', threadColor: '#c85082', stitchOrder: 10, sourceFeatureIds: [] },
    },
    category: 'botanical',
  };
}

describe('LayeredSvgPreview', () => {
  it('renders an <svg> with the layered groups', () => {
    render(<LayeredSvgPreview layered={fixture()} overrides={{}} />);
    const preview = screen.getByTestId('layered-svg-preview');
    expect(preview.querySelector('svg')).toBeInTheDocument();
    expect(preview.querySelector('g#petals')).toBeInTheDocument();
  });

  it('applies a color override to the rendered SVG', () => {
    render(
      <LayeredSvgPreview
        layered={fixture()}
        overrides={{ petals: { threadColor: '#ff0000' } }}
      />,
    );
    const g = screen.getByTestId('layered-svg-preview').querySelector('g#petals');
    expect(g).toHaveAttribute('fill', '#ff0000');
  });

  it('silently drops a malformed override color (defense in depth — security guard)', () => {
    render(
      <LayeredSvgPreview
        layered={fixture()}
        overrides={{ petals: { threadColor: '" onload="alert(1)' } as never }}
      />,
    );
    const preview = screen.getByTestId('layered-svg-preview');
    // No injection in the rendered DOM
    expect(preview.outerHTML).not.toContain('onload');
    expect(preview.outerHTML).not.toContain('alert(1)');
    // Original color preserved
    expect(preview.querySelector('g#petals')).toHaveAttribute('fill', '#c85082');
  });

  it('removes a disabled layer from the preview', () => {
    render(
      <LayeredSvgPreview
        layered={fixture()}
        overrides={{ petals: { disabled: true } }}
      />,
    );
    expect(screen.getByTestId('layered-svg-preview').querySelector('g#petals')).toBeNull();
  });
});
