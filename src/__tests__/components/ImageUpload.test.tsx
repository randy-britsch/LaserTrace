/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import ImageUpload from '@/components/ImageUpload';

describe('ImageUpload', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
  });

  it('should render the upload area', () => {
    render(<ImageUpload onImageSelected={jest.fn()} />);

    expect(screen.getByText(/drop an image or embroidery file here/i)).toBeInTheDocument();
    expect(screen.getByText(/PNG, JPEG, WebP, BMP, SVG, PES, or DST/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/paste a public image url/i)).toBeInTheDocument();
    expect(screen.getByText(/flat-color art usually converts cleanly/i)).toBeInTheDocument();
    expect(screen.queryByText(/Logo.*trace style/i)).not.toBeInTheDocument();
  });

  it('should render a hidden file input', () => {
    const { container } = render(<ImageUpload onImageSelected={jest.fn()} />);

    const input = container.querySelector('input[type="file"]');
    expect(input).toBeInTheDocument();
    expect(input).toHaveClass('hidden');
    expect(input).toHaveAttribute('accept', 'image/png,image/jpeg,image/webp,image/bmp,image/svg+xml,.svg,.pes,.dst');
  });

  it.each(['design.pes', 'design.DST'])('routes %s to the embroidery importer', (fileName) => {
    const onImageSelected = jest.fn();
    const onEmbroideryFileSelected = jest.fn();
    const { container } = render(
      <ImageUpload onImageSelected={onImageSelected} onEmbroideryFileSelected={onEmbroideryFileSelected} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['stitch data'], fileName, { type: 'application/octet-stream' });

    fireEvent.change(input, { target: { files: [file] } });

    expect(onEmbroideryFileSelected).toHaveBeenCalledWith(file);
    expect(onImageSelected).not.toHaveBeenCalled();
  });

  it('should handle drag over state', () => {
    render(<ImageUpload onImageSelected={jest.fn()} />);
    const dropZone = screen.getByTestId('drop-zone');

    fireEvent.dragOver(dropZone, { preventDefault: jest.fn() });
    // After drag over, should have accent border class
    expect(dropZone.className).toContain('border-accent');
  });

  it('should reset drag state on drag leave', () => {
    render(<ImageUpload onImageSelected={jest.fn()} />);
    const dropZone = screen.getByTestId('drop-zone');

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

    expect(alertMock).toHaveBeenCalledWith(expect.stringContaining('PNG, JPEG, WebP, BMP, SVG, PES, or DST'));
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
      result: 'data:image/png;base64,iVBORw0KGgo=',
      onload: null as ((e: { target: { result: string } }) => void) | null,
    };
    jest.spyOn(window, 'FileReader').mockImplementation(() => mockReader as unknown as FileReader);

    fireEvent.change(input, { target: { files: [file] } });

    // Simulate FileReader onload
    expect(mockReader.readAsDataURL).toHaveBeenCalledWith(file);
    if (mockReader.onload) {
      mockReader.onload({ target: { result: 'data:image/png;base64,iVBORw0KGgo=' } });
    }

    expect(onSelected).toHaveBeenCalledWith('data:image/png;base64,iVBORw0KGgo=', file);
  });

  it('should call onImageSelected with SVG text for valid SVG file', async () => {
    const onSelected = jest.fn();
    const { container } = render(<ImageUpload onImageSelected={onSelected} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(['<svg viewBox="0 0 10 10"></svg>'], 'test.svg', { type: 'image/svg+xml' });

    const mockReader = {
      readAsText: jest.fn(),
      result: '<svg viewBox="0 0 10 10"></svg>',
      onload: null as ((e: { target: { result: string } }) => void) | null,
    };
    jest.spyOn(window, 'FileReader').mockImplementation(() => mockReader as unknown as FileReader);

    fireEvent.change(input, { target: { files: [file] } });

    expect(mockReader.readAsText).toHaveBeenCalledWith(file);
    if (mockReader.onload) {
      mockReader.onload({ target: { result: '<svg viewBox="0 0 10 10"></svg>' } });
    }

    expect(onSelected).toHaveBeenCalledWith('<svg viewBox="0 0 10 10"></svg>', file);
  });

  it('passes a locally selected PNG through after browser type validation', () => {
    const onSelected = jest.fn();
    const { container } = render(<ImageUpload onImageSelected={onSelected} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['<svg></svg>'], 'renamed.png', { type: 'image/png' });
    const mockReader = {
      readAsDataURL: jest.fn(),
      onload: null as ((e: { target: { result: string } }) => void) | null,
    };
    jest.spyOn(window, 'FileReader').mockImplementation(() => mockReader as unknown as FileReader);

    fireEvent.change(input, { target: { files: [file] } });
    mockReader.onload?.({ target: { result: 'data:image/png;base64,PHN2Zz48L3N2Zz4=' } });

    expect(onSelected).toHaveBeenCalledWith('data:image/png;base64,PHN2Zz48L3N2Zz4=', file);
  });

  it('should accept SVG files even when the browser omits the MIME type', async () => {
    const onSelected = jest.fn();
    const { container } = render(<ImageUpload onImageSelected={onSelected} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(['<svg viewBox="0 0 10 10"></svg>'], 'test.svg', { type: '' });

    const mockReader = {
      readAsText: jest.fn(),
      result: '<svg viewBox="0 0 10 10"></svg>',
      onload: null as ((e: { target: { result: string } }) => void) | null,
    };
    jest.spyOn(window, 'FileReader').mockImplementation(() => mockReader as unknown as FileReader);

    fireEvent.change(input, { target: { files: [file] } });

    expect(mockReader.readAsText).toHaveBeenCalledWith(file);
    if (mockReader.onload) {
      mockReader.onload({ target: { result: '<svg viewBox="0 0 10 10"></svg>' } });
    }

    expect(onSelected).toHaveBeenCalledWith('<svg viewBox="0 0 10 10"></svg>', file);
  });

  it('should handle file drops anywhere on the page', () => {
    const onSelected = jest.fn();
    render(<ImageUpload onImageSelected={onSelected} />);
    const file = new File(['fake-png-data'], 'test.png', { type: 'image/png' });

    const mockReader = {
      readAsDataURL: jest.fn(),
      result: 'data:image/png;base64,iVBORw0KGgo=',
      onload: null as ((e: { target: { result: string } }) => void) | null,
    };
    jest.spyOn(window, 'FileReader').mockImplementation(() => mockReader as unknown as FileReader);

    fireEvent.drop(document.body, {
      dataTransfer: { files: [file] },
    });

    expect(mockReader.readAsDataURL).toHaveBeenCalledWith(file);
    if (mockReader.onload) {
      mockReader.onload({ target: { result: 'data:image/png;base64,iVBORw0KGgo=' } });
    }

    expect(onSelected).toHaveBeenCalledWith('data:image/png;base64,iVBORw0KGgo=', file);
  });

  it('should handle pasted image files', () => {
    const onSelected = jest.fn();
    render(<ImageUpload onImageSelected={onSelected} />);

    const file = new File(['fake-png-data'], 'pasted.png', { type: 'image/png' });
    const mockReader = {
      readAsDataURL: jest.fn(),
      result: 'data:image/png;base64,iVBORw0KGgo=',
      onload: null as ((e: { target: { result: string } }) => void) | null,
    };
    jest.spyOn(window, 'FileReader').mockImplementation(() => mockReader as unknown as FileReader);

    fireEvent.paste(document.body, {
      clipboardData: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
        files: [file],
      },
    });

    expect(mockReader.readAsDataURL).toHaveBeenCalledWith(file);
    mockReader.onload?.({ target: { result: 'data:image/png;base64,iVBORw0KGgo=' } });
    expect(onSelected).toHaveBeenCalledWith('data:image/png;base64,iVBORw0KGgo=', file);
  });

  it('should trigger file input on click', () => {
    const { container } = render(<ImageUpload onImageSelected={jest.fn()} />);
    const dropZone = screen.getByTestId('drop-zone');

    const clickMock = jest.fn();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    jest.spyOn(input, 'click').mockImplementation(clickMock);

    fireEvent.click(dropZone);

    expect(clickMock).toHaveBeenCalled();
  });

  it('should load an image URL', async () => {
    const onSelected = jest.fn();
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        imageData: 'data:image/png;base64,iVBORw0KGgo=',
        fileName: 'remote.png',
        contentType: 'image/png',
      }),
    } as Response);
    global.fetch = fetchMock;

    render(<ImageUpload onImageSelected={onSelected} />);

    fireEvent.change(screen.getByLabelText(/paste a public image url/i), {
      target: { value: 'https://example.com/remote.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: /use url/i }));

    await waitFor(() => {
      expect(onSelected).toHaveBeenCalledWith(
        'data:image/png;base64,iVBORw0KGgo=',
        expect.any(File),
      );
    });
    expect(onSelected.mock.calls[0][1].name).toBe('remote.png');
    expect(fetchMock).toHaveBeenCalledWith('/api/image-url', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ imageUrl: 'https://example.com/remote.png' }),
    }));
  });

  it('should show URL loading errors', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({
        success: false,
        error: 'URL must point to a PNG, JPEG, WebP, BMP, or SVG image.',
      }),
    } as Response);
    global.fetch = fetchMock;

    render(<ImageUpload onImageSelected={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/paste a public image url/i), {
      target: { value: 'https://example.com/file.txt' },
    });
    fireEvent.click(screen.getByRole('button', { name: /use url/i }));

    expect(await screen.findByText(/must point to a PNG/i)).toBeInTheDocument();
  });
});
