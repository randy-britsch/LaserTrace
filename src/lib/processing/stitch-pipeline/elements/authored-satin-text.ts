import { generateRunningStitch, generateSatinColumn } from '../../../embroidery-v2/stitch-generators';
import { defaultRunningParams, defaultSatinParams } from '../../../embroidery-v2/ir';
import type { Point } from '../../svg-path';
import { RunningStitchElement } from './running-stitch';
import { JUMP, STITCH, TRIM, type EmbroiderySettings, type Stitch, type StitchElement } from '../types';

const MAX_SATIN_STITCH_LENGTH = 4;
const PHASE_DIRECT_BRIDGE_MAX = 2.25;
const AUTHORED_SATIN_TEXT_DIRECT_BRIDGE_MAX = 2.25;
const AUTHORED_RUNNING_TEXT_DIRECT_BRIDGE_MAX = 2.25;
const AUTHORED_TEXT_MIN_SATIN_SPACING = 0.2;
// Keep standard lettering near the normal satin density used by Ink/Stitch.
// A 0.25 mm cap multiplies stitch counts on larger script captions without
// improving coverage enough to justify the slower, heavier machine file.
const AUTHORED_TEXT_MAX_SATIN_SPACING = 0.4;

export interface SatinTextRoutingOptions {
  preserveSequence?: boolean;
  reversible?: boolean;
  alternateRailOrder?: boolean;
}

export class AuthoredSatinTextElement implements StitchElement {
  type = 'authored-satin-text';
  preserveSequence: boolean;
  reversible?: boolean;
  private alternateRailOrder: boolean;
  directBridgeMaxMm = AUTHORED_SATIN_TEXT_DIRECT_BRIDGE_MAX;

  constructor(
    public polylines: Point[][],
    public color: string,
    public routeGroupKey: string,
    private spacingMm?: number,
    private centerWalkUnderlayStitchLengthMm?: number,
    routing: SatinTextRoutingOptions = {},
  ) {
    this.preserveSequence = routing.preserveSequence ?? true;
    this.reversible = routing.reversible ?? true;
    this.alternateRailOrder = routing.alternateRailOrder ?? false;
  }

  digitize(settings: EmbroiderySettings): Stitch[] {
    return this.digitizeWithRailOrder(settings, false);
  }

  digitizeVariants(settings: EmbroiderySettings): Stitch[][] {
    const defaultRoute = this.digitize(settings);
    if (!this.alternateRailOrder) return [defaultRoute];
    return [defaultRoute, this.digitizeWithRailOrder(settings, true)];
  }

