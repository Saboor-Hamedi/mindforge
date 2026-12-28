/**
 * @file src/utils/syntaxHighlighter.ts
 * @description Cached incremental line tokenizer for real-time large-file editing.
 * Re-exports TokenKind, SyntaxToken, and getTokenColor from syntaxGrammars.ts.
 */
import { CodeLanguage } from '../types';
import {
  LUA_KEYWORDS,
  PYTHON_KEYWORDS,
  RUST_KEYWORDS,
  SQL_FUNCTIONS,
  SQL_KEYWORDS,
  SQL_TYPES,
  SyntaxToken,
  TAILWIND_PREFIX_RE,
  TS_JS_KEYWORDS,
  TokenKind,
  getTokenColor,
  isPythonFStringPrefix,
  splitCommentWithWikilinks,
  tokenizeCssLine,
  tokenizePythonFString,
} from './syntaxGrammars';

export type { TokenKind, SyntaxToken };
export { getTokenColor };

interface CachedLineTokens {
  tokens: SyntaxToken[];
  nextBlockComment: boolean;
  nextPythonTriple: '"""' | "'''" | null;
}

const MAX_LINE_TOKEN_CACHE = 16000;
const LINE_TOKEN_CACHE = new Map<string, CachedLineTokens>();
const MAX_DOC_TOKEN_CACHE = 16;
const DOC_TOKEN_CACHE = new Map<string, SyntaxToken[][]>();

function setCachedLineTokens(key: string, value: CachedLineTokens): void {
  if (LINE_TOKEN_CACHE.size >= MAX_LINE_TOKEN_CACHE) {
    const evictCount = Math.floor(MAX_LINE_TOKEN_CACHE * 0.25);
    let removed = 0;
    for (const k of LINE_TOKEN_CACHE.keys()) {
      LINE_TOKEN_CACHE.delete(k);
      if (++removed >= evictCount) break;
    }
  }
  LINE_TOKEN_CACHE.set(key, value);
}

