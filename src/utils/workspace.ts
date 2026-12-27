import {
  BacklinkItem,
  CodeLanguage,
  FileWithPath,
  OutlineHeading,
  WikiLinkMatch,
  WorkspaceNode,
} from '../types';
import { tokenizeDocument } from './syntaxHighlighter';

export function inferLanguageFromName(filename: string): CodeLanguage {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (lower.endsWith('.lua')) return 'lua';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.sql') || lower.endsWith('.psql') || lower.endsWith('.mysql') || lower.endsWith('.mariadb') || lower.endsWith('.sqlite')) return 'sql';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.sh') || lower.endsWith('.bash')) return 'bash';
  return 'text';
}

export function getLanguageBadge(lang: CodeLanguage): { short: string; color: string } {
  switch (lang) {
    case 'typescript':
      return { short: 'TS', color: '#38BDF8' };
    case 'javascript':
      return { short: 'JS', color: '#FACC15' };
    case 'python':
      return { short: 'PY', color: '#4ADE80' };
    case 'css':
      return { short: 'CSS', color: '#C084FC' };
    case 'lua':
      return { short: 'LUA', color: '#60A5FA' };
    case 'markdown':
      return { short: 'MD', color: '#FB7185' };
    case 'json':
      return { short: 'JSON', color: '#F59E0B' };
    case 'html':
      return { short: 'HTML', color: '#FB923C' };
    case 'sql':
      return { short: 'SQL', color: '#2DD4BF' };
    case 'rust':
      return { short: 'RS', color: '#F97316' };
    case 'bash':
      return { short: 'SH', color: '#A3E635' };
    default:
      return { short: 'TXT', color: '#94A3B8' };
  }
}

export function sanitizeNodeName(raw: string): string {
  const cleaned = raw.trim().replace(/[/\\:*?"<>|]/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  return cleaned;
}

export function hasSiblingWithName(
  name: string,
  parentId: string | null,
  nodes: WorkspaceNode[],
  excludeId?: string
): boolean {
  const target = name.trim().toLowerCase();
  if (!target) return false;
  return nodes.some(
    (n) =>
      n.id !== excludeId &&
      n.parentId === parentId &&
      n.name.trim().toLowerCase() === target
  );
}

export function makeUniqueSiblingName(
  name: string,
  parentId: string | null,
  kind: 'file' | 'folder',
  nodes: WorkspaceNode[],
  excludeId?: string
): string {
  const baseName = sanitizeNodeName(name) || (kind === 'folder' ? 'folder' : 'untitled.txt');
  if (!hasSiblingWithName(baseName, parentId, nodes, excludeId)) return baseName;
  const dot = kind === 'file' ? baseName.lastIndexOf('.') : -1;
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const ext = dot > 0 ? baseName.slice(dot) : '';
  let idx = 2;
  let candidate = `${stem}_${idx}${ext}`;
  while (hasSiblingWithName(candidate, parentId, nodes, excludeId)) {
    idx++;
    candidate = `${stem}_${idx}${ext}`;
  }
  return candidate;
}

/**
 * Guarantees every node in the workspace has a unique ID and unique case-insensitive
 * sibling name within its parent folder, eliminating any stale or corrupted duplicates.
 */
export function deduplicateWorkspaceNodes(nodes: WorkspaceNode[]): WorkspaceNode[] {
  const seenIds = new Set<string>();
  const keptByKey = new Map<string, string>(); // `${parentId ?? '__root__'}::${lowerName}` -> kept nodeId
  const remapParent = new Map<string, string>();
  const firstPass: WorkspaceNode[] = [];

  for (const raw of nodes) {
    if (!raw || !raw.id || seenIds.has(raw.id)) continue;
    const cleanName = sanitizeNodeName(raw.name);
    if (!cleanName) continue;
    seenIds.add(raw.id);
    const normParent = raw.parentId ?? null;
    const key = `${normParent ?? '__root__'}::${cleanName.toLowerCase()}`;
    const existingId = keptByKey.get(key);
    if (existingId) {
      // Duplicate folder -> remap children to surviving folder; duplicate file -> drop cleanly
      if (raw.kind === 'folder') remapParent.set(raw.id, existingId);
      continue;
    }
    keptByKey.set(key, raw.id);
    firstPass.push(cleanName === raw.name ? raw : { ...raw, name: cleanName });
  }

  const validIds = new Set(firstPass.map((n) => n.id));
  return firstPass.map((n) => {
    if (!n.parentId) return n;
    const mapped = remapParent.get(n.parentId) ?? n.parentId;
    const safeParent = validIds.has(mapped) && mapped !== n.id ? mapped : null;
    return safeParent === n.parentId ? n : { ...n, parentId: safeParent };
  });
}

export function buildNodePathMap(nodes: WorkspaceNode[]): Map<string, string> {
  const byId = new Map<string, WorkspaceNode>();
  for (let i = 0; i < nodes.length; i++) {
    byId.set(nodes[i].id, nodes[i]);
  }
  const cache = new Map<string, string>();
  const resolve = (id: string, depth: number): string => {
    const cached = cache.get(id);
    if (cached !== undefined) return cached;
    const node = byId.get(id);
    if (!node) return '';
    if (!node.parentId || depth >= 32) {
      cache.set(id, node.name);
      return node.name;
    }
    const parentPath = resolve(node.parentId, depth + 1);
    const full = parentPath ? `${parentPath}/${node.name}` : node.name;
    cache.set(id, full);
    return full;
  };
  for (let i = 0; i < nodes.length; i++) {
    resolve(nodes[i].id, 0);
  }
  return cache;
}

export function buildNodePath(nodeId: string, nodes: WorkspaceNode[]): string {
  const byId = new Map<string, WorkspaceNode>();
  for (let i = 0; i < nodes.length; i++) {
    byId.set(nodes[i].id, nodes[i]);
  }
  const parts: string[] = [];
  let curr = byId.get(nodeId);
  let guard = 0;
  while (curr && guard < 32) {
    parts.unshift(curr.name);
    curr = curr.parentId ? byId.get(curr.parentId) : undefined;
    guard++;
  }
  return parts.join('/');
}

export function getAllFilesWithPaths(nodes: WorkspaceNode[]): FileWithPath[] {
  const pathMap = buildNodePathMap(nodes);
  const out: FileWithPath[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind !== 'file') continue;
    out.push({
      ...n,
      kind: 'file' as const,
      path: pathMap.get(n.id) ?? n.name,
      language: n.language ?? inferLanguageFromName(n.name),
      content: n.content ?? '',
    });
  }
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return out;
}

export function collectDescendantIds(folderId: string, nodes: WorkspaceNode[]): Set<string> {
  const out = new Set<string>([folderId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of nodes) {
      if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
        out.add(n.id);
        changed = true;
      }
    }
  }
  return out;
}

