/**
 * @file src/features/editor/utils/universalDiagnostics.ts
 * @description Fast, zero-dependency, VS Code-style live syntax & semantic validators for
 * JSON / `package.json`, Lua / `init.lua`, JS/TS/JSX/TSX, CSS, HTML, YAML, and TOML so typos,
 * missing commas, unbalanced braces, and config errors underline immediately as you type.
 */
import type { CodeDiagnostic } from '../../../types';
import { createWorkspaceLuaModuleResolver, evaluateLuaConfig } from '../../../utils/luaEngine';

const MAX_DIAGS = 60;

function pushDiag(list: CodeDiagnostic[], diag: CodeDiagnostic): void {
  if (list.length >= MAX_DIAGS) return;
  const dup = list.some(
    (d) => d.line === diag.line && (d.col ?? 0) === (diag.col ?? 0) && d.message === diag.message
  );
  if (!dup) list.push(diag);
}

/* ── 1. JSON / JSONC & package.json Validator ── */

interface JsonToken {
  type: 'lbrace' | 'rbrace' | 'lbracket' | 'rbracket' | 'colon' | 'comma' | 'string' | 'number' | 'true' | 'false' | 'null' | 'word' | 'bad';
  value: string;
  line: number;
  col: number;
  endCol: number;
}

const PACKAGE_JSON_TYPOS: Record<string, string> = {
  nmae: 'name',
  naem: 'name',
  verison: 'version',
  vesion: 'version',
  script: 'scripts',
  scritps: 'scripts',
  scirpts: 'scripts',
  dependecies: 'dependencies',
  dependancies: 'dependencies',
  dependencis: 'dependencies',
  depndencies: 'dependencies',
  devdependecies: 'devDependencies',
  devdependancies: 'devDependencies',
  devdepndencies: 'devDependencies',
  devdependency: 'devDependencies',
  peerdependecies: 'peerDependencies',
  autor: 'author',
  licnese: 'license',
  respository: 'repository',
  homepge: 'homepage',
  descripiton: 'description',
  mian: 'main',
  keywrds: 'keywords',
};

const VALID_JSONC_FILES = new Set([
  'tsconfig.json',
  'jsconfig.json',
  'tasks.json',
  'launch.json',
  'settings.json',
  'keybindings.json',
  'extensions.json',
]);

function isJsoncFile(filePath: string): boolean {
  const lower = filePath.replace(/\\/g, '/').toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  return (
    lower.endsWith('.jsonc') ||
    VALID_JSONC_FILES.has(base) ||
    base.startsWith('tsconfig.') && base.endsWith('.json') ||
    lower.includes('/.vscode/')
  );
}

