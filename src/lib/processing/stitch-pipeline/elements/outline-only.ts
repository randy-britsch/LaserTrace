import type { Point } from '../../svg-path';
import { distance } from '../../svg-path';
import { STITCH, JUMP, TRIM } from '../types';
import type { Stitch, StitchElement, EmbroiderySettings } from '../types';

// Shoelace formula: positive area = clockwise in screen coords (Y-down) = outer contour
function signedArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length - 1; i++) {
    area += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
  }
  return area * 0.5;
}

function isFinitePoint(p: Point): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function contourCentroid(points: Point[]): Point {
  let cx = 0, cy = 0;
  for (const p of points) { cx += p.x; cy += p.y; }
  const n = points.length || 1;
  return { x: cx / n, y: cy / n };
}

function pointInContour(pt: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    if ((polygon[i].y > pt.y) !== (polygon[j].y > pt.y) &&
        pt.x < (polygon[j].x - polygon[i].x) * (pt.y - polygon[i].y) / (polygon[j].y - polygon[i].y) + polygon[i].x) {
      inside = !inside;
    }
  }
  return inside;
}

export class OutlineOnlyElement implements StitchElement {
  type = 'outline-only';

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
        stitches.push({ x: start.x, y: start.y, cmd: TRIM });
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

    const openLines: Point[][] = [];
    const closedContours: { points: Point[]; absArea: number }[] = [];

    for (const pl of this.polylines) {
      if (pl.length < 3) {
        if (pl.length >= 2) openLines.push(pl);
        continue;
      }
      closedContours.push({ points: pl, absArea: Math.abs(signedArea(pl)) });
    }

    if (closedContours.length === 0) return openLines;
    if (closedContours.length === 1) return [closedContours[0].points, ...openLines];

    // Use containment + even-odd depth to classify outers vs holes.
    // Potrace doesn't guarantee consistent winding, so signed area alone
    // can't distinguish them. A contour whose centroid is inside an odd
    // number of larger contours is a hole.
    closedContours.sort((a, b) => b.absArea - a.absArea);

    const depths: number[] = [];
    for (let i = 0; i < closedContours.length; i++) {
      const center = contourCentroid(closedContours[i].points);
      let depth = 0;
      for (let j = 0; j < i; j++) {
        if (pointInContour(center, closedContours[j].points)) {
          depth++;
        }
      }
      depths.push(depth);
    }

    const containsChild = new Array(closedContours.length).fill(false);
    for (let i = 0; i < closedContours.length; i++) {
      for (let j = i + 1; j < closedContours.length; j++) {
        const center = contourCentroid(closedContours[j].points);
        if (pointInContour(center, closedContours[i].points)) {
          containsChild[i] = true;
          break;
        }
      }
    }

    const result: Point[][] = [];
    for (let i = 0; i < closedContours.length; i++) {
      if (depths[i] % 2 === 1 || !containsChild[i]) {
        result.push(closedContours[i].points);
      }
    }

    return [...result, ...openLines];
  }
}
