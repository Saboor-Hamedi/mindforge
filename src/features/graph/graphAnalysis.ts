/**
 * @file src/features/graph/graphAnalysis.ts
 * @description Pure graph intelligence utilities for KnowledgeGraphView:
 * circular dependency detection (Tarjan SCC), shortest-path finding (BFS),
 * reverse transitive blast-radius impact analysis, orphan/hotspot filters,
 * multi-mode node coloring, and live hover code peeks.
 */
import { FileWithPath } from '../../types';
import { ActiveGraph, GraphEdgeKind, GraphNode, hexToRgb01 } from './graphTopology';

export type GraphColorBy = 'language' | 'folder' | 'size' | 'git';
export type GraphNodeFilter = 'all' | 'hotspots' | 'orphans' | 'cycles';

const DEPENDENCY_KINDS = new Set<GraphEdgeKind>(['import', 'symbol', 'wikilink', 'sql']);

const FOLDER_COLOR_SWATCHES = [
  '#38BDF8', // Sky
  '#34D399', // Emerald
  '#A78BFA', // Violet
  '#FBBF24', // Amber
  '#FB7185', // Rose
  '#2DD4BF', // Teal
  '#FB923C', // Orange
  '#818CF8', // Indigo
  '#22D3EE', // Cyan
  '#A3E635', // Lime
];

export interface CycleAnalysis {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  cycleCount: number;
}

/** Detect circular dependencies among non-structure edges using Tarjan's SCC algorithm. */
export function detectCycleMembers(g: ActiveGraph): CycleAnalysis {
  const n = g.nodes.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  const edgeLookup = new Map<string, string[]>();

  for (const e of g.edges) {
    if (!DEPENDENCY_KINDS.has(e.kind)) continue;
    adj[e.fromIdx].push(e.toIdx);
    const key = `${e.fromIdx}:${e.toIdx}`;
    const list = edgeLookup.get(key);
    if (list) list.push(e.id);
    else edgeLookup.set(key, [e.id]);
  }

  let index = 0;
  const indices = new Int32Array(n).fill(-1);
  const lowlink = new Int32Array(n).fill(-1);
  const onStack = new Uint8Array(n);
  const stack: number[] = [];
  const sccs: number[][] = [];

  const strongConnect = (v: number) => {
    indices[v] = index;
    lowlink[v] = index;
    index++;
    stack.push(v);
    onStack[v] = 1;

    const neighbors = adj[v];
    for (let i = 0; i < neighbors.length; i++) {
      const w = neighbors[i];
      if (indices[w] === -1) {
        strongConnect(w);
        if (lowlink[w] < lowlink[v]) lowlink[v] = lowlink[w];
      } else if (onStack[w]) {
        if (indices[w] < lowlink[v]) lowlink[v] = indices[w];
      }
    }

    if (lowlink[v] === indices[v]) {
      const scc: number[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack[w] = 0;
        scc.push(w);
        if (w === v) break;
      }
      if (scc.length > 1) sccs.push(scc);
    }
  };

  for (let i = 0; i < n; i++) {
    if (indices[i] === -1 && adj[i].length > 0) strongConnect(i);
  }

  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  for (const scc of sccs) {
    const memberSet = new Set(scc);
    for (const idx of scc) nodeIds.add(g.nodes[idx].id);
    for (const u of scc) {
      for (const v of adj[u]) {
        if (!memberSet.has(v)) continue;
        const ids = edgeLookup.get(`${u}:${v}`);
        if (ids) for (const eid of ids) edgeIds.add(eid);
      }
    }
  }
  return { nodeIds, edgeIds, cycleCount: sccs.length };
}

export interface ShortestPathResult {
  orderedNodeIds: string[];
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  directed: boolean;
}