function tokenizeJson(source: string, allowComments: boolean, diags: CodeDiagnostic[]): JsonToken[] {
  const tokens: JsonToken[] = [];
  let line = 1;
  let col = 1;
  let i = 0;
  const n = source.length;

  while (i < n) {
    const ch = source[i];
    if (ch === '\r') {
      i++;
      continue;
    }
    if (ch === '\n') {
      line++;
      col = 1;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      col++;
      i++;
      continue;
    }

    // Comments
    if (ch === '/' && source[i + 1] === '/') {
      const startCol = col;
      if (!allowComments) {
        pushDiag(diags, {
          line,
          col: startCol,
          endCol: startCol + 2,
          severity: 'error',
          source: 'json',
          code: 'JSON-COMMENT',
          message: 'Comments are not permitted in standard JSON.',
        });
      }
      while (i < n && source[i] !== '\n') {
        i++;
        col++;
      }
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const startLine = line;
      const startCol = col;
      if (!allowComments) {
        pushDiag(diags, {
          line: startLine,
          col: startCol,
          endCol: startCol + 2,
          severity: 'error',
          source: 'json',
          code: 'JSON-COMMENT',
          message: 'Comments are not permitted in standard JSON.',
        });
      }
      i += 2;
      col += 2;
      let closed = false;
      while (i < n) {
        if (source[i] === '*' && source[i + 1] === '/') {
          i += 2;
          col += 2;
          closed = true;
          break;
        }
        if (source[i] === '\n') {
          line++;
          col = 1;
          i++;
        } else {
          i++;
          col++;
        }
      }
      if (!closed) {
        pushDiag(diags, {
          line: startLine,
          col: startCol,
          endCol: startCol + 2,
          severity: 'error',
          source: 'json',
          message: 'Unterminated block comment.',
        });
      }
      continue;
    }

    const startLine = line;
    const startCol = col;

    if (ch === '{') { tokens.push({ type: 'lbrace', value: ch, line, col, endCol: col + 1 }); i++; col++; continue; }
    if (ch === '}') { tokens.push({ type: 'rbrace', value: ch, line, col, endCol: col + 1 }); i++; col++; continue; }
    if (ch === '[') { tokens.push({ type: 'lbracket', value: ch, line, col, endCol: col + 1 }); i++; col++; continue; }
    if (ch === ']') { tokens.push({ type: 'rbracket', value: ch, line, col, endCol: col + 1 }); i++; col++; continue; }
    if (ch === ':') { tokens.push({ type: 'colon', value: ch, line, col, endCol: col + 1 }); i++; col++; continue; }
    if (ch === ',') { tokens.push({ type: 'comma', value: ch, line, col, endCol: col + 1 }); i++; col++; continue; }

    // Double-quoted or single-quoted string
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let val = '';
      let closed = false;
      i++;
      col++;
      while (i < n) {
        const c = source[i];
        if (c === '\n') {
          break;
        }
        if (c === '\\') {
          val += c + (source[i + 1] ?? '');
          i += 2;
          col += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i++;
          col++;
          break;
        }
        val += c;
        i++;
        col++;
      }
      if (!closed) {
        pushDiag(diags, {
          line: startLine,
          col: startCol,
          endCol: col,
          severity: 'error',
          source: 'json',
          code: 'JSON-STRING',
          message: `Unterminated string literal (missing closing ${quote}).`,
        });
      } else if (quote === "'") {
        pushDiag(diags, {
          line: startLine,
          col: startCol,
          endCol: col,
          severity: 'error',
          source: 'json',
          code: 'JSON-QUOTE',
          message: 'JSON strings must use double quotes (") instead of single quotes.',
        });
      }
      tokens.push({ type: 'string', value: val, line: startLine, col: startCol, endCol: col });
      continue;
    }

    // Number
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      let raw = '';
      while (i < n && /[0-9eE+\-.]/.test(source[i])) {
        raw += source[i];
        i++;
        col++;
      }
      if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) {
        pushDiag(diags, {
          line: startLine,
          col: startCol,
          endCol: col,
          severity: 'error',
          source: 'json',
          message: `Invalid number literal "${raw}".`,
        });
      }
      tokens.push({ type: 'number', value: raw, line: startLine, col: startCol, endCol: col });
      continue;
    }

    // Identifiers / keywords / typos
    if (/[A-Za-z_$]/.test(ch)) {
      let word = '';
      while (i < n && /[A-Za-z0-9_$\-]/.test(source[i])) {
        word += source[i];
        i++;
        col++;
      }
      if (word === 'true' || word === 'false' || word === 'null') {
        tokens.push({ type: word, value: word, line: startLine, col: startCol, endCol: col });
      } else {
        tokens.push({ type: 'word', value: word, line: startLine, col: startCol, endCol: col });
      }
      continue;
    }

    pushDiag(diags, {
      line: startLine,
      col: startCol,
      endCol: startCol + 1,
      severity: 'error',
      source: 'json',
      message: `Unexpected character "${ch}".`,
    });
    tokens.push({ type: 'bad', value: ch, line: startLine, col: startCol, endCol: startCol + 1 });
    i++;
    col++;
  }

  return tokens;
}

