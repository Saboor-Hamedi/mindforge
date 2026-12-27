import { FileWithPath } from '../types';
import { filterVisibleFiles, filterWorkspaceUserFiles } from './excludeFilter';

export interface SymbolLocation {
  fileId: string;
  filePath: string;
  fileName: string;
  line: number; // 1-based
  col: number; // 1-based
  offset: number;
  preview: string;
  kind: 'class' | 'function' | 'type' | 'variable' | 'table' | 'reference';
  isDefinition: boolean;
}

const IDENT_CHAR_RE = /[A-Za-z0-9_$]/;

const IGNORED_KEYWORDS = new Set([
  'if', 'else', 'elif', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue',
  'return', 'import', 'from', 'export', 'default', 'as', 'const', 'let', 'var',
  'function', 'class', 'interface', 'type', 'enum', 'def', 'async', 'await', 'try',
  'catch', 'except', 'finally', 'raise', 'throw', 'new', 'typeof', 'in', 'of', 'is',
  'not', 'and', 'or', 'true', 'false', 'True', 'False', 'None', 'null', 'undefined',
  'void', 'this', 'self', 'super', 'pass', 'with', 'yield', 'lambda', 'select',
  'where', 'join', 'order', 'group', 'limit', 'insert', 'update', 'delete', 'create',
  'table', 'values', 'into', 'set', 'begin', 'end', 'then', 'local',
]);

/**
 * Extracts the identifier under or immediately adjacent to `offset`.
 */
export function getIdentifierAtOffset(
  content: string,
  offset: number
): { name: string; start: number; end: number } | null {
  if (!content) return null;
  let idx = Math.max(0, Math.min(offset, content.length));
  if (idx === content.length || !IDENT_CHAR_RE.test(content[idx])) {
    if (idx > 0 && IDENT_CHAR_RE.test(content[idx - 1])) {
      idx -= 1;
    } else {
      return null;
    }
  }
  let start = idx;
  while (start > 0 && IDENT_CHAR_RE.test(content[start - 1])) start--;
  let end = idx + 1;
  while (end < content.length && IDENT_CHAR_RE.test(content[end])) end++;
  const name = content.slice(start, end);
  if (!name || /^\d+$/.test(name) || IGNORED_KEYWORDS.has(name) || IGNORED_KEYWORDS.has(name.toLowerCase())) {
    return null;
  }
  return { name, start, end };
}

