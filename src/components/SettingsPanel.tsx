'use client';

import type { ConversionSettings } from '@/lib/types';

interface SettingsPanelProps {
  settings: ConversionSettings;
  onChange: (settings: ConversionSettings) => void;
}

export default function SettingsPanel({ settings, onChange }: SettingsPanelProps) {
  const update = <K extends keyof ConversionSettings>(
    key: K,
    value: ConversionSettings[K],
  ) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="space-y-6">
      {/* ── Image Preprocessing ─────────────────────────────── */}
      <Section title="Image Preprocessing" description="Prepare the image before tracing. Threshold applies to single-pass and edge traces; multi-layer modes preserve grayscale tones.">
        <SliderControl
          label="Threshold"
          value={settings.threshold}
          min={0}
          max={255}
          step={1}
          onChange={(v) => update('threshold', v)}
          tooltip="Black/white cutoff point. Lower = more black. Most impactful on photos and images with gray tones. Has little effect on already high-contrast line art."
        />

        <SelectControl
          label="Threshold Mode"
          value={settings.thresholdMode}
          options={[
            { value: 'binary', label: 'Binary (Global)' },
            { value: 'adaptive', label: 'Adaptive (Local)' },
          ]}
          onChange={(v) => update('thresholdMode', v as 'binary' | 'adaptive')}
          tooltip="Binary uses a single cutoff. Adaptive adjusts locally for uneven lighting."
        />

        <SliderControl
          label="Smoothing"
          value={settings.smoothing}
          min={0}
          max={10}
          step={0.5}
          onChange={(v) => update('smoothing', v)}
          tooltip="Gaussian blur to reduce noise. Higher = smoother but less detail."
        />

        <ToggleControl
          label="Edge Detection"
          checked={settings.edgeDetection}
          onChange={(v) => update('edgeDetection', v)}
          tooltip="Apply Canny edge detection with non-maximum suppression and hysteresis."
        />

        {settings.edgeDetection && (
          <>
            <SliderControl
              label="Canny High Threshold"
              value={settings.cannyHighThreshold}
              min={0.1}
              max={1.0}
              step={0.05}
              onChange={(v) => update('cannyHighThreshold', v)}
              tooltip="Strong edge threshold. Pixels above this are always edges."
            />
            <SliderControl
              label="Canny Low Threshold"
              value={settings.cannyLowThreshold}
              min={0.01}
              max={0.5}
              step={0.01}
              onChange={(v) => update('cannyLowThreshold', v)}
              tooltip="Weak edge threshold. Pixels below this are never edges."
            />
          </>
        )}

        <ToggleControl
          label="Invert Colors"
          checked={settings.invert}
          onChange={(v) => update('invert', v)}
          tooltip="Swap black and white before tracing."
        />
      </Section>

      {/* ── Trace Type (Inkscape-inspired) ──────────────────── */}
      <Section title="Trace Algorithm" description="Choose what Trace Image runs. Brightness works for most images; multi-scan creates grayscale layers; Canny traces detected edges.">
        <SelectControl
          label="Algorithm"
          value={settings.traceType}
          options={[
            { value: 'brightness', label: 'Brightness (Single Pass)' },
            { value: 'brightness_multi', label: 'Brightness Multi-Scan (Grayscale)' },
            { value: 'deep_relief', label: 'Deep Relief (4-12 Layers)' },
            { value: 'canny', label: 'Canny Edge Detection' },
          ]}
          onChange={(v) => update('traceType', v as ConversionSettings['traceType'])}
          tooltip="Inkscape-inspired trace algorithms. Deep Relief layers appear in Inkscape's Layers panel."
        />

        {settings.traceType === 'brightness_multi' && (
          <>
            <SliderControl
              label="Number of Scans"
              value={settings.multiScanColors}
              min={2}
              max={16}
              step={1}
              onChange={(v) => update('multiScanColors', v)}
              tooltip="Number of brightness levels to scan. More = finer gradations."
            />
            <ToggleControl
              label="Stack Layers"
              checked={settings.multiScanStack}
              onChange={(v) => update('multiScanStack', v)}
              tooltip="Stack scans so each layer includes all darker layers."
            />
            <ToggleControl
              label="Remove Background"
              checked={settings.multiScanRemoveBackground}
              onChange={(v) => update('multiScanRemoveBackground', v)}
              tooltip="Remove the bottom-most (lightest) scan layer."
            />
          </>
        )}
      </Section>

      {/* ── Vectorization ───────────────────────────────────── */}
      <Section title="Vectorization" description="Control how bitmap pixels become vector paths. These settings directly affect path count and engraving speed.">
        <SelectControl
          label="Engine"
          value={settings.engine}
          options={[
            { value: 'potrace', label: 'Potrace (Recommended)' },
            { value: 'imagetracerjs', label: 'ImageTracerJS' },
          ]}
          onChange={(v) => update('engine', v as 'potrace' | 'imagetracerjs')}
          tooltip="Potrace produces cleaner curves. ImageTracerJS is a fallback."
        />

        <SelectControl
          label="Output Mode"
          value={settings.mode}
          options={[
            { value: 'line', label: 'Outline / Stroke (Cut)' },
            { value: 'fill', label: 'Filled / Silhouette (Engrave)' },
          ]}
          onChange={(v) => update('mode', v as 'line' | 'fill')}
          tooltip="Outline: stroke paths for cutting. Filled: solid shapes for engraving. Use filled with high threshold for stencil art."
        />

        <ToggleControl
          label="Centerline Tracing"
          checked={settings.centerLine}
          onChange={(v) => update('centerLine', v)}
          tooltip="Attempts simpler single-line stroke output for writing and pen-plotter-style engraving."
        />

        <SliderControl
          label="Detail Level"
          value={settings.detailLevel}
          min={0}
          max={10}
          step={1}
          onChange={(v) => update('detailLevel', v)}
          tooltip="Higher = more fine detail preserved. Lower = cleaner, simpler paths."
        />

        <SliderControl
          label="Path Simplification"
          value={settings.pathSimplification}
          min={0}
          max={10}
          step={1}
          onChange={(v) => update('pathSimplification', v)}
          tooltip="Higher = smoother curves with fewer nodes. Lower = more precise but complex."
        />

        <SliderControl
          label="Despeckle"
          value={settings.despeckle}
          min={0}
          max={20}
          step={1}
          onChange={(v) => update('despeckle', v)}
          tooltip="Remove speckle artifacts and noise. Higher = more aggressive cleanup."
        />

        <SliderControl
          label="Min Feature Size"
          value={settings.minFeatureSize}
          min={0}
          max={50}
          step={1}
          onChange={(v) => update('minFeatureSize', v)}
          tooltip="Remove features smaller than this (pixels). Eliminates tiny details the laser can't reproduce."
        />
      </Section>

      {/* ── Output Dimensions ───────────────────────────────── */}
      <Section title="Output Dimensions" description="Set the physical size of the output. Aspect ratio is preserved automatically.">
        <SelectControl
          label="Unit"
          value={settings.outputUnit || 'mm'}
          options={[
            { value: 'mm', label: 'Millimeters (mm)' },
            { value: 'in', label: 'Inches (in)' },
          ]}
          onChange={(v) => update('outputUnit', v as 'mm' | 'in')}
          tooltip="Physical unit for width and height. Most laser software accepts both."
        />
        <NumberControl
          label={`Width (${settings.outputUnit || 'mm'})`}
          value={settings.outputWidth}
          min={1}
          max={settings.outputUnit === 'in' ? 80 : 2000}
          onChange={(v) => update('outputWidth', v)}
          tooltip={settings.outputUnit === 'in'
            ? 'Physical width in inches. Measure your workpiece first.'
            : 'Physical width in millimeters. Measure your workpiece first.'
          }
        />
        <NumberControl
          label={`Height (${settings.outputUnit || 'mm'})`}
          value={settings.outputHeight}
          min={1}
          max={settings.outputUnit === 'in' ? 80 : 2000}
          onChange={(v) => update('outputHeight', v)}
          tooltip="Aspect ratio is maintained automatically."
        />
        <NumberControl
          label="DPI"
          value={settings.dpi}
          min={72}
          max={600}
          onChange={(v) => update('dpi', v)}
          tooltip="DPI metadata for downstream software. Output width and height control the actual SVG size."
        />
      </Section>
    </div>
  );
}

