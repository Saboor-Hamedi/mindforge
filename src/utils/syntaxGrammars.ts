/**
 * @file src/utils/syntaxGrammars.ts
 * @description Token types, language keyword/type/function sets, CSS/Python f-string
 * sub-tokenizers, and theme color mapping extracted from syntaxHighlighter.ts.
 */
import { ThemePalette } from '../types';

export type TokenKind =
  | 'plain'
  | 'keyword'
  | 'type'
  | 'string'
  | 'number'
  | 'function'
  | 'property'
  | 'operator'
  | 'punctuation'
  | 'decorator'
  | 'tag'
  | 'tailwind'
  | 'comment'
  | 'comment-wikilink'
  | 'markdown-heading'
  | 'markdown-wikilink';

export interface SyntaxToken {
  kind: TokenKind;
  value: string;
  colStart: number;
  colEnd: number;
  wikiTarget?: string;
  wikiAlias?: string | null;
}

export const TS_JS_KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'as', 'const', 'let', 'var', 'function',
  'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue',
  'try', 'catch', 'finally', 'throw', 'new', 'typeof', 'instanceof', 'in', 'of',
  'async', 'await', 'class', 'extends', 'implements', 'interface', 'type', 'enum',
  'public', 'private', 'protected', 'readonly', 'static', 'void', 'null', 'undefined',
  'true', 'false', 'this', 'super', 'keyof', 'satisfies', 'declare', 'namespace',
]);

export const PYTHON_KEYWORDS = new Set([
  'def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not', 'and',
  'or', 'is', 'import', 'from', 'as', 'pass', 'break', 'continue', 'try', 'except',
  'finally', 'raise', 'with', 'yield', 'lambda', 'async', 'await', 'None', 'True',
  'False', 'global', 'nonlocal', 'del', 'assert', 'match', 'case', 'self',
]);

export const LUA_KEYWORDS = new Set([
  'local', 'function', 'end', 'if', 'then', 'else', 'elseif', 'for', 'while', 'do',
  'repeat', 'until', 'return', 'break', 'in', 'and', 'or', 'not', 'nil', 'true', 'false',
]);

export const RUST_KEYWORDS = new Set([
  'fn', 'let', 'mut', 'pub', 'struct', 'enum', 'impl', 'trait', 'match', 'if', 'else',
  'for', 'while', 'loop', 'return', 'use', 'mod', 'crate', 'const', 'static', 'type',
  'where', 'async', 'await', 'move', 'ref', 'self', 'Self', 'true', 'false', 'Some', 'None', 'Ok', 'Err',
]);

export const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'ON', 'AS',
  'CREATE', 'ALTER', 'TABLE', 'VIEW', 'INDEX', 'DATABASE', 'DATABASES', 'SCHEMA', 'SEQUENCE', 'TRIGGER', 'PROCEDURE', 'FUNCTION',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'DROP', 'TRUNCATE', 'RETURNING', 'CONFLICT', 'REPLACE',
  'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'UNIQUE', 'CHECK', 'CONSTRAINT', 'NOT', 'NULL', 'DEFAULT', 'GENERATED', 'ALWAYS', 'IDENTITY',
  'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET', 'FETCH', 'NEXT', 'VALUE', 'ROWS', 'ONLY', 'ASC', 'DESC',
  'DISTINCT', 'ALL', 'UNION', 'INTERSECT', 'EXCEPT', 'WITH', 'RECURSIVE', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'AND', 'OR', 'IN', 'EXISTS', 'BETWEEN', 'LIKE', 'ILIKE', 'IS', 'TRUE', 'FALSE', 'IF', 'BEGIN', 'COMMIT', 'ROLLBACK', 'START', 'INCREMENT',
  'OVER', 'PARTITION', 'WINDOW', 'EXPLAIN', 'ANALYZE', 'SHOW', 'TABLES', 'DESCRIBE', 'PRAGMA', 'AUTOINCREMENT', 'AUTO_INCREMENT',
  'USING', 'DO', 'NOTHING', 'WITHOUT', 'ROWID', 'COLLATE', 'CHARSET', 'CONNECT', 'PRIOR', 'DUPLICATE',
]);