export function canMoveNodes(dragIds: string[], targetParentId: string | null, nodes: WorkspaceNode[]): boolean {
  if (dragIds.length === 0) return false;
  for (const id of dragIds) {
    if (targetParentId === id) return false;
    const node = nodes.find((n) => n.id === id);
    if (!node) continue;
    if (node.kind === 'folder' && targetParentId) {
      const descendants = collectDescendantIds(id, nodes);
      if (descendants.has(targetParentId)) return false;
    }
  }
  // Ensure at least one node actually changes parent
  return dragIds.some((id) => {
    const node = nodes.find((n) => n.id === id);
    return node && node.parentId !== targetParentId;
  });
}

export function moveNodesToParent(
  dragIds: string[],
  targetParentId: string | null,
  nodes: WorkspaceNode[]
): WorkspaceNode[] {
  if (!canMoveNodes(dragIds, targetParentId, nodes)) return nodes;
  const moveSet = new Set(dragIds);
  // Avoid moving a child whose ancestor is also being moved
  const topLevelMove = new Set<string>();
  for (const id of dragIds) {
    let curr = nodes.find((n) => n.id === id);
    let hasSelectedAncestor = false;
    while (curr?.parentId) {
      if (moveSet.has(curr.parentId)) {
        hasSelectedAncestor = true;
        break;
      }
      curr = nodes.find((n) => n.id === curr?.parentId);
    }
    if (!hasSelectedAncestor) topLevelMove.add(id);
  }
  const now = new Date().toISOString();
  const destSiblingNames = new Set(
    nodes
      .filter((n) => n.parentId === targetParentId && !topLevelMove.has(n.id))
      .map((n) => n.name.toLowerCase())
  );
  const allowedMove = new Set<string>();
  for (const id of topLevelMove) {
    const node = nodes.find((n) => n.id === id);
    if (!node) continue;
    const lower = node.name.toLowerCase();
    // Strictly prevent duplicate sibling names in destination folder
    if (destSiblingNames.has(lower)) continue;
    destSiblingNames.add(lower);
    allowedMove.add(id);
  }
  if (allowedMove.size === 0) return nodes;
  return nodes.map((n) => (allowedMove.has(n.id) ? { ...n, parentId: targetParentId, updatedAt: now } : n));
}

