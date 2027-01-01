/**
 * @file src/features/graph/graphTopology.ts
 * @description Types, fast relationship extractors, harmonious color palette,
 * topology builder, active-layer projection, and compact multi-shell Radial /
 * wrapped-tier Hierarchy layout math for KnowledgeGraphView.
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
const CLUSTER_PALETTE: Array<[number, number, number]> = [
  [0.36, 0.66, 0.96], // sky blue
  [0.22, 0.78, 0.68], // teal
  [0.64, 0.54, 0.96], // violet
  [0.38, 0.78, 0.52], // emerald
  [0.91, 0.71, 0.33], // warm amber
  [0.44, 0.76, 0.90], // ice cyan
  [0.74, 0.60, 0.88], // lavender
  [0.54, 0.69, 0.84], // steel slate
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

/**
 * Prevent a strongly red/crimson editor accent override (e.g. default #F43F5E)
 * from turning every folder node, cluster hull, and label red.
 */
function isDominantRed(rgb: [number, number, number]): boolean {
  const [r, g, b] = rgb;
  return r > 0.72 && r - g > 0.32 && r - b > 0.25;
}

function resolveFolderStyle(highlightColor: string): { hex: string; rgb: [number, number, number] } {
  const rgb = hexToRgb01(highlightColor);
  if (isDominantRed(rgb)) {
    return { hex: DEFAULT_FOLDER_HEX, rgb: hexToRgb01(DEFAULT_FOLDER_HEX) };
  }
  return { hex: highlightColor.startsWith('#') ? highlightColor : DEFAULT_FOLDER_HEX, rgb };
}

function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

function countLinesFast(content: string): number {
  let count = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) count++;
  }
  return count;
}

interface FileLookupIndex {
  byLowerPath: Map<string, FileWithPath>;
  byLowerPathNoExt: Map<string, FileWithPath>;
  byLowerName: Map<string, FileWithPath[]>;
  byLowerStem: Map<string, FileWithPath[]>;
}

function buildFileLookupIndex(files: FileWithPath[]): FileLookupIndex {
  const byLowerPath = new Map<string, FileWithPath>();
  const byLowerPathNoExt = new Map<string, FileWithPath>();
  const byLowerName = new Map<string, FileWithPath[]>();
  const byLowerStem = new Map<string, FileWithPath[]>();

  for (const f of files) {
    const lp = f.path.toLowerCase();
    const lpNoExt = stripExt(f.path).toLowerCase();
    const ln = f.name.toLowerCase();
    const ls = stripExt(f.name).toLowerCase();
    if (!byLowerPath.has(lp)) byLowerPath.set(lp, f);
    if (!byLowerPathNoExt.has(lpNoExt)) byLowerPathNoExt.set(lpNoExt, f);

    const nameList = byLowerName.get(ln);
    if (nameList) nameList.push(f);
    else byLowerName.set(ln, [f]);

    const stemList = byLowerStem.get(ls);
    if (stemList) stemList.push(f);
    else byLowerStem.set(ls, [f]);
  }
  return { byLowerPath, byLowerPathNoExt, byLowerName, byLowerStem };
}

function resolveImportTargetFast(
  specifier: string,
  sourceFile: FileWithPath,
  index: FileLookupIndex,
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
    const exact =
      index.byLowerPath.get(resolvedPath) ??
      index.byLowerPathNoExt.get(resolvedPath) ??
      index.byLowerPathNoExt.get(`${resolvedPath}/index`);
    if (exact && exact.id !== sourceFile.id) return exact;
  }

  const lowerClean = clean.toLowerCase();
  const slashForm = clean.replace(/\./g, '/').toLowerCase();
  const lastSeg = slashForm.split('/').pop() ?? slashForm;

  const direct =
    index.byLowerPath.get(lowerClean) ??
    index.byLowerPathNoExt.get(slashForm);
  if (direct && direct.id !== sourceFile.id) return direct;

  const byName = index.byLowerName.get(lowerClean);
  if (byName) {
    const found = byName.find((f) => f.id !== sourceFile.id);
    if (found) return found;
  }

  const byStem = index.byLowerStem.get(lastSeg);
  if (byStem) {
    const suffix = `/${slashForm}`;
    const exactSuffix = byStem.find((f) => f.id !== sourceFile.id && stripExt(f.path).toLowerCase().endsWith(suffix));
    if (exactSuffix) return exactSuffix;
    const anyStem = byStem.find((f) => f.id !== sourceFile.id);
    if (anyStem) return anyStem;
  }

  if (slashForm.includes('/')) {
    const suffix = `/${slashForm}`;
    return files.find((f) => f.id !== sourceFile.id && stripExt(f.path).toLowerCase().endsWith(suffix));
  }
  return undefined;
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
  const bend = Math.min(44, len * 0.13) * curveOffset;
  return [mx - (dy / len) * bend, my + (dx / len) * bend];
}

