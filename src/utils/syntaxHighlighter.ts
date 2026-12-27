import { CodeLanguage, ThemePalette } from '../types';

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

const TS_JS_KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'as', 'const', 'let', 'var', 'function',
  'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue',
  'try', 'catch', 'finally', 'throw', 'new', 'typeof', 'instanceof', 'in', 'of',
  'async', 'await', 'class', 'extends', 'implements', 'interface', 'type', 'enum',
  'public', 'private', 'protected', 'readonly', 'static', 'void', 'null', 'undefined',
  'true', 'false', 'this', 'super', 'keyof', 'satisfies', 'declare', 'namespace',
]);

const PYTHON_KEYWORDS = new Set([
  'def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not', 'and',
  'or', 'is', 'import', 'from', 'as', 'pass', 'break', 'continue', 'try', 'except',
  'finally', 'raise', 'with', 'yield', 'lambda', 'async', 'await', 'None', 'True',
  'False', 'global', 'nonlocal', 'del', 'assert', 'match', 'case', 'self',
]);

const LUA_KEYWORDS = new Set([
  'local', 'function', 'end', 'if', 'then', 'else', 'elseif', 'for', 'while', 'do',
  'repeat', 'until', 'return', 'break', 'in', 'and', 'or', 'not', 'nil', 'true', 'false',
]);

const RUST_KEYWORDS = new Set([
  'fn', 'let', 'mut', 'pub', 'struct', 'enum', 'impl', 'trait', 'match', 'if', 'else',
  'for', 'while', 'loop', 'return', 'use', 'mod', 'crate', 'const', 'static', 'type',
  'where', 'async', 'await', 'move', 'ref', 'self', 'Self', 'true', 'false', 'Some', 'None', 'Ok', 'Err',
]);

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'ON', 'AS',
  'CREATE', 'ALTER', 'TABLE', 'VIEW', 'INDEX', 'DATABASE', 'DATABASES', 'SCHEMA', 'SEQUENCE', 'TRIGGER', 'PROCEDURE', 'FUNCTION',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'DROP', 'TRUNCATE', 'RETURNING', 'CONFLICT', 'REPLACE',
  'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'UNIQUE', 'CHECK', 'CONSTRAINT', 'NOT', 'NULL', 'DEFAULT', 'GENERATED', 'ALWAYS', 'IDENTITY',
  'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET', 'FETCH', 'NEXT', 'VALUE', 'ROWS', 'ONLY', 'ASC', 'DESC',
  'DISTINCT', 'ALL', 'UNION', 'INTERSECT', 'EXCEPT', 'WITH', 'RECURSIVE', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'AND', 'OR', 'IN', 'EXISTS', 'BETWEEN', 'LIKE', 'ILIKE', 'IS', 'TRUE', 'FALSE', 'IF', 'BEGIN', 'COMMIT', 'ROLLBACK', 'START', 'INCREMENT',
  'OVER', 'PARTITION', 'WINDOW', 'EXPLAIN', 'ANALYZE', 'SHOW', 'TABLES', 'DESCRIBE', 'DESC', 'PRAGMA', 'AUTOINCREMENT', 'AUTO_INCREMENT',
  'USING', 'DO', 'NOTHING', 'WITHOUT', 'ROWID', 'COLLATE', 'CHARSET', 'CONNECT', 'PRIOR', 'DUPLICATE',
]);

const SQL_TYPES = new Set([
  'INT', 'INTEGER', 'BIGINT', 'SMALLINT', 'TINYINT', 'MEDIUMINT', 'SERIAL', 'BIGSERIAL', 'NUMERIC', 'DECIMAL', 'FLOAT', 'REAL', 'DOUBLE',
  'TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'VARCHAR', 'CHAR', 'CHARACTER', 'CLOB', 'BLOB', 'BYTEA', 'BOOLEAN', 'BOOL', 'DATE', 'TIME', 'DATETIME',
  'TIMESTAMP', 'TIMESTAMPTZ', 'INTERVAL', 'UUID', 'INET4', 'INET6', 'JSON', 'JSONB', 'ENUM', 'UNSIGNED', 'ENGINE', 'INNODB', 'ARIA', 'UTF8MB4',
]);

