import type { Point } from '../../svg-path';
import { distance } from '../../svg-path';
import { STITCH, JUMP, TRIM } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';

function isFinitePoint(p: Point): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

export class OutlineOnlyElement implements StitchElement {
  type = 'outline-only';
  routeRunsIndependently = true;

  constructor(public polylines: Point[][], public color: string) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    const outerContours = this.classifyContours();
    if (outerContours.length === 0) return [];

    const stitches: Stitch[] = [];
    const len = Math.max(0.5, settings.runningStitchLength);

    for (let ci = 0; ci < outerContours.length; ci++) {
      const contour = outerContours[ci];
      if (contour.length < 2) continue;

      const start = contour[0];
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

      // Compute total length for even distribution
      let totalLen = 0;
      for (let i = 1; i < contour.length; i++) {
        if (!isFinitePoint(contour[i]) || !isFinitePoint(contour[i - 1])) continue;
        totalLen += distance(contour[i - 1], contour[i]);
      }

      if (totalLen < 0.001) continue;

      const numStitches = Math.ceil(totalLen / len);
      const evenLen = totalLen / numStitches;

      let accumulated = 0;
      let nextThreshold = evenLen;

      for (let i = 1; i < contour.length; i++) {
        const prev = contour[i - 1];
        const curr = contour[i];
        if (!isFinitePoint(prev) || !isFinitePoint(curr)) continue;

        const segLen = distance(prev, curr);
        if (segLen < 0.001) continue;

        const dx = (curr.x - prev.x) / segLen;
        const dy = (curr.y - prev.y) / segLen;
        const segStart = accumulated;

        while (nextThreshold <= accumulated + segLen + 0.0001) {
          const offset = nextThreshold - segStart;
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
      }

      // Always stitch the endpoint
      const last = contour[contour.length - 1];
      if (isFinitePoint(last)) {
        const prevStitch = stitches[stitches.length - 1];
        if (!prevStitch || distance(prevStitch, last) > 0.1) {
          stitches.push({ x: last.x, y: last.y, cmd: STITCH });
        }
      }
    }

    // Final validation: reject any non-finite coordinates
    return stitches.filter(s => Number.isFinite(s.x) && Number.isFinite(s.y));
  }

  private classifyContours(): Point[][] {
    if (this.polylines.length === 0) return [];

    const MIN_PERIMETER = 3;
    // Drop banner-shaped / wavy-banner polylines that are the outer
    // silhouette of cursive script text in the source image. Two signals,
    // either of which is enough to drop:
    //
    //  * BBOX aspect ratio ≥ 4 — straight banner shape (e.g. 80×20mm).
    //  * Intricacy = perimeter² / (16 × bbox_area) ≥ 3 — wavy/concave shape
    //    whose perimeter is much longer than a compact polygon of the same
    //    bbox area. Cursive script wraps around connected letterforms and
    //    consistently lands in this regime; compact logo silhouettes do not.
    //
    // Only applied to LARGE polylines so genuinely small thin features
    // (e.g. a thin pole inside a logo) render normally.
    const BANNER_ASPECT_RATIO = 4;
    const BANNER_INTRICACY = 3;
    const BANNER_MIN_PERIMETER = 20;

    const result: Point[][] = [];
    for (const pl of this.polylines) {
      if (pl.length < 2) continue;
      let perimeter = 0;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < pl.length; i++) {
        if (i > 0) perimeter += distance(pl[i - 1], pl[i]);
        const p = pl[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      if (perimeter < MIN_PERIMETER) continue;

      const w = Math.max(0.001, maxX - minX);
      const h = Math.max(0.001, maxY - minY);
      const aspectRatio = Math.max(w, h) / Math.min(w, h);
      const intricacy = (perimeter * perimeter) / (16 * w * h);
      const looksLikeBanner = perimeter >= BANNER_MIN_PERIMETER
        && (aspectRatio >= BANNER_ASPECT_RATIO || intricacy >= BANNER_INTRICACY);
      if (looksLikeBanner) continue;

      result.push(pl);
    }

    return result;
  }
}