export function analyzeJsonCode(source: string, filePath = 'file.json'): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  if (!source.trim()) return diags;
  const allowTrailingAndComments = isJsoncFile(filePath);
  const tokens = tokenizeJson(source, allowTrailingAndComments, diags);
  if (tokens.length === 0) return diags;

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  const isPackageJson = filePath.replace(/\\/g, '/').toLowerCase().endsWith('package.json');

  const parseValue = (depth: number): void => {
    const tok = peek();
    if (!tok) {
      const last = tokens[tokens.length - 1];
      pushDiag(diags, {
        line: last.line,
        col: last.col,
        endCol: last.endCol,
        severity: 'error',
        source: 'json',
        message: 'Unexpected end of JSON input — expected a value.',
      });
      return;
    }
    if (tok.type === 'lbrace') {
      parseObject(depth);
    } else if (tok.type === 'lbracket') {
      parseArray(depth);
    } else if (tok.type === 'string' || tok.type === 'number' || tok.type === 'true' || tok.type === 'false' || tok.type === 'null') {
      next();
    } else if (tok.type === 'word') {
      const hint =
        tok.value.startsWith('t') ? ' Did you mean "true"?' :
        tok.value.startsWith('f') ? ' Did you mean "false"?' :
        tok.value.startsWith('n') ? ' Did you mean "null"?' : '';
      pushDiag(diags, {
        line: tok.line,
        col: tok.col,
        endCol: tok.endCol,
        severity: 'error',
        source: 'json',
        message: `Unexpected token "${tok.value}".${hint} Strings must be wrapped in double quotes.`,
      });
      next();
    } else {
      pushDiag(diags, {
        line: tok.line,
        col: tok.col,
        endCol: tok.endCol,
        severity: 'error',
        source: 'json',
        message: `Unexpected token "${tok.value}" — expected a JSON value.`,
      });
      if (tok.type !== 'rbrace' && tok.type !== 'rbracket' && tok.type !== 'comma') next();
    }
  };

  const parseObject = (depth: number): void => {
    const open = next();
    const seenKeys = new Map<string, JsonToken>();
    let expectProp = true;

    while (pos < tokens.length) {
      const tok = peek();
      if (tok.type === 'rbrace') {
        next();
        return;
      }

      if (!expectProp) {
        if (tok.type === 'comma') {
          const comma = next();
          if (peek()?.type === 'rbrace') {
            if (!allowTrailingAndComments) {
              pushDiag(diags, {
                line: comma.line,
                col: comma.col,
                endCol: comma.endCol,
                severity: 'error',
                source: 'json',
                code: 'JSON-TRAILING-COMMA',
                message: 'Trailing comma is not allowed in JSON.',
              });
            }
            next();
            return;
          }
          expectProp = true;
          continue;
        }
        // Missing comma before next property!
        if (tok.type === 'string' || tok.type === 'word') {
          const prev = tokens[pos - 1];
          pushDiag(diags, {
            line: prev ? prev.line : tok.line,
            col: prev ? prev.endCol : tok.col,
            endCol: prev ? prev.endCol + 1 : tok.endCol,
            severity: 'error',
            source: 'json',
            code: 'JSON-COMMA',
            message: `Expected comma (,) after property value before "${tok.value}".`,
          });
          expectProp = true;
          continue;
        }
        pushDiag(diags, {
          line: tok.line,
          col: tok.col,
          endCol: tok.endCol,
          severity: 'error',
          source: 'json',
          message: `Expected "," or "}" in object, found "${tok.value}".`,
        });
        next();
        continue;
      }

      // Expect property key
      let keyTok: JsonToken | null = null;
      if (tok.type === 'string') {
        keyTok = next();
      } else if (tok.type === 'word') {
        keyTok = next();
        pushDiag(diags, {
          line: keyTok.line,
          col: keyTok.col,
          endCol: keyTok.endCol,
          severity: 'error',
          source: 'json',
          code: 'JSON-KEY-QUOTE',
          message: `Property key "${keyTok.value}" must be double-quoted ("${keyTok.value}").`,
        });
      } else if (tok.type === 'comma') {
        const bad = next();
        pushDiag(diags, {
          line: bad.line,
          col: bad.col,
          endCol: bad.endCol,
          severity: 'error',
          source: 'json',
          message: 'Unexpected comma — expected a property name.',
        });
        continue;
      } else {
        pushDiag(diags, {
          line: tok.line,
          col: tok.col,
          endCol: tok.endCol,
          severity: 'error',
          source: 'json',
          message: `Expected property name in double quotes, found "${tok.value}".`,
        });
        next();
        if (peek()?.type === 'colon') { next(); parseValue(depth + 1); }
        expectProp = false;
        continue;
      }

      // Duplicate key check
      if (seenKeys.has(keyTok.value)) {
        pushDiag(diags, {
          line: keyTok.line,
          col: keyTok.col,
          endCol: keyTok.endCol,
          severity: 'warning',
          source: 'json',
          code: 'JSON-DUP-KEY',
          symbol: keyTok.value,
          message: `Duplicate object key "${keyTok.value}".`,
        });
      } else {
        seenKeys.set(keyTok.value, keyTok);
      }

      // package.json typo hints at top level
      if (isPackageJson && depth === 0) {
        const suggestion = PACKAGE_JSON_TYPOS[keyTok.value.toLowerCase()];
        if (suggestion && suggestion !== keyTok.value) {
          pushDiag(diags, {
            line: keyTok.line,
            col: keyTok.col,
            endCol: keyTok.endCol,
            severity: 'warning',
            source: 'json',
            code: 'PKG-TYPO',
            symbol: keyTok.value,
            message: `Unknown package.json field "${keyTok.value}". Did you mean "${suggestion}"?`,
          });
        }
      }

      // Expect colon
      if (peek()?.type === 'colon') {
        next();
      } else {
        const nextTok = peek();
        pushDiag(diags, {
          line: keyTok.line,
          col: keyTok.endCol,
          endCol: nextTok && nextTok.line === keyTok.line ? nextTok.col : keyTok.endCol + 1,
          severity: 'error',
          source: 'json',
          code: 'JSON-COLON',
          message: `Expected colon (:) after property key "${keyTok.value}".`,
        });
      }

      parseValue(depth + 1);
      expectProp = false;
    }

    pushDiag(diags, {
      line: open.line,
      col: open.col,
      endCol: open.endCol,
      severity: 'error',
      source: 'json',
      message: 'Unclosed object — missing closing "}".',
    });
  };

  const parseArray = (depth: number): void => {
    const open = next();
    let expectItem = true;

    while (pos < tokens.length) {
      const tok = peek();
      if (tok.type === 'rbracket') {
        next();
        return;
      }
      if (!expectItem) {
        if (tok.type === 'comma') {
          const comma = next();
          if (peek()?.type === 'rbracket') {
            if (!allowTrailingAndComments) {
              pushDiag(diags, {
                line: comma.line,
                col: comma.col,
                endCol: comma.endCol,
                severity: 'error',
                source: 'json',
                code: 'JSON-TRAILING-COMMA',
                message: 'Trailing comma is not allowed in JSON.',
              });
            }
            next();
            return;
          }
          expectItem = true;
          continue;
        }
        const prev = tokens[pos - 1];
        pushDiag(diags, {
          line: prev ? prev.line : tok.line,
          col: prev ? prev.endCol : tok.col,
          endCol: prev ? prev.endCol + 1 : tok.endCol,
          severity: 'error',
          source: 'json',
          code: 'JSON-COMMA',
          message: `Expected comma (,) between array elements before "${tok.value}".`,
        });
        expectItem = true;
        continue;
      }
      parseValue(depth + 1);
      expectItem = false;
    }

    pushDiag(diags, {
      line: open.line,
      col: open.col,
      endCol: open.endCol,
      severity: 'error',
      source: 'json',
      message: 'Unclosed array — missing closing "]".',
    });
  };

  parseValue(0);

  if (pos < tokens.length) {
    const extra = tokens[pos];
    pushDiag(diags, {
      line: extra.line,
      col: extra.col,
      endCol: extra.endCol,
      severity: 'error',
      source: 'json',
      message: `Unexpected trailing token "${extra.value}" after root value.`,
    });
  }

  // Semantic checks for valid package.json
  if (isPackageJson && !diags.some((d) => d.severity === 'error')) {
    try {
      const pkg = JSON.parse(source) as Record<string, unknown>;
      if (pkg && typeof pkg === 'object' && !Array.isArray(pkg)) {
        if (!('name' in pkg) || typeof pkg.name !== 'string' || !pkg.name.trim()) {
          pushDiag(diags, { line: 1, col: 1, endCol: 2, severity: 'warning', source: 'json', code: 'PKG-NAME', message: 'package.json is missing a valid "name" string.' });
        }
        if (pkg.scripts && (typeof pkg.scripts !== 'object' || Array.isArray(pkg.scripts))) {
          const idx = findJsonKeyLine(source, 'scripts');
          pushDiag(diags, { line: idx, severity: 'error', source: 'json', symbol: 'scripts', message: '"scripts" must be an object mapping script names to shell commands.' });
        } else if (pkg.scripts && typeof pkg.scripts === 'object') {
          for (const [k, v] of Object.entries(pkg.scripts as Record<string, unknown>)) {
            if (typeof v !== 'string') {
              pushDiag(diags, { line: findJsonKeyLine(source, k), severity: 'error', source: 'json', symbol: k, message: `Script "${k}" must be a string command.` });
            }
          }
        }
        for (const depField of ['dependencies', 'devDependencies', 'peerDependencies']) {
          const deps = pkg[depField];
          if (deps !== undefined && (typeof deps !== 'object' || deps === null || Array.isArray(deps))) {
            pushDiag(diags, { line: findJsonKeyLine(source, depField), severity: 'error', source: 'json', symbol: depField, message: `"${depField}" must be an object of package names to version strings.` });
          } else if (deps && typeof deps === 'object') {
            for (const [pkgName, ver] of Object.entries(deps as Record<string, unknown>)) {
              if (typeof ver !== 'string') {
                pushDiag(diags, { line: findJsonKeyLine(source, pkgName), severity: 'error', source: 'json', symbol: pkgName, message: `Version for "${pkgName}" must be a string.` });
              }
            }
          }
        }
      }
    } catch {
      // Syntax errors were already reported with exact positions above
    }
  }

  return diags;
}

