/**
 * @file src/features/editor/utils/completionEngine.ts
 * @description Orchestrates context-aware autocomplete ranking across Python, SQL, TS/JS, Lua, and CSS.
 * @structure feature: editor / utils / css
 * @calledBy src/utils/completionEngine.ts (barrel re-export)
 */
import { CodeLanguage, CompletionItem, FileWithPath, SqlDialect } from '../../../types';
import { fuzzyScore } from '../../../utils/wikilinks';
import { getSqlCompletions } from '../../../utils/sqlEngine';
import { getSettingSchemaByKey, SETTINGS_SCHEMA_DOCS } from '../../../utils/vscodeImport';
import {
  CSS_COMPLETIONS,
  LUA_COMPLETIONS,
  PYTHON_AUTO_IMPORT_SYMBOLS,
  PYTHON_BUILTINS,
  PYTHON_DEFAULT_MEMBERS,
  PYTHON_KEYWORDS,
  PYTHON_PLUGIN_SNIPPETS,
  PYTHON_STDLIB_MODULES,
  PYTHON_TYPE_MEMBERS,
  TS_JS_COMPLETIONS,
  TS_JS_MEMBER_POOLS,
} from './completionCatalogs';
import {
  classMembersToCompletions,
  extractBufferSymbols,
  extractSqlSchemaAndAliases,
  findEnclosingPythonClass,
  inferPythonVarTypes,
  parsePythonClasses,
} from './completionSymbols';
import {
  computeRelativeModulePath,
  getEmmetCompletion,
  getSmartPathCompletions,
  parseActiveTsJsImports,
} from './smartIntelligence';
import {
  detectHtmlEmbeddedContext,
  getCssContextCompletions,
  getHtmlCompletions,
} from './webIntelligence';

export interface CodeCompletionResult {
  triggerStart: number;
  query: string;
  items: CompletionItem[];
  isMemberAccess: boolean;
}

const PYTHON_DECLARATION_NAME_RE = /^\s*(?:async\s+)?(?:def|class)\s+[A-Za-z_][A-Za-z0-9_]*$/;

export function parseActivePythonImports(content: string): Set<string> {
  const imported = new Set<string>();
  const lines = content.split('\n');
  let inMultilineFrom = false;

  for (const raw of lines) {
    const code = raw.split('#')[0]?.trim() ?? '';
    if (!code) continue;

    if (inMultilineFrom) {
      code
        .replace(/[()]/g, '')
        .split(',')
        .forEach((p) => {
          const alias = p.trim().split(/\s+as\s+/).pop()?.trim();
          if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) imported.add(alias);
        });
      if (code.includes(')')) inMultilineFrom = false;
      continue;
    }

    const impM = code.match(/^import\s+(.+)$/);
    if (impM) {
      impM[1].split(',').forEach((clause) => {
        const parts = clause.trim().split(/\s+as\s+/);
        const bound = (parts[1] ?? parts[0]?.split('.')[0])?.trim();
        if (bound && /^[A-Za-z_][A-Za-z0-9_]*$/.test(bound)) imported.add(bound);
      });
      continue;
    }

    const fromM = code.match(/^from\s+[A-Za-z0-9_.]+\s+import\s+(.+)$/);
    if (fromM) {
      const rhs = fromM[1].trim();
      if (rhs.startsWith('(') && !rhs.includes(')')) inMultilineFrom = true;
      rhs
        .replace(/[()]/g, '')
        .split(',')
        .forEach((p) => {
          const alias = p.trim().split(/\s+as\s+/).pop()?.trim();
          if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) imported.add(alias);
        });
    }
  }
  return imported;
}

/**
 * Inserts an auto-import statement cleanly at the top of a Python buffer
 * (or merges into an existing single-line `from <mod> import ...` clause).
 * Returns `{ nextText, addedBeforeOffset }` so cursor position stays exact.
 */