/** Find shortest dependency path between two nodes (tries directed first, falls back to undirected). */
export function findShortestPath(
  g: ActiveGraph,
  startId: string,
  endId: string
): ShortestPathResult | null {
  if (startId === endId) return null;
  const sIdx = g.idxMap.get(startId);
  const tIdx = g.idxMap.get(endId);
  if (sIdx === undefined || tIdx === undefined) return null;

  const runBfs = (directed: boolean): ShortestPathResult | null => {
    const n = g.nodes.length;
    const adj: Array<Array<{ to: number; edgeId: string }>> = Array.from({ length: n }, () => []);
    for (const e of g.edges) {
      if (!directed || DEPENDENCY_KINDS.has(e.kind)) {
        adj[e.fromIdx].push({ to: e.toIdx, edgeId: e.id });
        if (!directed) adj[e.toIdx].push({ to: e.fromIdx, edgeId: e.id });
      }
    }
    const prevNode = new Int32Array(n).fill(-1);
    const prevEdge: Array<string | null> = new Array(n).fill(null);
    const visited = new Uint8Array(n);
    const queue: number[] = [sIdx];
    visited[sIdx] = 1;
    let head = 0;

    while (head < queue.length) {
      const u = queue[head++];
      if (u === tIdx) break;
      for (const step of adj[u]) {
        if (!visited[step.to]) {
          visited[step.to] = 1;
          prevNode[step.to] = u;
          prevEdge[step.to] = step.edgeId;
          queue.push(step.to);
        }
      }
    }

    if (!visited[tIdx]) return null;
    const orderedNodeIds: string[] = [];
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    let cur = tIdx;
    while (cur !== -1) {
      orderedNodeIds.push(g.nodes[cur].id);
      nodeIds.add(g.nodes[cur].id);
      const eid = prevEdge[cur];
      if (eid) edgeIds.add(eid);
      cur = prevNode[cur];
    }
    orderedNodeIds.reverse();
    return { orderedNodeIds, nodeIds, edgeIds, directed };
  };

  return runBfs(true) ?? runBfs(false);
}

export interface BlastRadiusResult {
  affectedNodeIds: Set<string>;
  affectedEdgeIds: Set<string>;
  directDependentIds: Set<string>;
}

/** Reverse transitive BFS computing every file affected if rootId changes or is deleted. */
export function computeBlastRadius(g: ActiveGraph, rootId: string): BlastRadiusResult {
  const rootIdx = g.idxMap.get(rootId);
  const affectedNodeIds = new Set<string>();
  const affectedEdgeIds = new Set<string>();
  const directDependentIds = new Set<string>();
  if (rootIdx === undefined) return { affectedNodeIds, affectedEdgeIds, directDependentIds };

  const reverseAdj: Array<Array<{ from: number; edgeId: string }>> = Array.from(
    { length: g.nodes.length },
    () => []
  );
  for (const e of g.edges) {
    if (!DEPENDENCY_KINDS.has(e.kind)) continue;
    reverseAdj[e.toIdx].push({ from: e.fromIdx, edgeId: e.id });
  }

  const visited = new Uint8Array(g.nodes.length);
  visited[rootIdx] = 1;
  affectedNodeIds.add(rootId);
  const queue: number[] = [rootIdx];
  let head = 0;

  while (head < queue.length) {
    const cur = queue[head++];
    for (const incoming of reverseAdj[cur]) {
      affectedEdgeIds.add(incoming.edgeId);
      if (cur === rootIdx) directDependentIds.add(g.nodes[incoming.from].id);
      if (!visited[incoming.from]) {
        visited[incoming.from] = 1;
        affectedNodeIds.add(g.nodes[incoming.from].id);
        queue.push(incoming.from);
      }
    }
  }
  return { affectedNodeIds, affectedEdgeIds, directDependentIds };
}

/**
 * Compute dependency-only degree per node (ignores folder containment edges).
 * Accepts optional `fullRawEdges` so turning off edge layers in the UI never wipes out
 * hotspot/orphan metrics or turns every node colorless.
 */
export function computeDependencyMetrics(
  g: ActiveGraph,
  fullRawEdges?: ReadonlyArray<{ from: string; to: string; kind: GraphEdgeKind }>
): {
  depDegree: Int32Array;
  hotspotIds: Set<string>;
  orphanIds: Set<string>;
} {
  const n = g.nodes.length;
  const depDegree = new Int32Array(n);

  let countedActiveDep = 0;
  for (const e of g.edges) {
    if (!DEPENDENCY_KINDS.has(e.kind)) continue;
    depDegree[e.fromIdx]++;
    depDegree[e.toIdx]++;
    countedActiveDep++;
  }

  // If the user hid all dependency edge layers, fall back to full topology edges
  // so Hotspots/Orphans remain meaningful instead of dimming every node to zero.
  if (countedActiveDep === 0 && fullRawEdges && fullRawEdges.length > 0) {
    for (const e of fullRawEdges) {
      if (!DEPENDENCY_KINDS.has(e.kind)) continue;
      const fi = g.idxMap.get(e.from);
      const ti = g.idxMap.get(e.to);
      if (fi === undefined || ti === undefined || fi === ti) continue;
      depDegree[fi]++;
      depDegree[ti]++;
    }
  }

  const rankedFiles: Array<{ id: string; deg: number }> = [];
  const orphanIds = new Set<string>();
  for (let i = 0; i < n; i++) {
    const node = g.nodes[i];
    if (node.kind !== 'file') continue;
    if (depDegree[i] === 0) orphanIds.add(node.id);
    else rankedFiles.push({ id: node.id, deg: depDegree[i] });
  }

  rankedFiles.sort((a, b) => b.deg - a.deg);
  const hotspotIds = new Set<string>();
  if (rankedFiles.length > 0) {
    // Highlight only the true top architectural hubs (top 10%, capped at 18 files)
    const maxHotspots = Math.min(18, Math.max(4, Math.ceil(rankedFiles.length * 0.1)));
    const minDeg = Math.max(3, rankedFiles[Math.min(rankedFiles.length - 1, maxHotspots - 1)].deg);
    for (let i = 0; i < rankedFiles.length && hotspotIds.size < maxHotspots; i++) {
      if (rankedFiles[i].deg >= minDeg) hotspotIds.add(rankedFiles[i].id);
    }
  }
  return { depDegree, hotspotIds, orphanIds };
}

