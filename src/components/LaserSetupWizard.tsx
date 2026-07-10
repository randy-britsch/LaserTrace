'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import type { LaserSetupInputs, RefinedRecommendation, LaserType, MaterialType, OperationType, Aggressiveness, AirAssistStatus, SurfaceType, FocusStatus } from '@/lib/types';
import { DEFAULT_LASER_SETUP } from '@/lib/types';
import { generateRecommendation, MATERIAL_OPTIONS, LASER_OPTIONS, OPERATION_OPTIONS } from '@/lib/laser-recommender';

const STORAGE_KEY = 'lasertrace-laser-setup';

function loadSavedInputs(): LaserSetupInputs {
  if (typeof window === 'undefined') return DEFAULT_LASER_SETUP;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LASER_SETUP;
    const parsed = JSON.parse(raw);
    // Merge with defaults to handle new fields added in future versions
    return { ...DEFAULT_LASER_SETUP, ...parsed };
  } catch {
    return DEFAULT_LASER_SETUP;
  }
}

function saveInputs(inputs: LaserSetupInputs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(inputs));
  } catch { /* quota exceeded — silently ignore */ }
}

interface LaserSetupWizardProps {
  onRecommendation?: (rec: RefinedRecommendation) => void;
}

export default function LaserSetupWizard({ onRecommendation }: LaserSetupWizardProps) {
  const [inputs, setInputs] = useState<LaserSetupInputs>(DEFAULT_LASER_SETUP);
  const [isOpen, setIsOpen] = useState(false);
  const initializedRef = useRef(false);

  // Load saved settings on mount and fire initial recommendation
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const saved = loadSavedInputs();
    setInputs(saved);
    onRecommendation?.(generateRecommendation(saved));
  }, [onRecommendation]);

  const recommendation = useMemo(() => {
    const rec = generateRecommendation(inputs);
    return rec;
  }, [inputs]);

  const handleChange = <K extends keyof LaserSetupInputs>(key: K, value: LaserSetupInputs[K]) => {
    const next = { ...inputs, [key]: value };
    setInputs(next);
    saveInputs(next);
    onRecommendation?.(generateRecommendation(next));
  };

  const isCalibrated = recommendation.falcon.confidence === 'calibrated';

  const confColor = isCalibrated
    ? 'text-green-600 dark:text-green-400'
    : recommendation.falcon.confidence === 'estimated'
      ? 'text-blue-600 dark:text-blue-400'
      : 'text-amber-600 dark:text-amber-400';

  const confLabel = isCalibrated
    ? 'Calibrated'
    : recommendation.falcon.confidence === 'estimated'
      ? 'Medium confidence'
      : 'Starting point only';

  const formatRange = (range?: [number, number], value?: number, unit?: string) => {
    if (range && range[0] !== range[1]) {
      const spread = range[1] - range[0];
      const midpoint = Math.round((range[0] + range[1]) / 2);
      // Show exact value with ± when calibrated and range is tight
      if (isCalibrated && spread <= midpoint * 0.20) {
        const half = Math.round(spread / 2);
        return `${(value ?? midpoint).toLocaleString()} (±${half})${unit ? ` ${unit}` : ''}`;
      }
      return `${range[0].toLocaleString()}–${range[1].toLocaleString()}${unit ? ` ${unit}` : ''}`;
    }
    return `${(value ?? 0).toLocaleString()}${unit ? ` ${unit}` : ''}`;
  };

  return (
    <div className="border border-border-subtle rounded-xl overflow-hidden">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3 bg-surface flex items-center justify-between hover:bg-accent-soft/30 transition-colors"
      >
        <h3 className="text-xs font-bold text-text-muted uppercase tracking-[0.12em]" style={{ fontFamily: 'var(--font-display)' }}>
          Laser Setup Assistant
        </h3>
        <svg
          className={`w-4 h-4 text-text-muted transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="p-4 space-y-4 animate-slide-down">
          <p className="text-xs text-text-muted italic">
            The more details you give, the more precise the suggested settings will be. All fields are optional — skip what you don&apos;t know.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Laser Type */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                What laser are you using?
              </label>
              <select
                value={inputs.laserType}
                onChange={(e) => handleChange('laserType', e.target.value as LaserType)}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
              >
                {LASER_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>
                    {o.label}{o.hint ? ` — ${o.hint}` : ''}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-text-muted mt-0.5">Helps adjust power and speed ranges for your machine.</p>
            </div>

            {/* Laser Power */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                Laser power (watts)?
              </label>
              <input
                type="number"
                value={inputs.laserPowerWatts ?? ''}
                placeholder="e.g. 10, 22, 40"
                min={1}
                max={200}
                onChange={(e) => handleChange('laserPowerWatts', e.target.value ? parseInt(e.target.value) : undefined)}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
              />
              <p className="text-[10px] text-text-muted mt-0.5">Optional — the module wattage, not the input power.</p>
            </div>

            {/* Material */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                What material is it?
              </label>
              <select
                value={inputs.material}
                onChange={(e) => handleChange('material', e.target.value as MaterialType)}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
              >
                {MATERIAL_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>
                    {o.category ? `${o.category} — ${o.label}` : o.label}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-text-muted mt-0.5">Material choice has the biggest effect on recommended settings.</p>
            </div>

            {/* Thickness */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                How thick is it (mm)?
              </label>
              <input
                type="number"
                value={inputs.thicknessMm ?? ''}
                placeholder="e.g. 3"
                min={0.1}
                max={50}
                step={0.5}
                onChange={(e) => handleChange('thicknessMm', e.target.value ? parseFloat(e.target.value) : undefined)}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
              />
              <p className="text-[10px] text-text-muted mt-0.5">Required for cutting. Optional for engraving.</p>
            </div>

            {/* Operation Type */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                What are you trying to do?
              </label>
              <select
                value={inputs.operationType}
                onChange={(e) => handleChange('operationType', e.target.value as OperationType)}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
              >
                {OPERATION_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>
                    {o.label} — {o.hint}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-text-muted mt-0.5">Different operations need very different settings.</p>
            </div>

            {/* Aggressiveness */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                Safe or aggressive?
              </label>
              <div className="flex gap-1 p-0.5 bg-gray-100 dark:bg-gray-800 rounded-lg">
                {(['safe', 'balanced', 'aggressive'] as Aggressiveness[]).map(level => (
                  <button
                    key={level}
                    onClick={() => handleChange('aggressiveness', level)}
                    className={`flex-1 px-2 py-1 text-xs font-medium rounded-md transition-all ${
                      inputs.aggressiveness === level
                        ? 'bg-white dark:bg-gray-700 text-foreground shadow-sm'
                        : 'text-text-muted hover:text-text-secondary'
                    }`}
                  >
                    {level.charAt(0).toUpperCase() + level.slice(1)}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-text-muted mt-0.5">Safe = lower power, faster speed. Aggressive = higher power, slower speed.</p>
            </div>

            {/* Air Assist */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                Do you have air assist?
              </label>
              <div className="flex gap-1 p-0.5 bg-gray-100 dark:bg-gray-800 rounded-lg">
                {([
                  { value: 'yes' as AirAssistStatus, label: 'Yes' },
                  { value: 'no' as AirAssistStatus, label: 'No' },
                  { value: 'unknown' as AirAssistStatus, label: 'Not sure' },
                ]).map(o => (
                  <button
                    key={o.value}
                    onClick={() => handleChange('airAssist', o.value)}
                    className={`flex-1 px-2 py-1 text-xs font-medium rounded-md transition-all ${
                      inputs.airAssist === o.value
                        ? 'bg-white dark:bg-gray-700 text-foreground shadow-sm'
                        : 'text-text-muted hover:text-text-secondary'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-text-muted mt-0.5">Air assist helps with cutting — blows debris away and reduces charring.</p>
            </div>

            {/* Surface Type */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                Material surface?
              </label>
              <select
                value={inputs.surfaceType}
                onChange={(e) => handleChange('surfaceType', e.target.value as SurfaceType)}
                className="w-full text-sm border border-border-subtle rounded-lg px-2 py-1.5 bg-surface text-foreground focus:ring-1 focus:ring-accent/40 outline-none transition-colors"
              >
                <option value="unknown">Not sure</option>
                <option value="raw">Raw / natural</option>
                <option value="unfinished">Unfinished / sanded</option>
                <option value="coated">Coated / sealed</option>
                <option value="painted">Painted</option>
              </select>
              <p className="text-[10px] text-text-muted mt-0.5">Coated or painted surfaces absorb laser differently.</p>
            </div>

            {/* Focus Status */}
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">
                Is your laser focused?
              </label>
              <div className="flex gap-1 p-0.5 bg-gray-100 dark:bg-gray-800 rounded-lg">
                {([
                  { value: 'yes' as FocusStatus, label: 'Yes' },
                  { value: 'no' as FocusStatus, label: 'No' },
                  { value: 'unknown' as FocusStatus, label: 'Not sure' },
                ]).map(o => (
                  <button
                    key={o.value}
                    onClick={() => handleChange('focusReady', o.value)}
                    className={`flex-1 px-2 py-1 text-xs font-medium rounded-md transition-all ${
                      inputs.focusReady === o.value
                        ? 'bg-white dark:bg-gray-700 text-foreground shadow-sm'
                        : 'text-text-muted hover:text-text-secondary'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-text-muted mt-0.5">Proper focus improves precision. Without it, results vary.</p>
            </div>
          </div>

          {/* Warnings */}
          {recommendation.warnings.length > 0 && (
            <div className="p-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-lg">
              {recommendation.warnings.map((w, i) => (
                <p key={i} className="text-[11px] text-amber-700 dark:text-amber-400">⚠ {w}</p>
              ))}
            </div>
          )}

          {/* Recommendation Output */}
          <div className="p-3 bg-background rounded-lg border border-border-subtle">
            <div className="flex items-center gap-2 mb-2">
              <h4 className="text-xs font-bold text-foreground" style={{ fontFamily: 'var(--font-display)' }}>
                Recommended Settings
              </h4>
              <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${confColor} bg-opacity-10 ${
                isCalibrated
                  ? 'bg-green-100 dark:bg-green-900/30'
                  : recommendation.falcon.confidence === 'estimated'
                    ? 'bg-blue-100 dark:bg-blue-900/30'
                    : 'bg-amber-100 dark:bg-amber-900/30'
              }`}>
                {confLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {/* Falcon */}
              <div className="p-2 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/50">
                <p className="font-semibold text-blue-700 dark:text-blue-300 text-[10px] mb-1">{isCalibrated ? 'Falcon recommended' : 'Falcon starting range'}</p>
                <div className="space-y-0.5 text-[11px] text-blue-600 dark:text-blue-400">
                  <p>Power: {formatRange(recommendation.falcon.power_range, recommendation.falcon.power_percent, '%')}</p>
                  <p>Speed: {formatRange(recommendation.falcon.speed_range, recommendation.falcon.speed_mm_min, 'mm/min')}</p>
                  <p>Passes: {recommendation.falcon.passes_range
                    ? `${recommendation.falcon.passes_range[0]}–${recommendation.falcon.passes_range[1]}`
                    : recommendation.falcon.passes}</p>
                </div>
              </div>

              {/* General */}
              <div className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50">
                <p className="font-semibold text-emerald-700 dark:text-emerald-300 text-[10px] mb-1">{isCalibrated ? 'General recommended' : 'General laser starting range'}</p>
                <div className="space-y-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                  <p>Power: {formatRange(recommendation.general.power_range, recommendation.general.power_percent, '%')}</p>
                  <p>Speed: {formatRange(recommendation.general.speed_range, recommendation.general.speed_mm_min, 'mm/min')}</p>
                  <p>Passes: {recommendation.general.passes_range
                    ? `${recommendation.general.passes_range[0]}–${recommendation.general.passes_range[1]}`
                    : recommendation.general.passes}</p>
                </div>
              </div>
            </div>

            {recommendation.falcon.notes && (
              <p className="text-[10px] text-text-muted mt-2 italic">{recommendation.falcon.notes}</p>
            )}
          </div>

          <p className="text-[10px] text-text-muted italic">
            All values are starting suggestions. Always test on scrap material. Speed in mm/min, power in %, passes as count.
          </p>
        </div>
      )}
    </div>
  );
}