export function insertAutoImportIntoPython(
  source: string,
  importStmt: string,
  cursorOffset: number
): { nextText: string; cursorDelta: number } {
  const cleanStmt = importStmt.trim();
  if (!cleanStmt) return { nextText: source, cursorDelta: 0 };

  const fromM = cleanStmt.match(/^from\s+([A-Za-z0-9_.]+)\s+import\s+([A-Za-z_][A-Za-z0-9_]*)$/);
  const bareM = cleanStmt.match(/^import\s+([A-Za-z_][A-Za-z0-9_.]*)$/);
  const activeImports = parseActivePythonImports(source);
  const targetSym = fromM ? fromM[2] : bareM ? bareM[1].split('.')[0] : '';
  if (targetSym && activeImports.has(targetSym)) {
    return { nextText: source, cursorDelta: 0 };
  }

  const lines = source.split('\n');
  let offset = 0;

  // Try merging into an existing single-line `from <mod> import a, b`
  if (fromM) {
    const mod = fromM[1];
    const sym = fromM[2];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const commentIdx = ln.indexOf('#');
      const codePart = (commentIdx === -1 ? ln : ln.slice(0, commentIdx)).trimEnd();
      const commentPart = commentIdx === -1 ? '' : ' ' + ln.slice(commentIdx);
      const existingFrom = codePart.match(new RegExp(`^from\\s+${mod.replace(/\./g, '\\.')}\\s+import\\s+([^()]+)$`));
      if (existingFrom && !existingFrom[1].includes('*')) {
        const insertStr = `, ${sym}`;
        const updatedLine = `${codePart}${insertStr}${commentPart}`;
        const editPoint = offset + codePart.length;
        lines[i] = updatedLine;
        return {
          nextText: lines.join('\n'),
          cursorDelta: editPoint <= cursorOffset ? insertStr.length : 0,
        };
      }
      offset += ln.length + 1;
    }
  }

  // Find clean top-of-file insertion line (below shebang, comments, module docstring, and existing imports)
  let insertLine = 0;
  let idx = 0;
  while (idx < lines.length && (lines[idx].startsWith('#!') || lines[idx].trim().startsWith('#'))) {
    idx++;
  }
  insertLine = idx;

  // Skip leading module docstring if present
  if (idx < lines.length) {
    const t = lines[idx].trimStart();
    if (t.startsWith('"""') || t.startsWith("'''")) {
      const q = t.slice(0, 3);
      if (t.indexOf(q, 3) !== -1) {
        idx++;
      } else {
        idx++;
        while (idx < lines.length && !lines[idx].includes(q)) idx++;
        if (idx < lines.length) idx++;
      }
      while (idx < lines.length && lines[idx].trim() === '') idx++;
      insertLine = idx;
    }
  }

  let lastImportLine = -1;
  let inParenImport = false;
  for (let i = idx; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith('#')) continue;
    if (inParenImport) {
      lastImportLine = i;
      if (t.includes(')')) inParenImport = false;
      continue;
    }
    if (/^(?:import|from)\s+/.test(t)) {
      lastImportLine = i;
      if (t.includes('(') && !t.includes(')')) inParenImport = true;
      continue;
    }
    break;
  }

  let insertCharOffset = 0;
  let insertionText = '';
  if (lastImportLine !== -1) {
    for (let i = 0; i <= lastImportLine; i++) insertCharOffset += lines[i].length + 1;
    if (insertCharOffset > source.length) {
      insertionText = `\n${cleanStmt}`;
      insertCharOffset = source.length;
    } else {
      insertionText = `${cleanStmt}\n`;
    }
  } else {
    for (let i = 0; i < insertLine; i++) insertCharOffset += lines[i].length + 1;
    const hasCodeAtInsert = lines[insertLine]?.trim() !== '';
    insertionText = hasCodeAtInsert ? `${cleanStmt}\n\n` : `${cleanStmt}\n`;
  }

  const nextText = source.slice(0, insertCharOffset) + insertionText + source.slice(insertCharOffset);
  const cursorDelta = insertCharOffset <= cursorOffset ? insertionText.length : 0;
  return { nextText, cursorDelta };
}

