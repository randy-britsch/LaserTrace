/**
 * @jest-environment jsdom
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import PreviewPanel, { type EmbroideryModernPreview, type PreviewDiagnostics } from '@/components/PreviewPanel';
import type { StitchPlan } from '@/lib/processing/stitch';
// Mock the legacy stitch renderer so we can assert which preview path is used
// without pulling in canvas rendering.
jest.mock('@/components/StitchPreview', () => ({
  __esModule: true,
  default: ({ plan }: { plan: { stitchCount: number } }) => (
    <div data-testid="legacy-stitch-preview">legacy:{plan.stitchCount}</div>
  ),
}));

// A NiCE-style legacy plan: the stale 170-stitch outline result.
const LEGACY_NICE_PLAN: StitchPlan = {
  stitchCount: 170,
  width: 100,
  height: 100,
  blocks: [
    {
      color: '#000000',
      stitches: [
        { x: 0, y: 0, jump: false },
        { x: 1, y: 1, jump: false },
      ],
    },
  ],
} as unknown as StitchPlan;

// The modern filled NiCE preview: ~25,011 stitches, single color.
const MODERN_NICE_PREVIEW: EmbroideryModernPreview = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g id="coordinate-preview"><line x1="0" y1="0" x2="1" y2="1"/></g></svg>',
  stitchCount: 25011,
  colorCount: 1,
};

describe('PreviewPanel embroidery preview source selection', () => {
  it('renders the legacy stitch-plan preview when no modern preview is provided', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        embroideryStitchPlan={LEGACY_NICE_PLAN}
        embroideryModernPreview={null}
        isEmbroideryMode
      />,
    );

    expect(screen.getByTestId('legacy-stitch-preview')).toHaveTextContent('legacy:170');
    expect(screen.queryByTestId('embroidery-modern-preview')).not.toBeInTheDocument();
    expect(screen.getByTestId('embroidery-preview-stats')).toHaveAttribute('data-preview-source', 'legacy');
    expect(screen.getByTestId('embroidery-preview-stats')).toHaveTextContent('170 stitches');
  });

  it('renders the modern logo-flat preview and stitch count, replacing the stale 170-stitch legacy preview', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        // Legacy plan is still present (export path unchanged) but must NOT drive the visible preview.
        embroideryStitchPlan={LEGACY_NICE_PLAN}
        embroideryModernPreview={MODERN_NICE_PREVIEW}
        isEmbroideryMode
      />,
    );

    const modern = screen.getByTestId('embroidery-modern-preview');
    expect(modern).toBeInTheDocument();
    expect(modern.innerHTML).toContain('coordinate-preview');

    // The legacy stitch preview must not be rendered.
    expect(screen.queryByTestId('legacy-stitch-preview')).not.toBeInTheDocument();

    // The visible stitch count reflects the modern preview, not the stale 170.
    const stats = screen.getByTestId('embroidery-preview-stats');
    expect(stats).toHaveAttribute('data-preview-source', 'modern-logo-flat');
    expect(stats).toHaveTextContent('25,011 stitches');
    expect(stats).not.toHaveTextContent('170 stitches');
  });

  it('renders source-faithful line art on a light canvas so black source ink is visible in dark mode', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        embroideryModernPreview={{
          source: 'source-faithful-line-art',
          svg: '<svg viewBox="0 0 100 100"><path d="M10 10 H90 V90 H10 Z" fill="#000000"/></svg>',
          stitchCount: 100,
          colorCount: 1,
        }}
        isEmbroideryMode
      />,
    );

    expect(screen.getByTestId('embroidery-modern-preview')).toHaveAttribute('data-preview-source', 'source-faithful-line-art');
    expect(screen.getByTestId('embroidery-modern-preview-canvas')).toHaveClass('bg-white');
  });

  it('shows white stitches in contrast for modern previews on white fabric', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        fabricColor="#ffffff"
        embroideryModernPreview={{
          source: 'modern-logo-flat',
          svg: '<svg viewBox="0 0 100 100"><path class="emb-running" stroke="#FFFFFF" d="M10 10 L90 90"/></svg>',
          stitchCount: 100,
          colorCount: 1,
        }}
        isEmbroideryMode
      />,
    );

    expect(screen.getByTestId('embroidery-modern-preview')).toHaveClass('white-thread-preview-contrast');
    expect(screen.getByTestId('embroidery-modern-preview-canvas')).toHaveClass('bg-white');
    expect(screen.getByTestId('embroidery-modern-preview')).toHaveAttribute('data-preview-source', 'modern-logo-flat');
    expect(screen.getByTestId('embroidery-modern-preview').innerHTML).toContain('stroke="#c8c1b6"');
    expect(screen.getByText(/White stitches are shown in warm ivory for visibility/)).toBeInTheDocument();
  });
});

describe('PreviewPanel preview source metadata and debug panel', () => {
  const LEGACY_DIAGNOSTICS: PreviewDiagnostics = {
    status: 'legacy',
    reason: 'Modern logo-flat preview has not been generated yet.',
    actionNeeded: 'Wait for the automatic logo-flat preview to finish, or run Prepare -> Create Stitch Plan -> Generate Stitch Coordinates.',
    recommendedPipeline: 'logo-fill',
    detectedFamily: 'logo-flat',
    betaVerdict: 'beta-ready',
    modernOptIn: false,
    modernPreviewAvailable: false,
    legacyStitchCount: 170,
    modernStitchCount: null,
  };

  const MODERN_DIAGNOSTICS: PreviewDiagnostics = {
    status: 'modern-logo-flat',
    reason: 'logo-flat is beta-ready and a modern preview is available.',
    actionNeeded: null,
    recommendedPipeline: 'logo-fill',
    detectedFamily: 'logo-flat',
    betaVerdict: 'beta-ready',
    modernOptIn: true,
    modernPreviewAvailable: true,
    legacyStitchCount: 170,
    modernStitchCount: 25011,
  };

  it('keeps source metadata available and collapses required action details when modern is not active', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        embroideryStitchPlan={LEGACY_NICE_PLAN}
        embroideryModernPreview={null}
        previewDiagnostics={LEGACY_DIAGNOSTICS}
        isEmbroideryMode
      />,
    );

    // The metadata reflects the ACTUAL rendered source (legacy stitch plan), but is not visible UI chrome.
    const indicator = screen.getByTestId('preview-source-indicator');
    expect(indicator).toHaveAttribute('data-preview-source', 'legacy');
    expect(indicator).not.toBeVisible();

    // The debug panel explains the pending preview artifact and unlocking action only when expanded.
    const debug = screen.getByTestId('preview-source-debug');
    expect(debug).toHaveAttribute('data-rendered', 'legacy');
    expect(debug).toHaveAttribute('data-decision', 'legacy');
    expect(debug).not.toHaveAttribute('open');
    expect(screen.getByTestId('preview-source-action')).toHaveTextContent('Wait for the automatic logo-flat preview');
    expect(screen.getByTestId('preview-source-action')).not.toBeVisible();
  });

  it('stores modern-logo-flat metadata and the count matches the rendered modern source', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        embroideryStitchPlan={LEGACY_NICE_PLAN}
        embroideryModernPreview={MODERN_NICE_PREVIEW}
        previewDiagnostics={MODERN_DIAGNOSTICS}
        isEmbroideryMode
      />,
    );

    // The hidden metadata says modern-logo-flat, matching the rendered modern preview.
    const indicator = screen.getByTestId('preview-source-indicator');
    expect(indicator).toHaveAttribute('data-preview-source', 'modern-logo-flat');
    expect(indicator).not.toBeVisible();

    // The header stitch count and the rendered source agree (both modern), not 170.
    const stats = screen.getByTestId('embroidery-preview-stats');
    expect(stats).toHaveAttribute('data-preview-source', 'modern-logo-flat');
    expect(stats).toHaveTextContent('25,011 stitches');

    // The debug panel's rendered/decision both report modern, and no action is needed.
    const debug = screen.getByTestId('preview-source-debug');
    expect(debug).toHaveAttribute('data-rendered', 'modern-logo-flat');
    expect(debug).toHaveAttribute('data-decision', 'modern-logo-flat');
    expect(debug).not.toHaveAttribute('open');
    expect(screen.queryByTestId('preview-source-action')).not.toBeInTheDocument();
  });

  it('shows an updating status instead of a stale stitch count while the preview recalculates', () => {
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        embroideryStitchPlan={LEGACY_NICE_PLAN}
        embroideryModernPreview={MODERN_NICE_PREVIEW}
        previewDiagnostics={{ ...MODERN_DIAGNOSTICS, isUpdating: true }}
        isEmbroideryMode
      />,
    );

    expect(screen.getByTestId('embroidery-preview-updating')).toHaveTextContent('Updating stitches…');
    expect(screen.queryByText('25,011 stitches • 1 color')).not.toBeInTheDocument();
  });

  it('hides the legacy stitch renderer when manual-review blocks automatic embroidery preview', () => {
    const blocked: PreviewDiagnostics = {
      status: 'blocked',
      reason: 'Photo-like/manual-review is blocked by design (manual-review-only = no-go).',
      actionNeeded: null,
      recommendedPipeline: 'manual-review',
      detectedFamily: 'photo-like-manual-review',
      betaVerdict: 'unknown',
      modernOptIn: true,
      modernPreviewAvailable: false,
      legacyStitchCount: 170,
      modernStitchCount: null,
    };
    render(
      <PreviewPanel
        originalImage={null}
        svgContent={null}
        isProcessing={false}
        stats={null}
        embroideryStitchPlan={LEGACY_NICE_PLAN}
        embroideryModernPreview={null}
        previewDiagnostics={blocked}
        isEmbroideryMode
      />,
    );

    expect(screen.getByTestId('preview-source-indicator')).toHaveAttribute('data-preview-source', 'blocked');
    expect(screen.getByTestId('embroidery-blocked-preview')).toHaveTextContent('Automatic embroidery preview is disabled');
    expect(screen.queryByTestId('legacy-stitch-preview')).not.toBeInTheDocument();
    const debug = screen.getByTestId('preview-source-debug');
    expect(debug).toHaveAttribute('data-decision', 'blocked');
    expect(debug).toHaveAttribute('data-rendered', 'blocked');
    expect(screen.queryByTestId('preview-source-action')).not.toBeInTheDocument();
  });
});