function escapeRx(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectDefinitionKindOnLine(
  line: string,
  symbolName: string,
  language: FileWithPath['language']
): SymbolLocation['kind'] | null {
  const esc = escapeRx(symbolName);
  const trimmed = line.trimStart();

  if (language === 'python') {
    if (new RegExp(`^class\\s+${esc}\\b`).test(trimmed)) return 'class';
    if (new RegExp(`^(?:async\\s+)?def\\s+${esc}\\b`).test(trimmed)) return 'function';
    if (new RegExp(`^${esc}\\s*(?::[^=]+)?=(?!=)`).test(trimmed)) return 'variable';
    return null;
  }

  if (language === 'typescript' || language === 'javascript') {
    if (new RegExp(`^(?:export\\s+)?(?:default\\s+)?(?:abstract\\s+)?class\\s+${esc}\\b`).test(trimmed)) {
      return 'class';
    }
    if (new RegExp(`^(?:export\\s+)?(?:interface|type|enum)\\s+${esc}\\b`).test(trimmed)) {
      return 'type';
    }
    if (
      new RegExp(`^(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?function\\s+${esc}\\b`).test(trimmed) ||
      new RegExp(`^(?:export\\s+)?(?:const|let|var)\\s+${esc}\\s*(?::[^=]+)?=\\s*(?:React\\.memo\\(|useCallback\\(|async\\s+)?(?:\\([^)]*\\)|[A-Za-z_$]\\w*)\\s*=>`).test(trimmed) ||
      new RegExp(`^(?:public|private|protected|static|async|readonly\\s+)*${esc}\\s*\\(`).test(trimmed)
    ) {
      return 'function';
    }
    if (new RegExp(`^(?:export\\s+)?(?:const|let|var)\\s+${esc}\\b`).test(trimmed)) {
      return 'variable';
    }
    if (new RegExp(`^(?:readonly\\s+)?${esc}\\??\\s*:`).test(trimmed) && !trimmed.startsWith('case ')) {
      return 'variable';
    }
    return null;
  }

  if (language === 'sql') {
    if (
      new RegExp(
        `^CREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:TEMP\\s+|TEMPORARY\\s+)?(?:TABLE|VIEW|FUNCTION|PROCEDURE|SEQUENCE)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?["\`]?${esc}\\b`,
        'i'
      ).test(trimmed)
    ) {
      return 'table';
    }
    return null;
  }

  if (language === 'rust') {
    if (new RegExp(`^(?:pub(?:\\([^)]*\\))?\\s+)?(?:struct|enum|trait|type)\\s+${esc}\\b`).test(trimmed)) return 'type';
    if (new RegExp(`^(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+${esc}\\b`).test(trimmed)) return 'function';
    return null;
  }

  if (language === 'lua') {
    if (new RegExp(`^(?:local\\s+)?function\\s+(?:[A-Za-z0-9_.:]+[.:])?${esc}\\b`).test(trimmed)) {
      return 'function';
    }
    if (new RegExp(`^(?:local\\s+)?${esc}\\s*=`).test(trimmed)) return 'variable';
    return null;
  }

  return null;
}

/**
 * Finds all definitions of `symbolName` across workspace files, prioritizing:
 * 1. Exact class / function / type / table definitions over variable assignments
 * 2. Definitions in the active file (or matching module) first
 */
export function findSymbolDefinitions(
  symbolName: string,
  allFiles: FileWithPath[],
  activeFileId: string | null,
  excludePatterns: string[] = []
): SymbolLocation[] {
  const candidates = filterVisibleFiles(filterWorkspaceUserFiles(allFiles), excludePatterns);
  const defs: SymbolLocation[] = [];
  const wordRx = new RegExp(`\\b${escapeRx(symbolName)}\\b`);

  for (const file of candidates) {
    const lines = file.content.split('\n');
    let offset = 0;
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      if (wordRx.test(line)) {
        const kind = detectDefinitionKindOnLine(line, symbolName, file.language);
        if (kind) {
          const colIdx = line.search(wordRx);
          defs.push({
            fileId: file.id,
            filePath: file.path,
            fileName: file.name,
            line: li + 1,
            col: Math.max(1, colIdx + 1),
            offset: offset + Math.max(0, colIdx),
            preview: line.trim().slice(0, 140),
            kind,
            isDefinition: true,
          });
        }
      }
      offset += line.length + 1;
    }
  }

  const kindRank = (k: SymbolLocation['kind']) =>
    k === 'class' || k === 'function' || k === 'type' || k === 'table' ? 0 : 1;

  defs.sort((a, b) => {
    const kr = kindRank(a.kind) - kindRank(b.kind);
    if (kr !== 0) return kr;
    const activeA = a.fileId === activeFileId ? 0 : 1;
    const activeB = b.fileId === activeFileId ? 0 : 1;
    if (activeA !== activeB) return activeA - activeB;
    return a.filePath.localeCompare(b.filePath) || a.line - b.line;
  });

  return defs;
}

/**
 * Finds every occurrence (definitions + call sites / references) of `symbolName` across the workspace.
 */
export function findSymbolReferences(
  symbolName: string,
  allFiles: FileWithPath[],
  excludePatterns: string[] = [],
  maxResults = 250
): SymbolLocation[] {
  const candidates = filterVisibleFiles(filterWorkspaceUserFiles(allFiles), excludePatterns);
  const refs: SymbolLocation[] = [];
  const wordRx = new RegExp(`\\b${escapeRx(symbolName)}\\b`, 'g');

  for (const file of candidates) {
    const lines = file.content.split('\n');
    let offset = 0;
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      wordRx.lastIndex = 0;
      let m: RegExpExecArray | null;
      const defKind = detectDefinitionKindOnLine(line, symbolName, file.language);
      while ((m = wordRx.exec(line)) !== null) {
        refs.push({
          fileId: file.id,
          filePath: file.path,
          fileName: file.name,
          line: li + 1,
          col: m.index + 1,
          offset: offset + m.index,
          preview: line.trim().slice(0, 140),
          kind: defKind ?? 'reference',
          isDefinition: Boolean(defKind),
        });
        if (refs.length >= maxResults) return refs;
      }
      offset += line.length + 1;
    }
  }

  // Sort definitions first, then by file path & line
  refs.sort((a, b) => {
    if (a.isDefinition !== b.isDefinition) return a.isDefinition ? -1 : 1;
    return a.filePath.localeCompare(b.filePath) || a.line - b.line || a.col - b.col;
  });

  return refs;
}
