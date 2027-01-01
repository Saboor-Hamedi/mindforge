/**
 * @file src/features/editor/utils/universalDiagnosticsCommon.ts
 * @description Shared diagnostic cap/dedup helper (`pushDiag`) and balanced-delimiter /
 * comment / string / template / regex literal scanner used across JSON, Lua, JS/TS/JSX/TSX,
 * and CSS live validators.
 */
import type { CodeDiagnostic } from '../../../types';

const MAX_DIAGS = 60;

/** Appends a diagnostic up to MAX_DIAGS while ignoring identical (line, col, message) duplicates. */
export function pushDiag(list: CodeDiagnostic[], diag: CodeDiagnostic): void {
  if (list.length >= MAX_DIAGS) return;
  const dup = list.some(
    (d) => d.line === diag.line && (d.col ?? 0) === (diag.col ?? 0) && d.message === diag.message
  );
  if (!dup) list.push(diag);
}

interface OpenDelim {
  ch: string;
  line: number;
  col: number;
  /** True when `{` opened a `${...}` interpolation inside a JS/TS template literal. */
  isTemplateExpr?: boolean;
}

const MATCH_CLOSE: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
const MATCH_OPEN: Record<string, string> = { ')': '(', '}': '{', ']': '[' };

/** Keywords after which a `/` begins a JavaScript/TypeScript regex literal rather than division. */
const REGEX_PREFIX_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'yield', 'await', 'new', 'else', 'do', 'export', 'default', 'extends',
]);

/** Punctuation characters after which `/` begins a regex literal rather than division. */
const REGEX_PREFIX_CHARS = new Set([
  '(', '[', '{', ',', ';', ':', '=', '?', '!', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>',
]);

type PrevTokenKind = 'start' | 'regexPrefix' | 'value';

/**
 * Single-pass lexical scanner that catches unterminated comments, unterminated strings/templates,
 * and mismatched or unclosed `()`, `{}`, `[]` delimiters without external AST parsers.
 *
 * Understands JS/TS regex literals (`/pattern/flags`), nested template literal `${...}` expressions,
 * and JSX prose contractions (`Don't`, `It's`) so real TypeScript/React codebases emit zero false positives.
 */
