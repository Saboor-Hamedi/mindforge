/**
 * @file src/features/editor/utils/universalDiagnosticsCommon.ts
 * @description Shared diagnostic cap/dedup helper (`pushDiag`) and balanced-delimiter /
 * comment / string literal scanner used across JSON, Lua, JS/TS, and CSS live validators.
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
}

const MATCH_CLOSE: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
const MATCH_OPEN: Record<string, string> = { ')': '(', '}': '{', ']': '[' };

/**
 * Single-pass lexical scanner that catches unterminated comments, unterminated strings/templates,
 * and mismatched or unclosed `()`, `{}`, `[]` delimiters without external AST parsers.
 */
export function scanBalancedDelimiters(
  source: string,
  opts: {
    source: CodeDiagnostic['source'];
    lineComment: string;
    blockCommentStart?: string;
    blockCommentEnd?: string;
    allowBacktick?: boolean;
  }
): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const stack: OpenDelim[] = [];
  let line = 1;
  let col = 1;
  let i = 0;
  const n = source.length;

  while (i < n) {
    const ch = source[i];
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { line++; col = 1; i++; continue; }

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
    if (source.startsWith(opts.lineComment, i)) {
      while (i < n && source[i] !== '\n') { i++; col++; }
      continue;
    }

    // String / template literals
    if (ch === '"' || ch === "'" || (opts.allowBacktick && ch === '`')) {
      const quote = ch;
      const startLine = line;
      const startCol = col;
      i++;
      col++;
      let closed = false;
      while (i < n) {
        const c = source[i];
        if (c === '\\') { i += 2; col += 2; continue; }
        if (c === '\n') {
          if (quote !== '`') break;
          line++; col = 1; i++; continue;
        }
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
          message: `Unterminated ${quote === '`' ? 'template literal' : 'string literal'} (missing closing ${quote}).`,
        });
      }
      continue;
    }

    if (ch in MATCH_CLOSE) {
      stack.push({ ch, line, col });
    } else if (ch in MATCH_OPEN) {
      const top = stack[stack.length - 1];
      if (!top) {
        pushDiag(diags, { line, col, endCol: col + 1, severity: 'error', source: opts.source, message: `Unmatched closing "${ch}".` });
      } else if (top.ch !== MATCH_OPEN[ch]) {
        pushDiag(diags, {
          line,
          col,
          endCol: col + 1,
          severity: 'error',
          source: opts.source,
          message: `Mismatched delimiter: found "${ch}" but expected "${MATCH_CLOSE[top.ch]}" (opened at line ${top.line}).`,
        });
        stack.pop();
      } else {
        stack.pop();
      }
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
