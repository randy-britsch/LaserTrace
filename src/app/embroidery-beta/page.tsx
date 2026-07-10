import fs from 'node:fs';
import path from 'node:path';
import LogoFlatBetaHarness from '@/components/embroidery/LogoFlatBetaHarness';
import {
  deriveLogoFlatBetaVerdict,
  type BetaHarnessVerdict,
} from '@/lib/embroidery/beta-harness-gate';
import type { ManualQaGuardSummary } from '@/lib/embroidery/manual-qa-guard-summary';
import type { ManualQaGuardTrendDiff } from '@/lib/embroidery/manual-qa-guard-trend';

export const dynamic = 'force-dynamic';

/**
 * Read the latest decision-matrix inputs (guard summary + trend diff) from the
 * manual-qa artifact directory and derive the canonical logo-flat beta verdict.
 *
 * This only reads governance artifacts to display the gate; it does not run or
 * change any embroidery behavior path. If artifacts are missing it returns
 * `unknown`, which keeps opt-in export disabled.
 */
function readLogoFlatBetaVerdict(): BetaHarnessVerdict {
  try {
    const dir = path.resolve('test-results', 'manual-qa');
    const files = fs.readdirSync(dir);
    const latest = (prefix: string): string | null => {
      // Match only the JSON artifacts so a prefix like `qa-guard-trend-` does not
      // also pick up the `.txt` digest/report files (which would fail JSON.parse).
      const matches = files.filter((file) => file.startsWith(prefix) && file.endsWith('.json')).sort();
      return matches.length > 0 ? path.join(dir, matches[matches.length - 1]) : null;
    };

    const summaryPath = latest('qa-guard-summary-');
    const trendPath = latest('qa-guard-trend-');
    if (!summaryPath || !trendPath) return 'unknown';

    const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8')) as ManualQaGuardSummary;
    const diff = JSON.parse(fs.readFileSync(trendPath, 'utf8')) as ManualQaGuardTrendDiff;
    return deriveLogoFlatBetaVerdict({ summary, diff });
  } catch {
    return 'unknown';
  }
}

export default function EmbroideryBetaPage() {
  const logoFlatVerdict = readLogoFlatBetaVerdict();

  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: '2rem' }}>
      <h1>Embroidery beta harness</h1>
      <p>
        This is an opt-in, diagnostic-first beta harness for logo-flat conversions. It reuses the existing
        modern pipeline (analyze → prepare → compare) and the canonical family beta gate. It is not a new
        conversion engine and does not change the default export path.
      </p>
      <LogoFlatBetaHarness logoFlatVerdict={logoFlatVerdict} />
    </main>
  );
}