function findJsonKeyLine(source: string, key: string): number {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`"${escaped}"\\s*:`);
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) return i + 1;
  }
  return 1;
}

/* ── 2. Shared Delimiter & String Scanner (JS/TS/CSS/Lua) ── */

interface OpenDelim {
  ch: string;
  line: number;
  col: number;
}

const MATCH_CLOSE: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
const MATCH_OPEN: Record<string, string> = { ')': '(', '}': '{', ']': '[' };

function scanBalancedDelimiters(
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
        pushDiag(diags, { line: startLine, col: startCol, endCol: startCol + opts.blockCommentStart.length, severity: 'error', source: opts.source, message: 'Unterminated block comment.' });
      }
      continue;
    }

    // Line comment
    if (source.startsWith(opts.lineComment, i)) {
      while (i < n && source[i] !== '\n') { i++; col++; }
      continue;
    }

    // String literals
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

/* ── 3. Live Lua / init.lua Validator ── */

export function analyzeLuaCode(
  source: string,
  filePath: string,
  workspaceFiles: ReadonlyArray<{ path: string; content: string }> = []
): CodeDiagnostic[] {
  const diags = scanBalancedDelimiters(source, {
    source: 'lua',
    lineComment: '--',
    blockCommentStart: '--[[',
    blockCommentEnd: ']]',
  });

  // Check Lua block balance (function/if/for/while/repeat vs end/until)
  const blocks: Array<{ kw: string; line: number; col: number }> = [];
  const lines = source.split('\n');
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const noStr = raw.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
    const codeOnly = noStr.replace(/--.*$/, '');
    const re = /\b(function|if|for|while|repeat|until|end)\b/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(codeOnly)) !== null) {
      const kw = m[1];
      if (kw === 'end') {
        if (blocks.length === 0) {
          pushDiag(diags, { line: idx + 1, col: m.index + 1, endCol: m.index + 4, severity: 'error', source: 'lua', message: 'Unexpected "end" with no matching block opener.' });
        } else {
          blocks.pop();
        }
      } else if (kw === 'until') {
        const last = blocks[blocks.length - 1];
        if (!last || last.kw !== 'repeat') {
          pushDiag(diags, { line: idx + 1, col: m.index + 1, endCol: m.index + 6, severity: 'error', source: 'lua', message: 'Unexpected "until" with no matching "repeat".' });
        } else {
          blocks.pop();
        }
      } else {
        blocks.push({ kw, line: idx + 1, col: m.index + 1 });
      }
    }

    // Catch obvious Lua typos like `===` or `!==`
    const eqEqEq = codeOnly.indexOf('===');
    if (eqEqEq !== -1) {
      pushDiag(diags, { line: idx + 1, col: eqEqEq + 1, endCol: eqEqEq + 4, severity: 'error', source: 'lua', message: 'Lua uses "==" for equality, not "===".' });
    }
    const neq = codeOnly.indexOf('!=');
    if (neq !== -1) {
      pushDiag(diags, { line: idx + 1, col: neq + 1, endCol: neq + 3, severity: 'error', source: 'lua', message: 'Lua uses "~=" for inequality, not "!=".' });
    }

    const trimmedCode = codeOnly.trim();
    if (!trimmedCode || trimmedCode === '}' || trimmedCode === '})' || trimmedCode === ')' || trimmedCode === '],') continue;

    // Misspelled MindForge / Vim namespace typos
    const nsTypo = trimmedCode.match(/^(minforge|mindforg|midnforge|mndforge)\./i);
    if (nsTypo) {
      const col = raw.indexOf(nsTypo[1]) + 1;
      pushDiag(diags, { line: idx + 1, col, endCol: col + nsTypo[1].length, severity: 'error', source: 'lua', symbol: nsTypo[1], message: `Did you mean "mindforge" instead of "${nsTypo[1]}"?` });
    }
    const vmTypo = trimmedCode.match(/^(vm|vmi|vimn)\.(opt|g|o|wo|bo|cmd|keymap|api)\b/);
    if (vmTypo) {
      const col = raw.indexOf(vmTypo[1]) + 1;
      pushDiag(diags, { line: idx + 1, col, endCol: col + vmTypo[1].length, severity: 'error', source: 'lua', symbol: vmTypo[1], message: `Did you mean "vim" instead of "${vmTypo[1]}"?` });
    }
    const optTypo = trimmedCode.match(/^vim\.(op|ot|otp|optt)\./);
    if (optTypo) {
      const col = raw.indexOf(`.${optTypo[1]}.`) + 2;
      pushDiag(diags, { line: idx + 1, col, endCol: col + optTypo[1].length, severity: 'error', source: 'lua', symbol: optTypo[1], message: `Did you mean "vim.opt" instead of "vim.${optTypo[1]}"?` });
    }

    // Unknown mindforge.<method>
    const mfCall = trimmedCode.match(/^mindforge\.([A-Za-z_]\w*)/);
    if (mfCall) {
      const VALID_MF = new Set(['setup', 'ui', 'editor', 'terminal', 'plugin', 'keymap', 'keybindings', 'accent', 'lunaline', 'theme']);
      if (!VALID_MF.has(mfCall[1])) {
        const col = raw.indexOf(`.${mfCall[1]}`) + 2;
        pushDiag(diags, { line: idx + 1, col, endCol: col + mfCall[1].length, severity: 'error', source: 'lua', symbol: mfCall[1], message: `Unknown method mindforge.${mfCall[1]}.` });
      }
    }

    // Catch bare multi-word invalid Lua lines (outside table blocks / keywords / assignments / calls)
    const isTableEntry = /^[A-Za-z_][\w.]*\s*=\s*/.test(trimmedCode) || /^"/.test(trimmedCode) || /^'/.test(trimmedCode) || /^\{/.test(trimmedCode) || /^\[/.test(trimmedCode);
    const isCallOrKeyword =
      /\(|\[|\b(local|return|if|then|elseif|else|for|while|do|end|repeat|until|function|require|pcall)\b/.test(trimmedCode) ||
      trimmedCode.endsWith(',') ||
      trimmedCode.endsWith('{');
    if (!isTableEntry && !isCallOrKeyword && /^[A-Za-z_]/.test(trimmedCode)) {
      const col = raw.search(/\S/) + 1;
      pushDiag(diags, {
        line: idx + 1,
        col,
        endCol: col + trimmedCode.length,
        severity: 'error',
        source: 'lua',
        message: `Invalid Lua syntax: "${trimmedCode.slice(0, 48)}". Expected assignment (=) or function call ().`,
      });
    }
  }
  for (const unclosed of blocks.slice(-4)) {
    const closer = unclosed.kw === 'repeat' ? 'until' : 'end';
    pushDiag(diags, {
      line: unclosed.line,
      col: unclosed.col,
      endCol: unclosed.col + unclosed.kw.length,
      severity: 'error',
      source: 'lua',
      message: `Unclosed "${unclosed.kw}" block — missing "${closer}".`,
    });
  }

  // Live init.lua / MindForge config diagnostics while typing (no save required!)
  const lowerName = filePath.replace(/\\/g, '/').toLowerCase().split('/').pop() ?? '';
  if (lowerName === 'init.lua' || filePath.toLowerCase().includes('.mindforge/')) {
    try {
      const resolveModule = workspaceFiles.length > 0 ? createWorkspaceLuaModuleResolver(workspaceFiles) : undefined;
      const evalRes = evaluateLuaConfig(source, resolveModule ? { resolveModule } : undefined);
      for (const d of evalRes.diagnostics) {
        if (/^\[.+?:\d+\]\s/.test(d.message) && lowerName === 'init.lua') continue;
        pushDiag(diags, {
          line: Math.max(1, d.line),
          severity: d.severity,
          source: 'lua',
          message: d.message,
        });
      }
    } catch {
      // Keep lexical diagnostics even if config evaluation encounters malformed input
    }
  }

  return diags;
}