export function duplicateNodeSubtree(nodeId: string, nodes: WorkspaceNode[]): { nextNodes: WorkspaceNode[]; createdRoot: WorkspaceNode | null } {
  const root = nodes.find((n) => n.id === nodeId);
  if (!root) return { nextNodes: nodes, createdRoot: null };

  const now = new Date().toISOString();
  const makeCopyName = (orig: string, parentId: string | null): string => {
    const siblings = new Set(nodes.filter((n) => n.parentId === parentId).map((n) => n.name.toLowerCase()));
    const dot = orig.lastIndexOf('.');
    const base = dot > 0 && root.kind === 'file' ? orig.slice(0, dot) : orig;
    const ext = dot > 0 && root.kind === 'file' ? orig.slice(dot) : '';
    let candidate = `${base}_copy${ext}`;
    let idx = 2;
    while (siblings.has(candidate.toLowerCase())) {
      candidate = `${base}_copy${idx}${ext}`;
      idx++;
    }
    return candidate;
  };

  const descendants = collectDescendantIds(nodeId, nodes);
  const idMap = new Map<string, string>();
  for (const id of descendants) {
    const src = nodes.find((n) => n.id === id)!;
    idMap.set(id, `${src.kind === 'folder' ? 'dir' : 'file'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  }

  const clones: WorkspaceNode[] = [];
  for (const id of descendants) {
    const src = nodes.find((n) => n.id === id)!;
    const isRoot = id === nodeId;
    clones.push({
      ...src,
      id: idMap.get(id)!,
      name: isRoot ? makeCopyName(src.name, src.parentId) : src.name,
      parentId: isRoot ? src.parentId : (src.parentId ? idMap.get(src.parentId) ?? src.parentId : null),
      createdAt: now,
      updatedAt: now,
    });
  }

  const createdRoot = clones.find((c) => c.id === idMap.get(nodeId)) ?? null;
  return { nextNodes: [...nodes, ...clones], createdRoot };
}

function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export interface WikilinkIndex {
  byExactPath: Map<string, FileWithPath>;
  byPathNoExt: Map<string, FileWithPath>;
  byExactName: Map<string, FileWithPath>;
  byStem: Map<string, FileWithPath>;
}

export function createWikilinkIndex(files: FileWithPath[]): WikilinkIndex {
  const byExactPath = new Map<string, FileWithPath>();
  const byPathNoExt = new Map<string, FileWithPath>();
  const byExactName = new Map<string, FileWithPath>();
  const byStem = new Map<string, FileWithPath>();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const pLower = f.path.toLowerCase();
    const pNoExt = stripExt(f.path).toLowerCase();
    const nLower = f.name.toLowerCase();
    const stem = stripExt(f.name).toLowerCase();
    if (!byExactPath.has(pLower)) byExactPath.set(pLower, f);
    if (!byPathNoExt.has(pNoExt)) byPathNoExt.set(pNoExt, f);
    if (!byExactName.has(nLower)) byExactName.set(nLower, f);
    if (!byStem.has(stem)) byStem.set(stem, f);
  }
  return { byExactPath, byPathNoExt, byExactName, byStem };
}

export function resolveFileWikilinkFromIndex(
  target: string,
  index: WikilinkIndex
): FileWithPath | undefined {
  const hashIdx = target.indexOf('#');
  const raw = hashIdx >= 0 ? target.slice(0, hashIdx) : target;
  const clean = raw.trim().replace(/^\.?\//, '').toLowerCase();
  if (!clean) return undefined;
  return (
    index.byExactPath.get(clean) ??
    index.byPathNoExt.get(clean) ??
    index.byExactName.get(clean) ??
    index.byStem.get(clean)
  );
}

export function resolveFileWikilink(target: string, files: FileWithPath[]): FileWithPath | undefined {
  const clean = target.split('#')[0].trim().replace(/^\.?\//, '').toLowerCase();
  if (!clean) return undefined;

  // 1. Exact path match (e.g. "src/utils/lexer.js" or ".mindforge/init.lua")
  const exactPath = files.find((f) => f.path.toLowerCase() === clean);
  if (exactPath) return exactPath;

  // 2. Path match without extension (e.g. "docs/Architecture")
  const pathNoExt = files.find((f) => stripExt(f.path).toLowerCase() === clean);
  if (pathNoExt) return pathNoExt;

  // 3. Exact filename match (e.g. "init.lua" or "lexer.js")
  const exactName = files.find((f) => f.name.toLowerCase() === clean);
  if (exactName) return exactName;

  // 4. Filename stem match (e.g. "Architecture" -> "docs/Architecture.md")
  const stemMatch = files.find((f) => stripExt(f.name).toLowerCase() === clean);
  if (stemMatch) return stemMatch;

  return undefined;
}

/**
 * Extracts all [[wikilinks]] from a file — across Markdown content OR strictly inside comments for code files.
 */
export function extractFileWikilinks(
  content: string,
  language: CodeLanguage,
  enableInComments = true
): WikiLinkMatch[] {
  const tokenized = tokenizeDocument(content, language, enableInComments);
  const lines = content.split('\n');
  const matches: WikiLinkMatch[] = [];
  let lineOffset = 0;

  for (let lineIdx = 0; lineIdx < tokenized.length; lineIdx++) {
    const lineTokens = tokenized[lineIdx];
    for (const tok of lineTokens) {
      if (tok.kind === 'comment-wikilink' || tok.kind === 'markdown-wikilink') {
        const rawTarget = tok.wikiTarget ?? '';
        const hashIdx = rawTarget.indexOf('#');
        const target = (hashIdx >= 0 ? rawTarget.slice(0, hashIdx) : rawTarget).trim();
        const section = hashIdx >= 0 ? rawTarget.slice(hashIdx + 1).trim() : null;
        if (target) {
          matches.push({
            raw: tok.value,
            target,
            alias: tok.wikiAlias ?? null,
            section,
            start: lineOffset + tok.colStart,
            end: lineOffset + tok.colEnd,
            lineIndex: lineIdx,
            colStart: tok.colStart,
            colEnd: tok.colEnd,
            inComment: tok.kind === 'comment-wikilink',
          });
        }
      }
    }
    lineOffset += (lines[lineIdx]?.length ?? 0) + 1;
  }

  return matches;
}

export function findWorkspaceBacklinks(
  targetFile: FileWithPath,
  files: FileWithPath[],
  enableInComments = true
): BacklinkItem[] {
  const index = createWikilinkIndex(files);
  const results: BacklinkItem[] = [];
  for (const file of files) {
    if (file.id === targetFile.id) continue;
    if (!file.content.includes('[[')) continue;
    const links = extractFileWikilinks(file.content, file.language, enableInComments);
    if (links.length === 0) continue;
    const lines = file.content.split('\n');
    for (const link of links) {
      const resolved = resolveFileWikilinkFromIndex(link.target, index);
      if (resolved && resolved.id === targetFile.id) {
        results.push({
          fileId: file.id,
          fileName: file.name,
          filePath: file.path,
          language: file.language,
          snippet: (lines[link.lineIndex] ?? '').trim().slice(0, 120),
          lineNumber: link.lineIndex + 1,
          charOffset: link.start,
          inComment: link.inComment,
        });
      }
    }
  }
  return results;
}

/**
 * Extracts navigable symbols for Outline pane across TS, JS, Python, CSS, Lua, and Markdown.
 */
export function extractFileSymbols(content: string, language: CodeLanguage): OutlineHeading[] {
  const lines = content.split('\n');
  const symbols: OutlineHeading[] = [];
  let offset = 0;
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (language === 'markdown') {
      if (trimmed.startsWith('```')) {
        inFence = !inFence;
      } else if (!inFence) {
        const m = trimmed.match(/^(#{1,6})\s+(.+)$/);
        if (m) {
          symbols.push({
            level: m[1].length,
            text: m[2].replace(/[*_`]/g, '').trim(),
            kind: 'heading',
            lineIndex: i,
            charOffset: offset,
          });
        }
      }
    } else if (language === 'typescript' || language === 'javascript') {
      const iface = trimmed.match(/^(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z0-9_]+)/);
      const cls = trimmed.match(/^(?:export\s+)?(?:default\s+)?class\s+([A-Za-z0-9_]+)/);
      const fn = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)/);
      const arrow = trimmed.match(/^(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|[A-Za-z0-9_]+\s*=>)/);
      if (iface) symbols.push({ level: 1, text: iface[1], kind: 'interface', lineIndex: i, charOffset: offset });
      else if (cls) symbols.push({ level: 1, text: cls[1], kind: 'class', lineIndex: i, charOffset: offset });
      else if (fn) symbols.push({ level: 2, text: `${fn[1]}()`, kind: 'function', lineIndex: i, charOffset: offset });
      else if (arrow) symbols.push({ level: 2, text: arrow[1], kind: 'function', lineIndex: i, charOffset: offset });
    } else if (language === 'python') {
      const cls = line.match(/^class\s+([A-Za-z0-9_]+)/);
      const def = line.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z0-9_]+)/);
      if (cls) symbols.push({ level: 1, text: cls[1], kind: 'class', lineIndex: i, charOffset: offset });
      else if (def)
        symbols.push({
          level: def[1].length > 0 ? 2 : 1,
          text: `${def[2]}()`,
          kind: 'function',
          lineIndex: i,
          charOffset: offset,
        });
    } else if (language === 'css') {
      const sel = trimmed.match(/^([.:#@][A-Za-z0-9_-][^{]*)\s*\{/);
      if (sel) {
        symbols.push({
          level: sel[1].startsWith('@') ? 1 : 2,
          text: sel[1].trim(),
          kind: 'selector',
          lineIndex: i,
          charOffset: offset,
        });
      }
    } else if (language === 'lua') {
      const fn = trimmed.match(/^(?:local\s+)?function\s+([A-Za-z0-9_.:]+)/);
      const opt = trimmed.match(/^(vim\.(?:g|opt)\.[A-Za-z0-9_]+)\s*=/);
      const map = trimmed.match(/^vim\.keymap\.set\([^,]+,\s*["']([^"']+)["']/);
      if (fn) symbols.push({ level: 1, text: `${fn[1]}()`, kind: 'function', lineIndex: i, charOffset: offset });
      else if (opt) symbols.push({ level: 2, text: opt[1], kind: 'config', lineIndex: i, charOffset: offset });
      else if (map) symbols.push({ level: 2, text: `keymap ${map[1]}`, kind: 'config', lineIndex: i, charOffset: offset });
    } else if (language === 'sql') {
      const createTbl = trimmed.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|INDEX|FUNCTION)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_."`]+)/i);
      const cte = trimmed.match(/^WITH\s+([A-Za-z0-9_]+)\s+AS\s*\(/i);
      const sel = trimmed.match(/^SELECT\s+(.{1,42})/i);
      if (createTbl) symbols.push({ level: 1, text: createTbl[0].slice(0, 44), kind: 'class', lineIndex: i, charOffset: offset });
      else if (cte) symbols.push({ level: 1, text: `CTE ${cte[1]}`, kind: 'interface', lineIndex: i, charOffset: offset });
      else if (sel) symbols.push({ level: 2, text: `SELECT ${sel[1].trim()}`, kind: 'function', lineIndex: i, charOffset: offset });
    }

    offset += line.length + 1;
  }

  return symbols;
}

/**
 * Checks whether a cursor position inside a code file sits inside a comment (for `[[` wikilink autocomplete).
 */
export function isCursorInComment(content: string, cursor: number, language: CodeLanguage): boolean {
  if (language === 'markdown') return true;
  const before = content.slice(0, cursor);
  const lastNl = before.lastIndexOf('\n');
  const lineBefore = before.slice(lastNl + 1);

  if (language === 'typescript' || language === 'javascript' || language === 'rust') {
    if (lineBefore.includes('//')) return true;
    const lastOpen = before.lastIndexOf('/*');
    const lastClose = before.lastIndexOf('*/');
    return lastOpen > lastClose;
  }
  if (language === 'python') {
    if (lineBefore.includes('#')) return true;
    const tripleDouble = (before.match(/"""/g) || []).length;
    const tripleSingle = (before.match(/'''/g) || []).length;
    return tripleDouble % 2 === 1 || tripleSingle % 2 === 1;
  }
  if (language === 'css') {
    const lastOpen = before.lastIndexOf('/*');
    const lastClose = before.lastIndexOf('*/');
    return lastOpen > lastClose;
  }
  if (language === 'lua') {
    return lineBefore.includes('--');
  }
  if (language === 'sql') {
    if (lineBefore.includes('--')) return true;
    const lastOpen = before.lastIndexOf('/*');
    const lastClose = before.lastIndexOf('*/');
    return lastOpen > lastClose;
  }
  if (language === 'html') {
    const lastOpen = before.lastIndexOf('<!--');
    const lastClose = before.lastIndexOf('-->');
    return lastOpen > lastClose;
  }
  if (language === 'bash') {
    return lineBefore.includes('#');
  }
  return false;
}
