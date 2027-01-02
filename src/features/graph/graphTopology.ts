/**
 * @file src/features/graph/graphTopology.ts
 * @description Fast relationship extractors (imports, exported symbols, SQL tables, wikilinks),
 * workspace topology builder (`buildGraphTopology`), and active-layer projection (`buildActiveGraph`).
 * Re-exports all types, color helpers, and Radial/Hierarchy layout math from `graphTopologyTypes.ts`.
 */
import { CodeLanguage, FileWithPath, WorkspaceNode } from '../../types';
import {
  buildNodePath,
  extractFileWikilinks,
  getLanguageBadge,
  resolveFileWikilink,
} from '../../utils/workspace';
import {
  ActiveGraph,
  CLUSTER_PALETTE,
  detectEntryNodeIdx,
  GraphCluster,
  GraphEdge,
  GraphEdgeKind,
  GraphNode,
  GraphTopology,
  hexToRgb01,
  resolveFolderStyle,
  SQL_STOPWORDS,
  SYMBOL_STOPWORDS,
} from './graphTopologyTypes';

export * from './graphTopologyTypes';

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

function stripJsEsmExt(p: string): string {
  return p.replace(/\.(?:[cm]?js|jsx)$/i, '');
}

function resolveImportTargetFast(
  specifier: string,
  sourceFile: FileWithPath,
  index: FileLookupIndex
): FileWithPath | undefined {
  const clean = specifier.trim().replace(/['"`]/g, '');
  if (!clean) return undefined;

  const lookupByPath = (rawPath: string): FileWithPath | undefined => {
    const lp = rawPath.toLowerCase();
    const lpNoEsm = stripJsEsmExt(lp);
    const candidates = [
      index.byLowerPath.get(lp),
      index.byLowerPathNoExt.get(lp),
      index.byLowerPathNoExt.get(lpNoEsm),
      index.byLowerPathNoExt.get(`${lp}/index`),
      index.byLowerPathNoExt.get(`${lpNoEsm}/index`),
    ];
    return candidates.find((c) => c && c.id !== sourceFile.id);
  };

  if (clean.startsWith('.')) {
    const baseParts = sourceFile.path.split('/').slice(0, -1);
    const relParts = clean.split('/');
    for (const part of relParts) {
      if (part === '.' || part === '') continue;
      if (part === '..') baseParts.pop();
      else baseParts.push(part);
    }
    const exact = lookupByPath(baseParts.join('/'));
    if (exact) return exact;
    return undefined;
  }

  // Handle common TS/Vite root aliases (@/..., ~/...)
  if (clean.startsWith('@/') || clean.startsWith('~/')) {
    const aliased = clean.slice(2);
    const match = lookupByPath(`src/${aliased}`) ?? lookupByPath(aliased);
    if (match) return match;
    return undefined;
  }

  const lowerClean = clean.toLowerCase();
  const slashForm = stripJsEsmExt(clean.replace(/\./g, '/').toLowerCase());
  const lastSeg = slashForm.split('/').pop() ?? slashForm;

  const direct = index.byLowerPath.get(lowerClean) ?? index.byLowerPathNoExt.get(slashForm);
  if (direct && direct.id !== sourceFile.id) return direct;

  const byName = index.byLowerName.get(lowerClean);
  if (byName) {
    const filtered = byName.filter((f) => f.id !== sourceFile.id);
    if (filtered.length === 1) return filtered[0];
  }

  const byStem = index.byLowerStem.get(lastSeg);
  if (byStem) {
    const suffix = `/${slashForm}`;
    const exactSuffix = byStem.find(
      (f) => f.id !== sourceFile.id && stripExt(f.path).toLowerCase().endsWith(suffix)
    );
    if (exactSuffix) return exactSuffix;
    // Only fall back to stem match when the filename is uniquely owned in the workspace
    // (prevents bogus cross-folder links for generic names like index/types/utils).
    const candidates = byStem.filter((f) => f.id !== sourceFile.id);
    if (candidates.length === 1 && lastSeg.length >= 4 && !/^(index|types|utils|main|app|mod|lib|config|constants|helpers?)$/.test(lastSeg)) {
      return candidates[0];
    }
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
  } else if (file.language === 'rust') {
    // Support Rust `mod foo;` and `use crate::foo::bar;` intra-crate links
    const modRe = /^\s*(?:pub\s+)?mod\s+([A-Za-z_][A-Za-z0-9_]*)\s*;/gm;
    const useRe = /^\s*(?:pub\s+)?use\s+(?:crate|super|self)::([A-Za-z0-9_:]+)/gm;
    let m: RegExpExecArray | null;
    while ((m = modRe.exec(content)) !== null) specs.add(m[1]);
    while ((m = useRe.exec(content)) !== null) specs.add(m[1].split('::')[0]);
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
  } else if (file.language === 'rust') {
    const rx = /^\s*pub(?:\([^)]*\))?\s+(?:async\s+)?(?:fn|struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]{3,})/gm;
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
    const lowerName = f.name.toLowerCase();
    // Differentiate UI components (.tsx/.jsx) from core logic (.ts/.js) for richer visual clarity
    const fileColor =
      lowerName.endsWith('.tsx') || lowerName.endsWith('.jsx')
        ? '#22D3EE'
        : lowerName.endsWith('.ts') || lowerName.endsWith('.mts')
          ? '#60A5FA'
          : badge.color;
    addNode({
      id: f.id,
      kind: 'file',
      label: f.name,
      path: f.path,
      color: fileColor,
      rgb: hexToRgb01(fileColor),
      radius: 12,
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
  // Only index specific exported symbols (>= 6 chars) owned by a single file so common
  // short helper names never cause an unreadable O(N^2) edge hairball.
  const symbolOwner = new Map<string, FileWithPath | null>();
  for (const f of visibleFiles) {
    if (f.content.length > 160_000) continue;
    for (const sym of extractExportedSymbolNames(f)) {
      if (sym.length < 6) continue;
      if (!symbolOwner.has(sym)) symbolOwner.set(sym, f);
      else symbolOwner.set(sym, null); // Ambiguous multi-file export — skip heuristic link
    }
  }

  const sqlRgb: [number, number, number] = [0.20, 0.82, 0.74];
  const hasSymbols = symbolOwner.size > 0;
  const identTokenRx = /\b[A-Za-z_]\w*\b/g;
  const pendingSymbolEdges: Array<{ from: string; to: string; sym: string }> = [];
  const symRefFileCount = new Map<string, number>();

  for (const f of visibleFiles) {
    // Skip binary/data-URI payloads so image assets never stall topology extraction.
    if (/^\s*data:[a-z0-9/+.-]+;base64,/i.test(f.content) || f.content.includes('\0')) continue;

    const importedIds = new Set<string>();
    for (const spec of extractImports(f)) {
      const target = resolveImportTargetFast(spec, f, fileIndex);
      if (target && nodeIndex.has(target.id)) {
        importedIds.add(target.id);
        addEdge(f.id, target.id, 'import', `imports ${spec}`);
      }
    }

    if (
      hasSymbols &&
      (f.language === 'python' || f.language === 'typescript' || f.language === 'javascript' || f.language === 'rust') &&
      f.content.length <= 160_000
    ) {
      // Collect candidate non-imported symbol references; filter out overly common global names below.
      const usedTargets = new Set<string>();
      const seenTokens = new Set<string>();
      let addedForFile = 0;
      let tok: RegExpExecArray | null;
      identTokenRx.lastIndex = 0;
      while ((tok = identTokenRx.exec(f.content)) !== null) {
        const name = tok[0];
        if (name.length < 6 || seenTokens.has(name)) continue;
        seenTokens.add(name);
        const owner = symbolOwner.get(name);
        if (!owner || owner.id === f.id || importedIds.has(owner.id) || usedTargets.has(owner.id)) continue;
        if (nodeIndex.has(owner.id)) {
          usedTargets.add(owner.id);
          symRefFileCount.set(name, (symRefFileCount.get(name) ?? 0) + 1);
          pendingSymbolEdges.push({ from: f.id, to: owner.id, sym: name });
          addedForFile++;
          if (addedForFile >= 3) break;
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

  // Emit only focused, non-spammy heuristic symbol links (referenced in at most 8 files).
  for (const cand of pendingSymbolEdges) {
    if ((symRefFileCount.get(cand.sym) ?? 0) <= 8) {
      addEdge(cand.from, cand.to, 'symbol', `uses ${cand.sym}`);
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

  // Group direct children by parentId in O(N) and assign calm architectural cluster hues.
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

  const activeGraph: ActiveGraph = {
    nodes: activeNodes,
    edges: activeEdges,
    idxMap,
    neighborSets,
    getTwoHopSet,
    clusters,
    entryNodeId: null,
  };

  // Spot the primary entry / main file and promote its visual weight subtly.
  const entryIdx = detectEntryNodeIdx(activeGraph);
  if (entryIdx >= 0 && activeNodes[entryIdx]?.kind === 'file') {
    activeNodes[entryIdx].isEntry = true;
    activeNodes[entryIdx].radius = Math.max(activeNodes[entryIdx].radius, 15.5);
    activeGraph.entryNodeId = activeNodes[entryIdx].id;
  }

  return activeGraph;
}
