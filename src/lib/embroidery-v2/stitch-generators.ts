/**
 * Running stitch + satin column generators (M4).
 *
 * Both produce arrays of `Vec2` points in mm world frame, ready for the
 * planner to splice into the StitchPlan.
 */

import type { Polyline, RailsAndRungs, RunningParams, SatinParams, Vec2 } from './ir';

// ─── Running stitch ────────────────────────────────────────────────────────

/**
 * Resample an open polyline at `stitchLengthMm` spacing. Bean-stitch repeats
 * are emitted as forward-back-forward pairs along each segment so the
 * machine triple-stitches without lifting.
 */
export function generateRunningStitch(
  polyline: Polyline,
  params: RunningParams,
): Vec2[] {
  if (polyline.length < 2) return [];
  const base = resamplePolyline(polyline, params.stitchLengthMm);
  if (params.beanRepeats <= 1) return base;

  // Bean-stitch: between each pair of points emit
  //   p0 → p1 → p0 → p1 → ... (beanRepeats × p1)
  // This puts beanRepeats threads on top of every nominal stitch segment.
  const out: Vec2[] = [base[0]];
  for (let i = 1; i < base.length; i++) {
    const a = base[i - 1];
    const b = base[i];
    for (let k = 0; k < params.beanRepeats; k++) {
      out.push(b);
      if (k + 1 < params.beanRepeats) out.push(a);
    }
  }
  return out;
}

// ─── Satin column ──────────────────────────────────────────────────────────

/**
 * Walk two rails in lockstep, dropping zig-zag stitches at `zigzagSpacing`
 * intervals along the longer rail. Rungs divide curved columns into sections
 * so each section advances both rails with an equal number of stitches.
 *
 * For each anchor on the longer rail, we project onto the shorter rail by
 * arc-length proportion. Alternating rail endpoints form the typical
 * edge-to-edge satin needle path without walking along either rail.
 */
export function generateSatinColumn(
  rails: RailsAndRungs,
  params: SatinParams,
): Vec2[] {
  const railA = rails.rails[0];
  let railB = rails.rails[1];
  if (railA.length < 2 || railB.length < 2) return [];

  const sameDirectionCost = distance(railA[0], railB[0])
    + distance(railA[railA.length - 1], railB[railB.length - 1]);
  const oppositeDirectionCost = distance(railA[0], railB[railB.length - 1])
    + distance(railA[railA.length - 1], railB[0]);
  if (oppositeDirectionCost < sameDirectionCost) railB = railB.slice().reverse();

  const lenA = polylineLength(railA);
  const lenB = polylineLength(railB);
  const refLen = Math.max(lenA, lenB);
  if (refLen < 1e-9) return [];

  const boundaries = rungBoundaries(railA, railB, rails.rungs);
  const anchors: Array<[number, number]> = [];
  for (let section = 1; section < boundaries.length; section++) {
    const [startA, startB] = boundaries[section - 1];
    const [endA, endB] = boundaries[section];
    const sectionLength = Math.max((endA - startA) * lenA, (endB - startB) * lenB);
    const stepCount = Math.max(2, Math.round(sectionLength / params.zigzagSpacing));
    let previousB = startB;
    for (let step = 0; step <= stepCount; step++) {
      const fraction = step / stepCount;
      const fractionA = startA + (endA - startA) * fraction;
      const projectedB = projectFraction(railB, pointAtFraction(railA, fractionA)).fraction;
      const fractionB = step === 0
        ? startB
        : step === stepCount
          ? endB
          : Math.max(previousB, Math.min(endB, projectedB));
      anchors.push([
        fractionA,
        fractionB,
      ]);
      previousB = fractionB;
    }
  }

  const out: Vec2[] = [];
  for (const [fractionA, fractionB] of anchors) {
    const pA = pointAtFraction(railA, fractionA);
    const pB = pointAtFraction(railB, fractionB);
    out.push(pA, pB);
  }
  return out;
}

// ─── helpers ───────────────────────────────────────────────────────────────

function polylineLength(line: Polyline): number {
  let l = 0;
  for (let i = 1; i < line.length; i++) {
    l += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
  }
  return l;
}

function distance(left: Vec2, right: Vec2): number {
  return Math.hypot(right.x - left.x, right.y - left.y);
}

function rungBoundaries(
  railA: Polyline,
  railB: Polyline,
  rungs: Polyline[],
): Array<[number, number]> {
  const projected = rungs
    .filter(rung => rung.length >= 2)
    .map(rung => {
      const first = rung[0];
      const last = rung[rung.length - 1];
      const firstA = projectFraction(railA, first);
      const firstB = projectFraction(railB, first);
      const lastA = projectFraction(railA, last);
      const lastB = projectFraction(railB, last);
      return firstA.distance + lastB.distance <= lastA.distance + firstB.distance
        ? [firstA.fraction, lastB.fraction] as [number, number]
        : [lastA.fraction, firstB.fraction] as [number, number];
    })
    .sort((left, right) => left[0] + left[1] - right[0] - right[1]);

  const boundaries: Array<[number, number]> = [[0, 0]];
  for (const boundary of projected) {
    const previous = boundaries[boundaries.length - 1];
    if (
      boundary[0] > previous[0] + 1e-6
      && boundary[1] > previous[1] + 1e-6
      && boundary[0] < 1 - 1e-6
      && boundary[1] < 1 - 1e-6
    ) {
      boundaries.push(boundary);
    }
  }
  boundaries.push([1, 1]);
  return boundaries;
}

function projectFraction(line: Polyline, point: Vec2): { fraction: number; distance: number } {
  const total = polylineLength(line);
  let walked = 0;
  let bestDistance = Infinity;
  let bestWalked = 0;

  for (let index = 1; index < line.length; index++) {
    const start = line[index - 1];
    const end = line[index];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const segmentLength = Math.sqrt(lengthSquared);
    const amount = lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    const projectedX = start.x + dx * amount;
    const projectedY = start.y + dy * amount;
    const distance = Math.hypot(point.x - projectedX, point.y - projectedY);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestWalked = walked + segmentLength * amount;
    }
    walked += segmentLength;
  }

  return { fraction: total < 1e-12 ? 0 : bestWalked / total, distance: bestDistance };
}

function pointAtFraction(line: Polyline, t: number): Vec2 {
  const total = polylineLength(line);
  if (total < 1e-12) return { ...line[0] };
  const target = total * Math.max(0, Math.min(1, t));
  let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + seg >= target - 1e-12) {
      const remaining = target - acc;
      const f = seg < 1e-12 ? 0 : remaining / seg;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    acc += seg;
  }
  return { ...line[line.length - 1] };
}

function resamplePolyline(line: Vec2[], stepMm: number): Vec2[] {
  if (line.length < 2 || stepMm <= 0) return line.slice();
  const out: Vec2[] = [line[0]];
  let nextStep = stepMm; // arc-length at which the next stitch should land
  let walked = 0; // total arc-length walked so far
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 1e-12) continue;
    while (nextStep <= walked + segLen + 1e-12) {
      const f = (nextStep - walked) / segLen;
      out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
      nextStep += stepMm;
    }
    walked += segLen;
  }
  // Ensure final endpoint is included if the last stitch fell short.
  const last = line[line.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > stepMm * 0.05) {
    out.push(last);
  }
  return out;
}