export function scanBalancedDelimiters(
  source: string,
  opts: {
    source: CodeDiagnostic['source'];
    lineComment: string;
    blockCommentStart?: string;
    blockCommentEnd?: string;
    allowBacktick?: boolean;
    allowRegex?: boolean;
    allowJsx?: boolean;
  }
): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const stack: OpenDelim[] = [];
  let line = 1;
  let col = 1;
  let i = 0;
  const n = source.length;
  let prevToken: PrevTokenKind = 'start';

  /**
   * Scans the text portion of a backtick template literal starting at the current cursor `i`.
   * Returns when it reaches the closing `` ` ``, an interpolation `${` (which pushes a template-expr
   * brace onto `stack` and hands control back to the outer loop), or EOF.
   */
  const scanTemplateBody = (startLine: number, startCol: number): void => {
    while (i < n) {
      const c = source[i];
      if (c === '\\') {
        if (i + 1 < n && source[i + 1] === '\n') {
          line++;
          col = 1;
          i += 2;
        } else {
          i += 2;
          col += 2;
        }
        continue;
      }
      if (c === '\r') {
        i++;
        continue;
      }
      if (c === '\n') {
        line++;
        col = 1;
        i++;
        continue;
      }
      if (c === '$' && i + 1 < n && source[i + 1] === '{') {
        stack.push({ ch: '{', line, col: col + 1, isTemplateExpr: true });
        i += 2;
        col += 2;
        prevToken = 'regexPrefix';
        return;
      }
      if (c === '`') {
        i++;
        col++;
        prevToken = 'value';
        return;
      }
      i++;
      col++;
    }
    pushDiag(diags, {
      line: startLine,
      col: startCol,
      endCol: startCol + 1,
      severity: 'error',
      source: opts.source,
      message: 'Unterminated template literal (missing closing `).',
    });
  };

  /** Attempts to scan a JS/TS regex literal starting at `i` (where `source[i] === '/'`). */
  const tryScanRegexLiteral = (): boolean => {
    let j = i + 1;
    let inCharClass = false;
    while (j < n) {
      const c = source[j];
      if (c === '\n' || c === '\r') return false;
      if (c === '\\') {
        if (j + 1 >= n || source[j + 1] === '\n' || source[j + 1] === '\r') return false;
        j += 2;
        continue;
      }
      if (c === '[' && !inCharClass) {
        inCharClass = true;
        j++;
        continue;
      }
      if (c === ']' && inCharClass) {
        inCharClass = false;
        j++;
        continue;
      }
      if (c === '/' && !inCharClass) {
        // Consume regex flags (g, i, m, s, u, v, y, d)
        j++;
        while (j < n && /[a-z]/i.test(source[j])) j++;
        col += j - i;
        i = j;
        prevToken = 'value';
        return true;
      }
      j++;
    }
    return false;
  };

  while (i < n) {
    const ch = source[i];
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { line++; col = 1; i++; continue; }
    if (ch === ' ' || ch === '\t') { i++; col++; continue; }

    // Block comment
    if (opts.blockCommentStart && opts.blockCommentEnd && source.startsWith(opts.blockCommentStart, i)) {
      const startLine = line;
      const startCol = col;
      i += opts.blockCommentStart.length;
      col += opts.blockCommentStart.length;
      let closed = false;
      while (i < n) {
        if (source.startsWith(opts.blockCommentEnd, i)) {
          i += opts.blockCommentEnd.length;
          col += opts.blockCommentEnd.length;
          closed = true;
          break;
        }
        if (source[i] === '\n') { line++; col = 1; i++; }
        else { i++; col++; }
      }
      if (!closed) {
        pushDiag(diags, {
          line: startLine,
          col: startCol,
          endCol: startCol + opts.blockCommentStart.length,
          severity: 'error',
          source: opts.source,
          message: 'Unterminated block comment.',
        });
      }
      continue;
    }

    // Line comment
    if (opts.lineComment && source.startsWith(opts.lineComment, i)) {
      while (i < n && source[i] !== '\n') { i++; col++; }
      continue;
    }

    // JS/TS regex literal (only in expression positions, never after values or `//` / `/*`)
    if (
      opts.allowRegex &&
      ch === '/' &&
      source[i + 1] !== '/' &&
      source[i + 1] !== '*' &&
      prevToken !== 'value'
    ) {
      if (tryScanRegexLiteral()) continue;
    }

    // Template literal with full `${...}` nesting support
    if (opts.allowBacktick && ch === '`') {
      const startLine = line;
      const startCol = col;
      i++;
      col++;
      scanTemplateBody(startLine, startCol);
      continue;
    }

    // Single or double-quoted string literal
    if (ch === '"' || ch === "'") {
      // In JSX/TSX, prose contractions like `Don't` or `It's` inside markup are not string openers.
      if (
        opts.allowJsx &&
        ch === "'" &&
        i > 0 &&
        i + 1 < n &&
        /[A-Za-z0-9]/.test(source[i - 1]) &&
        /[A-Za-z]/.test(source[i + 1])
      ) {
        i++;
        col++;
        continue;
      }

      const quote = ch;
      const isJsxAttrString =
        opts.allowJsx && i > 0 && source[i - 1] === '=';
      const startLine = line;
      const startCol = col;
      i++;
      col++;
      let closed = false;
      while (i < n) {
        const c = source[i];
        if (c === '\\') {
          // JSX attribute strings (e.g. data-shortcut="Ctrl+\") treat `\` as a literal character, not an escape.
          if (
            isJsxAttrString &&
            i + 1 < n &&
            source[i + 1] === quote &&
            (i + 2 >= n || /[\s\n\r/>]/.test(source[i + 2]))
          ) {
            i++;
            col++;
            continue;
          }
          if (i + 1 < n && source[i + 1] === '\n') {
            line++;
            col = 1;
            i += 2;
          } else {
            i += 2;
            col += 2;
          }
          continue;
        }
        if (c === '\n') break;
        if (c === quote) { closed = true; i++; col++; break; }
        i++; col++;
      }
      if (!closed) {
        pushDiag(diags, {
          line: startLine,
          col: startCol,
          endCol: startCol + 1,
          severity: 'error',
          source: opts.source,
          message: `Unterminated string literal (missing closing ${quote}).`,
        });
      }
      prevToken = 'value';
      continue;
    }

    // In JSX/TSX, plain text directly inside `<tag>text</tag>` (with no `;` or `=>`) is markup prose, not JS code.
    if (opts.allowJsx && ch === '>' && (i === 0 || (source[i - 1] !== '=' && source[i - 1] !== '-'))) {
      let k = i + 1;
      let hasJsxClose = false;
      while (k < n) {
        const ck = source[k];
        if (ck === '{' || ck === '}' || ck === ';') break;
        if (ck === '=' && source[k + 1] === '>') break;
        if (ck === '<') {
          if (source[k + 1] === '/' && /[A-Za-z>]/.test(source[k + 2] ?? '')) {
            hasJsxClose = true;
          }
          break;
        }
        k++;
      }
      if (hasJsxClose && k > i + 1) {
        // Advance cursor across the JSX text node while keeping line/col accurate
        i++;
        col++;
        while (i < k) {
          if (source[i] === '\n') { line++; col = 1; }
          else if (source[i] !== '\r') { col++; }
          i++;
        }
        prevToken = 'value';
        continue;
      }
    }

    // Track identifiers/keywords so `/` after `return` or `case` is recognized as a regex literal
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) { i++; col++; }
      const word = source.slice(start, i);
      prevToken = REGEX_PREFIX_KEYWORDS.has(word) ? 'regexPrefix' : 'value';
      continue;
    }

    // Numeric literals
    if (/[0-9]/.test(ch)) {
      while (i < n && /[0-9A-Za-z_.]/.test(source[i])) { i++; col++; }
      prevToken = 'value';
      continue;
    }

    if (ch in MATCH_CLOSE) {
      stack.push({ ch, line, col });
      prevToken = 'regexPrefix';
      i++;
      col++;
      continue;
    }

    if (ch in MATCH_OPEN) {
      const top = stack[stack.length - 1];
      if (!top) {
        pushDiag(diags, {
          line,
          col,
          endCol: col + 1,
          severity: 'error',
          source: opts.source,
          message: `Unmatched closing "${ch}".`,
        });
        prevToken = 'value';
        i++;
        col++;
        continue;
      }
      if (top.ch !== MATCH_OPEN[ch]) {
        pushDiag(diags, {
          line,
          col,
          endCol: col + 1,
          severity: 'error',
          source: opts.source,
          message: `Mismatched delimiter: found "${ch}" but expected "${MATCH_CLOSE[top.ch]}" (opened at line ${top.line}).`,
        });
        stack.pop();
        prevToken = 'value';
        i++;
        col++;
        continue;
      }
      const popped = stack.pop()!;
      i++;
      col++;
      if (popped.isTemplateExpr) {
        scanTemplateBody(popped.line, popped.col);
        continue;
      }
      prevToken = 'value';
      continue;
    }

    if (REGEX_PREFIX_CHARS.has(ch) || ch === '/') {
      prevToken = 'regexPrefix';
    } else {
      prevToken = 'value';
    }

    i++;
    col++;
  }

  for (const unclosed of stack.slice(-5)) {
    pushDiag(diags, {
      line: unclosed.line,
      col: unclosed.col,
      endCol: unclosed.col + 1,
      severity: 'error',
      source: opts.source,
      message: `Unclosed "${unclosed.ch}" — missing matching "${MATCH_CLOSE[unclosed.ch]}".`,
    });
  }

  return diags;
}
