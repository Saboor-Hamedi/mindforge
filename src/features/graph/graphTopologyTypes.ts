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
  isEntry?: boolean;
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
  entryNodeId?: string | null;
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

export {
  computeClusterForceLayout,
  computeLayeredSugiyamaLayout,
  computeRadialSectorLayout,
  computeStructuredTargets,
  detectEntryNodeIdx,
  scoreEntryCandidate,
} from './graphLayouts';