export const SQL_TYPES = new Set([
  'INT', 'INTEGER', 'BIGINT', 'SMALLINT', 'TINYINT', 'MEDIUMINT', 'SERIAL', 'BIGSERIAL', 'NUMERIC', 'DECIMAL', 'FLOAT', 'REAL', 'DOUBLE',
  'TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'VARCHAR', 'CHAR', 'CHARACTER', 'CLOB', 'BLOB', 'BYTEA', 'BOOLEAN', 'BOOL', 'DATE', 'TIME', 'DATETIME',
  'TIMESTAMP', 'TIMESTAMPTZ', 'INTERVAL', 'UUID', 'INET4', 'INET6', 'JSON', 'JSONB', 'ENUM', 'UNSIGNED', 'ENGINE', 'INNODB', 'ARIA', 'UTF8MB4',
]);

export const SQL_FUNCTIONS = new Set([
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'NULLIF', 'CAST', 'LOWER', 'UPPER', 'TRIM', 'LENGTH', 'SUBSTRING',
  'CONCAT', 'CONCAT_WS', 'NOW', 'CURRENT_TIMESTAMP', 'DATE_TRUNC', 'DATE_FORMAT', 'EXTRACT', 'JSON_EXTRACT', 'JSON_TABLE',
  'JSON_VALUE', 'JSONB_BUILD_OBJECT', 'GROUP_CONCAT', 'STRING_AGG', 'ARRAY_AGG', 'VERSION', 'SQLITE_VERSION',
  'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'LAG', 'LEAD', 'ROUND', 'ABS', 'CEIL', 'FLOOR', 'IFNULL', 'STRFTIME',
]);

export const CSS_AT_RULES = new Set([
  '@import', '@apply', '@theme', '@layer', '@media', '@keyframes', '@supports',
  '@custom-variant', '@utility', '@variant', '@property', '@font-face',
]);

export const TAILWIND_PREFIX_RE =
  /^(?:hover:|focus:|active:|dark:|sm:|md:|lg:|xl:|2xl:)*(?:flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|inset|top|right|bottom|left|z-|w-|h-|min-|max-|p-|px-|py-|pt-|pb-|pl-|pr-|m-|mx-|my-|mt-|mb-|ml-|mr-|gap-|space-|text-|font-|leading-|tracking-|bg-|border|rounded|shadow|opacity-|transition|duration-|items-|justify-|content-|self-|overflow-|cursor-|select-|outline-|ring-|backdrop-|col-|row-|grid-cols-|truncate|whitespace-)/;

export function splitCommentWithWikilinks(
  commentText: string,
  baseCol: number,
  enableWikilinks: boolean
): SyntaxToken[] {
  if (!enableWikilinks || !commentText.includes('[[')) {
    return [{ kind: 'comment', value: commentText, colStart: baseCol, colEnd: baseCol + commentText.length }];
  }
  const out: SyntaxToken[] = [];
  const re = /\[\[([^\[\]\n]+?)\]\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(commentText)) !== null) {
    if (m.index > last) {
      out.push({ kind: 'comment', value: commentText.slice(last, m.index), colStart: baseCol + last, colEnd: baseCol + m.index });
    }
    const inner = m[1];
    const pipe = inner.indexOf('|');
    out.push({
      kind: 'comment-wikilink',
      value: m[0],
      colStart: baseCol + m.index,
      colEnd: baseCol + m.index + m[0].length,
      wikiTarget: (pipe >= 0 ? inner.slice(0, pipe) : inner).trim(),
      wikiAlias: pipe >= 0 ? inner.slice(pipe + 1).trim() : null,
    });
    last = m.index + m[0].length;
  }
  if (last < commentText.length) {
    out.push({ kind: 'comment', value: commentText.slice(last), colStart: baseCol + last, colEnd: baseCol + commentText.length });
  }
  return out;
}

