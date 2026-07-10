/**
 * LightBurn .lbrn2 Export
 *
 * Converts SVG content (with deep relief layers) into LightBurn's XML-based
 * .lbrn2 project file format. Each layer gets its own CutSetting with
 * power, speed, and passes from the laser recommendation engine.
 *
 * Speed note: LightBurn uses mm/s, our recommendations use mm/min.
 */

import type { LaserRecommendation } from './types';

// LightBurn's fixed color palette (indices 0–11 match our layer colors)
const LIGHTBURN_COLORS = [
  '#000000', '#0000FF', '#FF0000', '#00E000',
  '#FFFF00', '#FF00FF', '#00FFFF', '#80FF80',
  '#FF8000', '#00FF80', '#8080FF', '#FF80FF',
];

interface LightBurnLayer {
  /** Layer name (e.g. "Layer 1 — Light Pass") */
  name: string;
  /** Laser power 0-100% */
  power: number;
  /** Speed in mm/s */
  speedMmS: number;
  /** Number of passes */
  passes: number;
  /** Operation type: "Scan" for fill, "Cut" for line */
  type: 'Scan' | 'Cut';
  /** SVG path d-attributes for this layer */
  paths: string[];
}

/**
 * Parse SVG content into layers with path data.
 * Handles both deep relief (multi-layer) and single-layer SVGs.
 */
function parseSvgLayers(svgContent: string): { paths: string[]; label: string }[] {
  const layers: { paths: string[]; label: string }[] = [];

  // Try to find layer groups (deep relief SVGs)
  const groupRegex = /<g[^>]*id="layer-(\d+)"[^>]*inkscape:label="([^"]*)"[^>]*>([\s\S]*?)<\/g>/g;
  let match;
  while ((match = groupRegex.exec(svgContent)) !== null) {
    const label = match[2] || `Layer ${match[1]}`;
    const groupContent = match[3];
    const paths = extractPathDs(groupContent);
    if (paths.length > 0) {
      layers.push({ paths, label });
    }
  }

  // Fallback: single layer — grab all paths
  if (layers.length === 0) {
    const paths = extractPathDs(svgContent);
    if (paths.length > 0) {
      layers.push({ paths, label: 'Layer 1' });
    }
  }

  return layers;
}

/** Extract all path d-attribute values from SVG content */
function extractPathDs(content: string): string[] {
  const paths: string[] = [];
  const pathRegex = /<path[^>]*\bd="([^"]+)"[^>]*\/?>/g;
  let m;
  while ((m = pathRegex.exec(content)) !== null) {
    if (m[1].trim()) paths.push(m[1]);
  }
  return paths;
}

/** Get SVG viewBox dimensions */
function parseSvgDimensions(svgContent: string): { width: number; height: number } {
  const vbMatch = svgContent.match(/viewBox="([^"]+)"/);
  if (vbMatch) {
    const parts = vbMatch[1].split(/[\s,]+/).map(Number);
    if (parts.length >= 4) return { width: parts[2], height: parts[3] };
  }
  const wMatch = svgContent.match(/width="(\d+(?:\.\d+)?)"/);
  const hMatch = svgContent.match(/height="(\d+(?:\.\d+)?)"/);
  return {
    width: wMatch ? parseFloat(wMatch[1]) : 100,
    height: hMatch ? parseFloat(hMatch[1]) : 100,
  };
}

// ─── SVG Path → LightBurn VertList/PrimList ─────────────────────────────────

interface Point { x: number; y: number }

interface PathSegment {
  type: 'M' | 'L' | 'C' | 'Q' | 'Z';
  points: Point[];
}

/**
 * Parse SVG path d-string into segments.
 * Supports M, L, H, V, C, Q, S, Z (absolute and relative).
 */
