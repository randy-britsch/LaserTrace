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
 * intervals along the longer rail. Implementation mirrors Ink/Stitch's
 * `plot_points_on_rails` for the basic (no-rung) case.
 *
 * For each anchor on the longer rail, we project onto the shorter rail by
 * arc-length proportion. A stitch is emitted that crosses from one rail to
 * the other, alternating direction so successive stitches share one
 * endpoint with the previous (the typical satin needle path).
 */
export function generateSatinColumn(
  rails: RailsAndRungs,
  params: SatinParams,
): Vec2[] {
  const [railA, railB] = rails.rails;
  if (railA.length < 2 || railB.length < 2) return [];

  const lenA = polylineLength(railA);
  const lenB = polylineLength(railB);
  const refLen = Math.max(lenA, lenB);
  if (refLen < 1e-9) return [];

  const stepCount = Math.max(2, Math.round(refLen / params.zigzagSpacing));
  const out: Vec2[] = [];
  let onA = true;
  for (let i = 0; i <= stepCount; i++) {
    const t = i / stepCount;
    const pA = pointAtFraction(railA, t);
    const pB = pointAtFraction(railB, t);
    out.push(onA ? pA : pB);
    onA = !onA;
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