  private digitizeWithRailOrder(settings: EmbroiderySettings, swapRails: boolean): Stitch[] {
    const railA = this.polylines[swapRails ? 1 : 0];
    const railB = this.polylines[swapRails ? 0 : 1];
    if (!railA || !railB || railA.length < 2 || railB.length < 2) return [];

    // Keep lettering dense enough to close thin satin columns while honoring
    // the native spacing from each font asset whenever it is machine-safe.
    const topSpacing = Math.min(
      AUTHORED_TEXT_MAX_SATIN_SPACING,
      Math.max(AUTHORED_TEXT_MIN_SATIN_SPACING, this.spacingMm ?? settings.rowSpacing),
    );
    const params = { ...defaultSatinParams(), zigzagSpacing: topSpacing };
    let top = generateSatinColumn({ rails: [railA, railB], rungs: this.polylines.slice(2) }, params);

    const stitches: Stitch[] = [];
    const underlayType = settings.underlayType
      ?? (settings.fillMethod === 'tatami_underlay' ? 'perpendicular' : 'center_run');
    if (this.centerWalkUnderlayStitchLengthMm && underlayType !== 'none') {
      const center = top.flatMap((point, index) => index % 2 === 0 && top[index + 1]
        ? [{ x: (point.x + top[index + 1].x) / 2, y: (point.y + top[index + 1].y) / 2 }]
        : []);
      const underlayPath = underlayType === 'center_run'
        ? center
        : underlayType === 'edge_run' || underlayType === 'contour'
          ? [...railA, ...railB.slice().reverse()]
          : top.filter((_, index) => index % (underlayType === 'perpendicular' ? 4 : 2) === 0);
      const underlay = generateRunningStitch(underlayPath, {
        ...defaultRunningParams(),
        stitchLengthMm: this.centerWalkUnderlayStitchLengthMm,
      });
      appendPhase(stitches, underlay.map(point => ({ ...point, cmd: STITCH })));
      const underlayEnd = underlay[underlay.length - 1];
      if (
        underlayEnd
        && top.length > 1
        && Math.hypot(underlayEnd.x - top[top.length - 1].x, underlayEnd.y - top[top.length - 1].y)
          < Math.hypot(underlayEnd.x - top[0].x, underlayEnd.y - top[0].y)
      ) {
        top = top.slice().reverse();
      }
    }
    const exitCenter = nearestRungMidpoint(top[top.length - 1], this.polylines.slice(2));
    if (exitCenter && top.length > 0) {
      const last = top[top.length - 1];
      const gap = Math.hypot(exitCenter.x - last.x, exitCenter.y - last.y);
      if (gap > 1e-6 && gap <= PHASE_DIRECT_BRIDGE_MAX) {
        top.push(exitCenter);
      }
    }
    appendPhase(stitches, top.map(point => ({ ...point, cmd: STITCH })));
    return splitLongStitches(stitches, MAX_SATIN_STITCH_LENGTH);
  }
}

function nearestRungMidpoint(point: Point | undefined, rungs: Point[][]): Point | undefined {
  if (!point) return undefined;
  let nearest: Point | undefined;
  let nearestDistance = Infinity;
  for (const rung of rungs) {
    if (rung.length < 2) continue;
    const first = rung[0];
    const last = rung[rung.length - 1];
    const midpoint = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
    const distance = Math.hypot(midpoint.x - point.x, midpoint.y - point.y);
    if (distance < nearestDistance) {
      nearest = midpoint;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function appendPhase(stitches: Stitch[], phase: Stitch[]): void {
  if (phase.length === 0) return;
  const previous = stitches[stitches.length - 1];
  const first = phase[0];
  if (previous) {
    const gap = Math.hypot(first.x - previous.x, first.y - previous.y);
    if (gap > PHASE_DIRECT_BRIDGE_MAX) {
      stitches.push({ x: previous.x, y: previous.y, cmd: TRIM });
      stitches.push({ x: first.x, y: first.y, cmd: JUMP });
    }
  }
  stitches.push(...phase);
}

function splitLongStitches(stitches: Stitch[], maxLength: number): Stitch[] {
  const result: Stitch[] = [];
  for (const stitch of stitches) {
    const previous = result[result.length - 1];
    if (previous?.cmd === STITCH && stitch.cmd === STITCH) {
      const distance = Math.hypot(stitch.x - previous.x, stitch.y - previous.y);
      const segments = Math.ceil(distance / maxLength);
      for (let segment = 1; segment < segments; segment++) {
        const fraction = segment / segments;
        result.push({
          x: previous.x + (stitch.x - previous.x) * fraction,
          y: previous.y + (stitch.y - previous.y) * fraction,
          cmd: STITCH,
        });
      }
    }
    result.push(stitch);
  }
  return result;
}

export class AuthoredRunningTextElement implements StitchElement {
  type = 'authored-running-text';
  preserveSequence = false;
  reversible = true;
  routeRunsIndependently = true;
  directBridgeMaxMm = AUTHORED_RUNNING_TEXT_DIRECT_BRIDGE_MAX;

  constructor(
    public polylines: Point[][],
    public color: string,
    public routeGroupKey: string,
    private stitchLengthMm?: number,
  ) {}

  digitize(settings: EmbroiderySettings): Stitch[] {
    return new RunningStitchElement(this.polylines, this.color).digitize({
      ...settings,
      runningStitchLength: this.stitchLengthMm ?? Math.max(1.5, settings.runningStitchLength),
    });
  }
}