/* ── 4. JS / TS / JSX / TSX Validator ── */

const JS_KEYWORD_TYPOS: Record<string, string> = {
  funtion: 'function',
  funciton: 'function',
  retrun: 'return',
  reutrn: 'return',
  improt: 'import',
  ipmort: 'import',
  exprot: 'export',
  cosnt: 'const',
  cnst: 'const',
  asycn: 'async',
  awiat: 'await',
  defualt: 'default',
};

export function analyzeJsTsCode(source: string, isTs: boolean): CodeDiagnostic[] {
  const src: CodeDiagnostic['source'] = isTs ? 'ts' : 'js';
  const diags = scanBalancedDelimiters(source, {
    source: src,
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    allowBacktick: true,
  });

  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trimStart();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;

    // Keyword typos at statement start
    const firstWordMatch = trimmed.match(/^([a-z]{4,10})\b/);
    if (firstWordMatch) {
      const w = firstWordMatch[1];
      if (JS_KEYWORD_TYPOS[w]) {
        const col = raw.indexOf(w) + 1;
        pushDiag(diags, {
          line: i + 1,
          col,
          endCol: col + w.length,
          severity: 'error',
          source: src,
          symbol: w,
          message: `Did you mean "${JS_KEYWORD_TYPOS[w]}" instead of "${w}"?`,
        });
      }
    }

    // Common member typos
    const lgMatch = raw.match(/\bconsole\.lg\s*\(/);
    if (lgMatch && lgMatch.index !== undefined) {
      pushDiag(diags, { line: i + 1, col: lgMatch.index + 1, endCol: lgMatch.index + 11, severity: 'error', source: src, symbol: 'console.lg', message: 'Did you mean "console.log"?' });
    }
    const docMatch = raw.match(/\bdocumnet\./);
    if (docMatch && docMatch.index !== undefined) {
      pushDiag(diags, { line: i + 1, col: docMatch.index + 1, endCol: docMatch.index + 9, severity: 'error', source: src, symbol: 'documnet', message: 'Did you mean "document"?' });
    }
    const constNoInit = raw.match(/\bconst\s+([A-Za-z_$][\w$]*)\s*;/);
    if (constNoInit && constNoInit.index !== undefined) {
      pushDiag(diags, {
        line: i + 1,
        col: constNoInit.index + 1,
        endCol: constNoInit.index + constNoInit[0].length,
        severity: 'error',
        source: src,
        symbol: constNoInit[1],
        message: `'const' declarations must be initialized ("${constNoInit[1]}").`,
      });
    }
  }

  return diags;
}

