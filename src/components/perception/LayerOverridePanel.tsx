'use client';

/**
 * Per-layer override controls. Reads `LayeredSVG.metadata` and emits an
 * OverrideMap via `onChange` whenever the user edits a layer's color,
 * stitch order, or enabled state.
 *
 * Stateless: the controlling page owns the `overrides` object and feeds
 * it back in for re-rendering. This keeps it easy to slot into bigger
 * UIs and to test in isolation.
 */

import type { LayeredSVG } from '@/lib/perception';
import type { OverrideMap, LayerOverride } from './applyOverrides';

interface LayerOverridePanelProps {
  layered: LayeredSVG;
  overrides: OverrideMap;
  onChange: (next: OverrideMap) => void;
}

interface RowProps {
  id: string;
  threadColor: string;
  stitchOrder: number;
  disabled: boolean;
  onUpdate: (patch: LayerOverride) => void;
}

function LayerRow({ id, threadColor, stitchOrder, disabled, onUpdate }: RowProps) {
  return (
    <div
      data-testid={`layer-row-${id}`}
      className={`flex items-center gap-3 py-2 border-b border-gray-200 last:border-b-0 ${
        disabled ? 'opacity-40' : ''
      }`}
    >
      <input
        type="checkbox"
        checked={!disabled}
        aria-label={`Enable layer ${id}`}
        onChange={(e) => onUpdate({ disabled: !e.target.checked })}
        className="w-4 h-4"
      />
      <span className="font-mono text-sm w-44 truncate" title={id}>
        {id}
      </span>
      <input
        type="color"
        value={threadColor}
        aria-label={`Thread color for ${id}`}
        onChange={(e) => onUpdate({ threadColor: e.target.value })}
        className="w-8 h-8 border border-gray-300 rounded cursor-pointer"
        disabled={disabled}
      />
      <span className="font-mono text-xs text-gray-500 w-16">{threadColor}</span>
      <label className="flex items-center gap-2 text-sm">
        Order:
        <input
          type="number"
          value={stitchOrder}
          min={0}
          max={9999}
          step={1}
          aria-label={`Stitch order for ${id}`}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onUpdate({ stitchOrder: v });
          }}
          className="w-16 border border-gray-300 rounded px-2 py-1"
          disabled={disabled}
        />
      </label>
    </div>
  );
}

export function LayerOverridePanel({ layered, overrides, onChange }: LayerOverridePanelProps) {
  const layers = Object.values(layered.metadata).sort((a, b) => a.stitchOrder - b.stitchOrder);

  if (layers.length === 0) {
    return (
      <div className="text-sm text-gray-500 italic" data-testid="layer-panel-empty">
        No layers to override.
      </div>
    );
  }

  const update = (id: string, patch: LayerOverride): void => {
    const current = overrides[id] ?? {};
    const merged: LayerOverride = { ...current, ...patch };
    // Drop the entry if it would have no overrides set.
    const isEmpty =
      merged.threadColor === undefined &&
      merged.stitchOrder === undefined &&
      (merged.disabled === undefined || merged.disabled === false);
    const next = { ...overrides };
    if (isEmpty) delete next[id];
    else next[id] = merged;
    onChange(next);
  };

  return (
    <div className="border border-gray-200 rounded p-3 bg-white" data-testid="layer-panel">
      <div className="text-sm font-semibold text-gray-700 mb-2">
        Layers — {layered.category}
      </div>
      {layers.map((m) => {
        const o = overrides[m.id] ?? {};
        return (
          <LayerRow
            key={m.id}
            id={m.id}
            threadColor={o.threadColor ?? m.threadColor}
            stitchOrder={o.stitchOrder ?? m.stitchOrder}
            disabled={o.disabled === true}
            onUpdate={(patch) => update(m.id, patch)}
          />
        );
      })}
    </div>
  );
}