const SQL_FUNCTIONS = new Set([
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'NULLIF', 'CAST', 'LOWER', 'UPPER', 'TRIM', 'LENGTH', 'SUBSTRING',
  'CONCAT', 'CONCAT_WS', 'NOW', 'CURRENT_TIMESTAMP', 'DATE_TRUNC', 'DATE_FORMAT', 'EXTRACT', 'JSON_EXTRACT', 'JSON_TABLE',
  'JSON_VALUE', 'JSONB_BUILD_OBJECT', 'GROUP_CONCAT', 'STRING_AGG', 'ARRAY_AGG', 'VERSION', 'SQLITE_VERSION',
  'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'LAG', 'LEAD', 'ROUND', 'ABS', 'CEIL', 'FLOOR', 'IFNULL', 'STRFTIME', 'COALESCE',
]);

const CSS_AT_RULES = new Set([
  '@import', '@apply', '@theme', '@layer', '@media', '@keyframes', '@supports',
  '@custom-variant', '@utility', '@variant', '@property', '@font-face',
]);

const TAILWIND_PREFIX_RE =
  /^(?:hover:|focus:|active:|dark:|sm:|md:|lg:|xl:|2xl:)*(?:flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|inset|top|right|bottom|left|z-|w-|h-|min-|max-|p-|px-|py-|pt-|pb-|pl-|pr-|m-|mx-|my-|mt-|mb-|ml-|mr-|gap-|space-|text-|font-|leading-|tracking-|bg-|border|rounded|shadow|opacity-|transition|duration-|items-|justify-|content-|self-|overflow-|cursor-|select-|outline-|ring-|backdrop-|col-|row-|grid-cols-|truncate|whitespace-)/;

function splitCommentWithWikilinks(
  commentText: string,
  baseCol: number,
  enableWikilinks: boolean
): SyntaxToken[] {
  if (!enableWikilinks || !commentText.includes('[[')) {
    return [
      {
        kind: 'comment',
        value: commentText,
        colStart: baseCol,
        colEnd: baseCol + commentText.length,
      },
    ];
  }

  const out: SyntaxToken[] = [];
  const re = /\[\[([^\[\]\n]+?)\]\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(commentText)) !== null) {
    if (m.index > last) {
      out.push({
        kind: 'comment',
        value: commentText.slice(last, m.index),
        colStart: baseCol + last,
        colEnd: baseCol + m.index,
      });
    }
    const inner = m[1];
    const pipe = inner.indexOf('|');
    const target = (pipe >= 0 ? inner.slice(0, pipe) : inner).trim();
    const alias = pipe >= 0 ? inner.slice(pipe + 1).trim() : null;
    out.push({
      kind: 'comment-wikilink',
      value: m[0],
      colStart: baseCol + m.index,
      colEnd: baseCol + m.index + m[0].length,
      wikiTarget: target,
      wikiAlias: alias,
    });
    last = m.index + m[0].length;
  }
  if (last < commentText.length) {
    out.push({
      kind: 'comment',
      value: commentText.slice(last),
      colStart: baseCol + last,
      colEnd: baseCol + commentText.length,
    });
  }
  return out;
}

function tokenizeCssLine(line: string, inBlockComment: boolean, enableWikilinks: boolean): { tokens: SyntaxToken[]; nextBlockComment: boolean } {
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

    // At-rules (@apply, @import, @theme, @media...)
    if (line[i] === '@') {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_-]/.test(line[j])) j++;
      const word = line.slice(i, j);
      tokens.push({
        kind: CSS_AT_RULES.has(word) ? 'keyword' : 'decorator',
        value: word,
        colStart: i,
        colEnd: j,
      });
      i = j;
      continue;
    }

    // Strings
    if (line[i] === '"' || line[i] === "'") {
      const q = line[i];
      let j = i + 1;
      while (j < n && line[j] !== q) {
        if (line[j] === '\\') j++;
        j++;
      }
      if (j < n) j++;
      tokens.push({ kind: 'string', value: line.slice(i, j), colStart: i, colEnd: j });
      i = j;
      continue;
    }

    // Hex colors & numbers with units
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

    // Custom properties --mf-accent
    if (line[i] === '-' && line[i + 1] === '-') {
      let j = i + 2;
      while (j < n && /[A-Za-z0-9_-]/.test(line[j])) j++;
      tokens.push({ kind: 'property', value: line.slice(i, j), colStart: i, colEnd: j });
      i = j;
      continue;
    }

    // Identifiers / Tailwind utilities / CSS selectors / properties
    if (/[A-Za-z_.:-]/.test(line[i])) {
      let j = i;
      while (j < n && /[A-Za-z0-9_.:/\-[\]]/.test(line[j])) j++;
      const word = line.slice(i, j);
      const isApplyLine = line.trimStart().startsWith('@apply');
      let kind: TokenKind = 'plain';
      if (isApplyLine && TAILWIND_PREFIX_RE.test(word)) {
        kind = 'tailwind';
      } else if (word.startsWith('.') || word.startsWith(':')) {
        kind = 'type';
      } else if (line.slice(j).trimStart().startsWith(':')) {
        kind = 'property';
      } else if (line[j] === '(') {
        kind = 'function';
      }
      tokens.push({ kind, value: word, colStart: i, colEnd: j });
      i = j;
      continue;
    }

    tokens.push({
      kind: /[{}();:,]/.test(line[i]) ? 'punctuation' : 'plain',
      value: line[i],
      colStart: i,
      colEnd: i + 1,
    });
    i++;
  }

  return { tokens, nextBlockComment: blockComment };
}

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
    // Evict oldest 25% batch in O(k) to keep memory bounded without thrashing
    const evictCount = Math.floor(MAX_LINE_TOKEN_CACHE * 0.25);
    let removed = 0;
    for (const k of LINE_TOKEN_CACHE.keys()) {
      LINE_TOKEN_CACHE.delete(k);
      if (++removed >= evictCount) break;
    }
  }
  LINE_TOKEN_CACHE.set(key, value);
}