function parseSvgPath(d: string): PathSegment[][] {
  const subpaths: PathSegment[][] = [];
  let current: PathSegment[] = [];
  let cx = 0, cy = 0;
  let startX = 0, startY = 0;

  // Tokenize: split on command letters, keeping numbers
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return subpaths;

  let i = 0;
  let cmd = '';

  function nextNum(): number {
    return i < tokens!.length ? parseFloat(tokens![i++]) : 0;
  }

  while (i < tokens.length) {
    const token = tokens[i];
    if (/[A-Za-z]/.test(token)) {
      cmd = token;
      i++;
    }

    switch (cmd) {
      case 'M': {
        if (current.length > 0) subpaths.push(current);
        current = [];
        cx = nextNum(); cy = nextNum();
        startX = cx; startY = cy;
        current.push({ type: 'M', points: [{ x: cx, y: cy }] });
        cmd = 'L'; // Subsequent coords are implicit L
        break;
      }
      case 'm': {
        if (current.length > 0) subpaths.push(current);
        current = [];
        cx += nextNum(); cy += nextNum();
        startX = cx; startY = cy;
        current.push({ type: 'M', points: [{ x: cx, y: cy }] });
        cmd = 'l';
        break;
      }
      case 'L': {
        cx = nextNum(); cy = nextNum();
        current.push({ type: 'L', points: [{ x: cx, y: cy }] });
        break;
      }
      case 'l': {
        cx += nextNum(); cy += nextNum();
        current.push({ type: 'L', points: [{ x: cx, y: cy }] });
        break;
      }
      case 'H': {
        cx = nextNum();
        current.push({ type: 'L', points: [{ x: cx, y: cy }] });
        break;
      }
      case 'h': {
        cx += nextNum();
        current.push({ type: 'L', points: [{ x: cx, y: cy }] });
        break;
      }
      case 'V': {
        cy = nextNum();
        current.push({ type: 'L', points: [{ x: cx, y: cy }] });
        break;
      }
      case 'v': {
        cy += nextNum();
        current.push({ type: 'L', points: [{ x: cx, y: cy }] });
        break;
      }
      case 'C': {
        const c1x = nextNum(), c1y = nextNum();
        const c2x = nextNum(), c2y = nextNum();
        cx = nextNum(); cy = nextNum();
        current.push({ type: 'C', points: [{ x: c1x, y: c1y }, { x: c2x, y: c2y }, { x: cx, y: cy }] });
        break;
      }
      case 'c': {
        const c1x = cx + nextNum(), c1y = cy + nextNum();
        const c2x = cx + nextNum(), c2y = cy + nextNum();
        cx += nextNum(); cy += nextNum();
        current.push({ type: 'C', points: [{ x: c1x, y: c1y }, { x: c2x, y: c2y }, { x: cx, y: cy }] });
        break;
      }
      case 'Q': {
        const qx = nextNum(), qy = nextNum();
        cx = nextNum(); cy = nextNum();
        // Convert quadratic to cubic for LightBurn
        current.push({ type: 'C', points: [{ x: qx, y: qy }, { x: qx, y: qy }, { x: cx, y: cy }] });
        break;
      }
      case 'q': {
        const qx = cx + nextNum(), qy = cy + nextNum();
        cx += nextNum(); cy += nextNum();
        current.push({ type: 'C', points: [{ x: qx, y: qy }, { x: qx, y: qy }, { x: cx, y: cy }] });
        break;
      }
      case 'S': case 's':
      case 'T': case 't':
      case 'A': case 'a': {
        // Skip unsupported commands — consume their parameters
        if (cmd === 'S' || cmd === 's') { nextNum(); nextNum(); nextNum(); nextNum(); }
        if (cmd === 'T' || cmd === 't') { nextNum(); nextNum(); }
        if (cmd === 'A' || cmd === 'a') { for (let j = 0; j < 7; j++) nextNum(); }
        break;
      }
      case 'Z':
      case 'z': {
        current.push({ type: 'Z', points: [] });
        cx = startX; cy = startY;
        break;
      }
      default:
        i++; // Skip unknown
    }
  }
  if (current.length > 0) subpaths.push(current);
  return subpaths;
}

/**
 * Convert parsed SVG path subpaths to LightBurn VertList + PrimList encoding.
 */