/* ── 5. CSS / SCSS Validator ── */

export function analyzeCssCode(source: string): CodeDiagnostic[] {
  const diags = scanBalancedDelimiters(source, {
    source: 'css',
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
  });

  const lines = source.split('\n');
  let braceDepth = 0;
  for (let i = 0; i < lines.length; i++) {
    const clean = lines[i].replace(/\/\*.*?\*\//g, '').trim();
    if (!clean) continue;
    const opens = (clean.match(/\{/g) ?? []).length;
    const closes = (clean.match(/\}/g) ?? []).length;
    if (braceDepth > 0 && opens === 0 && closes === 0 && !clean.startsWith('@') && !clean.endsWith(',')) {
      if (!clean.includes(':') && !clean.endsWith(';')) {
        pushDiag(diags, { line: i + 1, severity: 'error', source: 'css', message: `Invalid CSS declaration "${clean}" — expected "property: value;".` });
      } else if (clean.includes(':') && !clean.endsWith(';') && !lines[i + 1]?.trim().startsWith('}')) {
        pushDiag(diags, { line: i + 1, severity: 'warning', source: 'css', message: 'Missing semicolon (;) at end of CSS declaration.' });
      }
    }
    braceDepth = Math.max(0, braceDepth + opens - closes);
  }
  return diags;
}

/* ── 6. HTML Validator ── */

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

export function analyzeHtmlCode(source: string): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const stack: Array<{ tag: string; line: number; col: number }> = [];
  const stripped = source.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const tagRe = /<(\/?)([A-Za-z][A-Za-z0-9-]*)([^>]*?)(\/?)>/g;

  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(stripped)) !== null) {
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const isSelfClose = m[4] === '/' || VOID_HTML_TAGS.has(tag);
    const before = stripped.slice(0, m.index);
    const line = before.split('\n').length;
    const col = m.index - before.lastIndexOf('\n');

    if (tag === 'script' || tag === 'style') {
      if (!isClose && !isSelfClose) stack.push({ tag, line, col });
      else if (isClose) {
        const last = stack[stack.length - 1];
        if (last?.tag === tag) stack.pop();
        else pushDiag(diags, { line, col, endCol: col + m[0].length, severity: 'error', source: 'html', message: `Unexpected closing tag </${tag}>.` });
      }
      continue;
    }

    if (isClose) {
      const idx = stack.map((s) => s.tag).lastIndexOf(tag);
      if (idx === -1) {
        pushDiag(diags, { line, col, endCol: col + m[0].length, severity: 'error', source: 'html', message: `Unexpected closing tag </${tag}> with no matching opening tag.` });
      } else {
        if (idx !== stack.length - 1) {
          const top = stack[stack.length - 1];
          pushDiag(diags, { line, col, endCol: col + m[0].length, severity: 'error', source: 'html', message: `Mismatched closing tag </${tag}> — expected </${top.tag}> (opened at line ${top.line}).` });
        }
        stack.splice(idx);
      }
    } else if (!isSelfClose) {
      stack.push({ tag, line, col });
    }
  }

  for (const unclosed of stack.slice(-5)) {
    pushDiag(diags, { line: unclosed.line, col: unclosed.col, endCol: unclosed.col + unclosed.tag.length + 1, severity: 'warning', source: 'html', message: `Unclosed <${unclosed.tag}> tag.` });
  }
  return diags;
}