export function tokenizeCssLine(
  line: string,
  inBlockComment: boolean,
  enableWikilinks: boolean
): { tokens: SyntaxToken[]; nextBlockComment: boolean } {
  const tokens: SyntaxToken[] = [];
  let i = 0;
  let blockComment = inBlockComment;
  const n = line.length;

  while (i < n) {
    if (blockComment) {
      const end = line.indexOf('*/', i);
      if (end === -1) {
        tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinks));
        return { tokens, nextBlockComment: true };
      }
      tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 2), i, enableWikilinks));
      i = end + 2;
      blockComment = false;
      continue;
    }
    if (line[i] === '/' && line[i + 1] === '*') {
      const end = line.indexOf('*/', i + 2);
      if (end === -1) {
        tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinks));
        return { tokens, nextBlockComment: true };
      }
      tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 2), i, enableWikilinks));
      i = end + 2;
      continue;
    }
    if (line[i] === '@') {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_-]/.test(line[j])) j++;
      const word = line.slice(i, j);
      tokens.push({ kind: CSS_AT_RULES.has(word) ? 'keyword' : 'decorator', value: word, colStart: i, colEnd: j });
      i = j;
      continue;
    }
    if (line[i] === '"' || line[i] === "'") {
      const q = line[i];
      let j = i + 1;
      while (j < n && line[j] !== q) { if (line[j] === '\\') j++; j++; }
      if (j < n) j++;
      tokens.push({ kind: 'string', value: line.slice(i, j), colStart: i, colEnd: j });
      i = j;
      continue;
    }
    if (line[i] === '#' && /[0-9a-fA-F]{3,8}/.test(line.slice(i + 1))) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-F]/.test(line[j])) j++;
      tokens.push({ kind: 'number', value: line.slice(i, j), colStart: i, colEnd: j });
      i = j;
      continue;
    }
    if (/\d/.test(line[i])) {
      let j = i;
      while (j < n && /[0-9.%a-zA-Z]/.test(line[j])) j++;
      tokens.push({ kind: 'number', value: line.slice(i, j), colStart: i, colEnd: j });
      i = j;
      continue;
    }
    if (line[i] === '-' && line[i + 1] === '-') {
      let j = i + 2;
      while (j < n && /[A-Za-z0-9_-]/.test(line[j])) j++;
      tokens.push({ kind: 'property', value: line.slice(i, j), colStart: i, colEnd: j });
      i = j;
      continue;
    }
    if (/[A-Za-z_.:-]/.test(line[i])) {
      let j = i;
      while (j < n && /[A-Za-z0-9_.:/\-[\]]/.test(line[j])) j++;
      const word = line.slice(i, j);
      const isApplyLine = line.trimStart().startsWith('@apply');
      let kind: TokenKind = 'plain';
      if (isApplyLine && TAILWIND_PREFIX_RE.test(word)) kind = 'tailwind';
      else if (word.startsWith('.') || word.startsWith(':')) kind = 'type';
      else if (line.slice(j).trimStart().startsWith(':')) kind = 'property';
      else if (line[j] === '(') kind = 'function';
      tokens.push({ kind, value: word, colStart: i, colEnd: j });
      i = j;
      continue;
    }
    tokens.push({ kind: /[{}();:,]/.test(line[i]) ? 'punctuation' : 'plain', value: line[i], colStart: i, colEnd: i + 1 });
    i++;
  }
  return { tokens, nextBlockComment: blockComment };
}

function tokenizePythonInlineExpr(expr: string, baseCol: number): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  let i = 0;
  const n = expr.length;
  while (i < n) {
    const ch = expr[i];
    if (ch === ':' && out.length > 0) {
      out.push({ kind: 'punctuation', value: ':', colStart: baseCol + i, colEnd: baseCol + i + 1 });
      if (i + 1 < n) out.push({ kind: 'decorator', value: expr.slice(i + 1), colStart: baseCol + i + 1, colEnd: baseCol + n });
      break;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && expr[j] !== ch) { if (expr[j] === '\\') j++; j++; }
      if (j < n) j++;
      out.push({ kind: 'string', value: expr.slice(i, j), colStart: baseCol + i, colEnd: baseCol + j });
      i = j;
      continue;
    }
    if (/\d/.test(ch)) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxXoObB._]/.test(expr[j])) j++;
      out.push({ kind: 'number', value: expr.slice(i, j), colStart: baseCol + i, colEnd: baseCol + j });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(expr[j])) j++;
      const word = expr.slice(i, j);
      let kind: TokenKind = 'type';
      if (PYTHON_KEYWORDS.has(word)) kind = 'keyword';
      else if (expr[j] === '(') kind = 'function';
      else if (i > 0 && expr[i - 1] === '.') kind = 'property';
      else if (/^[a-z_]/.test(word)) kind = 'decorator';
      out.push({ kind, value: word, colStart: baseCol + i, colEnd: baseCol + j });
      i = j;
      continue;
    }
    if (/[=+\-*/<>!&|]/.test(ch)) { out.push({ kind: 'operator', value: ch, colStart: baseCol + i, colEnd: baseCol + i + 1 }); i++; continue; }
    if (/[()[\].,]/.test(ch)) { out.push({ kind: 'punctuation', value: ch, colStart: baseCol + i, colEnd: baseCol + i + 1 }); i++; continue; }
    out.push({ kind: 'plain', value: ch, colStart: baseCol + i, colEnd: baseCol + i + 1 });
    i++;
  }
  return out;
}