function subpathToLightBurn(segments: PathSegment[]): { vertList: string; primList: string } | null {
  if (segments.length < 2) return null;

  const verts: string[] = [];
  const prims: string[] = [];
  let vertIdx = 0;
  const isClosed = segments[segments.length - 1]?.type === 'Z';

  // First segment must be M
  if (segments[0].type !== 'M') return null;
  const startPt = segments[0].points[0];

  // Track previous vertex's outgoing control point
  let prevOutC0x = '1';
  let prevOutC0y = '1';

  // Process M point
  // We'll build vertices as we encounter L and C segments
  // The M point is vertex 0
  let pendingInC1x = '1';
  let pendingInC1y = '1';

  // Collect vertices from segments
  interface VertexInfo {
    x: number; y: number;
    c0x: string; c0y: string; // outgoing control (to next vertex)
    c1x: string; c1y: string; // incoming control (from prev vertex)
  }
  const vertices: VertexInfo[] = [];

  // Add the M vertex — incoming control will be set later if closed
  vertices.push({
    x: startPt.x, y: startPt.y,
    c0x: '1', c0y: '1',
    c1x: '1', c1y: '1',
  });

  const segTypes: ('L' | 'B')[] = [];

  for (let si = 1; si < segments.length; si++) {
    const seg = segments[si];
    if (seg.type === 'Z') continue;

    if (seg.type === 'L') {
      const pt = seg.points[0];
      // Previous vertex outgoing = no control (line)
      // This vertex incoming = no control (line)
      vertices.push({
        x: pt.x, y: pt.y,
        c0x: '1', c0y: '1',
        c1x: '1', c1y: '1',
      });
      segTypes.push('L');
    } else if (seg.type === 'C') {
      const [cp1, cp2, endPt] = seg.points;
      // Previous vertex outgoing control = cp1
      const prevVert = vertices[vertices.length - 1];
      prevVert.c0x = String(cp1.x);
      prevVert.c0y = String(cp1.y);

      // New vertex incoming control = cp2
      vertices.push({
        x: endPt.x, y: endPt.y,
        c0x: '1', c0y: '1',
        c1x: String(cp2.x), c1y: String(cp2.y),
      });
      segTypes.push('B');
    }
  }

  if (vertices.length < 2) return null;

  // Build VertList string
  for (const v of vertices) {
    verts.push(`V${v.x} ${v.y}c0x${v.c0x}c0y${v.c0y || '1'}c1x${v.c1x}c1y${v.c1y || '1'}`);
  }

  // Build PrimList string
  const lastIdx = vertices.length - 1;

  // Check if we can use LineClosed shorthand
  if (isClosed && segTypes.every(t => t === 'L')) {
    return {
      vertList: verts.join(''),
      primList: 'LineClosed',
    };
  }

  for (let pi = 0; pi < segTypes.length; pi++) {
    prims.push(`${segTypes[pi]}${pi} ${pi + 1}`);
  }

  // Close the path if Z was present
  if (isClosed && vertices.length > 1) {
    // Check if last vertex is same as first (common in SVG)
    const first = vertices[0];
    const last = vertices[lastIdx];
    const dist = Math.abs(first.x - last.x) + Math.abs(first.y - last.y);
    if (dist < 0.01) {
      // Remove duplicate closing vertex, adjust last prim
      vertices.pop();
      verts.pop();
      if (prims.length > 0) {
        const lastPrim = prims[prims.length - 1];
        prims[prims.length - 1] = lastPrim.replace(/ \d+$/, ` ${vertices.length}`);
      }
      // Close back to vertex 0
      prims.push(`L${vertices.length - 1} 0`);
    } else {
      prims.push(`L${lastIdx} 0`);
    }
  }

  return {
    vertList: verts.join(''),
    primList: prims.join(''),
  };
}

// ─── Main Export Function ───────────────────────────────────────────────────

