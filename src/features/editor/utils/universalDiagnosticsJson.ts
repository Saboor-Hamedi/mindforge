/**
 * @file src/features/editor/utils/universalDiagnosticsJson.ts
 * @description Zero-dependency JSON / JSONC & `package.json` live tokenizer, recursive-descent
 * parser, and semantic validator. Reports exact line/col positions for missing commas,
 * trailing commas, unquoted keys, duplicate keys, and misspelled `package.json` fields.
 */
import type { CodeDiagnostic } from '../../../types';
import { pushDiag } from './universalDiagnosticsCommon';
import { TSCONFIG_COMPILER_OPTIONS } from './jsonIntelligence';

interface JsonToken {
  type:
    | 'lbrace'
    | 'rbrace'
    | 'lbracket'
    | 'rbracket'
    | 'colon'
    | 'comma'
    | 'string'
    | 'number'
    | 'true'
    | 'false'
    | 'null'
    | 'word'
    | 'bad';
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
    (base.startsWith('tsconfig.') && base.endsWith('.json')) ||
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
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { line++; col = 1; i++; continue; }
    if (ch === ' ' || ch === '\t') { col++; i++; continue; }

    // Line comments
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
      while (i < n && source[i] !== '\n') { i++; col++; }
      continue;
    }

    // Block comments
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
        if (source[i] === '\n') { line++; col = 1; i++; }
        else { i++; col++; }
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
        if (c === '\n') break;
        if (c === '\\') { val += c + (source[i + 1] ?? ''); i += 2; col += 2; continue; }
        if (c === quote) { closed = true; i++; col++; break; }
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

    // Number literal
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

    // Identifiers / boolean / null / typos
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

function findJsonKeyLine(source: string, key: string): number {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`"${escaped}"\\s*:`);
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) return i + 1;
  }
  return 1;
}

/** Parses JSON/JSONC and emits syntax, trailing-comma, duplicate-key, and `package.json` diagnostics. */
export function analyzeJsonCode(source: string, filePath = 'file.json'): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  if (!source.trim()) return diags;
  const allowTrailingAndComments = isJsoncFile(filePath);
  const tokens = tokenizeJson(source, allowTrailingAndComments, diags);
  if (tokens.length === 0) return diags;

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const normalizedPath = filePath.replace(/\\/g, '/').toLowerCase();
  const baseName = normalizedPath.split('/').pop() ?? normalizedPath;
  const isPackageJson = baseName === 'package.json';
  const isTsConfigJson =
    baseName === 'tsconfig.json' ||
    baseName === 'jsconfig.json' ||
    (baseName.startsWith('tsconfig.') && baseName.endsWith('.json'));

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
    } else if (
      tok.type === 'string' ||
      tok.type === 'number' ||
      tok.type === 'true' ||
      tok.type === 'false' ||
      tok.type === 'null'
    ) {
      next();
    } else if (tok.type === 'word') {
      const lowerVal = tok.value.toLowerCase();
      const typoHint =
        lowerVal === 'true' || lowerVal === 'tru' || lowerVal === 'ture'
          ? 'true'
          : lowerVal === 'false' || lowerVal === 'flase' || lowerVal === 'fale' || lowerVal === 'fals'
            ? 'false'
            : lowerVal === 'none' || lowerVal === 'nil' || lowerVal === 'nul' || lowerVal === 'undefined'
              ? 'null'
              : '';
      const hint = typoHint ? ` Did you mean "${typoHint}"?` : '';
      pushDiag(diags, {
        line: tok.line,
        col: tok.col,
        endCol: tok.endCol,
        severity: 'error',
        source: 'json',
        code: typoHint ? 'JSON-BOOL-TYPO' : undefined,
        symbol: typoHint ? tok.value : undefined,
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
          symbol: keyTok.value,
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
          pushDiag(diags, {
            line: 1,
            col: 1,
            endCol: 2,
            severity: 'warning',
            source: 'json',
            code: 'PKG-NAME',
            message: 'package.json is missing a valid "name" string.',
          });
        }
        if (pkg.scripts && (typeof pkg.scripts !== 'object' || Array.isArray(pkg.scripts))) {
          pushDiag(diags, {
            line: findJsonKeyLine(source, 'scripts'),
            severity: 'error',
            source: 'json',
            symbol: 'scripts',
            message: '"scripts" must be an object mapping script names to shell commands.',
          });
        } else if (pkg.scripts && typeof pkg.scripts === 'object') {
          for (const [k, v] of Object.entries(pkg.scripts as Record<string, unknown>)) {
            if (typeof v !== 'string') {
              pushDiag(diags, {
                line: findJsonKeyLine(source, k),
                severity: 'error',
                source: 'json',
                symbol: k,
                message: `Script "${k}" must be a string command.`,
              });
            }
          }
        }
        for (const depField of ['dependencies', 'devDependencies', 'peerDependencies']) {
          const deps = pkg[depField];
          if (deps !== undefined && (typeof deps !== 'object' || deps === null || Array.isArray(deps))) {
            pushDiag(diags, {
              line: findJsonKeyLine(source, depField),
              severity: 'error',
              source: 'json',
              symbol: depField,
              message: `"${depField}" must be an object of package names to version strings.`,
            });
          } else if (deps && typeof deps === 'object') {
            for (const [pkgName, ver] of Object.entries(deps as Record<string, unknown>)) {
              if (typeof ver !== 'string') {
                pushDiag(diags, {
                  line: findJsonKeyLine(source, pkgName),
                  severity: 'error',
                  source: 'json',
                  symbol: pkgName,
                  message: `Version for "${pkgName}" must be a string.`,
                });
              }
            }
          }
        }
      }
    } catch {
      // Syntax errors were already reported with exact positions above
    }
  }

  // Semantic checks for valid tsconfig.json / jsconfig.json compilerOptions
  if (isTsConfigJson && !diags.some((d) => d.severity === 'error')) {
    try {
      // Strip JSONC comments and trailing commas safely outside string literals before parsing
      const stripped = source
        .replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m.startsWith('"') ? m : ''))
        .replace(/,\s*([}\]])/g, '$1');
      const cfg = JSON.parse(stripped) as Record<string, unknown>;
      const opts = cfg?.compilerOptions;
      if (opts && typeof opts === 'object' && !Array.isArray(opts)) {
        const schemaByKey = new Map(TSCONFIG_COMPILER_OPTIONS.map((f) => [f.key, f]));
        for (const [k, v] of Object.entries(opts as Record<string, unknown>)) {
          const schema = schemaByKey.get(k);
          if (!schema) continue;
          if (schema.type === 'boolean' && typeof v !== 'boolean') {
            pushDiag(diags, {
              line: findJsonKeyLine(source, k),
              severity: 'warning',
              source: 'json',
              code: 'TSCONFIG-TYPE',
              symbol: k,
              message: `compilerOptions.${k} expects a boolean (true or false).`,
            });
          } else if (schema.type === 'string' && schema.enumValues && typeof v === 'string') {
            const ok = schema.enumValues.some((allowed) => allowed.toLowerCase() === v.toLowerCase());
            if (!ok) {
              pushDiag(diags, {
                line: findJsonKeyLine(source, k),
                severity: 'warning',
                source: 'json',
                code: 'TSCONFIG-ENUM',
                symbol: k,
                message: `Unknown compilerOptions.${k} value "${v}". Expected one of: ${schema.enumValues.join(', ')}.`,
              });
            }
          }
        }
      }
    } catch {
      // Syntax errors were already reported above
    }
  }

  return diags;
}