export function tokenizePythonFString(
  rawStr: string,
  startCol: number,
  quoteChar: string,
  outTokens: SyntaxToken[]
): void {
  const hasClose = rawStr.length >= 2 && rawStr.endsWith(quoteChar);
  const innerEnd = hasClose ? rawStr.length - 1 : rawStr.length;
  outTokens.push({ kind: 'string', value: rawStr[0], colStart: startCol, colEnd: startCol + 1 });
  let segStart = 1;
  let k = 1;

  while (k < innerEnd) {
    if (rawStr[k] === '\\' && k + 1 < innerEnd) { k += 2; continue; }
    if ((rawStr[k] === '{' && rawStr[k + 1] === '{') || (rawStr[k] === '}' && rawStr[k + 1] === '}')) { k += 2; continue; }
    if (rawStr[k] === '{') {
      if (k > segStart) outTokens.push({ kind: 'string', value: rawStr.slice(segStart, k), colStart: startCol + segStart, colEnd: startCol + k });
      let depth = 1;
      let m = k + 1;
      while (m < innerEnd && depth > 0) {
        if (rawStr[m] === '{') depth++;
        else if (rawStr[m] === '}') depth--;
        if (depth > 0) m++;
      }
      outTokens.push({ kind: 'punctuation', value: '{', colStart: startCol + k, colEnd: startCol + k + 1 });
      if (m > k + 1) outTokens.push(...tokenizePythonInlineExpr(rawStr.slice(k + 1, m), startCol + k + 1));
      if (m < innerEnd && rawStr[m] === '}') {
        outTokens.push({ kind: 'punctuation', value: '}', colStart: startCol + m, colEnd: startCol + m + 1 });
        k = m + 1;
      } else k = m;
      segStart = k;
      continue;
    }
    k++;
  }
  if (innerEnd > segStart) outTokens.push({ kind: 'string', value: rawStr.slice(segStart, innerEnd), colStart: startCol + segStart, colEnd: startCol + innerEnd });
  if (hasClose) outTokens.push({ kind: 'string', value: rawStr[innerEnd], colStart: startCol + innerEnd, colEnd: startCol + rawStr.length });
}

export function isPythonFStringPrefix(line: string, quoteIdx: number): boolean {
  if (quoteIdx <= 0) return false;
  let start = quoteIdx;
  while (start > 0 && /[A-Za-z0-9_]/.test(line[start - 1])) start--;
  const prefix = line.slice(start, quoteIdx).toLowerCase();
  return prefix === 'f' || prefix === 'rf' || prefix === 'fr';
}

export function getTokenColor(kind: TokenKind, palette: ThemePalette): string {
  const light = palette.isLight;
  switch (kind) {
    case 'keyword': return palette.accent;
    case 'type': return light ? '#7C3AED' : '#C084FC';
    case 'string': return light ? '#15803D' : '#86EFAC';
    case 'number': return light ? '#C2410C' : '#FDBA74';
    case 'function': return palette.highlight;
    case 'property': return light ? '#0369A1' : '#7DD3FC';
    case 'decorator': return light ? '#B45309' : '#FCD34D';
    case 'tag': return light ? '#BE123C' : '#FB7185';
    case 'tailwind': return light ? '#0F766E' : '#2DD4BF';
    case 'operator': return light ? '#475569' : '#94A3B8';
    case 'punctuation':
    case 'comment': return palette.muted;
    case 'comment-wikilink':
    case 'markdown-wikilink':
    case 'markdown-heading': return palette.accent;
    default: return palette.text;
  }
}