export function tokenizeDocument(
  source: string,
  language: CodeLanguage,
  enableWikilinksInComments = true
): SyntaxToken[][] {
  const wikiFlag = enableWikilinksInComments ? '1' : '0';
  const docKey = source.length <= 200_000 ? `${language}|${wikiFlag}|${source}` : null;
  if (docKey !== null) {
    const cachedDoc = DOC_TOKEN_CACHE.get(docKey);
    if (cachedDoc) return cachedDoc;
  }

  const lines = source.split('\n');
  const result: SyntaxToken[][] = new Array(lines.length);
  let inBlockComment = false;
  let inPythonTriple: '"""' | "'''" | null = null;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const cacheKey = `${language}|${wikiFlag}|${inBlockComment ? '1' : '0'}|${inPythonTriple ?? ''}|${line}`;
    const cached = LINE_TOKEN_CACHE.get(cacheKey);
    if (cached) {
      result[lineIdx] = cached.tokens;
      inBlockComment = cached.nextBlockComment;
      inPythonTriple = cached.nextPythonTriple;
      continue;
    }

    if (language === 'css') {
      const { tokens, nextBlockComment } = tokenizeCssLine(line, inBlockComment, enableWikilinksInComments);
      inBlockComment = nextBlockComment;
      setCachedLineTokens(cacheKey, { tokens, nextBlockComment, nextPythonTriple: null });
      result[lineIdx] = tokens;
      continue;
    }

    if (language === 'markdown') {
      const tokens: SyntaxToken[] = [];
      if (/^#{1,6}\s/.test(line.trimStart())) {
        tokens.push({ kind: 'markdown-heading', value: line, colStart: 0, colEnd: line.length });
      } else {
        const re = /\[\[([^\[\]\n]+?)\]\]/g;
        let last = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(line)) !== null) {
          if (m.index > last) tokens.push({ kind: 'plain', value: line.slice(last, m.index), colStart: last, colEnd: m.index });
          const pipe = m[1].indexOf('|');
          tokens.push({
            kind: 'markdown-wikilink',
            value: m[0],
            colStart: m.index,
            colEnd: m.index + m[0].length,
            wikiTarget: (pipe >= 0 ? m[1].slice(0, pipe) : m[1]).trim(),
            wikiAlias: pipe >= 0 ? m[1].slice(pipe + 1).trim() : null,
          });
          last = m.index + m[0].length;
        }
        if (last < line.length) tokens.push({ kind: 'plain', value: line.slice(last), colStart: last, colEnd: line.length });
      }
      setCachedLineTokens(cacheKey, { tokens, nextBlockComment: false, nextPythonTriple: null });
      result[lineIdx] = tokens;
      continue;
    }

    const tokens: SyntaxToken[] = [];
    let i = 0;
    const n = line.length;

    while (i < n) {
      if (language === 'python' && inPythonTriple) {
        const end = line.indexOf(inPythonTriple, i);
        if (end === -1) { tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments)); i = n; break; }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 3), i, enableWikilinksInComments));
        i = end + 3;
        inPythonTriple = null;
        continue;
      }

      if (inBlockComment) {
        const closeSeq = language === 'html' ? '-->' : language === 'lua' ? ']]' : '*/';
        const end = line.indexOf(closeSeq, i);
        if (end === -1) { tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments)); i = n; break; }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + closeSeq.length), i, enableWikilinksInComments));
        i = end + closeSeq.length;
        inBlockComment = false;
        continue;
      }

      if ((language === 'typescript' || language === 'javascript' || language === 'rust') && line[i] === '/' && line[i + 1] === '/') {
        tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
        break;
      }
      if ((language === 'python' || language === 'bash') && line[i] === '#') {
        tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
        break;
      }
      if (language === 'lua' && line.slice(i, i + 4) === '--[[') {
        const end = line.indexOf(']]', i + 4);
        if (end === -1) { tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments)); inBlockComment = true; break; }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 2), i, enableWikilinksInComments));
        i = end + 2;
        continue;
      }
      if ((language === 'lua' || language === 'sql') && line[i] === '-' && line[i + 1] === '-') {
        tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
        break;
      }
      if ((language === 'typescript' || language === 'javascript' || language === 'rust' || language === 'sql') && line[i] === '/' && line[i + 1] === '*') {
        const end = line.indexOf('*/', i + 2);
        if (end === -1) { tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments)); inBlockComment = true; break; }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 2), i, enableWikilinksInComments));
        i = end + 2;
        continue;
      }
      if (language === 'html' && line.slice(i, i + 4) === '<!--') {
        const end = line.indexOf('-->', i + 4);
        if (end === -1) { tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments)); inBlockComment = true; break; }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 3), i, enableWikilinksInComments));
        i = end + 3;
        continue;
      }
      if (language === 'python' && (line.slice(i, i + 3) === '"""' || line.slice(i, i + 3) === "'''")) {
        const delim = line.slice(i, i + 3) as '"""' | "'''";
        const end = line.indexOf(delim, i + 3);
        if (end === -1) { tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments)); inPythonTriple = delim; break; }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 3), i, enableWikilinksInComments));
        i = end + 3;
        continue;
      }
      if ((language === 'python' || language === 'typescript') && line[i] === '@') {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_.]/.test(line[j])) j++;
        tokens.push({ kind: 'decorator', value: line.slice(i, j), colStart: i, colEnd: j });
        i = j;
        continue;
      }

      const inHtmlText = language === 'html' && line.lastIndexOf('>', i) > line.lastIndexOf('<', i);
      if (!inHtmlText && (line[i] === '"' || line[i] === "'" || line[i] === '`')) {
        const q = line[i];
        let j = i + 1;
        while (j < n && line[j] !== q) { if (line[j] === '\\') j++; j++; }
        if (j < n) j++;
        const rawStr = line.slice(i, j);
        const isClassAttr = /(?:className|class)\s*=\s*$/.test(line.slice(0, i));
        if (language === 'python' && (q === '"' || q === "'") && isPythonFStringPrefix(line, i)) {
          tokenizePythonFString(rawStr, i, q, tokens);
        } else if (isClassAttr && rawStr.length >= 2) {
          tokens.push({ kind: 'string', value: q, colStart: i, colEnd: i + 1 });
          const inner = rawStr.slice(1, rawStr.endsWith(q) ? -1 : undefined);
          let local = 0;
          for (const part of inner.split(/(\s+)/)) {
            if (!part) continue;
            tokens.push({ kind: TAILWIND_PREFIX_RE.test(part) ? 'tailwind' : 'string', value: part, colStart: i + 1 + local, colEnd: i + 1 + local + part.length });
            local += part.length;
          }
          if (rawStr.endsWith(q)) tokens.push({ kind: 'string', value: q, colStart: j - 1, colEnd: j });
        } else {
          tokens.push({ kind: 'string', value: rawStr, colStart: i, colEnd: j });
        }
        i = j;
        continue;
      }

      if (/\d/.test(line[i]) && (i === 0 || !/[A-Za-z_]/.test(line[i - 1]))) {
        let j = i;
        while (j < n && /[0-9a-fA-FxXoObB._]/.test(line[j])) j++;
        tokens.push({ kind: 'number', value: line.slice(i, j), colStart: i, colEnd: j });
        i = j;
        continue;
      }
      if ((language === 'typescript' || language === 'javascript' || language === 'html') && line[i] === '<') {
        const tagMatch = line.slice(i).match(/^<\/?([A-Za-z][A-Za-z0-9_.-]*)/);
        if (tagMatch) {
          const prefixLen = line[i + 1] === '/' ? 2 : 1;
          tokens.push({ kind: 'punctuation', value: line.slice(i, i + prefixLen), colStart: i, colEnd: i + prefixLen });
          tokens.push({ kind: /^[A-Z]/.test(tagMatch[1]) ? 'type' : 'tag', value: tagMatch[1], colStart: i + prefixLen, colEnd: i + tagMatch[0].length });
          i += tagMatch[0].length;
          continue;
        }
      }
      if (/[A-Za-z_$]/.test(line[i])) {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_$]/.test(line[j])) j++;
        const word = line.slice(i, j);
        let kind: TokenKind = 'plain';
        if (language === 'typescript' || language === 'javascript') {
          if (TS_JS_KEYWORDS.has(word)) kind = 'keyword';
          else if (line[j] === '(') kind = 'function';
          else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) kind = 'type';
          else if (i > 0 && line[i - 1] === '.') kind = 'property';
        } else if (language === 'python') {
          if (PYTHON_KEYWORDS.has(word)) kind = 'keyword';
          else if (line[j] === '(') kind = 'function';
          else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) kind = 'type';
          else if (i > 0 && line[i - 1] === '.') kind = 'property';
        } else if (language === 'lua') {
          if (LUA_KEYWORDS.has(word)) kind = 'keyword';
          else if (word === 'vim' || word === 'mindforge') kind = 'type';
          else if (line[j] === '(') kind = 'function';
          else if (i > 0 && line[i - 1] === '.') kind = 'property';
        } else if (language === 'rust') {
          if (RUST_KEYWORDS.has(word)) kind = 'keyword';
          else if (line[j] === '(' || line[j] === '!') kind = 'function';
          else if (/^[A-Z]/.test(word)) kind = 'type';
        } else if (language === 'sql') {
          const upper = word.toUpperCase();
          if (/^\$\d+$/.test(word)) kind = 'decorator';
          else if (SQL_KEYWORDS.has(upper)) kind = 'keyword';
          else if (SQL_TYPES.has(upper)) kind = 'type';
          else if (SQL_FUNCTIONS.has(upper) || line[j] === '(') kind = 'function';
          else if (i > 0 && line[i - 1] === '.') kind = 'property';
        } else if (language === 'json' && (word === 'true' || word === 'false' || word === 'null')) {
          kind = 'keyword';
        }
        tokens.push({ kind, value: word, colStart: i, colEnd: j });
        i = j;
        continue;
      }
      if ((language === 'html' || language === 'typescript' || language === 'javascript') && (line[i] === '>' || (line[i] === '/' && line[i + 1] === '>'))) {
        const len = line[i] === '/' ? 2 : 1;
        tokens.push({ kind: 'punctuation', value: line.slice(i, i + len), colStart: i, colEnd: i + len });
        i += len;
        continue;
      }
      if (/[=+\-*/<>!&|?:]/.test(line[i])) {
        let j = i + 1;
        while (j < n && /[=+\-*/<>!&|?:]/.test(line[j]) && line[j] !== '<' && j - i < 3) j++;
        tokens.push({ kind: 'operator', value: line.slice(i, j), colStart: i, colEnd: j });
        i = j;
        continue;
      }
      tokens.push({ kind: /[{}()[\].,;]/.test(line[i]) ? 'punctuation' : 'plain', value: line[i], colStart: i, colEnd: i + 1 });
      i++;
    }

    setCachedLineTokens(cacheKey, { tokens, nextBlockComment: inBlockComment, nextPythonTriple: inPythonTriple });
    result[lineIdx] = tokens;
  }

  if (docKey !== null) {
    if (DOC_TOKEN_CACHE.size >= MAX_DOC_TOKEN_CACHE) {
      const oldest = DOC_TOKEN_CACHE.keys().next().value;
      if (oldest !== undefined) DOC_TOKEN_CACHE.delete(oldest);
    }
    DOC_TOKEN_CACHE.set(docKey, result);
  }
  return result;
}