function scoreCompletion(query: string, item: CompletionItem, forceManual: boolean): number | null {
  if (!query) return 100;
  const qLower = query.toLowerCase();
  const label = item.label;
  const labelLower = label.toLowerCase();

  // Exact match: keep if it expands into a richer snippet/call (e.g. `class`, `def`, `print`) or manual Ctrl+Space
  if (labelLower === qLower) {
    if (item.insertText.trim() !== query) return 2000;
    return forceManual ? 1800 : null;
  }

  // Strong priority for true prefix matches (case-sensitive then case-insensitive)
  const autoImportPenalty = item.autoImportText ? 35 : 0;
  if (label.startsWith(query)) {
    return 1500 - Math.min(200, label.length - query.length) - autoImportPenalty;
  }
  if (labelLower.startsWith(qLower)) {
    return 1250 - Math.min(200, label.length - query.length) - autoImportPenalty;
  }

  // Only allow non-prefix fuzzy/substring hits when query has >= 3 chars OR user explicitly pressed Ctrl+Space
  // Also prevent typing `class` or `def` from showing noisy `@dataclass` / `dataclasses` unless query starts with `@` or `dat`
  if (!forceManual && !query.startsWith('@') && label.startsWith('@')) {
    return null;
  }

  const subIdx = labelLower.indexOf(qLower);
  if (subIdx > 0) {
    // Allow snake_case/camelCase word-boundary hits (e.g. `text` matching `read_text`), reject mid-word noise on keywords
    const prevCh = label[subIdx - 1];
    const isBoundary = prevCh === '_' || (prevCh === prevCh.toLowerCase() && label[subIdx] === label[subIdx].toUpperCase());
    if (isBoundary) {
      return 650 - subIdx * 4;
    }
    // Suppress mid-word substring matches like `dataclasses` when user typed a keyword prefix like `class`
    if (!forceManual && item.kind === 'module') return null;
    if (!forceManual && query.length >= 4 && ['class', 'def', 'from', 'import', 'return', 'while', 'yield', 'match'].includes(qLower)) {
      return null;
    }
    return 320 - subIdx * 5;
  }

  const fz = fuzzyScore(query, label);
  if (fz === null) return null;
  return forceManual ? Math.min(260, fz) : null;
}

export function isPythonImportLine(lineBefore: string): boolean {
  return /^\s*(?:from\s+\S|import\s+)/.test(lineBefore);
}

export function stripCompletionForImport(item: CompletionItem): CompletionItem {
  const cleanInsert = item.insertText.replace(/\(\)$/, '');
  const cleanDetail = item.detail ? item.detail.replace(/^auto-import\s*·\s*/i, '') : '';
  return {
    ...item,
    insertText: cleanInsert,
    cursorBack: cleanInsert !== item.insertText ? undefined : item.cursorBack,
    autoImportText: undefined,
    detail: cleanDetail,
  };
}

