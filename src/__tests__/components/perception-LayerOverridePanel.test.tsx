import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { LayerOverridePanel } from '@/components/perception/LayerOverridePanel';
import type { LayeredSVG } from '@/lib/perception';
import type { OverrideMap } from '@/components/perception/applyOverrides';

function fixture(): LayeredSVG {
  return {
    svgXml: '<svg/>',
    metadata: {
      petals: { id: 'petals', threadColor: '#c85082', stitchOrder: 10, sourceFeatureIds: ['petal-0'] },
      center: { id: 'center', threadColor: '#fadc32', stitchOrder: 20, sourceFeatureIds: [] },
    },
    category: 'botanical',
  };
}

describe('LayerOverridePanel', () => {
  it('renders one row per layer in stitchOrder ascending', () => {
    render(<LayerOverridePanel layered={fixture()} overrides={{}} onChange={() => {}} />);
    expect(screen.getByTestId('layer-row-petals')).toBeInTheDocument();
    expect(screen.getByTestId('layer-row-center')).toBeInTheDocument();
    const rows = screen.getAllByTestId(/^layer-row-/);
    expect(rows[0]).toHaveAttribute('data-testid', 'layer-row-petals');
    expect(rows[1]).toHaveAttribute('data-testid', 'layer-row-center');
  });

  it('shows the original thread color when no override is set', () => {
    render(<LayerOverridePanel layered={fixture()} overrides={{}} onChange={() => {}} />);
    expect(screen.getByLabelText('Thread color for petals')).toHaveValue('#c85082');
  });

  it('shows the override color when one is set', () => {
    const overrides: OverrideMap = { petals: { threadColor: '#ff0000' } };
    render(<LayerOverridePanel layered={fixture()} overrides={overrides} onChange={() => {}} />);
    expect(screen.getByLabelText('Thread color for petals')).toHaveValue('#ff0000');
  });

  it('calls onChange with a threadColor patch when the color input changes', () => {
    const onChange = jest.fn();
    render(<LayerOverridePanel layered={fixture()} overrides={{}} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Thread color for petals'), {
      target: { value: '#abcdef' },
    });
    expect(onChange).toHaveBeenCalledWith({ petals: { threadColor: '#abcdef' } });
  });

  it('calls onChange with stitchOrder when the order input changes', () => {
    const onChange = jest.fn();
    render(<LayerOverridePanel layered={fixture()} overrides={{}} onChange={onChange} />);
    const orderInput = screen.getByLabelText('Stitch order for center');
    expect(orderInput).toHaveAttribute('min', '0');
    expect(orderInput).toHaveAttribute('max', '9999');
    expect(orderInput).toHaveAttribute('step', '1');

    fireEvent.change(orderInput, {
      target: { value: '5' },
    });
    expect(onChange).toHaveBeenCalledWith({ center: { stitchOrder: 5 } });
  });

  it('toggles disabled via checkbox; checked = enabled', () => {
    const onChange = jest.fn();
    render(<LayerOverridePanel layered={fixture()} overrides={{}} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Enable layer petals'));
    expect(onChange).toHaveBeenCalledWith({ petals: { disabled: true } });
  });

  it('drops empty entries from the override map when all fields revert', () => {
    const onChange = jest.fn();
    const overrides: OverrideMap = { petals: { disabled: true } };
    render(<LayerOverridePanel layered={fixture()} overrides={overrides} onChange={onChange} />);
    // Toggle back on; resulting override should be {} (entry dropped)
    fireEvent.click(screen.getByLabelText('Enable layer petals'));
    expect(onChange).toHaveBeenCalledWith({});
  });

  it('renders an empty-state message when there are no layers', () => {
    const empty: LayeredSVG = { svgXml: '<svg/>', metadata: {}, category: 'logo' };
    render(<LayerOverridePanel layered={empty} overrides={{}} onChange={() => {}} />);
    expect(screen.getByTestId('layer-panel-empty')).toBeInTheDocument();
  });
});
