/**
 * @file src/features/graph/graphTopology.ts
 * @description Types, relationship extractors, topology builder, active-layer
 * graph projection, and deterministic radial/hierarchy layout target math for
 * KnowledgeGraphView.
 */
import { CodeLanguage, FileWithPath, WorkspaceNode } from '../../types';
import {
  buildNodePath,
  extractFileWikilinks,
  getLanguageBadge,
  resolveFileWikilink,
} from '../../utils/workspace';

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
  twoHopSets: Set<number>[];
  clusters: GraphCluster[];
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

export const EDGE_COLORS: Record<GraphEdgeKind, [number, number, number]> = {
  structure: [0.55, 0.62, 0.72],
  import: [0.38, 0.65, 0.98],
  symbol: [0.68, 0.54, 0.98],
  wikilink: [0.96, 0.25, 0.37],
  sql: [0.18, 0.83, 0.75],
};

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0.95, 0.25, 0.37];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

function resolveImportTarget(
  specifier: string,
  sourceFile: FileWithPath,
  files: FileWithPath[]
): FileWithPath | undefined {
  const clean = specifier.trim().replace(/['"`]/g, '');
  if (!clean) return undefined;

  if (clean.startsWith('.')) {
    const baseParts = sourceFile.path.split('/').slice(0, -1);
    const relParts = clean.split('/');
    for (const part of relParts) {
      if (part === '.' || part === '') continue;
      if (part === '..') baseParts.pop();
      else baseParts.push(part);
    }
    const resolvedPath = baseParts.join('/').toLowerCase();
    const match = files.find(
      (f) =>
        f.id !== sourceFile.id &&
        (f.path.toLowerCase() === resolvedPath ||
          stripExt(f.path).toLowerCase() === resolvedPath ||
          stripExt(f.path).toLowerCase() === `${resolvedPath}/index`)
    );
    if (match) return match;
  }

  const slashForm = clean.replace(/\./g, '/').toLowerCase();
  const lastSeg = slashForm.split('/').pop() ?? slashForm;
  return files.find((f) => {
    if (f.id === sourceFile.id) return false;
    const lp = f.path.toLowerCase();
    const lpNoExt = stripExt(f.path).toLowerCase();
    return (
      lp === clean.toLowerCase() ||
      lpNoExt === slashForm ||
      lpNoExt.endsWith(`/${slashForm}`) ||
      f.name.toLowerCase() === clean.toLowerCase() ||
      stripExt(f.name).toLowerCase() === lastSeg
    );
  });
}

function extractImports(file: FileWithPath): string[] {
  const specs = new Set<string>();
  const content = file.content;
  if (file.language === 'typescript' || file.language === 'javascript') {
    const esRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    const reqRe = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = esRe.exec(content)) !== null) specs.add(m[1]);
    while ((m = reqRe.exec(content)) !== null) specs.add(m[1]);
  } else if (file.language === 'python') {
    const fromRe = /^\s*from\s+([A-Za-z0-9_.]+)\s+import\b/gm;
    const impRe = /^\s*import\s+([A-Za-z0-9_.,\s]+)/gm;
    let m: RegExpExecArray | null;
    while ((m = fromRe.exec(content)) !== null) specs.add(m[1]);
    while ((m = impRe.exec(content)) !== null) {
      m[1]
        .split(',')
        .map((s) => s.trim().split(/\s+/)[0])
        .filter(Boolean)
        .forEach((s) => specs.add(s));
    }
  } else if (file.language === 'lua') {
    const luaRe = /require\s*\(?\s*['"]([^'"]+)['"]\s*\)?/g;
    let m: RegExpExecArray | null;
    while ((m = luaRe.exec(content)) !== null) specs.add(m[1]);
  } else if (file.language === 'css') {
    const cssRe = /@import\s+(?:url\()?['"]([^'"]+)['"]\)?/g;
    let m: RegExpExecArray | null;
    while ((m = cssRe.exec(content)) !== null) specs.add(m[1]);
  }
  return Array.from(specs);
}

function extractExportedSymbolNames(file: FileWithPath): string[] {
  const names = new Set<string>();
  const content = file.content;
  let m: RegExpExecArray | null;
  if (file.language === 'python') {
    const rx = /^(?:class|def|async\s+def)\s+([A-Za-z_][A-Za-z0-9_]{3,})/gm;
    while ((m = rx.exec(content)) !== null) {
      if (!m[1].startsWith('_') && !SYMBOL_STOPWORDS.has(m[1].toLowerCase())) names.add(m[1]);
    }
  } else if (file.language === 'typescript' || file.language === 'javascript') {
    const rx = /\bexport\s+(?:async\s+)?(?:function|class|const|interface|type)\s+([A-Za-z_][A-Za-z0-9_]{3,})/g;
    while ((m = rx.exec(content)) !== null) {
      if (!SYMBOL_STOPWORDS.has(m[1].toLowerCase())) names.add(m[1]);
    }
  }
  return Array.from(names);
}