export interface IncrementalTokenState {
  language: CodeLanguage;
  enableWikilinks: boolean;
  lines: string[];
  tokens: SyntaxToken[][];
  endStates: Uint8Array;
}

const encodeLexerState = (inBlock: boolean, inPy: '"""' | "'''" | null) =>
  inBlock ? 1 : inPy === '"""' ? 2 : inPy === "'''" ? 3 : 0;
const decodePyTriple = (code: number): '"""' | "'''" | null =>
  code === 2 ? '"""' : code === 3 ? "'''" : null;

/**
 * Incremental O(edited lines) syntax tokenizer for real-time large-file editing.
 * Reuses untouched line token arrays by reference so React.memo skips unchanged rows.
 */
export function tokenizeLinesIncremental(
  lines: string[],
  language: CodeLanguage,
  enableWikilinksInComments: boolean,
  prev: IncrementalTokenState | null
): IncrementalTokenState {
  const n = lines.length;
  const wikiFlag = enableWikilinksInComments ? '1' : '0';
  const canReuse = prev !== null && prev.language === language && prev.enableWikilinks === enableWikilinksInComments;

  if (!canReuse) {
    const tokens = new Array<SyntaxToken[]>(n);
    const endStates = new Uint8Array(n);
    let curState = 0;
    for (let i = 0; i < n; i++) {
      const inBlock = curState === 1;
      const inPy = decodePyTriple(curState);
      const cacheKey = `${language}|${wikiFlag}|${inBlock ? '1' : '0'}|${inPy ?? ''}|${lines[i]}`;
      let entry = LINE_TOKEN_CACHE.get(cacheKey);
      if (!entry) {
        const prefix = inBlock ? '/*\n' : inPy === '"""' ? '"""\n' : inPy === "'''" ? "'''\n" : '';
        const doc = tokenizeDocument(`${prefix}${lines[i]}`, language, enableWikilinksInComments);
        tokens[i] = prefix ? doc[1] ?? [] : doc[0] ?? [];
        entry = LINE_TOKEN_CACHE.get(cacheKey);
      } else {
        tokens[i] = entry.tokens;
      }
      curState = entry ? encodeLexerState(entry.nextBlockComment, entry.nextPythonTriple) : 0;
      endStates[i] = curState;
    }
    return { language, enableWikilinks: enableWikilinksInComments, lines, tokens, endStates };
  }

  const oldLines = prev.lines;
  const oldLen = oldLines.length;
  let prefix = 0;
  const minLen = Math.min(oldLen, n);
  while (prefix < minLen && oldLines[prefix] === lines[prefix]) prefix++;
  if (prefix === oldLen && prefix === n) return prev;

  let oldSuffix = oldLen - 1;
  let newSuffix = n - 1;
  while (oldSuffix >= prefix && newSuffix >= prefix && oldLines[oldSuffix] === lines[newSuffix]) {
    oldSuffix--;
    newSuffix--;
  }

  const nextTokens = new Array<SyntaxToken[]>(n);
  const nextEndStates = new Uint8Array(n);
  for (let i = 0; i < prefix; i++) {
    nextTokens[i] = prev.tokens[i];
    nextEndStates[i] = prev.endStates[i];
  }

  let curState = prefix > 0 ? nextEndStates[prefix - 1] : 0;
  const lineDelta = n - oldLen;
  const firstTailNewIdx = newSuffix + 1;

  for (let idx = prefix; idx < n; idx++) {
    if (idx >= firstTailNewIdx) {
      const oldIdx = idx - lineDelta;
      const expectedPrevEntryState = oldIdx > 0 ? prev.endStates[oldIdx - 1] : 0;
      if (curState === expectedPrevEntryState) {
        for (let t = idx; t < n; t++) {
          const ot = t - lineDelta;
          nextTokens[t] = prev.tokens[ot];
          nextEndStates[t] = prev.endStates[ot];
        }
        return { language, enableWikilinks: enableWikilinksInComments, lines, tokens: nextTokens, endStates: nextEndStates };
      }
    }
    const inBlock = curState === 1;
    const inPy = decodePyTriple(curState);
    const cacheKey = `${language}|${wikiFlag}|${inBlock ? '1' : '0'}|${inPy ?? ''}|${lines[idx]}`;
    let entry = LINE_TOKEN_CACHE.get(cacheKey);
    if (!entry) {
      const pfx = inBlock ? '/*\n' : inPy === '"""' ? '"""\n' : inPy === "'''" ? "'''\n" : '';
      const doc = tokenizeDocument(`${pfx}${lines[idx]}`, language, enableWikilinksInComments);
      nextTokens[idx] = pfx ? doc[1] ?? [] : doc[0] ?? [];
      entry = LINE_TOKEN_CACHE.get(cacheKey);
    } else {
      nextTokens[idx] = entry.tokens;
    }
    curState = entry ? encodeLexerState(entry.nextBlockComment, entry.nextPythonTriple) : 0;
    nextEndStates[idx] = curState;
  }

  return { language, enableWikilinks: enableWikilinksInComments, lines, tokens: nextTokens, endStates: nextEndStates };
}