function tokenizePythonInlineExpr(expr: string, baseCol: number): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  let i = 0;
  const n = expr.length;
  while (i < n) {
    const ch = expr[i];
    if (ch === ':' && out.length > 0) {
      // Format specifier inside f-string, e.g. {val:.2f}
      out.push({ kind: 'punctuation', value: ':', colStart: baseCol + i, colEnd: baseCol + i + 1 });
      if (i + 1 < n) {
        out.push({ kind: 'decorator', value: expr.slice(i + 1), colStart: baseCol + i + 1, colEnd: baseCol + n });
      }
      break;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && expr[j] !== ch) {
        if (expr[j] === '\\') j++;
        j++;
      }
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
      else if (/^[a-z_]/.test(word)) kind = 'accent' as TokenKind;
      // Use 'decorator' for lowercase variables so they always stand out clearly from string text
      if (kind === ('accent' as TokenKind)) kind = 'decorator';
      out.push({ kind, value: word, colStart: baseCol + i, colEnd: baseCol + j });
      i = j;
      continue;
    }
    if (/[=+\-*/<>!&|]/.test(ch)) {
      out.push({ kind: 'operator', value: ch, colStart: baseCol + i, colEnd: baseCol + i + 1 });
      i++;
      continue;
    }
    if (/[()[\].,]/.test(ch)) {
      out.push({ kind: 'punctuation', value: ch, colStart: baseCol + i, colEnd: baseCol + i + 1 });
      i++;
      continue;
    }
    out.push({ kind: 'plain', value: ch, colStart: baseCol + i, colEnd: baseCol + i + 1 });
    i++;
  }
  return out;
}

function tokenizePythonFString(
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
    if (rawStr[k] === '\\' && k + 1 < innerEnd) {
      k += 2;
      continue;
    }
    // Escaped braces {{ or }} stay as literal string
    if (rawStr[k] === '{' && rawStr[k + 1] === '{') {
      k += 2;
      continue;
    }
    if (rawStr[k] === '}' && rawStr[k + 1] === '}') {
      k += 2;
      continue;
    }
    if (rawStr[k] === '{') {
      if (k > segStart) {
        outTokens.push({
          kind: 'string',
          value: rawStr.slice(segStart, k),
          colStart: startCol + segStart,
          colEnd: startCol + k,
        });
      }
      // Find matching closing brace (respecting nested braces)
      let depth = 1;
      let m = k + 1;
      while (m < innerEnd && depth > 0) {
        if (rawStr[m] === '{') depth++;
        else if (rawStr[m] === '}') depth--;
        if (depth > 0) m++;
      }
      outTokens.push({
        kind: 'punctuation',
        value: '{',
        colStart: startCol + k,
        colEnd: startCol + k + 1,
      });
      if (m > k + 1) {
        outTokens.push(...tokenizePythonInlineExpr(rawStr.slice(k + 1, m), startCol + k + 1));
      }
      if (m < innerEnd && rawStr[m] === '}') {
        outTokens.push({
          kind: 'punctuation',
          value: '}',
          colStart: startCol + m,
          colEnd: startCol + m + 1,
        });
        k = m + 1;
      } else {
        k = m;
      }
      segStart = k;
      continue;
    }
    k++;
  }

  if (innerEnd > segStart) {
    outTokens.push({
      kind: 'string',
      value: rawStr.slice(segStart, innerEnd),
      colStart: startCol + segStart,
      colEnd: startCol + innerEnd,
    });
  }
  if (hasClose) {
    outTokens.push({
      kind: 'string',
      value: rawStr[innerEnd],
      colStart: startCol + innerEnd,
      colEnd: startCol + rawStr.length,
    });
  }
}

