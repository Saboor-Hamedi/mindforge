/**
 * @file src/features/graph/graphTopologyTypes.ts
 * @description Shared types, color palettes, Bezier math, and deterministic Radial /
 * Hierarchy structured layout geometry for MindForge Knowledge Graph.
 *
 * Separated from `graphTopology.ts` so topology extraction (imports, symbols, SQL, wikilinks)
 * and layout/color geometry remain independent, readable modules under 550 lines each.
 */
import type { CodeLanguage, FileWithPath } from '../../types';

export type GraphNodeKind = 'folder' | 'file' | 'table';
export type GraphEdgeKind = 'structure' | 'import' | 'symbol' | 'wikilink' | 'sql';
export type GraphLayoutMode = 'force' | 'radial' | 'hierarchy';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  path: string;
  color: string;
  rgb: [number, number, number];
  radius: number;
  file?: FileWithPath;
  language?: CodeLanguage;
  parentId?: string | null;
  lineCount?: number;
  degree: number;
  inDegree: number;
  outDegree: number;
  collapsedChildCount?: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  fromIdx: number;
  toIdx: number;
  kind: GraphEdgeKind;
  relation: string;
  curveOffset: number;
}

export interface GraphCluster {
  folderIdx: number;
  label: string;
  rgb: [number, number, number];
  members: number[];
  memberSet: Set<number>;
}

export interface RadialRingGuide {
  radius: number;
  label: string;
  count: number;
}

export interface LayerBandGuide {
  label: string;
  yTop: number;
  yBottom: number;
  xLeft: number;
  xRight: number;
  count: number;
  rgb: [number, number, number];
}

export interface GraphTopology {
  nodeList: GraphNode[];
  nodeIndex: Map<string, number>;
  rawEdges: Array<{ from: string; to: string; kind: GraphEdgeKind; relation: string }>;
  availableKinds: Set<GraphEdgeKind>;
}

export interface ActiveGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  idxMap: Map<string, number>;
  neighborSets: Set<number>[];
  getTwoHopSet: (idx: number) => Set<number>;
  clusters: GraphCluster[];
}

export interface StructuredLayoutResult {
  tx: Float32Array;
  ty: Float32Array;
  radialRings: RadialRingGuide[];
  layerBands: LayerBandGuide[];
}

export const SQL_STOPWORDS = new Set([
  'select', 'where', 'values', 'set', 'from', 'join', 'inner', 'left', 'right',
  'outer', 'full', 'cross', 'on', 'as', 'and', 'or', 'not', 'null', 'true',
  'false', 'lateral', 'unnest', 'generate_series', 'dual', 'table', 'view',
  'index', 'if', 'exists', 'only',
]);

export const SYMBOL_STOPWORDS = new Set([
  'main', 'init', 'index', 'run', 'get', 'set', 'data', 'item', 'items', 'list',
  'dict', 'value', 'result', 'config', 'settings', 'test', 'utils', 'helper',
]);

export const EDGE_LABELS: Record<GraphEdgeKind, string> = {
  structure: 'Folders',
  import: 'Imports',
  symbol: 'Calls',
  wikilink: 'Links',
  sql: 'Schema',
};

/** Calm, high-contrast semantic edge palette — avoids aggressive all-red washes. */
export const EDGE_COLORS: Record<GraphEdgeKind, [number, number, number]> = {
  structure: [0.54, 0.62, 0.74],
  import: [0.35, 0.68, 0.98],
  symbol: [0.69, 0.56, 0.98],
  wikilink: [0.93, 0.69, 0.30],
  sql: [0.20, 0.82, 0.74],
};

/** Distinct muted architectural hues for folder cluster hulls. */
export const CLUSTER_PALETTE: Array<[number, number, number]> = [
  [0.36, 0.66, 0.96],
  [0.22, 0.78, 0.68],
  [0.64, 0.54, 0.96],
  [0.38, 0.78, 0.52],
  [0.91, 0.71, 0.33],
  [0.44, 0.76, 0.90],
  [0.74, 0.60, 0.88],
  [0.54, 0.69, 0.84],
];

const DEFAULT_FOLDER_HEX = '#7DA6DE';
const FALLBACK_RGB: [number, number, number] = [0.49, 0.65, 0.87];