export interface LightBurnExportOptions {
  /** SVG content from the conversion */
  svgContent: string;
  /** Per-layer falcon recommendations (index matches layer order) */
  falconRecs?: LaserRecommendation[];
  /** Per-layer general recommendations (index matches layer order) */
  generalRecs?: LaserRecommendation[];
  /** Which profile to use for the LightBurn file */
  profile: 'falcon' | 'general';
  /** File name (without extension) */
  fileName?: string;
}

/**
 * Generate a LightBurn .lbrn2 XML project file from SVG content.
 * Each SVG layer becomes a LightBurn CutSetting with the recommended
 * power, speed, and passes.
 */
export function generateLightBurnProject(options: LightBurnExportOptions): string {
  const { svgContent, falconRecs, generalRecs, profile } = options;
  const recs = profile === 'falcon' ? falconRecs : generalRecs;
  const svgLayers = parseSvgLayers(svgContent);
  const dims = parseSvgDimensions(svgContent);

  // Build CutSettings and Shapes
  const cutSettings: string[] = [];
  const shapes: string[] = [];

  svgLayers.forEach((layer, layerIdx) => {
    const rec = recs?.[layerIdx];
    const power = rec?.power_percent ?? (20 + layerIdx * 20);
    const speedMmMin = rec?.speed_mm_min ?? 1000;
    const speedMmS = Math.round((speedMmMin / 60) * 100) / 100; // Convert mm/min → mm/s
    const passes = rec?.passes ?? 1;

    // Deep relief layers use Scan (fill) mode
    const cutType = 'Scan';
    const layerName = layer.label || `Layer ${layerIdx + 1}`;

    cutSettings.push(`    <CutSetting type="${cutType}">
        <index Value="${layerIdx}"/>
        <name Value="${escapeXml(layerName)}"/>
        <maxPower Value="${power}"/>
        <maxPower2 Value="20"/>
        <minPower Value="0"/>
        <speed Value="${speedMmS}"/>
        <numPasses Value="${passes}"/>
        <priority Value="${layerIdx}"/>
        <interval Value="0.1"/>
        <overscan Value="2.5"/>
    </CutSetting>`);

    // Convert each SVG path in this layer to a LightBurn Shape
    for (const pathD of layer.paths) {
      const subpaths = parseSvgPath(pathD);
      for (const sub of subpaths) {
        const result = subpathToLightBurn(sub);
        if (result) {
          shapes.push(`    <Shape Type="Path" CutIndex="${layerIdx}">
        <XForm>1 0 0 1 0 0</XForm>
        <VertList>${result.vertList}</VertList>
        <PrimList>${result.primList}</PrimList>
    </Shape>`);
        }
      }
    }
  });

  // Build notes with settings summary
  const notesLines = svgLayers.map((layer, i) => {
    const rec = recs?.[i];
    if (!rec) return `${layer.label}: no recommendation`;
    return `${layer.label}: ${rec.power_percent}% power, ${rec.speed_mm_min} mm/min, ${rec.passes} pass(es)`;
  });
  const notesText = `Generated by LaserTrace — ${profile === 'falcon' ? 'Falcon' : 'General'} profile\\n${notesLines.join('\\n')}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<LightBurnProject AppVersion="1.6.00" FormatVersion="1" MaterialHeight="0" MirrorX="False" MirrorY="False">
    <VariableText>
        <Start Value="0"/>
        <End Value="999"/>
        <Current Value="0"/>
        <Increment Value="1"/>
        <AutoAdvance Value="0"/>
    </VariableText>
    <UIPrefs>
        <Optimize_ByLayer Value="1"/>
        <Optimize_ByPriority Value="1"/>
        <Optimize_InnerToOuter Value="1"/>
        <Optimize_ReduceTravel Value="1"/>
        <Optimize_AllowReverse Value="1"/>
        <Optimize_RemoveOverlaps Value="0"/>
    </UIPrefs>
${cutSettings.join('\n')}
${shapes.join('\n')}
    <Notes ShowOnLoad="1" Notes="${escapeXml(notesText)}"/>
</LightBurnProject>`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
