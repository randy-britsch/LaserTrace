'use client';

import { useMemo } from 'react';
import { generateLightBurnProject } from '@/lib/lightburn-export';
import type { LaserSetupInputs, RefinedRecommendation } from '@/lib/types';
import { generateDeepReliefLayers } from '@/lib/types';
import { generateLayerRecommendations } from '@/lib/laser-recommender';

interface LightBurnExportProps {
  svgContent: string | null;
  laserInputs: LaserSetupInputs;
  layerCount: number;
  fileName?: string;
}

export default function LightBurnExport({ svgContent, laserInputs, layerCount, fileName }: LightBurnExportProps) {
  const layerRecs = useMemo(() => {
    return generateLayerRecommendations(laserInputs, layerCount);
  }, [laserInputs, layerCount]);

  const hasWizardInput = laserInputs.material !== 'unknown' || laserInputs.laserType !== 'unknown';
  const isFalcon = laserInputs.laserType === 'falcon' || laserInputs.laserType === 'falcon2' || laserInputs.laserType === 'falcon2pro';

  const handleDownload = (profile: 'falcon' | 'general') => {
    if (!svgContent) return;

    const layerDefs = generateDeepReliefLayers(layerCount);

    // Build per-layer recommendation arrays
    const falconRecs = layerDefs.map((l, i) => {
      if (hasWizardInput && layerRecs[i]) return layerRecs[i].falcon;
      return l.falcon;
    });
    const generalRecs = layerDefs.map((l, i) => {
      if (hasWizardInput && layerRecs[i]) return layerRecs[i].general;
      return l.general;
    });

    const xml = generateLightBurnProject({
      svgContent,
      falconRecs,
      generalRecs,
      profile,
      fileName: fileName || 'engraving',
    });

    const blob = new Blob([xml], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName || 'engraving'}-${profile}.lbrn2`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!svgContent) return null;

  const confidence = hasWizardInput ? (layerRecs[0]?.falcon?.confidence ?? 'reference_only') : 'reference_only';
  const confLabel = confidence === 'calibrated' ? 'Calibrated' : confidence === 'estimated' ? 'Estimated' : 'Reference';
  const confColor = confidence === 'calibrated'
    ? 'text-green-600 dark:text-green-400'
    : confidence === 'estimated'
      ? 'text-blue-500 dark:text-blue-400'
      : 'text-gray-500 dark:text-gray-400';

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="flex gap-1.5 w-full">
        {isFalcon ? (
          <button
            onClick={() => handleDownload('falcon')}
            className="btn-lift flex-1 px-3 sm:px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm"
            aria-label="Download LightBurn project with Falcon settings"
          >
            ⬇ LightBurn (.lbrn2)
          </button>
        ) : (
          <button
            onClick={() => handleDownload('general')}
            className="btn-lift flex-1 px-3 sm:px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm"
            aria-label="Download LightBurn project"
          >
            ⬇ LightBurn (.lbrn2)
          </button>
        )}
      </div>
      <span className="text-[10px] text-text-muted text-center leading-tight">
        Layers pre-configured<br />
        <span className={confColor}>{confLabel}</span> settings
      </span>
    </div>
  );
}