/** Build deterministic parent-folder color map for Color-by: Folder mode. */
export function buildFolderColorMap(g: ActiveGraph): Map<string, { hex: string; rgb: [number, number, number] }> {
  const map = new Map<string, { hex: string; rgb: [number, number, number] }>();
  let idx = 0;
  for (const n of g.nodes) {
    const key = n.kind === 'folder' ? n.id : n.parentId ?? '__root__';
    if (!map.has(key)) {
      const hex = FOLDER_COLOR_SWATCHES[idx % FOLDER_COLOR_SWATCHES.length];
      map.set(key, { hex, rgb: hexToRgb01(hex) });
      idx++;
    }
  }
  return map;
}

export function normalizeGitKey(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

/** Resolve display color for a node given the active Color-by mode. */
export function resolveNodeColor(
  node: GraphNode,
  colorBy: GraphColorBy,
  gitStatusByPath: Record<string, 'M' | 'A' | 'D' | 'U'> | undefined,
  folderColorMap: Map<string, { hex: string; rgb: [number, number, number] }>
): { hex: string; rgb: [number, number, number] } {
  if (colorBy === 'folder') {
    const key = node.kind === 'folder' ? node.id : node.parentId ?? '__root__';
    return folderColorMap.get(key) ?? { hex: node.color, rgb: node.rgb };
  }
  if (colorBy === 'size') {
    const lines = node.lineCount ?? 0;
    if (node.kind !== 'file') return { hex: '#818CF8', rgb: hexToRgb01('#818CF8') };
    if (lines >= 500) return { hex: '#FB7185', rgb: hexToRgb01('#FB7185') };
    if (lines >= 240) return { hex: '#F59E0B', rgb: hexToRgb01('#F59E0B') };
    if (lines >= 90) return { hex: '#38BDF8', rgb: hexToRgb01('#38BDF8') };
    return { hex: '#34D399', rgb: hexToRgb01('#34D399') };
  }
  if (colorBy === 'git') {
    const status = gitStatusByPath?.[normalizeGitKey(node.path)];
    if (status === 'M') return { hex: '#FBBF24', rgb: hexToRgb01('#FBBF24') };
    if (status === 'A' || status === 'U') return { hex: '#34D399', rgb: hexToRgb01('#34D399') };
    if (status === 'D') return { hex: '#FB7185', rgb: hexToRgb01('#FB7185') };
    return { hex: '#60A5FA', rgb: hexToRgb01('#60A5FA') };
  }
  return { hex: node.color, rgb: node.rgb };
}

/** Extract up to 5 compact preview lines (preferring exports/definitions) for hover peek. */
export function extractCodePeek(file?: FileWithPath): string[] {
  if (!file || !file.content) return [];
  if (/^\s*data:[a-z0-9/+.-]+;base64,/i.test(file.content) || file.content.includes('\0')) {
    return ['[Binary / image asset]'];
  }
  const lines = file.content.slice(0, 8000).split(/\r?\n/);
  const sigLines: string[] = [];
  const sigRx = /^\s*(?:export\s+(?:default\s+)?(?:function|class|const|interface|type)|def\s+|async\s+def\s+|class\s+|CREATE\s+(?:TABLE|VIEW))/i;
  for (let i = 0; i < lines.length && sigLines.length < 4; i++) {
    const trimmed = lines[i].trim();
    if (trimmed && sigRx.test(trimmed)) {
      sigLines.push(trimmed.slice(0, 72));
    }
  }
  if (sigLines.length > 0) return sigLines;

  const fallback: string[] = [];
  for (let i = 0; i < lines.length && fallback.length < 4; i++) {
    const trimmed = lines[i].trim();
    if (trimmed) fallback.push(trimmed.slice(0, 72));
  }
  return fallback;
}
