/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import ImageUpload from '@/components/ImageUpload';

describe('ImageUpload', () => {
  it('should render the upload area', () => {
    render(<ImageUpload onImageSelected={jest.fn()} />);

    expect(screen.getByText(/drop an image here/i)).toBeInTheDocument();
    expect(screen.getByText(/PNG, JPG, BMP, or WebP/i)).toBeInTheDocument();
  });

  it('should render a hidden file input', () => {
    const { container } = render(<ImageUpload onImageSelected={jest.fn()} />);

    const input = container.querySelector('input[type="file"]');
    expect(input).toBeInTheDocument();
    expect(input).toHaveClass('hidden');
    expect(input).toHaveAttribute('accept', 'image/png,image/jpeg,image/bmp,image/webp');
  });

  it('should handle drag over state', () => {
    const { container } = render(<ImageUpload onImageSelected={jest.fn()} />);
    const dropZone = container.firstElementChild as HTMLElement;

    fireEvent.dragOver(dropZone, { preventDefault: jest.fn() });
    // After drag over, should have blue border class
    expect(dropZone.className).toContain('border-blue-500');
  });

  it('should reset drag state on drag leave', () => {
    const { container } = render(<ImageUpload onImageSelected={jest.fn()} />);
    const dropZone = container.firstElementChild as HTMLElement;

    fireEvent.dragOver(dropZone, { preventDefault: jest.fn() });
    fireEvent.dragLeave(dropZone);

    expect(dropZone.className).not.toContain('border-blue-500');
  });

  it('should reject invalid file types via file input', () => {
    const onSelected = jest.fn();
    const alertMock = jest.spyOn(window, 'alert').mockImplementation(() => {});

    const { container } = render(<ImageUpload onImageSelected={onSelected} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(['test'], 'test.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [file] } });

    expect(alertMock).toHaveBeenCalledWith(expect.stringContaining('PNG, JPG, BMP'));
    expect(onSelected).not.toHaveBeenCalled();

    alertMock.mockRestore();
  });

  it('should reject files larger than 10 MB', () => {
    const onSelected = jest.fn();
    const alertMock = jest.spyOn(window, 'alert').mockImplementation(() => {});

    const { container } = render(<ImageUpload onImageSelected={onSelected} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    // Create a file-like object > 10MB
    const bigContent = new ArrayBuffer(11 * 1024 * 1024);
    const file = new File([bigContent], 'big.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });

    expect(alertMock).toHaveBeenCalledWith(expect.stringContaining('10 MB'));
    expect(onSelected).not.toHaveBeenCalled();

    alertMock.mockRestore();
  });

  it('should call onImageSelected for valid file', async () => {
    const onSelected = jest.fn();
    const { container } = render(<ImageUpload onImageSelected={onSelected} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    // Create a small valid PNG file
    const file = new File(['fake-png-data'], 'test.png', { type: 'image/png' });

    // Mock FileReader
    const mockReader = {
      readAsDataURL: jest.fn(),
      result: 'data:image/png;base64,abc123',
      onload: null as ((e: { target: { result: string } }) => void) | null,
    };
    jest.spyOn(window, 'FileReader').mockImplementation(() => mockReader as unknown as FileReader);

    fireEvent.change(input, { target: { files: [file] } });

    // Simulate FileReader onload
    expect(mockReader.readAsDataURL).toHaveBeenCalledWith(file);
    if (mockReader.onload) {
      mockReader.onload({ target: { result: 'data:image/png;base64,abc123' } });
    }

    expect(onSelected).toHaveBeenCalledWith('data:image/png;base64,abc123', file);
  });

  it('should handle file drop', () => {
    const onSelected = jest.fn();
    const { container } = render(<ImageUpload onImageSelected={onSelected} />);
    const dropZone = container.firstElementChild as HTMLElement;

    const file = new File(['fake-png-data'], 'test.png', { type: 'image/png' });

    const mockReader = {
      readAsDataURL: jest.fn(),
      result: 'data:image/png;base64,dropped',
      onload: null as ((e: { target: { result: string } }) => void) | null,
    };
    jest.spyOn(window, 'FileReader').mockImplementation(() => mockReader as unknown as FileReader);

    fireEvent.drop(dropZone, {
      dataTransfer: { files: [file] },
    });

    expect(mockReader.readAsDataURL).toHaveBeenCalledWith(file);
    if (mockReader.onload) {
      mockReader.onload({ target: { result: 'data:image/png;base64,dropped' } });
    }

    expect(onSelected).toHaveBeenCalledWith('data:image/png;base64,dropped', file);
  });

  it('should trigger file input on click', () => {
    const { container } = render(<ImageUpload onImageSelected={jest.fn()} />);
    const dropZone = container.firstElementChild as HTMLElement;

    const clickMock = jest.fn();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    jest.spyOn(input, 'click').mockImplementation(clickMock);

    fireEvent.click(dropZone);

    expect(clickMock).toHaveBeenCalled();
  });
});
