/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import NumberField from '@/components/embroidery/NumberField';

describe('NumberField', () => {
  it('renders with label', () => {
    render(<NumberField label="Test Field" value={5} min={0} max={10} onChange={() => {}} />);
    expect(screen.getByLabelText('Test Field')).toBeInTheDocument();
  });

  it('displays the current value', () => {
    render(<NumberField label="Value" value={7.5} min={0} max={10} step={0.5} onChange={() => {}} />);
    expect(screen.getByLabelText('Value')).toHaveValue(7.5);
  });

  it('calls onChange with clamped value', () => {
    const onChange = jest.fn();
    render(<NumberField label="Clamped" value={5} min={2} max={8} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Clamped'), { target: { value: '15' } });
    expect(onChange).toHaveBeenCalledWith(8);
  });

  it('clamps to min', () => {
    const onChange = jest.fn();
    render(<NumberField label="Min" value={5} min={2} max={8} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Min'), { target: { value: '-1' } });
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('ignores non-finite values', () => {
    const onChange = jest.fn();
    render(<NumberField label="NaN" value={5} min={0} max={10} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('NaN'), { target: { value: 'abc' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('passes step to input', () => {
    render(<NumberField label="Step" value={5} min={0} max={10} step={0.1} onChange={() => {}} />);
    expect(screen.getByLabelText('Step')).toHaveAttribute('step', '0.1');
  });
});
