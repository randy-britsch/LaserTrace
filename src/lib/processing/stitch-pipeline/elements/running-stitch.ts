import type { Point } from '../../svg-path';
import { distance } from '../../svg-path';
import { STITCH, JUMP, TRIM } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';
import { autorouteRunningStitchPolylines } from '../running-stitch-autoroute';

const MIN_SAFE_STITCH_LENGTH_MM = 0.5;
const MIN_SAFE_CHORD_LENGTH_MM = 0.45;
const MAX_STRAIGHT_VERTEX_COSINE = Math.cos(15 * Math.PI / 180);

function isFinitePoint(p: Point): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

export interface RunningStitchDigitizeOptions {
  experimentalCycleAware?: boolean;
  experimentalLimitedRetrace?: boolean;
  experimentalPreferCorners?: boolean;
  minimumCornerAngleDegrees?: number;
  experimentalComponentRouting?: boolean;
  experimentalMaxSewnGapMm?: number;
}

export class RunningStitchElement implements StitchElement {
  type = 'running-stitch';
  routeRunsIndependently = true;
  autorouteRunningStitch = true;

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings, options: RunningStitchDigitizeOptions = {}): Stitch[] {
    const cornerAngle = options.minimumCornerAngleDegrees ?? 15;
    if (options.experimentalPreferCorners && (!Number.isFinite(cornerAngle) || cornerAngle < 0 || cornerAngle > 180)) {
      throw new Error('Corner preservation requires an angle between 0 and 180 degrees.');
    }
    const cornerCosine = options.experimentalPreferCorners ? Math.cos(cornerAngle * Math.PI / 180) : MAX_STRAIGHT_VERTEX_COSINE;
    const stitches: Stitch[] = [];
    const regularSamples = new WeakSet<Stitch>();
    const tinyRunSamples = new WeakSet<Stitch>();
    const len = Math.max(MIN_SAFE_STITCH_LENGTH_MM, settings.runningStitchLength);
    if (options.experimentalMaxSewnGapMm !== undefined && !options.experimentalComponentRouting) {
      throw new Error('A sewn-gap limit requires experimental component routing.');
    }
    const routedPolylines = autorouteRunningStitchPolylines(this.polylines, {
      strategy: options.experimentalLimitedRetrace ? 'experimental-limited-retrace'
        : options.experimentalCycleAware ? 'experimental-cycle-aware' : 'legacy',
      experimentalComponentRouting: options.experimentalComponentRouting
        ? { maxSewnGapMm: options.experimentalMaxSewnGapMm ?? 3 }
        : undefined,
    });

    for (let pi = 0; pi < routedPolylines.length; pi++) {
      const pl = routedPolylines[pi];
      if (pl.length < 2) continue;

      const start = pl[0];
      if (!isFinitePoint(start)) continue;

      if (stitches.length > 0) {
        const prev = stitches[stitches.length - 1];
        const jumpDist = Math.sqrt((start.x - prev.x) ** 2 + (start.y - prev.y) ** 2);
        const trimGapMm = settings.artworkStyle === 'cartoon_render' ? 10 : 7;
        if (jumpDist > trimGapMm * Math.max(1, settings.stitchScaleCompensation ?? 1)) {
          stitches.push({ x: start.x, y: start.y, cmd: TRIM });
        }
        stitches.push({ x: start.x, y: start.y, cmd: JUMP });
      }

      stitches.push({ x: start.x, y: start.y, cmd: STITCH });

      // Compute total polyline length for even distribution
      let totalLen = 0;
      for (let i = 1; i < pl.length; i++) {
        if (!isFinitePoint(pl[i]) || !isFinitePoint(pl[i - 1])) continue;
        totalLen += distance(pl[i - 1], pl[i]);
      }

      if (totalLen < 0.001) continue;

      const scale = Math.max(1, settings.stitchScaleCompensation ?? 1);
      if (options.experimentalComponentRouting && totalLen < MIN_SAFE_STITCH_LENGTH_MM * scale) {
        for (const point of pl.slice(1)) {
          if (!isFinitePoint(point) || distance(stitches[stitches.length - 1], point) <= 1e-8) continue;
          const sample = { x: point.x, y: point.y, cmd: STITCH };
          stitches.push(sample);
          tinyRunSamples.add(sample);
        }
        continue;
      }

      // Ink/Stitch even distribution: divide total by ceil(total/stitchLength)
      const desiredStitches = Math.ceil(totalLen / len);
      const maxSafeStitches = Math.max(1, Math.floor(totalLen / MIN_SAFE_STITCH_LENGTH_MM));
      const numStitches = Math.min(desiredStitches, maxSafeStitches);
      const evenLen = totalLen / numStitches;

      let accumulated = 0;
      let nextThreshold = evenLen;

      for (let i = 1; i < pl.length; i++) {
        const prev = pl[i - 1];
        const curr = pl[i];
        if (!isFinitePoint(prev) || !isFinitePoint(curr)) continue;

        const segLen = distance(prev, curr);
        if (segLen < 0.001) continue;

        const dx = (curr.x - prev.x) / segLen;
        const dy = (curr.y - prev.y) / segLen;

        const segStart = accumulated;

        while (nextThreshold <= accumulated + segLen + 0.0001) {
          const offset = nextThreshold - segStart;
          // Clamp offset within segment bounds
          if (offset > 0 && offset <= segLen) {
            const x = prev.x + dx * offset;
            const y = prev.y + dy * offset;
            if (Number.isFinite(x) && Number.isFinite(y)) {
              const sample = { x, y, cmd: STITCH };
              stitches.push(sample);
              if (options.experimentalPreferCorners) regularSamples.add(sample);
            }
          }
          nextThreshold += evenLen;
        }

        accumulated += segLen;

        const next = pl[i + 1];
        const incomingLength = distance(prev, curr);
        const outgoingLength = next && isFinitePoint(next) ? distance(curr, next) : 0;
        const directionCosine = outgoingLength > 0
          ? ((curr.x - prev.x) * (next.x - curr.x) + (curr.y - prev.y) * (next.y - curr.y))
            / (incomingLength * outgoingLength)
          : 1;
        const isMeaningfulCorner = outgoingLength > 0 && directionCosine < cornerCosine;
        if (isMeaningfulCorner) {
          const previousStitch = stitches[stitches.length - 1];
          if (!previousStitch || (options.experimentalPreferCorners
            ? distance(previousStitch, curr) > 1e-8
            : distance(previousStitch, curr) >= MIN_SAFE_CHORD_LENGTH_MM)) {
            stitches.push({ x: curr.x, y: curr.y, cmd: STITCH });
          }
        }
      }

      // Always stitch the endpoint
      const last = pl[pl.length - 1];
      if (isFinitePoint(last)) {
        const prevStitch = stitches[stitches.length - 1];
        if (!prevStitch || (options.experimentalPreferCorners
          ? distance(prevStitch, last) > 1e-8
          : distance(prevStitch, last) >= MIN_SAFE_STITCH_LENGTH_MM)) {
          stitches.push({ x: last.x, y: last.y, cmd: STITCH });
        }
      }
    }

    const finite = stitches.filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
    if (options.experimentalPreferCorners) {
      const result: Stitch[] = [];
      for (const stitch of finite) {
        const previous = result[result.length - 1];
        if (stitch.cmd !== STITCH || previous?.cmd !== STITCH || tinyRunSamples.has(stitch)
          || distance(previous, stitch) >= MIN_SAFE_CHORD_LENGTH_MM) {
          result.push(stitch);
        } else if (!regularSamples.has(stitch)) {
          const before = result[result.length - 2];
          if (regularSamples.has(previous) && (!before || before.cmd !== STITCH || distance(before, stitch) >= MIN_SAFE_CHORD_LENGTH_MM)) {
            result[result.length - 1] = stitch;
          }
        }
      }
      return result;
    }

    return finite
      .filter((stitch, index, allStitches) => {
        if (stitch.cmd !== STITCH || index === 0 || tinyRunSamples.has(stitch)) return true;
        const previous = allStitches[index - 1];
        if (previous.cmd !== STITCH) return true;
        return distance(previous, stitch) >= MIN_SAFE_CHORD_LENGTH_MM;
      });
  }
}