// ─── Sub-Components ───────────────────────────────────────────────────────────

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-xs font-bold text-text-muted mb-1 uppercase tracking-[0.12em]" style={{ fontFamily: 'var(--font-display)' }}>
        {title}
      </h3>
      {description && (
        <p className="text-xs text-text-muted mb-3">{description}</p>
      )}
      {!description && <div className="mb-3" />}
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function HelpText({ text }: { text: string }) {
  return <p className="text-[10px] leading-tight text-text-muted mt-0.5">{text}</p>;
}

function SliderControl({
  label,
  value,
  min,
  max,
  step,
  onChange,
  tooltip,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  tooltip?: string;
}) {
  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        <label className="text-xs font-medium text-text-secondary">{label}</label>
        <span className="text-xs font-mono text-text-muted">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 bg-border-subtle rounded-lg appearance-none cursor-pointer"
        aria-label={label}
      />
      {tooltip && <HelpText text={tooltip} />}
    </div>
  );
}

function SelectControl<T extends string>({
  label,
  value,
  options,
  onChange,
  tooltip,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  tooltip?: string;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-text-secondary block mb-1">
        {label}
      </label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
        aria-label={label}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {tooltip && <HelpText text={tooltip} />}
    </div>
  );
}

function ToggleControl({
  label,
  checked,
  onChange,
  tooltip,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  tooltip?: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-text-secondary">{label}</label>
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          onClick={() => onChange(!checked)}
          className={`
            relative inline-flex h-5 w-9 items-center rounded-full transition-colors
            ${checked ? 'bg-accent' : 'bg-border-strong'}
          `}
        >
          <span
            className={`
              inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform
              ${checked ? 'translate-x-4.5' : 'translate-x-0.5'}
            `}
          />
        </button>
      </div>
      {tooltip && <HelpText text={tooltip} />}
    </div>
  );
}

function NumberControl({
  label,
  value,
  min,
  max,
  onChange,
  tooltip,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  tooltip?: string;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-text-secondary block mb-1">
        {label}
      </label>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const n = parseFloat(e.target.value);
          if (!isNaN(n)) onChange(Math.max(min, Math.min(max, n)));
        }}
        className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 focus:border-accent/40 outline-none transition-colors"
        aria-label={label}
      />
      {tooltip && <HelpText text={tooltip} />}
    </div>
  );
}