/** Extract only real relationships present in the current project workspace. */
export function buildGraphTopology(
  visibleNodes: WorkspaceNode[],
  visibleFiles: FileWithPath[],
  allNodes: WorkspaceNode[],
  highlightColor: string,
  precomputedPathMap?: Map<string, string>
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
  const folderStyle = resolveFolderStyle(highlightColor);

  for (const n of visibleNodes) {
    if (n.kind !== 'folder') continue;
    addNode({
      id: n.id,
      kind: 'folder',
      label: n.name,
      path: precomputedPathMap?.get(n.id) ?? buildNodePath(n.id, allNodes),
      color: folderStyle.hex,
      rgb: folderStyle.rgb,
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
      lineCount: countLinesFast(f.content),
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

  const fileIndex = buildFileLookupIndex(visibleFiles);

  const symbolOwner = new Map<string, FileWithPath>();
  for (const f of visibleFiles) {
    if (f.content.length > 160_000) continue;
    for (const sym of extractExportedSymbolNames(f)) {
      if (!symbolOwner.has(sym)) symbolOwner.set(sym, f);
    }
  }

  const sqlRgb: [number, number, number] = [0.20, 0.82, 0.74];
  const hasSymbols = symbolOwner.size > 0;
  const identTokenRx = /\b[A-Za-z_]\w*\b/g;

  for (const f of visibleFiles) {
    // Skip binary/data-URI payloads so image assets never stall topology extraction.
    if (/^\s*data:[a-z0-9/+.-]+;base64,/i.test(f.content) || f.content.includes('\0')) continue;

    const importedIds = new Set<string>();
    for (const spec of extractImports(f)) {
      const target = resolveImportTargetFast(spec, f, fileIndex, visibleFiles);
      if (target && nodeIndex.has(target.id)) {
        importedIds.add(target.id);
        addEdge(f.id, target.id, 'import', `imports ${spec}`);
      }
    }

    if (
      hasSymbols &&
      (f.language === 'python' || f.language === 'typescript' || f.language === 'javascript') &&
      f.content.length <= 160_000
    ) {
      // O(uniqueTokens) hash lookup instead of O(allSymbolsInRepo) scan per file.
      const usedTargets = new Set<string>();
      const seenTokens = new Set<string>();
      let tok: RegExpExecArray | null;
      identTokenRx.lastIndex = 0;
      while ((tok = identTokenRx.exec(f.content)) !== null) {
        const name = tok[0];
        if (name.length < 4 || seenTokens.has(name)) continue;
        seenTokens.add(name);
        const owner = symbolOwner.get(name);
        if (!owner || owner.id === f.id || importedIds.has(owner.id) || usedTargets.has(owner.id)) continue;
        if (nodeIndex.has(owner.id)) {
          usedTargets.add(owner.id);
          addEdge(f.id, owner.id, 'symbol', `uses ${name}`);
        }
      }
    }

    // Fast pre-check skips full syntax tokenization on files without any [[wikilink]].
    if (f.content.includes('[[')) {
      for (const link of extractFileWikilinks(f.content, f.language, true)) {
        const target = resolveFileWikilink(link.target, visibleFiles);
        if (target && nodeIndex.has(target.id)) {
          addEdge(f.id, target.id, 'wikilink', link.inComment ? 'comment link' : 'doc link');
        }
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

/** Project topology through disabled layer toggles and collapsed folders, rerouting edges cleanly. */
export function buildActiveGraph(
  fullTopology: GraphTopology,
  disabledLayers: Set<GraphEdgeKind>,
  collapsedFolderIds?: Set<string>
): ActiveGraph {
  const showFolders = !disabledLayers.has('structure');
  const showSql = !disabledLayers.has('sql');
  const hasCollapsed = Boolean(showFolders && collapsedFolderIds && collapsedFolderIds.size > 0);

  // Build parent map for fast ancestor lookup when folding folders.
  const parentById = new Map<string, string | null>();
  for (const n of fullTopology.nodeList) parentById.set(n.id, n.parentId ?? null);

  const foldedTo = new Map<string, string>();
  const collapsedCounts = new Map<string, number>();

  if (hasCollapsed && collapsedFolderIds) {
    for (const n of fullTopology.nodeList) {
      let cur = n.parentId ?? null;
      let highestCollapsed: string | null = null;
      const seen = new Set<string>();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        if (collapsedFolderIds.has(cur)) highestCollapsed = cur;
        cur = parentById.get(cur) ?? null;
      }
      if (highestCollapsed) {
        foldedTo.set(n.id, highestCollapsed);
        if (n.kind === 'file') {
          collapsedCounts.set(highestCollapsed, (collapsedCounts.get(highestCollapsed) ?? 0) + 1);
        }
      }
    }
  }

  const activeNodes = fullTopology.nodeList
    .filter((n) => {
      if (n.kind === 'folder' && !showFolders) return false;
      if (n.kind === 'table' && !showSql) return false;
      if (hasCollapsed && foldedTo.has(n.id)) return false;
      return true;
    })
    .map((n) => ({
      ...n,
      degree: 0,
      inDegree: 0,
      outDegree: 0,
      collapsedChildCount: collapsedCounts.get(n.id),
    }));

  const idxMap = new Map<string, number>();
  activeNodes.forEach((n, i) => idxMap.set(n.id, i));

  const pairCounts = new Map<string, number>();
  const edgeDedupe = new Set<string>();
  const activeEdges: GraphEdge[] = [];
  for (const e of fullTopology.rawEdges) {
    if (disabledLayers.has(e.kind)) continue;
    const fromId = hasCollapsed ? (foldedTo.get(e.from) ?? e.from) : e.from;
    const toId = hasCollapsed ? (foldedTo.get(e.to) ?? e.to) : e.to;
    if (fromId === toId) continue;
    const fi = idxMap.get(fromId);
    const ti = idxMap.get(toId);
    if (fi === undefined || ti === undefined) continue;
    const edgeId = `${fromId}->${toId}:${e.kind}`;
    if (edgeDedupe.has(edgeId)) continue;
    edgeDedupe.add(edgeId);

    const pairKey = fi < ti ? `${fi}:${ti}` : `${ti}:${fi}`;
    const seen = pairCounts.get(pairKey) ?? 0;
    pairCounts.set(pairKey, seen + 1);
    const curveOffset =
      e.kind === 'structure'
        ? 0.2
        : seen === 0
          ? fi < ti
            ? 0.68
            : -0.68
          : (seen % 2 === 1 ? -1 : 1) * (1.05 + seen * 0.3);

    activeEdges.push({
      id: edgeId,
      from: fromId,
      to: toId,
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
      const foldedBoost = n.collapsedChildCount ? Math.min(6, Math.sqrt(n.collapsedChildCount) * 1.6) : 0;
      n.radius = Math.min(24, 11.8 + Math.min(6, n.degree * 0.85) + foldedBoost);
    }
  }

  const neighborSets = activeNodes.map(() => new Set<number>());
  for (const e of activeEdges) {
    neighborSets[e.fromIdx].add(e.toIdx);
    neighborSets[e.toIdx].add(e.fromIdx);
  }
  const twoHopCache = new Map<number, Set<number>>();
  const getTwoHopSet = (idx: number): Set<number> => {
    const cached = twoHopCache.get(idx);
    if (cached) return cached;
    const set = new Set<number>();
    const direct = neighborSets[idx];
    if (direct) {
      for (const n1 of direct) {
        set.add(n1);
        const hop2 = neighborSets[n1];
        if (hop2) {
          for (const n2 of hop2) {
            if (n2 !== idx) set.add(n2);
          }
        }
      }
    }
    if (twoHopCache.size > 64) twoHopCache.clear();
    twoHopCache.set(idx, set);
    return set;
  };

  // Group direct children by parentId in O(N) instead of O(F*N), and assign distinct calm hues.
  const childrenByParent = new Map<string, number[]>();
  for (let ci = 0; ci < activeNodes.length; ci++) {
    const pid = activeNodes[ci].parentId;
    if (!pid) continue;
    const list = childrenByParent.get(pid);
    if (list) list.push(ci);
    else childrenByParent.set(pid, [ci]);
  }

  const clusters: GraphCluster[] = [];
  let clusterColorIdx = 0;
  for (let i = 0; i < activeNodes.length; i++) {
    const n = activeNodes[i];
    if (n.kind !== 'folder') continue;
    const kids = childrenByParent.get(n.id);
    if (!kids || kids.length === 0) continue;
    const members = [i, ...kids];
    const rgb = CLUSTER_PALETTE[clusterColorIdx % CLUSTER_PALETTE.length];
    clusterColorIdx++;
    clusters.push({
      folderIdx: i,
      label: n.label,
      rgb,
      members,
      memberSet: new Set(members),
    });
  }

  return {
    nodes: activeNodes,
    edges: activeEdges,
    idxMap,
    neighborSets,
    getTwoHopSet,
    clusters,
  };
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
    const hubs: number[] = [];
    const core: number[] = [];
    const leaf: number[] = [];
    for (let i = 0; i < count; i++) {
      const n = g.nodes[i];
      if (n.kind === 'folder' || n.degree >= 4) hubs.push(i);
      else if (n.kind === 'file' && n.degree >= 2) core.push(i);
      else leaf.push(i);
    }
    // Sort within each group by parentId then degree so sibling files cluster nicely on arcs.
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

    // Distribute overflowing groups into tidy concentric shells so diameter stays compact.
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
          currentR = 88;
          shellIdx++;
          continue;
        }
        const desiredR = shellIdx === 0 ? Math.max(minFirstR, currentR + 96) : currentR + 92;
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

    placeShells(hubs, 'Hubs', 105, 58);
    placeShells(core, 'Core', currentR + 108, 52);
    placeShells(leaf, 'Modules', currentR + 104, 46);
    return { tx, ty, radialRings, layerBands };
  }

  if (mode === 'hierarchy') {
    const rawTiers: Array<{ label: string; rgb: [number, number, number]; items: number[] }> = [
      { label: 'Folders & Roots', rgb: [0.49, 0.65, 0.87], items: [] },
      { label: 'Entry & Orchestrators', rgb: [0.35, 0.68, 0.98], items: [] },
      { label: 'Shared Modules', rgb: [0.69, 0.56, 0.98], items: [] },
      { label: 'Schemas & Leaves', rgb: [0.20, 0.82, 0.74], items: [] },
    ];
    for (let i = 0; i < count; i++) {
      const n = g.nodes[i];
      if (n.kind === 'folder') rawTiers[0].items.push(i);
      else if (n.kind === 'table') rawTiers[3].items.push(i);
      else if (n.outDegree > n.inDegree) rawTiers[1].items.push(i);
      else if (n.inDegree > 0) rawTiers[2].items.push(i);
      else rawTiers[3].items.push(i);
    }

    const activeTiers = rawTiers.filter((t) => t.items.length > 0);
    const colGap = 104;
    const subRowGap = 76;
    const padX = 52;
    const padTop = 44;
    const padBottom = 34;

    // Choose a balanced column budget so even 200-node tiers form a clean 16:9 diagram.
    const maxTierLen = Math.max(1, ...activeTiers.map((t) => t.items.length));
    const maxCols = Math.max(5, Math.min(14, Math.ceil(Math.sqrt(maxTierLen * 2.4))));

    let maxRowWidth = 0;
    const tierLayouts = activeTiers.map((tier) => {
      tier.items.sort((a, b) => g.nodes[b].degree - g.nodes[a].degree);
      const cols = Math.min(maxCols, tier.items.length);
      const rows = Math.ceil(tier.items.length / maxCols);
      const rowWidth = (cols - 1) * colGap;
      if (rowWidth > maxRowWidth) maxRowWidth = rowWidth;
      return { ...tier, cols, rows };
    });

    const totalHeight =
      tierLayouts.reduce((sum, t) => sum + padTop + (t.rows - 1) * subRowGap + padBottom, 0) +
      Math.max(0, tierLayouts.length - 1) * 28;
    const halfBandW = Math.max(220, maxRowWidth * 0.5 + padX);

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
      yCursor = bandBottom + 28;
    }

    return { tx, ty, radialRings, layerBands };
  }

  return { tx, ty, radialRings, layerBands };
}