/* ── 7. YAML / TOML Validators ── */

export function analyzeYamlCode(source: string): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const seenRoot = new Set<string>();
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (/^\t+/.test(raw)) {
      pushDiag(diags, { line: i + 1, col: 1, endCol: raw.search(/\S/) + 1, severity: 'error', source: 'yaml', message: 'YAML does not allow tabs for indentation — use spaces.' });
    }
    const colonMatch = raw.match(/^(\s*)([A-Za-z0-9_.-]+):([^\s].*)$/);
    if (colonMatch && !/^https?:/.test(colonMatch[2] + ':' + colonMatch[3])) {
      const col = colonMatch[1].length + colonMatch[2].length + 1;
      pushDiag(diags, { line: i + 1, col, endCol: col + 2, severity: 'error', source: 'yaml', message: 'Expected a space after ":" in YAML mapping.' });
    }
    const rootKey = raw.match(/^([A-Za-z0-9_.-]+)\s*:/);
    if (rootKey) {
      if (seenRoot.has(rootKey[1])) {
        pushDiag(diags, { line: i + 1, col: 1, endCol: rootKey[1].length + 1, severity: 'warning', source: 'yaml', symbol: rootKey[1], message: `Duplicate top-level YAML key "${rootKey[1]}".` });
      }
      seenRoot.add(rootKey[1]);
    }
  }
  return diags;
}

