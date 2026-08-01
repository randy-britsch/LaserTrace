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

export class RunningStitchElement implements StitchElement {
  type = 'running-stitch';
  routeRunsIndependently = true;
  autorouteRunningStitch = true;

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const stitches: Stitch[] = [];
    const len = Math.max(MIN_SAFE_STITCH_LENGTH_MM, settings.runningStitchLength);
    const routedPolylines = autorouteRunningStitchPolylines(this.polylines);

    for (let pi = 0; pi < routedPolylines.length; pi++) {
      const pl = routedPolylines[pi];
      if (pl.length < 2) continue;

      const start = pl[0];
      if (!isFinitePoint(start)) continue;

      if (stitches.length > 0) {
        const prev = stitches[stitches.length - 1];
        const jumpDist = Math.sqrt((start.x - prev.x) ** 2 + (start.y - prev.y) ** 2);
        if (jumpDist > 7) {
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
              stitches.push({ x, y, cmd: STITCH });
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
        const isMeaningfulCorner = outgoingLength > 0 && directionCosine < MAX_STRAIGHT_VERTEX_COSINE;
        if (isMeaningfulCorner) {
          const previousStitch = stitches[stitches.length - 1];
          if (!previousStitch || distance(previousStitch, curr) >= MIN_SAFE_CHORD_LENGTH_MM) {
            stitches.push({ x: curr.x, y: curr.y, cmd: STITCH });
          }
        }
      }

      // Always stitch the endpoint
      const last = pl[pl.length - 1];
      if (isFinitePoint(last)) {
        const prevStitch = stitches[stitches.length - 1];
        if (!prevStitch || distance(prevStitch, last) >= MIN_SAFE_STITCH_LENGTH_MM) {
          stitches.push({ x: last.x, y: last.y, cmd: STITCH });
        }
      }
    }

    return stitches
      .filter(s => Number.isFinite(s.x) && Number.isFinite(s.y))
      .filter((stitch, index, allStitches) => {
        if (stitch.cmd !== STITCH || index === 0) return true;
        const previous = allStitches[index - 1];
        if (previous.cmd !== STITCH) return true;
        return distance(previous, stitch) >= MIN_SAFE_CHORD_LENGTH_MM;
      });
  }
}

export class TrimmedRunningStitchElement extends RunningStitchElement {
  constructor(polylines: Point[][], color: string, private trimJumpDistance: number) {
    super(polylines, color);
  }

  digitize(settings: EmbroiderySettings): Stitch[] {
    const stitches = super.digitize(settings);
    return stitches.flatMap((stitch, index) => {
      if (stitch.cmd !== JUMP || stitches[index - 1]?.cmd === TRIM) return [stitch];
      const previous = stitches[index - 1];
      const jumpDistance = previous ? distance(previous, stitch) : 0;
      return jumpDistance > this.trimJumpDistance
        ? [{ x: stitch.x, y: stitch.y, cmd: TRIM }, stitch]
        : [stitch];
    });
  }
}
