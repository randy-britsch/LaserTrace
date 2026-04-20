/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import SettingsPanel from '@/components/SettingsPanel';
import { DEFAULT_SETTINGS } from '@/lib/types';
import type { ConversionSettings } from '@/lib/types';

describe('SettingsPanel', () => {
  it('should render all section headers', () => {
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={jest.fn()} />);

    expect(screen.getByText('Image Preprocessing')).toBeInTheDocument();
    expect(screen.getByText('Vectorization')).toBeInTheDocument();
    expect(screen.getByText('Output Dimensions')).toBeInTheDocument();
  });

  it('should render threshold slider', () => {
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={jest.fn()} />);

    expect(screen.getByText('Threshold')).toBeInTheDocument();
    expect(screen.getByText('128')).toBeInTheDocument(); // default value
  });

  it('should render engine selector', () => {
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={jest.fn()} />);

    expect(screen.getByText('Engine')).toBeInTheDocument();
    expect(screen.getByText('Potrace (Recommended)')).toBeInTheDocument();
  });

  it('should render mode selector', () => {
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={jest.fn()} />);

    expect(screen.getByText('Output Mode')).toBeInTheDocument();
  });

  it('should render smoothing slider', () => {
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={jest.fn()} />);

    expect(screen.getByText('Smoothing')).toBeInTheDocument();
  });

  it('should render toggle controls', () => {
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={jest.fn()} />);

    expect(screen.getByText('Edge Detection')).toBeInTheDocument();
    expect(screen.getByText('Invert Colors')).toBeInTheDocument();
  });

  it('should render dimension inputs', () => {
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={jest.fn()} />);

    expect(screen.getByText('Width (mm)')).toBeInTheDocument();
    expect(screen.getByText('Height (mm)')).toBeInTheDocument();
    expect(screen.getByText('DPI')).toBeInTheDocument();
  });

  it('should call onChange when threshold slider changes', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    // Find the threshold slider (range input)
    const sliders = screen.getAllByRole('slider');
    const thresholdSlider = sliders[0]; // First slider is threshold

    fireEvent.change(thresholdSlider, { target: { value: '200' } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ threshold: 200 }),
    );
  });

  it('should call onChange when engine is changed', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const selects = screen.getAllByRole('combobox');
    // Find the engine select
    const engineSelect = selects.find(s => (s as HTMLSelectElement).value === 'potrace');
    if (engineSelect) {
      fireEvent.change(engineSelect, { target: { value: 'imagetracerjs' } });
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ engine: 'imagetracerjs' }),
      );
    }
  });

  it('should call onChange when toggle is clicked', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const toggles = screen.getAllByRole('switch');
    fireEvent.click(toggles[0]); // Edge detection toggle

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ edgeDetection: true }),
    );
  });

  it('should call onChange when invert toggle is clicked', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const toggles = screen.getAllByRole('switch');
    const invertToggle = toggles[1]; // Second toggle is invert
    fireEvent.click(invertToggle);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ invert: true }),
    );
  });

  it('should call onChange when width input changes', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const numberInputs = screen.getAllByRole('spinbutton');
    const widthInput = numberInputs[0]; // First number input is width

    fireEvent.change(widthInput, { target: { value: '200' } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ outputWidth: 200 }),
    );
  });

  it('should call onChange when threshold mode is changed', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const selects = screen.getAllByRole('combobox');
    const modeSelect = selects.find(s => (s as HTMLSelectElement).value === 'binary');
    if (modeSelect) {
      fireEvent.change(modeSelect, { target: { value: 'adaptive' } });
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ thresholdMode: 'adaptive' }),
      );
    }
  });

  it('should call onChange when detail level slider changes', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const sliders = screen.getAllByRole('slider');
    // Detail level is the 3rd slider (threshold, smoothing, detail)
    const detailSlider = sliders[2];
    fireEvent.change(detailSlider, { target: { value: '8' } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ detailLevel: 8 }),
    );
  });

  it('should call onChange when path simplification slider changes', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const sliders = screen.getAllByRole('slider');
    // Path simplification is the 4th slider
    const simplificationSlider = sliders[3];
    fireEvent.change(simplificationSlider, { target: { value: '7' } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ pathSimplification: 7 }),
    );
  });

  it('should call onChange when min feature size slider changes', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const sliders = screen.getAllByRole('slider');
    // Min feature size is the 6th slider (after despeckle)
    const minFeatureSlider = sliders[5];
    fireEvent.change(minFeatureSlider, { target: { value: '20' } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ minFeatureSize: 20 }),
    );
  });

  it('should call onChange when output mode is changed', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const selects = screen.getAllByRole('combobox');
    const modeSelect = selects.find(s => (s as HTMLSelectElement).value === 'line');
    if (modeSelect) {
      fireEvent.change(modeSelect, { target: { value: 'fill' } });
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'fill' }),
      );
    }
  });

  it('should call onChange when height input changes', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const numberInputs = screen.getAllByRole('spinbutton');
    const heightInput = numberInputs[1];
    fireEvent.change(heightInput, { target: { value: '300' } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ outputHeight: 300 }),
    );
  });

  it('should call onChange when DPI input changes', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const numberInputs = screen.getAllByRole('spinbutton');
    const dpiInput = numberInputs[2];
    fireEvent.change(dpiInput, { target: { value: '300' } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ dpi: 300 }),
    );
  });

  it('should clamp number input to min/max', () => {
    const onChange = jest.fn();
    render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} />);

    const numberInputs = screen.getAllByRole('spinbutton');
    const widthInput = numberInputs[0];

    // Value below min
    fireEvent.change(widthInput, { target: { value: '-10' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ outputWidth: 1 }),
    );
  });

  it('should display current setting values', () => {
    const customSettings: ConversionSettings = {
      ...DEFAULT_SETTINGS,
      threshold: 200,
      smoothing: 5,
      detailLevel: 8,
    };
    render(<SettingsPanel settings={customSettings} onChange={jest.fn()} />);

    expect(screen.getByText('200')).toBeInTheDocument(); // threshold
    expect(screen.getAllByText('5').length).toBeGreaterThanOrEqual(1);   // smoothing
    expect(screen.getAllByText('8').length).toBeGreaterThanOrEqual(1);   // detail level
  });
});
