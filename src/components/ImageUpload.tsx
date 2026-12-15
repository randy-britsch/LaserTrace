'use client';

import { useCallback, useEffect, useState } from 'react';
import { inspectRasterUpload } from '@/lib/svg-upload';

interface ImageUploadProps {
  onImageSelected: (imageData: string, file: File) => void;
  onEmbroideryFileSelected?: (file: File) => void;
}

interface ImageUrlResponse {
  success: boolean;
  imageData?: string;
  fileName?: string;
  contentType?: string;
  error?: string;
}

export default function ImageUpload({ onImageSelected, onEmbroideryFileSelected }: ImageUploadProps) {
  const [dragActive, setDragActive] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [isUrlLoading, setIsUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const handleFile = useCallback(
    (file: File) => {
      const extension = file.name.split('.').pop()?.toLowerCase();
      if (extension === 'pes' || extension === 'dst') {
        onEmbroideryFileSelected?.(file);
        return;
      }
      const isSvgFile = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
      const validTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/svg+xml'];
      if (!validTypes.includes(file.type) && !isSvgFile) {
        alert('Please upload a PNG, JPEG, WebP, BMP, SVG, PES, or DST file.');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        alert('Image must be under 10 MB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        if (e.target?.result) {
          const result = e.target.result as string;
          onImageSelected(result, file);
        }
      };
      if (isSvgFile) {
        reader.readAsText(file);
      } else {
        reader.readAsDataURL(file);
      }
    },
    [onEmbroideryFileSelected, onImageSelected],
  );

  useEffect(() => {
    const handleDragOver = (event: DragEvent) => {
      if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
      event.preventDefault();
      setDragActive(true);
    };

    const handleDragLeave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragActive(false);
    };

    const handleDrop = (event: DragEvent) => {
      setDragActive(false);
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      event.preventDefault();
      handleFile(file);
    };

    const handlePaste = (event: ClipboardEvent) => {
      const clipboardData = event.clipboardData;
      if (!clipboardData) return;
      const file = Array.from(clipboardData.items)
        .find((item) => item.kind === 'file' && item.type.startsWith('image/'))
        ?.getAsFile()
        ?? Array.from(clipboardData.files).find((item) => item.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      handleFile(file);
    };

    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
      window.removeEventListener('paste', handlePaste);
    };
  }, [handleFile]);

  const handleUrlSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();

      const trimmedUrl = imageUrl.trim();
      if (!trimmedUrl || isUrlLoading) {
        return;
      }

      setUrlError(null);
      setIsUrlLoading(true);

      try {
        const response = await fetch('/api/image-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageUrl: trimmedUrl }),
        });
        const data = await response.json() as ImageUrlResponse;

        if (!response.ok || !data.success || !data.imageData) {
          throw new Error(data.error || 'Could not load image URL.');
        }

        const isSvg = data.contentType === 'image/svg+xml'
          || data.fileName?.toLowerCase().endsWith('.svg')
          || data.imageData.startsWith('data:image/svg+xml');
        const rasterWarning = isSvg ? null : inspectRasterUpload(data.imageData);
        if (rasterWarning) throw new Error(rasterWarning);

        const file = new File([], data.fileName || 'remote-image.png', {
          type: data.contentType || 'image/png',
        });
        onImageSelected(data.imageData, file);
      } catch (err) {
        setUrlError(err instanceof Error ? err.message : 'Could not load image URL.');
      } finally {
        setIsUrlLoading(false);
      }
    },
    [imageUrl, isUrlLoading, onImageSelected],
  );

  return (
    <div className="space-y-4">
      {dragActive && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-4 top-20 z-[60] mx-auto max-w-xl rounded-md border-2 border-dashed border-accent bg-surface/95 px-5 py-4 text-center text-sm font-semibold text-foreground shadow-lg"
        >
          Release to upload file
        </div>
      )}
      <div
        data-testid="drop-zone"
        className={`
          relative border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all duration-200
          ${dragActive
            ? 'border-accent bg-accent-soft scale-[1.01] shadow-lg'
            : 'border-border-strong hover:border-accent/50 hover:bg-accent-soft/30 animate-glow-pulse'
          }
        `}
        onClick={() => document.getElementById('file-input')?.click()}
      >
        <input
          id="file-input"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/bmp,image/svg+xml,.svg,.pes,.dst"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.[0]) handleFile(e.target.files[0]);
            e.target.value = '';
          }}
        />
        <div className="space-y-3">
          <svg className="mx-auto h-12 w-12 text-accent/60" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
          </svg>
          <div>
            <p className="text-sm font-medium text-foreground">
              Drop an image or embroidery file here, paste an image, or click to upload
            </p>
            <p className="text-xs text-text-muted mt-1">
              PNG, JPEG, WebP, BMP, SVG, PES, or DST &bull; Images max 10 MB
            </p>
            <p className="text-xs text-text-muted mt-2 leading-snug">
              Best results: PNG with a <span className="font-semibold">transparent background</span> and a small margin around the subject. Flat-color art usually converts cleanly; photos or highly textured artwork may need cleanup or specialist digitizing.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleUrlSubmit} className="bg-surface border border-border-subtle rounded-xl p-3 shadow-sm">
        <label htmlFor="image-url-input" className="block text-xs font-semibold text-foreground mb-2">
          Paste a public image URL
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="image-url-input"
            type="url"
            inputMode="url"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://example.com/image.png"
            className="min-w-0 flex-1 rounded-lg border border-border-strong bg-background px-3 py-2 text-sm text-foreground placeholder:text-text-muted outline-none transition-colors focus:border-accent"
            aria-describedby={urlError ? 'image-url-error' : undefined}
          />
          <button
            type="submit"
            disabled={isUrlLoading || !imageUrl.trim()}
            className="btn-lift px-4 py-2 text-sm font-semibold text-white bg-accent hover:bg-accent-hover disabled:bg-gray-400 rounded-lg"
          >
            {isUrlLoading ? 'Loading...' : 'Use URL'}
          </button>
        </div>
        {urlError && (
          <p id="image-url-error" className="mt-2 text-xs text-red-700 dark:text-red-400">
            {urlError}
          </p>
        )}
      </form>
    </div>
  );
}