/** Parse #RGB, #RRGGBB, #RRGGBBAA, or rgb()/rgba() safely into normalized 0..1 RGB. */
export function hexToRgb01(input: string): [number, number, number] {
  const trimmed = (input || '').trim();
  if (trimmed.startsWith('rgb')) {
    const m = trimmed.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (m) {
      return [
        Math.max(0, Math.min(1, Number(m[1]) / 255)),
        Math.max(0, Math.min(1, Number(m[2]) / 255)),
        Math.max(0, Math.min(1, Number(m[3]) / 255)),
      ];
    }
    return FALLBACK_RGB;
  }
  const clean = trimmed.replace(/^#/, '');
  let hex6 = '';
  if (clean.length === 3 || clean.length === 4) {
    hex6 = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  } else if (clean.length === 6 || clean.length === 8) {
    hex6 = clean.slice(0, 6);
  } else {
    return FALLBACK_RGB;
  }
  if (!/^[0-9a-fA-F]{6}$/.test(hex6)) return FALLBACK_RGB;
  const num = parseInt(hex6, 16);
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function isDominantRed(rgb: [number, number, number]): boolean {
  const [r, g, b] = rgb;
  return r > 0.72 && r - g > 0.32 && r - b > 0.25;
}

/** Prevents a strongly red accent override from turning every folder node crimson. */
export function resolveFolderStyle(highlightColor: string): { hex: string; rgb: [number, number, number] } {
  const rgb = hexToRgb01(highlightColor);
  if (isDominantRed(rgb)) {
    return { hex: DEFAULT_FOLDER_HEX, rgb: hexToRgb01(DEFAULT_FOLDER_HEX) };
  }
  return { hex: highlightColor.startsWith('#') ? highlightColor : DEFAULT_FOLDER_HEX, rgb };
}

/** Evaluate a quadratic Bezier point at t in [0, 1]. */
export function evalQuadBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number
): [number, number] {
  const mt = 1 - t;
  return [mt * mt * x0 + 2 * mt * t * cx + t * t * x1, mt * mt * y0 + 2 * mt * t * cy + t * t * y1];
}

export function computeControlPoint(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  curveOffset: number
): [number, number] {
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.max(1, Math.hypot(dx, dy));
  const bend = Math.min(44, len * 0.13) * curveOffset;
  return [mx - (dy / len) * bend, my + (dx / len) * bend];
}

/**
 * Deterministic compact target coordinates for Radial (multi-shell rings)
 * and Layers/Hierarchy (wrapped swimlanes) so every project stays readable
 * and fits comfortably inside the viewport.
 */
export function computeStructuredTargets(
  mode: GraphLayoutMode,
  g: ActiveGraph
): StructuredLayoutResult {
  const count = g.nodes.length;
  const tx = new Float32Array(count);
  const ty = new Float32Array(count);
  const radialRings: RadialRingGuide[] = [];
  const layerBands: LayerBandGuide[] = [];
  if (count === 0) return { tx, ty, radialRings, layerBands };

  if (mode === 'radial') {
    const folders: number[] = [];
    const files: number[] = [];
    for (let i = 0; i < count; i++) {
      if (g.nodes[i].kind === 'folder') folders.push(i);
      else files.push(i);
    }
    files.sort((a, b) => g.nodes[b].degree - g.nodes[a].degree);

    // Inner ring: top architectural hubs (max 12) + any visible folders; middle: connected modules; outer: leaf files
    const hubLimit = Math.min(12, Math.max(4, Math.ceil(files.length * 0.08)));
    const hubs: number[] = [...folders];
    const core: number[] = [];
    const leaf: number[] = [];
    for (let k = 0; k < files.length; k++) {
      const idx = files[k];
      if (k < hubLimit && g.nodes[idx].degree >= 2) hubs.push(idx);
      else if (g.nodes[idx].degree >= 1) core.push(idx);
      else leaf.push(idx);
    }

    const byGroup = (a: number, b: number) => {
      const pa = g.nodes[a].parentId ?? '';
      const pb = g.nodes[b].parentId ?? '';
      if (pa !== pb) return pa.localeCompare(pb);
      return g.nodes[b].degree - g.nodes[a].degree;
    };
    hubs.sort(byGroup);
    core.sort(byGroup);
    leaf.sort(byGroup);
    if (hubs.length === 0 && core.length > 0) hubs.push(core.shift()!);
    if (hubs.length === 0 && leaf.length > 0) hubs.push(leaf.shift()!);

    let currentR = 0;
    const placeShells = (indices: number[], baseLabel: string, minFirstR: number, nodeArcSpacing: number) => {
      if (indices.length === 0) return;
      let cursor = 0;
      let shellIdx = 0;
      while (cursor < indices.length) {
        const isCenter = shellIdx === 0 && currentR === 0 && indices.length === 1;
        if (isCenter) {
          tx[indices[cursor]] = 0;
          ty[indices[cursor]] = 0;
          cursor++;
          currentR = 130;
          shellIdx++;
          continue;
        }
        const desiredR = shellIdx === 0 ? Math.max(minFirstR, currentR + 155) : currentR + 135;
        const maxOnRing = Math.max(8, Math.floor((2 * Math.PI * desiredR) / nodeArcSpacing));
        const take = Math.min(indices.length - cursor, maxOnRing);
        const r = Math.max(desiredR, (take * nodeArcSpacing) / (2 * Math.PI));
        const phase = shellIdx * 0.34 - Math.PI / 2;
        for (let k = 0; k < take; k++) {
          const ang = (k / take) * Math.PI * 2 + phase;
          const idx = indices[cursor + k];
          tx[idx] = Math.cos(ang) * r;
          ty[idx] = Math.sin(ang) * r;
        }
        radialRings.push({
          radius: r,
          label: shellIdx === 0 ? baseLabel : `${baseLabel} ${shellIdx + 1}`,
          count: take,
        });
        currentR = r;
        cursor += take;
        shellIdx++;
      }
    };

    placeShells(hubs, 'Core Hubs', 140, 88);
    placeShells(core, 'App Modules', currentR + 165, 78);
    placeShells(leaf, 'Leaf Files', currentR + 155, 72);
    return { tx, ty, radialRings, layerBands };
  }

  if (mode === 'hierarchy') {
    const rawTiers: Array<{ label: string; rgb: [number, number, number]; items: number[] }> = [
      { label: 'Folders', rgb: [0.65, 0.55, 0.98], items: [] },
      { label: 'Entry & Views (imports others)', rgb: [0.22, 0.74, 0.97], items: [] },
      { label: 'Core Logic (connects modules)', rgb: [0.51, 0.55, 0.97], items: [] },
      { label: 'Shared Utilities & Leaves', rgb: [0.20, 0.83, 0.60], items: [] },
    ];
    for (let i = 0; i < count; i++) {
      const n = g.nodes[i];
      if (n.kind === 'folder') rawTiers[0].items.push(i);
      else if (n.kind === 'table') rawTiers[3].items.push(i);
      else if (n.outDegree > 0 && n.inDegree === 0) rawTiers[1].items.push(i);
      else if (n.outDegree > 0 && n.inDegree > 0) rawTiers[2].items.push(i);
      else rawTiers[3].items.push(i);
    }

    const activeTiers = rawTiers.filter((t) => t.items.length > 0);
    const colGap = 132;
    const subRowGap = 94;
    const padX = 68;
    const padTop = 56;
    const padBottom = 42;
    const maxTierLen = Math.max(1, ...activeTiers.map((t) => t.items.length));
    const maxCols = Math.max(6, Math.min(16, Math.ceil(Math.sqrt(maxTierLen * 2.6))));

    let maxRowWidth = 0;
    const tierLayouts = activeTiers.map((tier) => {
      tier.items.sort((a, b) => {
        const pa = g.nodes[a].parentId ?? '';
        const pb = g.nodes[b].parentId ?? '';
        if (pa !== pb) return pa.localeCompare(pb);
        return g.nodes[b].degree - g.nodes[a].degree;
      });
      const cols = Math.min(maxCols, tier.items.length);
      const rows = Math.ceil(tier.items.length / maxCols);
      const rowWidth = (cols - 1) * colGap;
      if (rowWidth > maxRowWidth) maxRowWidth = rowWidth;
      return { ...tier, cols, rows };
    });

    const totalHeight =
      tierLayouts.reduce((sum, t) => sum + padTop + (t.rows - 1) * subRowGap + padBottom, 0) +
      Math.max(0, tierLayouts.length - 1) * 44;
    const halfBandW = Math.max(260, maxRowWidth * 0.5 + padX);

    let yCursor = -totalHeight * 0.5;
    for (const tier of tierLayouts) {
      const bandTop = yCursor;
      const firstRowY = bandTop + padTop;
      for (let r = 0; r < tier.rows; r++) {
        const startIdx = r * maxCols;
        const endIdx = Math.min(tier.items.length, startIdx + maxCols);
        const rowLen = endIdx - startIdx;
        const rowStartX = -((rowLen - 1) * colGap) * 0.5;
        const y = firstRowY + r * subRowGap;
        for (let c = 0; c < rowLen; c++) {
          const nodeIdx = tier.items[startIdx + c];
          tx[nodeIdx] = rowStartX + c * colGap;
          ty[nodeIdx] = y;
        }
      }
      const bandBottom = firstRowY + (tier.rows - 1) * subRowGap + padBottom;
      layerBands.push({
        label: tier.label,
        yTop: bandTop,
        yBottom: bandBottom,
        xLeft: -halfBandW,
        xRight: halfBandW,
        count: tier.items.length,
        rgb: tier.rgb,
      });
      yCursor = bandBottom + 44;
    }

    return { tx, ty, radialRings, layerBands };
  }

  return { tx, ty, radialRings, layerBands };
}