function extractSqlTables(content: string): Array<{ table: string; relation: 'defines' | 'queries' }> {
  const found = new Map<string, 'defines' | 'queries'>();
  const cleanSql = content.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
  const defRe =
    /CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_."`]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = defRe.exec(cleanSql)) !== null) {
    const raw = m[1].replace(/["`]/g, '').split('.').pop() ?? '';
    const key = raw.toLowerCase();
    if (key.length > 1 && !SQL_STOPWORDS.has(key)) found.set(key, 'defines');
  }
  const refRe = /\b(?:FROM|JOIN|INTO|UPDATE)\s+([A-Za-z_][A-Za-z0-9_."`]*)/gi;
  while ((m = refRe.exec(cleanSql)) !== null) {
    const raw = m[1].replace(/["`]/g, '').split('.').pop() ?? '';
    const key = raw.toLowerCase();
    if (key.length > 1 && !SQL_STOPWORDS.has(key) && !found.has(key)) found.set(key, 'queries');
  }
  return Array.from(found.entries()).map(([table, relation]) => ({ table, relation }));
}

export function summarizeProjectProfile(files: FileWithPath[]): { title: string; subtitle: string } {
  const counts = new Map<CodeLanguage, number>();
  for (const f of files) {
    counts.set(f.language, (counts.get(f.language) ?? 0) + 1);
  }
  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const pretty: Record<CodeLanguage, string> = {
    python: 'Python',
    typescript: 'TypeScript',
    javascript: 'JavaScript',
    sql: 'SQL',
    lua: 'Lua',
    css: 'CSS',
    markdown: 'Docs',
    json: 'JSON',
    html: 'HTML',
    rust: 'Rust',
    bash: 'Shell',
    text: 'Text',
  };

  if (sorted.length === 0) {
    return { title: 'Empty Workspace', subtitle: 'Add files to explore your architecture' };
  }
  const top = sorted
    .filter(([lang]) => lang !== 'json' && lang !== 'text')
    .slice(0, 3)
    .map(([lang]) => pretty[lang]);
  const stackLabel = top.length > 0 ? top.join(' · ') : pretty[sorted[0][0]];
  return {
    title: `${stackLabel} Architecture`,
    subtitle: `${files.length} file${files.length === 1 ? '' : 's'}`,
  };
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
  const bend = Math.min(48, len * 0.14) * curveOffset;
  return [mx - (dy / len) * bend, my + (dx / len) * bend];
}

/** Extract only real relationships present in the current project workspace. */
export function buildGraphTopology(
  visibleNodes: WorkspaceNode[],
  visibleFiles: FileWithPath[],
  allNodes: WorkspaceNode[],
  highlightColor: string
): GraphTopology {
  const nodeList: GraphNode[] = [];
  const nodeIndex = new Map<string, number>();
  const rawEdges: Array<{ from: string; to: string; kind: GraphEdgeKind; relation: string }> = [];
  const edgeDedupe = new Set<string>();

  const addNode = (node: GraphNode) => {
    if (nodeIndex.has(node.id)) return;
    nodeIndex.set(node.id, nodeList.length);
    nodeList.push(node);
  };

  const addEdge = (from: string, to: string, kind: GraphEdgeKind, relation: string) => {
    if (from === to) return;
    const key = `${from}->${to}:${kind}`;
    if (edgeDedupe.has(key)) return;
    edgeDedupe.add(key);
    rawEdges.push({ from, to, kind, relation });
  };

  const visibleNodeIdSet = new Set(visibleNodes.map((n) => n.id));
  const folderColor = hexToRgb01(highlightColor);

  for (const n of visibleNodes) {
    if (n.kind !== 'folder') continue;
    addNode({
      id: n.id,
      kind: 'folder',
      label: n.name,
      path: buildNodePath(n.id, allNodes),
      color: highlightColor,
      rgb: folderColor,
      radius: 13,
      parentId: n.parentId && visibleNodeIdSet.has(n.parentId) ? n.parentId : null,
      degree: 0,
      inDegree: 0,
      outDegree: 0,
    });
  }

  for (const f of visibleFiles) {
    const badge = getLanguageBadge(f.language);
    addNode({
      id: f.id,
      kind: 'file',
      label: f.name,
      path: f.path,
      color: badge.color,
      rgb: hexToRgb01(badge.color),
      radius: 11,
      file: f,
      language: f.language,
      parentId: f.parentId && visibleNodeIdSet.has(f.parentId) ? f.parentId : null,
      lineCount: f.content.split('\n').length,
      degree: 0,
      inDegree: 0,
      outDegree: 0,
    });
  }

  for (const node of nodeList) {
    if (node.parentId && nodeIndex.has(node.parentId)) {
      addEdge(node.parentId, node.id, 'structure', 'contains');
    }
  }

  const symbolOwner = new Map<string, FileWithPath>();
  for (const f of visibleFiles) {
    for (const sym of extractExportedSymbolNames(f)) {
      if (!symbolOwner.has(sym)) symbolOwner.set(sym, f);
    }
  }

  const sqlRgb: [number, number, number] = [0.18, 0.83, 0.75];
  const symbolOwnerEntries = Array.from(symbolOwner.entries());
  const identTokenRx = /\b[A-Za-z_]\w*\b/g;
  for (const f of visibleFiles) {
    // Skip binary/data-URI payloads so image assets never stall topology extraction.
    if (/^\s*data:[a-z0-9/+.-]+;base64,/i.test(f.content) || f.content.includes('\0')) continue;

    const importedIds = new Set<string>();
    for (const spec of extractImports(f)) {
      const target = resolveImportTarget(spec, f, visibleFiles);
      if (target && nodeIndex.has(target.id)) {
        importedIds.add(target.id);
        addEdge(f.id, target.id, 'import', `imports ${spec}`);
      }
    }

    if (
      (f.language === 'python' || f.language === 'typescript' || f.language === 'javascript') &&
      f.content.length <= 250_000 &&
      symbolOwnerEntries.length > 0
    ) {
      const fileTokens = new Set<string>();
      const matches = f.content.match(identTokenRx);
      if (matches) {
        for (let m = 0; m < matches.length; m++) fileTokens.add(matches[m]);
      }
      const usedTargets = new Set<string>();
      for (let s = 0; s < symbolOwnerEntries.length; s++) {
        const [sym, owner] = symbolOwnerEntries[s];
        if (owner.id === f.id || importedIds.has(owner.id) || usedTargets.has(owner.id)) continue;
        if (fileTokens.has(sym) && nodeIndex.has(owner.id)) {
          usedTargets.add(owner.id);
          addEdge(f.id, owner.id, 'symbol', `uses ${sym}`);
        }
      }
    }

    for (const link of extractFileWikilinks(f.content, f.language, true)) {
      const target = resolveFileWikilink(link.target, visibleFiles);
      if (target && nodeIndex.has(target.id)) {
        addEdge(f.id, target.id, 'wikilink', link.inComment ? 'comment link' : 'doc link');
      }
    }

    if (f.language === 'sql') {
      for (const { table, relation } of extractSqlTables(f.content)) {
        const tableId = `sql:${table}`;
        addNode({
          id: tableId,
          kind: 'table',
          label: table,
          path: `schema.${table}`,
          color: '#2DD4BF',
          rgb: sqlRgb,
          radius: 10,
          degree: 0,
          inDegree: 0,
          outDegree: 0,
        });
        addEdge(f.id, tableId, 'sql', relation);
      }
    }
  }

  const availableKinds = new Set<GraphEdgeKind>();
  for (const e of rawEdges) availableKinds.add(e.kind);

  return { nodeList, nodeIndex, rawEdges, availableKinds };
}

/** Project topology through disabled layer toggles and compute neighbor maps and hulls. */
export function buildActiveGraph(
  fullTopology: GraphTopology,
  disabledLayers: Set<GraphEdgeKind>
): ActiveGraph {
  const showFolders = !disabledLayers.has('structure');
  const showSql = !disabledLayers.has('sql');

  const activeNodes = fullTopology.nodeList
    .filter((n) => {
      if (n.kind === 'folder' && !showFolders) return false;
      if (n.kind === 'table' && !showSql) return false;
      return true;
    })
    .map((n) => ({ ...n, degree: 0, inDegree: 0, outDegree: 0 }));

  const idxMap = new Map<string, number>();
  activeNodes.forEach((n, i) => idxMap.set(n.id, i));

  const pairCounts = new Map<string, number>();
  const activeEdges: GraphEdge[] = [];
  for (const e of fullTopology.rawEdges) {
    if (disabledLayers.has(e.kind)) continue;
    const fi = idxMap.get(e.from);
    const ti = idxMap.get(e.to);
    if (fi === undefined || ti === undefined) continue;
    const pairKey = fi < ti ? `${fi}:${ti}` : `${ti}:${fi}`;
    const seen = pairCounts.get(pairKey) ?? 0;
    pairCounts.set(pairKey, seen + 1);
    const curveOffset =
      e.kind === 'structure'
        ? 0.22
        : seen === 0
          ? fi < ti
            ? 0.72
            : -0.72
          : (seen % 2 === 1 ? -1 : 1) * (1.1 + seen * 0.35);

    activeEdges.push({
      id: `${e.from}->${e.to}:${e.kind}`,
      from: e.from,
      to: e.to,
      fromIdx: fi,
      toIdx: ti,
      kind: e.kind,
      relation: e.relation,
      curveOffset,
    });
    activeNodes[fi].degree++;
    activeNodes[fi].outDegree++;
    activeNodes[ti].degree++;
    activeNodes[ti].inDegree++;
  }

  for (const n of activeNodes) {
    if (n.kind === 'file') {
      n.radius = Math.min(18, 8.8 + Math.min(5.2, n.degree * 1.15) + Math.min(4, (n.lineCount ?? 0) / 100));
    } else if (n.kind === 'folder') {
      n.radius = Math.min(19, 11.8 + Math.min(6, n.degree * 0.85));
    }
  }

  const neighborSets = activeNodes.map(() => new Set<number>());
  const twoHopSets = activeNodes.map(() => new Set<number>());
  for (const e of activeEdges) {
    neighborSets[e.fromIdx].add(e.toIdx);
    neighborSets[e.toIdx].add(e.fromIdx);
  }
  for (let i = 0; i < activeNodes.length; i++) {
    for (const n1 of neighborSets[i]) {
      twoHopSets[i].add(n1);
      for (const n2 of neighborSets[n1]) {
        if (n2 !== i) twoHopSets[i].add(n2);
      }
    }
  }

  const clusters: GraphCluster[] = [];
  activeNodes.forEach((n, i) => {
    if (n.kind !== 'folder') return;
    const members = [i];
    activeNodes.forEach((child, ci) => {
      if (child.parentId === n.id) members.push(ci);
    });
    if (members.length >= 2) {
      clusters.push({ folderIdx: i, label: n.label, rgb: n.rgb, members });
    }
  });

  return {
    nodes: activeNodes,
    edges: activeEdges,
    idxMap,
    neighborSets,
    twoHopSets,
    clusters,
  };
}

/** Deterministic target coordinates for Radial and Hierarchy layout modes. */
export function computeStructuredTargets(
  mode: GraphLayoutMode,
  g: ActiveGraph
): { tx: Float32Array; ty: Float32Array } {
  const count = g.nodes.length;
  const tx = new Float32Array(count);
  const ty = new Float32Array(count);
  if (count === 0) return { tx, ty };

  if (mode === 'radial') {
    const ring0: number[] = [];
    const ring1: number[] = [];
    const ring2: number[] = [];
    g.nodes.forEach((n, i) => {
      if (n.kind === 'folder' || n.degree >= 4) ring0.push(i);
      else if (n.kind === 'file' && n.degree >= 2) ring1.push(i);
      else ring2.push(i);
    });
    if (ring0.length === 0 && ring1.length > 0) ring0.push(ring1.shift()!);

    const placeRing = (indices: number[], radius: number, phaseOffset: number) => {
      indices.forEach((nodeIdx, k) => {
        const ang = (k / Math.max(1, indices.length)) * Math.PI * 2 - Math.PI / 2 + phaseOffset;
        tx[nodeIdx] = Math.cos(ang) * radius;
        ty[nodeIdx] = Math.sin(ang) * radius;
      });
    };
    placeRing(ring0, ring0.length === 1 ? 0 : Math.max(95, ring0.length * 24), 0);
    placeRing(ring1, Math.max(225, ring1.length * 22), 0.25);
    placeRing(ring2, Math.max(350, ring2.length * 20), 0.52);
    return { tx, ty };
  }

  if (mode === 'hierarchy') {
    const tiers: number[][] = [[], [], [], []];
    g.nodes.forEach((n, i) => {
      if (n.kind === 'folder') tiers[0].push(i);
      else if (n.kind === 'table') tiers[3].push(i);
      else if (n.outDegree > n.inDegree) tiers[1].push(i);
      else if (n.inDegree > 0) tiers[2].push(i);
      else tiers[3].push(i);
    });
    const nonEmpty = tiers.filter((t) => t.length > 0);
    const rowGap = 148;
    const startY = -((nonEmpty.length - 1) * rowGap) / 2;
    nonEmpty.forEach((row, rIdx) => {
      const colGap = Math.max(118, Math.min(175, 920 / Math.max(1, row.length)));
      const startX = -((row.length - 1) * colGap) / 2;
      row.forEach((nodeIdx, cIdx) => {
        tx[nodeIdx] = startX + cIdx * colGap;
        ty[nodeIdx] = startY + rIdx * rowGap;
      });
    });
    return { tx, ty };
  }

  return { tx, ty };
}