export function getCodeCompletions(
  content: string,
  cursor: number,
  language: CodeLanguage,
  files: FileWithPath[],
  activePlugins: Set<string>,
  forceManual = false,
  sqlDialect: SqlDialect = 'postgresql',
  currentFilePath?: string
): CodeCompletionResult | null {
  const before = content.slice(0, cursor);
  const lastNl = before.lastIndexOf('\n');
  const lineBefore = before.slice(lastNl + 1);

  // Never annoy user with completions while typing the name of a brand-new class or function (`class MyFoo`, `def my_bar`)
  if (language === 'python' && !forceManual && PYTHON_DECLARATION_NAME_RE.test(lineBefore)) {
    return null;
  }

  // -1. Smart Path IntelliSense (`"./`, `"../`, `"/`, import/require/src/href/open/Path file & folder completion)
  const smartPath = getSmartPathCompletions(lineBefore, cursor, currentFilePath, files, language);
  if (smartPath) {
    return {
      triggerStart: smartPath.triggerStart,
      query: smartPath.query,
      items: smartPath.items,
      isMemberAccess: true,
    };
  }

  // 0. JSON settings.json IntelliSense (keys + enum/boolean value completions like VS Code!)
  if (language === 'json') {
    // 0a. Enum / boolean value completion after `"setting.key": "` or `"setting.key": `
    const valQuoteMatch = lineBefore.match(/"([A-Za-z0-9_.]+)"\s*:\s*"([^"]*)$/);
    if (valQuoteMatch) {
      const settingKey = valQuoteMatch[1];
      const prefix = valQuoteMatch[2];
      const schema = getSettingSchemaByKey(settingKey);
      if (schema?.enumValues && schema.enumValues.length > 0) {
        const triggerStart = cursor - prefix.length;
        const pool: CompletionItem[] = schema.enumValues.map((val) => ({
          id: `json_val_${settingKey}_${val}`,
          label: val,
          insertText: val,
          kind: 'property',
          detail: `${schema.label}`,
          documentation: schema.description,
        }));
        const scored = pool
          .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
          .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
          .sort((a, b) => b.score - a.score)
          .slice(0, 14)
          .map((x) => x.item);
        if (scored.length > 0) {
          return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
        }
      }
      return null;
    }

    const valBareMatch = lineBefore.match(/"([A-Za-z0-9_.]+)"\s*:\s*([A-Za-z0-9_-]*)$/);
    if (valBareMatch) {
      const settingKey = valBareMatch[1];
      const prefix = valBareMatch[2];
      const schema = getSettingSchemaByKey(settingKey);
      if (schema && (prefix.length >= 1 || forceManual)) {
        const triggerStart = cursor - prefix.length;
        let pool: CompletionItem[] = [];
        if (schema.type === 'boolean') {
          pool = [
            { id: `json_bool_t_${settingKey}`, label: 'true', insertText: 'true', kind: 'keyword', detail: 'boolean', documentation: schema.description },
            { id: `json_bool_f_${settingKey}`, label: 'false', insertText: 'false', kind: 'keyword', detail: 'boolean', documentation: schema.description },
          ];
        } else if (schema.enumValues) {
          pool = schema.enumValues.map((val) => ({
            id: `json_eval_${settingKey}_${val}`,
            label: `"${val}"`,
            insertText: `"${val}"`,
            kind: 'property',
            detail: schema.label,
            documentation: schema.description,
          }));
        }
        const scored = pool
          .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
          .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
          .sort((a, b) => b.score - a.score)
          .slice(0, 12)
          .map((x) => x.item);
        if (scored.length > 0) {
          return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
        }
      }
      return null;
    }

    // 0b. Setting key completion inside leading quotes `"editor.fo` or Ctrl+Space on empty line
    const keyMatch = lineBefore.match(/^\s*"([A-Za-z0-9_.]*)$/);
    if (keyMatch && (keyMatch[1].length >= 1 || forceManual)) {
      const prefix = keyMatch[1];
      const triggerStart = cursor - prefix.length;
      const afterCursor = content.slice(cursor, cursor + 2);
      const hasClosingQuote = afterCursor.startsWith('"');
      const pool: CompletionItem[] = SETTINGS_SCHEMA_DOCS.map((doc) => ({
        id: `json_key_${doc.key}`,
        label: doc.key,
        insertText: hasClosingQuote ? doc.key : `${doc.key}": ${doc.defaultValue}`,
        kind: 'property',
        detail: `${doc.category} · ${doc.defaultValue}`,
        documentation: `${doc.description} (Lua: ${doc.luaKey})`,
      }));
      const scored = pool
        .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 14)
        .map((x) => x.item);
      if (scored.length > 0) {
        return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
      }
    }
    return null;
  }

  // 1. Python import-statement completions ("import ma" or "from collections import Co")
  if (language === 'python') {
    const fromImportMatch = lineBefore.match(/^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+(?:.*,\s*)?([A-Za-z0-9_]*)$/);
    if (fromImportMatch) {
      const modName = fromImportMatch[1].split('.').pop()?.toLowerCase() ?? '';
      const prefix = fromImportMatch[2];
      const triggerStart = cursor - prefix.length;
      let pool: CompletionItem[] = PYTHON_TYPE_MEMBERS[modName] ?? [];

      const wsFile = files.find(
        (f) => f.language === 'python' && f.name.replace(/\.py$/i, '').toLowerCase() === modName
      );
      if (wsFile) {
        pool = [...extractBufferSymbols(wsFile.content, 'python', wsFile.path), ...pool];
      }
      const scored = pool
        .map(stripCompletionForImport)
        .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 12)
        .map((x) => x.item);
      if (scored.length > 0) {
        return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
      }
    }

    const importModMatch = lineBefore.match(/^\s*(?:import|from)\s+([A-Za-z0-9_]*)$/);
    if (importModMatch && (importModMatch[1].length >= 1 || forceManual)) {
      const prefix = importModMatch[1];
      const triggerStart = cursor - prefix.length;
      const pyWorkspaceMods: CompletionItem[] = files
        .filter((f) => f.language === 'python')
        .map((f) => {
          const stem = f.name.replace(/\.py$/i, '');
          return {
            id: `imp_ws_${f.id}`,
            label: stem,
            insertText: stem,
            kind: 'module',
            detail: `Workspace · ${f.path}`,
            documentation: `Import symbols from ${f.path}.`,
          };
        });
      const pool = [...pyWorkspaceMods, ...PYTHON_STDLIB_MODULES];
      const scored = pool
        .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 12)
        .map((x) => x.item);
      if (scored.length > 0) {
        return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
      }
    }
  }

  // 2. Member completion after dot (e.g., indexer., Path., self., math., u., vim.opt.)
  const dotMatch = lineBefore.match(/([A-Za-z_][A-Za-z0-9_.]*)\.([A-Za-z0-9_]*)$/);
  if (dotMatch) {
    const rawOwner = dotMatch[1];
    const owner = rawOwner.toLowerCase();
    const prefix = dotMatch[2];
    const triggerStart = cursor - prefix.length;

    let pool: CompletionItem[] = [];
    if (language === 'lua' && (owner === 'vim' || owner === 'vim.g' || owner === 'vim.opt' || owner === 'mindforge')) {
      pool = LUA_COMPLETIONS.filter((c) => c.label.startsWith(`${owner}.`)).map((c) => ({
        ...c,
        label: c.label.slice(owner.length + 1),
        insertText: c.insertText.slice(owner.length + 1),
      }));
    } else if (language === 'python') {
      const onImportLine = isPythonImportLine(lineBefore);
      const ownerLastRaw = rawOwner.split('.').pop() ?? '';
      const ownerBase = ownerLastRaw.toLowerCase();
      if (onImportLine) {
        const wsMod = files.find(
          (f) => f.language === 'python' && f.name.replace(/\.py$/i, '').toLowerCase() === ownerBase
        );
        const modMembers = wsMod
          ? extractBufferSymbols(wsMod.content, 'python', wsMod.path)
          : PYTHON_TYPE_MEMBERS[ownerBase] ?? [];
        pool = modMembers.map(stripCompletionForImport);
      } else {
      const bufferClasses = parsePythonClasses(content);
      for (const f of files) {
        if (f.language === 'python' && f.content !== content) {
          const otherClasses = parsePythonClasses(f.content);
          otherClasses.forEach((cls, key) => {
            if (!bufferClasses.has(key)) bufferClasses.set(key, cls);
          });
        }
      }

      if (ownerBase === 'self') {
        const enclosingName = findEnclosingPythonClass(content, cursor);
        const enclosingCls = enclosingName ? bufferClasses.get(enclosingName) : null;
        if (enclosingCls) {
          pool = classMembersToCompletions(enclosingCls, 'self');
        }
        if (pool.length === 0) {
          const seen = new Set<string>();
          const attrRegex = /\bself\.([A-Za-z_][A-Za-z0-9_]*)/g;
          let m: RegExpExecArray | null;
          while ((m = attrRegex.exec(content)) !== null) {
            if (!seen.has(m[1])) {
              seen.add(m[1]);
              pool.push({ id: `self_${m[1]}`, label: m[1], insertText: m[1], kind: 'property', detail: `self.${m[1]}` });
            }
          }
          const defRegex = /^\s+def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(self/gm;
          while ((m = defRegex.exec(content)) !== null) {
            if (!seen.has(m[1]) && !m[1].startsWith('__')) {
              seen.add(m[1]);
              pool.push({ id: `selfm_${m[1]}`, label: m[1], insertText: `${m[1]}()`, cursorBack: 1, kind: 'method', detail: `self.${m[1]}()` });
            }
          }
        }
      } else {
        const varTypes = inferPythonVarTypes(content);
        const inferred = varTypes.get(ownerLastRaw) ?? varTypes.get(ownerBase);

        if (inferred && bufferClasses.has(inferred)) {
          pool = classMembersToCompletions(bufferClasses.get(inferred)!, ownerLastRaw);
        } else if (bufferClasses.has(ownerLastRaw)) {
          pool = classMembersToCompletions(bufferClasses.get(ownerLastRaw)!, ownerLastRaw);
        } else if (inferred && PYTHON_TYPE_MEMBERS[inferred.toLowerCase()]) {
          pool = PYTHON_TYPE_MEMBERS[inferred.toLowerCase()];
        } else if (PYTHON_TYPE_MEMBERS[ownerBase]) {
          pool = PYTHON_TYPE_MEMBERS[ownerBase];
        } else if (ownerBase.endsWith('path') || ownerBase === 'p') {
          pool = PYTHON_TYPE_MEMBERS.path;
        } else {
          const wsMod = files.find(
            (f) => f.language === 'python' && f.name.replace(/\.py$/i, '').toLowerCase() === ownerBase
          );
          pool = wsMod ? extractBufferSymbols(wsMod.content, 'python', wsMod.path) : PYTHON_DEFAULT_MEMBERS;
        }
      }
      }
    } else if (
      language === 'typescript' ||
      language === 'javascript' ||
      (language === 'html' && detectHtmlEmbeddedContext(content, cursor) === 'script')
    ) {
      const ownerBase = owner.split('.').pop() ?? '';
      pool = TS_JS_MEMBER_POOLS[ownerBase] ?? TS_JS_MEMBER_POOLS.default;
    } else if (language === 'sql') {
      const { tables, aliases } = extractSqlSchemaAndAliases(content, files);
      const resolvedTable = aliases[owner] ?? owner;
      const cols = tables[resolvedTable] ?? ['id', 'name', 'created_at', 'status'];
      pool = cols.map((col) => ({
        id: `sql_col_${owner}_${col}`,
        label: col,
        insertText: col,
        kind: 'property',
        detail: `${resolvedTable}.${col}`,
        documentation: `Column on SQL table "${resolvedTable}".`,
      }));
    }

    const scored = pool
      .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
      .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.item);

    if (scored.length > 0) {
      return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
    }
  }

  // 2.4 Full-fledged HTML & CSS IntelliSense (tags, attributes, values, <style>, style="...", CSS properties/values/pseudos/at-rules, Emmet)
  if (language === 'css') {
    const cssRes = getCssContextCompletions(lineBefore, cursor, forceManual, false);
    if (cssRes) return cssRes;
  }
  if (language === 'html') {
    const embedded = detectHtmlEmbeddedContext(content, cursor);
    if (embedded !== 'script') {
      const htmlRes = getHtmlCompletions(content, lineBefore, cursor, forceManual);
      if (htmlRes) return htmlRes;
      return null;
    }
    // Inside <script>...</script>: fall through to JS/TS completion!
  }

  // 2.5 Emmet abbreviation expansion for JSX / TSX
  const emmet = getEmmetCompletion(lineBefore, cursor, language);
  if (emmet && /[.#>+*:{[\]]/.test(emmet.query)) {
    return {
      triggerStart: emmet.triggerStart,
      query: emmet.query,
      items: [emmet.item],
      isMemberAccess: false,
    };
  }

  // 3. Word token completion
  // Suppress automatic code completions when typing inside a string literal (e.g. print('hello'))
  if (!forceManual) {
    let inQuote: string | null = null;
    for (let i = 0; i < lineBefore.length; i++) {
      const ch = lineBefore[i];
      if (ch === '\\' && inQuote) {
        i++;
        continue;
      }
      if (!inQuote && (ch === '"' || ch === "'" || ch === '`')) {
        inQuote = ch;
      } else if (inQuote === ch) {
        inQuote = null;
      }
    }
    if (inQuote) return null;
  }

  const wordMatch = lineBefore.match(/([@A-Za-z_][A-Za-z0-9_]*)$/);
  const query = wordMatch ? wordMatch[1] : '';
  if (!forceManual && query.length < 2) return null;

  const triggerStart = cursor - query.length;
  let pool: CompletionItem[] = [];

  if (language === 'python') {
    const pyEnabled =
      activePlugins.has('ms-python.python') ||
      activePlugins.has('ms-python.vscode-pylance') ||
      forceManual;
    if (!pyEnabled) return null;

    const activeImports = parseActivePythonImports(content);
    const bufferSyms = extractBufferSymbols(content, 'python');
    const bufferDefinedSet = new Set(bufferSyms.map((s) => s.label));

    const workspaceSyms: CompletionItem[] = [];
    for (const f of files) {
      if (f.language === 'python' && f.content !== content) {
        const modStem = f.name.replace(/\.py$/i, '');
        const validMod = /^[A-Za-z_][A-Za-z0-9_]*$/.test(modStem);
        const extracted = extractBufferSymbols(f.content, 'python', f.path);
        for (const sym of extracted) {
          const alreadyInScope = activeImports.has(sym.label) || bufferDefinedSet.has(sym.label);
          workspaceSyms.push(
            !alreadyInScope && validMod
              ? {
                  ...sym,
                  detail: `auto-import · ${modStem}`,
                  autoImportText: `from ${modStem} import ${sym.label}`,
                }
              : sym
          );
        }
      }
    }

    const stdlibSymbolsWithAutoImport: CompletionItem[] = PYTHON_AUTO_IMPORT_SYMBOLS.map((sym) => {
      const alreadyImported = activeImports.has(sym.symbolName) || bufferDefinedSet.has(sym.symbolName);
      return alreadyImported
        ? sym
        : {
            ...sym,
            detail: `auto-import · ${sym.detail}`,
            autoImportText: sym.importStmt,
          };
    });

    const stdlibModulesWithAutoImport: CompletionItem[] = PYTHON_STDLIB_MODULES.map((mod) => {
      const alreadyImported = activeImports.has(mod.label);
      return alreadyImported
        ? mod
        : {
            ...mod,
            detail: `auto-import · ${mod.detail}`,
            autoImportText: `import ${mod.label}`,
          };
    });

    const pyFiles = files
      .filter((f) => f.language === 'python' && f.content !== content)
      .map((f) => {
        const stem = f.name.replace(/\.py$/i, '');
        const alreadyImported = activeImports.has(stem);
        const validMod = /^[A-Za-z_][A-Za-z0-9_]*$/.test(stem);
        return {
          id: `pyfile_${f.id}`,
          label: stem,
          insertText: stem,
          kind: 'module' as const,
          detail: alreadyImported ? `Workspace · ${f.path}` : `auto-import · ${f.path}`,
          documentation: `Python module at ${f.path}.`,
          autoImportText: !alreadyImported && validMod ? `import ${stem}` : undefined,
        };
      });

    pool = [
      ...PYTHON_KEYWORDS,
      ...bufferSyms,
      ...PYTHON_BUILTINS,
      ...stdlibSymbolsWithAutoImport,
      ...workspaceSyms,
      ...stdlibModulesWithAutoImport,
      ...pyFiles,
      ...(activePlugins.has('ms-python.python-snippets') ? PYTHON_PLUGIN_SNIPPETS : []),
    ];
    if (isPythonImportLine(lineBefore)) {
      pool = pool.map(stripCompletionForImport);
    }
  } else if (language === 'typescript' || language === 'javascript' || language === 'html') {
    const activeImports = parseActiveTsJsImports(content);
    const bufferSyms = extractBufferSymbols(content, language);
    const bufferDefined = new Set(bufferSyms.map((s) => s.label));
    const workspaceSyms: CompletionItem[] = [];
    for (const f of files) {
      if ((f.language === 'typescript' || f.language === 'javascript') && f.content !== content) {
        const relMod = computeRelativeModulePath(currentFilePath ?? 'index.ts', f.path);
        const extracted = extractBufferSymbols(f.content, f.language, f.path);
        for (const sym of extracted) {
          const alreadyInScope = activeImports.has(sym.label) || bufferDefined.has(sym.label);
          workspaceSyms.push(
            !alreadyInScope
              ? {
                  ...sym,
                  detail: `auto-import · ${relMod}`,
                  autoImportText: `import { ${sym.label} } from '${relMod}';`,
                }
              : sym
          );
        }
      }
    }
    pool = [...bufferSyms, ...workspaceSyms, ...TS_JS_COMPLETIONS];
  } else if (language === 'lua') {
    pool = LUA_COMPLETIONS;
  } else if (language === 'css') {
    pool = CSS_COMPLETIONS;
  } else if (language === 'sql') {
    const { tables } = extractSqlSchemaAndAliases(content, files);
    const dynamicTableItems: CompletionItem[] = Object.keys(tables).map((tbl) => ({
      id: `sql_tbl_${tbl}`,
      label: tbl,
      insertText: tbl,
      kind: 'class',
      detail: `Table (${tables[tbl].length} cols)`,
      documentation: `Columns: ${tables[tbl].join(', ')}`,
    }));
    pool = [...dynamicTableItems, ...getSqlCompletions(sqlDialect)];
  } else {
    return null;
  }

  // Deduplicate by label (keep first / highest priority)
  const seen = new Set<string>();
  const deduped = pool.filter((item) => {
    if (seen.has(item.label)) return false;
    seen.add(item.label);
    return true;
  });

  const scored = deduped
    .map((item) => ({ item, score: scoreCompletion(query, item, forceManual) }))
    .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((x) => x.item);

  if (scored.length === 0) return null;
  return { triggerStart, query, items: scored, isMemberAccess: false };
}