function isPythonFStringPrefix(line: string, quoteIdx: number): boolean {
  if (quoteIdx <= 0) return false;
  let start = quoteIdx;
  while (start > 0 && /[A-Za-z0-9_]/.test(line[start - 1])) start--;
  const prefix = line.slice(start, quoteIdx).toLowerCase();
  return prefix === 'f' || prefix === 'rf' || prefix === 'fr';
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
      const trimmed = line.trimStart();
      if (/^#{1,6}\s/.test(trimmed)) {
        tokens.push({ kind: 'markdown-heading', value: line, colStart: 0, colEnd: line.length });
      } else {
        const re = /\[\[([^\[\]\n]+?)\]\]/g;
        let last = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(line)) !== null) {
          if (m.index > last) {
            tokens.push({ kind: 'plain', value: line.slice(last, m.index), colStart: last, colEnd: m.index });
          }
          const inner = m[1];
          const pipe = inner.indexOf('|');
          tokens.push({
            kind: 'markdown-wikilink',
            value: m[0],
            colStart: m.index,
            colEnd: m.index + m[0].length,
            wikiTarget: (pipe >= 0 ? inner.slice(0, pipe) : inner).trim(),
            wikiAlias: pipe >= 0 ? inner.slice(pipe + 1).trim() : null,
          });
          last = m.index + m[0].length;
        }
        if (last < line.length) {
          tokens.push({ kind: 'plain', value: line.slice(last), colStart: last, colEnd: line.length });
        }
      }
      setCachedLineTokens(cacheKey, { tokens, nextBlockComment: false, nextPythonTriple: null });
      result[lineIdx] = tokens;
      continue;
    }

    const tokens: SyntaxToken[] = [];
    let i = 0;
    const n = line.length;

    while (i < n) {
      // Multi-line Python docstring / comment block
      if (language === 'python' && inPythonTriple) {
        const end = line.indexOf(inPythonTriple, i);
        if (end === -1) {
          tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
          i = n;
          break;
        }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 3), i, enableWikilinksInComments));
        i = end + 3;
        inPythonTriple = null;
        continue;
      }

      // Multi-line C-style / HTML / Lua block comment
      if (inBlockComment) {
        const closeSeq = language === 'html' ? '-->' : language === 'lua' ? ']]' : '*/';
        const end = line.indexOf(closeSeq, i);
        if (end === -1) {
          tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
          i = n;
          break;
        }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + closeSeq.length), i, enableWikilinksInComments));
        i = end + closeSeq.length;
        inBlockComment = false;
        continue;
      }

      // Line comments per language
      if (
        (language === 'typescript' || language === 'javascript' || language === 'rust') &&
        line[i] === '/' &&
        line[i + 1] === '/'
      ) {
        tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
        break;
      }
      if ((language === 'python' || language === 'bash') && line[i] === '#') {
        tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
        break;
      }
      if (language === 'lua' && line.slice(i, i + 4) === '--[[') {
        const end = line.indexOf(']]', i + 4);
        if (end === -1) {
          tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
          inBlockComment = true;
          break;
        }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 2), i, enableWikilinksInComments));
        i = end + 2;
        continue;
      }
      if ((language === 'lua' || language === 'sql') && line[i] === '-' && line[i + 1] === '-') {
        tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
        break;
      }

      // Block comment start /* or <!--
      if (
        (language === 'typescript' || language === 'javascript' || language === 'rust' || language === 'sql') &&
        line[i] === '/' &&
        line[i + 1] === '*'
      ) {
        const end = line.indexOf('*/', i + 2);
        if (end === -1) {
          tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
          inBlockComment = true;
          break;
        }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 2), i, enableWikilinksInComments));
        i = end + 2;
        continue;
      }
      if (language === 'html' && line.slice(i, i + 4) === '<!--') {
        const end = line.indexOf('-->', i + 4);
        if (end === -1) {
          tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
          inBlockComment = true;
          break;
        }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 3), i, enableWikilinksInComments));
        i = end + 3;
        continue;
      }

      // Python triple quotes (docstrings — also support wikilinks!)
      if (language === 'python' && (line.slice(i, i + 3) === '"""' || line.slice(i, i + 3) === "'''")) {
        const delim = line.slice(i, i + 3) as '"""' | "'''";
        const end = line.indexOf(delim, i + 3);
        if (end === -1) {
          tokens.push(...splitCommentWithWikilinks(line.slice(i), i, enableWikilinksInComments));
          inPythonTriple = delim;
          break;
        }
        tokens.push(...splitCommentWithWikilinks(line.slice(i, end + 3), i, enableWikilinksInComments));
        i = end + 3;
        continue;
      }

      // Python / TS decorators
      if ((language === 'python' || language === 'typescript') && line[i] === '@') {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_.]/.test(line[j])) j++;
        tokens.push({ kind: 'decorator', value: line.slice(i, j), colStart: i, colEnd: j });
        i = j;
        continue;
      }

      // Strings (Python f-strings + Tailwind className="..." inside TS/JS/HTML)
      // In HTML, quotes only open attribute strings inside a <tag ...> — never in text content like `<div>don't</div>`
      const inHtmlText =
        language === 'html' &&
        line.lastIndexOf('>', i) > line.lastIndexOf('<', i);
      if (!inHtmlText && (line[i] === '"' || line[i] === "'" || line[i] === '`')) {
        const q = line[i];
        let j = i + 1;
        while (j < n && line[j] !== q) {
          if (line[j] === '\\') j++;
          j++;
        }
        if (j < n) j++;
        const rawStr = line.slice(i, j);
        const before = line.slice(0, i);
        const isClassAttr = /(?:className|class)\s*=\s*$/.test(before);
        if (language === 'python' && (q === '"' || q === "'") && isPythonFStringPrefix(line, i)) {
          tokenizePythonFString(rawStr, i, q, tokens);
        } else if (isClassAttr && rawStr.length >= 2) {
          tokens.push({ kind: 'string', value: q, colStart: i, colEnd: i + 1 });
          const inner = rawStr.slice(1, rawStr.endsWith(q) ? -1 : undefined);
          let local = 0;
          const parts = inner.split(/(\s+)/);
          for (const part of parts) {
            if (!part) continue;
            const kind: TokenKind = TAILWIND_PREFIX_RE.test(part) ? 'tailwind' : 'string';
            tokens.push({
              kind,
              value: part,
              colStart: i + 1 + local,
              colEnd: i + 1 + local + part.length,
            });
            local += part.length;
          }
          if (rawStr.endsWith(q)) {
            tokens.push({ kind: 'string', value: q, colStart: j - 1, colEnd: j });
          }
        } else {
          tokens.push({ kind: 'string', value: rawStr, colStart: i, colEnd: j });
        }
        i = j;
        continue;
      }

      // Numbers
      if (/\d/.test(line[i]) && (i === 0 || !/[A-Za-z_]/.test(line[i - 1]))) {
        let j = i;
        while (j < n && /[0-9a-fA-FxXoObB._]/.test(line[j])) j++;
        tokens.push({ kind: 'number', value: line.slice(i, j), colStart: i, colEnd: j });
        i = j;
        continue;
      }

      // JSX / HTML opening/closing tag names
      if ((language === 'typescript' || language === 'javascript' || language === 'html') && line[i] === '<') {
        const tagMatch = line.slice(i).match(/^<\/?([A-Za-z][A-Za-z0-9_.-]*)/);
        if (tagMatch) {
          const prefixLen = line[i + 1] === '/' ? 2 : 1;
          tokens.push({ kind: 'punctuation', value: line.slice(i, i + prefixLen), colStart: i, colEnd: i + prefixLen });
          tokens.push({
            kind: /^[A-Z]/.test(tagMatch[1]) ? 'type' : 'tag',
            value: tagMatch[1],
            colStart: i + prefixLen,
            colEnd: i + tagMatch[0].length,
          });
          i += tagMatch[0].length;
          continue;
        }
      }

      // Identifiers & Keywords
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
        } else if (language === 'json') {
          if (word === 'true' || word === 'false' || word === 'null') kind = 'keyword';
        }

        tokens.push({ kind, value: word, colStart: i, colEnd: j });
        i = j;
        continue;
      }

      // Closing `>` or `/>` of HTML / JSX tags (never swallow a following `<` in `<div></div>`!)
      if (
        (language === 'html' || language === 'typescript' || language === 'javascript') &&
        (line[i] === '>' || (line[i] === '/' && line[i + 1] === '>'))
      ) {
        const len = line[i] === '/' ? 2 : 1;
        tokens.push({ kind: 'punctuation', value: line.slice(i, i + len), colStart: i, colEnd: i + len });
        i += len;
        continue;
      }

      // Operators & punctuation
      if (/[=+\-*/<>!&|?:]/.test(line[i])) {
        let j = i + 1;
        while (j < n && /[=+\-*/<>!&|?:]/.test(line[j]) && line[j] !== '<' && j - i < 3) j++;
        tokens.push({ kind: 'operator', value: line.slice(i, j), colStart: i, colEnd: j });
        i = j;
        continue;
      }

      tokens.push({
        kind: /[{}()[\].,;]/.test(line[i]) ? 'punctuation' : 'plain',
        value: line[i],
        colStart: i,
        colEnd: i + 1,
      });
      i++;
    }

    setCachedLineTokens(cacheKey, {
      tokens,
      nextBlockComment: inBlockComment,
      nextPythonTriple: inPythonTriple,
    });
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
  /** Encoded lexer end-state per line: 0=normal, 1=blockComment, 2=py""", 3=py''' */
  endStates: Uint8Array;
}