export function analyzeTomlCode(source: string): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const seenTables = new Set<string>();
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('[')) {
      if (!trimmed.endsWith(']')) {
        pushDiag(diags, { line: i + 1, severity: 'error', source: 'toml', message: 'Unclosed TOML table header — missing "]".' });
      } else if (!trimmed.startsWith('[[')) {
        const name = trimmed.slice(1, -1).trim();
        if (seenTables.has(name)) {
          pushDiag(diags, { line: i + 1, severity: 'error', source: 'toml', symbol: name, message: `Duplicate TOML table [${name}].` });
        }
        seenTables.add(name);
      }
    } else if (!trimmed.includes('=')) {
      pushDiag(diags, { line: i + 1, severity: 'error', source: 'toml', message: 'Expected "key = value" pair in TOML.' });
    }
  }
  return diags;
}

/* ── Unified Dispatcher ── */

export function analyzeUniversalCode(
  source: string,
  filePath: string,
  language: string,
  workspaceFiles: ReadonlyArray<{ path: string; content: string }> = []
): CodeDiagnostic[] {
  const lowerPath = filePath.replace(/\\/g, '/').toLowerCase();
  const ext = lowerPath.split('.').pop() ?? '';

  if (language === 'json' || ext === 'json' || ext === 'jsonc') {
    return analyzeJsonCode(source, filePath);
  }
  if (language === 'lua' || ext === 'lua') {
    return analyzeLuaCode(source, filePath, workspaceFiles);
  }
  if (language === 'typescript' || ext === 'ts' || ext === 'tsx' || ext === 'mts' || ext === 'cts') {
    return analyzeJsTsCode(source, true);
  }
  if (language === 'javascript' || ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs') {
    return analyzeJsTsCode(source, false);
  }
  if (language === 'css' || ext === 'css' || ext === 'scss') {
    return analyzeCssCode(source);
  }
  if (language === 'html' || ext === 'html' || ext === 'htm') {
    return analyzeHtmlCode(source);
  }
  if (ext === 'yaml' || ext === 'yml') {
    return analyzeYamlCode(source);
  }
  if (ext === 'toml') {
    return analyzeTomlCode(source);
  }
  return [];
}