function encodeLexerState(inBlockComment: boolean, inPythonTriple: '"""' | "'''" | null): number {
  if (inBlockComment) return 1;
  if (inPythonTriple === '"""') return 2;
  if (inPythonTriple === "'''") return 3;
  return 0;
}

function decodeBlockComment(code: number): boolean {
  return code === 1;
}

function decodePyTriple(code: number): '"""' | "'''" | null {
  if (code === 2) return '"""';
  if (code === 3) return "'''";
  return null;
}

/**
 * Incremental O(edited lines) syntax tokenizer for real-time 1,000–50,000 line editing.
 * Reuses untouched line token arrays by reference so React.memo skips unchanged rows completely.
 */
export function tokenizeLinesIncremental(
  lines: string[],
  language: CodeLanguage,
  enableWikilinksInComments: boolean,
  prev: IncrementalTokenState | null
): IncrementalTokenState {
  const n = lines.length;
  const canReuse =
    prev !== null &&
    prev.language === language &&
    prev.enableWikilinks === enableWikilinksInComments;

  if (!canReuse) {
    const tokens = new Array<SyntaxToken[]>(n);
    const endStates = new Uint8Array(n);
    const wikiFlag = enableWikilinksInComments ? '1' : '0';
    let curState = 0;

    for (let i = 0; i < n; i++) {
      const line = lines[i];
      const inBlock = decodeBlockComment(curState);
      const inPy = decodePyTriple(curState);
      const cacheKey = `${language}|${wikiFlag}|${inBlock ? '1' : '0'}|${inPy ?? ''}|${line}`;
      let entry = LINE_TOKEN_CACHE.get(cacheKey);
      if (!entry) {
        const singlePrefix =
          inBlock ? '/*\n' : inPy === '"""' ? '"""\n' : inPy === "'''" ? "'''\n" : '';
        const singleDoc = tokenizeDocument(`${singlePrefix}${line}`, language, enableWikilinksInComments);
        tokens[i] = singlePrefix ? singleDoc[1] ?? [] : singleDoc[0] ?? [];
        entry = LINE_TOKEN_CACHE.get(cacheKey);
        curState = entry ? encodeLexerState(entry.nextBlockComment, entry.nextPythonTriple) : 0;
      } else {
        tokens[i] = entry.tokens;
        curState = encodeLexerState(entry.nextBlockComment, entry.nextPythonTriple);
      }
      endStates[i] = curState;
    }
    return { language, enableWikilinks: enableWikilinksInComments, lines, tokens, endStates };
  }

  // Find changed prefix and suffix in O(N) pointer comparison
  const oldLines = prev.lines;
  const oldLen = oldLines.length;
  let prefix = 0;
  const minLen = Math.min(oldLen, n);
  while (prefix < minLen && oldLines[prefix] === lines[prefix]) {
    prefix++;
  }

  // Exact match — return previous state untouched!
  if (prefix === oldLen && prefix === n) {
    return prev;
  }

  let oldSuffix = oldLen - 1;
  let newSuffix = n - 1;
  while (oldSuffix >= prefix && newSuffix >= prefix && oldLines[oldSuffix] === lines[newSuffix]) {
    oldSuffix--;
    newSuffix--;
  }

  const nextTokens = new Array<SyntaxToken[]>(n);
  const nextEndStates = new Uint8Array(n);

  // Copy unchanged prefix references
  for (let i = 0; i < prefix; i++) {
    nextTokens[i] = prev.tokens[i];
    nextEndStates[i] = prev.endStates[i];
  }

  let curState = prefix > 0 ? nextEndStates[prefix - 1] : 0;
  const lineDelta = n - oldLen;
  const firstTailNewIdx = newSuffix + 1;

  // Re-tokenize changed range, and continue past it ONLY if lexer multi-line state diverged
  let idx = prefix;
  while (idx < n) {
    const line = lines[idx];
    const inBlock = decodeBlockComment(curState);
    const inPy = decodePyTriple(curState);

    // Once past the edited span, check if our lexer state matches previous state at this line
    if (idx >= firstTailNewIdx) {
      const oldIdx = idx - lineDelta;
      const expectedPrevEntryState = oldIdx > 0 ? prev.endStates[oldIdx - 1] : 0;
      if (curState === expectedPrevEntryState) {
        // State converged! Reuse ALL remaining line token arrays in O(N) pointer copy.
        for (let t = idx; t < n; t++) {
          const ot = t - lineDelta;
          nextTokens[t] = prev.tokens[ot];
          nextEndStates[t] = prev.endStates[ot];
        }
        return {
          language,
          enableWikilinks: enableWikilinksInComments,
          lines,
          tokens: nextTokens,
          endStates: nextEndStates,
        };
      }
    }

    // Tokenize single line using the shared cache
    const wikiFlag = enableWikilinksInComments ? '1' : '0';
    const cacheKey = `${language}|${wikiFlag}|${inBlock ? '1' : '0'}|${inPy ?? ''}|${line}`;
    const cached = LINE_TOKEN_CACHE.get(cacheKey);
    if (cached) {
      nextTokens[idx] = cached.tokens;
      curState = encodeLexerState(cached.nextBlockComment, cached.nextPythonTriple);
      nextEndStates[idx] = curState;
    } else {
      // Delegate single-line tokenization with exact incoming state
      const singlePrefix =
        inBlock ? '/*\n' : inPy === '"""' ? '"""\n' : inPy === "'''" ? "'''\n" : '';
      const singleDoc = tokenizeDocument(`${singlePrefix}${line}`, language, enableWikilinksInComments);
      const lineToks = singlePrefix ? singleDoc[1] ?? [] : singleDoc[0] ?? [];
      nextTokens[idx] = lineToks;
      const entry = LINE_TOKEN_CACHE.get(cacheKey);
      if (entry) {
        curState = encodeLexerState(entry.nextBlockComment, entry.nextPythonTriple);
      } else {
        curState = 0;
      }
      nextEndStates[idx] = curState;
    }
    idx++;
  }

  return {
    language,
    enableWikilinks: enableWikilinksInComments,
    lines,
    tokens: nextTokens,
    endStates: nextEndStates,
  };
}

export function getTokenColor(kind: TokenKind, palette: ThemePalette): string {
  const light = palette.isLight;
  switch (kind) {
    case 'keyword':
      return palette.accent;
    case 'type':
      return light ? '#7C3AED' : '#C084FC';
    case 'string':
      return light ? '#15803D' : '#86EFAC';
    case 'number':
      return light ? '#C2410C' : '#FDBA74';
    case 'function':
      return palette.highlight;
    case 'property':
      return light ? '#0369A1' : '#7DD3FC';
    case 'decorator':
      return light ? '#B45309' : '#FCD34D';
    case 'tag':
      return light ? '#BE123C' : '#FB7185';
    case 'tailwind':
      return light ? '#0F766E' : '#2DD4BF';
    case 'operator':
      return light ? '#475569' : '#94A3B8';
    case 'punctuation':
      return palette.muted;
    case 'comment':
      return palette.muted;
    case 'comment-wikilink':
    case 'markdown-wikilink':
      return palette.accent;
    case 'markdown-heading':
      return palette.accent;
    default:
      return palette.text;
  }
}
