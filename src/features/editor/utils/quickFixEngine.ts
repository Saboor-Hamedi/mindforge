/**
 * @file src/features/editor/utils/quickFixEngine.ts
 * @description Quick-Fix code actions (`Ctrl+.`) for JSON / `package.json` / `tsconfig.json`,
 * Lua (`init.lua`), TypeScript/JavaScript, CSS, and Python diagnostics.
 * Extracted from `smartIntelligence.ts` to keep each intelligence module focused and concise.
 */
import type { CodeDiagnostic, CodeLanguage, FileWithPath } from '../../../types';
import { PYTHON_KNOWN_AUTO_IMPORTS } from '../../python/utils/pythonDiagnostics';
import { insertAutoImportIntoPython } from './completionEngine';

export interface QuickFixAction {
  id: string;
  title: string;
  detail: string;
  apply: () => { nextText: string; nextCursor: number; toast: string };
}

const JSON_PKG_TYPO_MAP: Record<string, string> = {
  nmae: 'name', naem: 'name', verison: 'version', vesion: 'version',
  script: 'scripts', scritps: 'scripts', scirpts: 'scripts',
  dependecies: 'dependencies', dependancies: 'dependencies', dependencis: 'dependencies', depndencies: 'dependencies',
  devdependecies: 'devDependencies', devdependancies: 'devDependencies', devdepndencies: 'devDependencies', devdependency: 'devDependencies',
  peerdependecies: 'peerDependencies', autor: 'author', licnese: 'license',
  respository: 'repository', homepge: 'homepage', descripiton: 'description',
  mian: 'main', keywrds: 'keywords',
};

const JSON_BOOL_TYPO_MAP: Record<string, string> = {
  true: 'true',
  tru: 'true',
  ture: 'true',
  false: 'false',
  flase: 'false',
  fale: 'false',
  fals: 'false',
  none: 'null',
  nil: 'null',
  nul: 'null',
  undefined: 'null',
};

const JS_TS_TYPO_MAP: Record<string, string> = {
  funtion: 'function', funciton: 'function', retrun: 'return', reutrn: 'return',
  improt: 'import', ipmort: 'import', exprot: 'export', cosnt: 'const', cnst: 'const',
  asycn: 'async', awiat: 'await', defualt: 'default', documnet: 'document',
};

const LUA_NS_TYPO_MAP: Record<string, string> = {
  minforge: 'mindforge', mindforg: 'mindforge', midnforge: 'mindforge', mndforge: 'mindforge',
  vm: 'vim', vmi: 'vim', vimn: 'vim',
  op: 'opt', ot: 'opt', otp: 'opt', optt: 'opt',
};

function replaceLineAt(source: string, line1Based: number, transform: (line: string) => string): string {
  const lines = source.split('\n');
  const idx = line1Based - 1;
  if (idx < 0 || idx >= lines.length) return source;
  lines[idx] = transform(lines[idx]);
  return lines.join('\n');
}

function removeLineAt(source: string, line1Based: number): string {
  const lines = source.split('\n');
  const idx = line1Based - 1;
  if (idx < 0 || idx >= lines.length) return source;
  lines.splice(idx, 1);
  return lines.join('\n');
}

function removeUnusedPythonImportOnLine(source: string, line1Based: number, symbol: string): string {
  const lines = source.split('\n');
  const idx = line1Based - 1;
  const line = lines[idx];
  if (line === undefined) return source;

  const trimmed = line.trim();
  const fromM = line.match(/^(\s*from\s+\S+\s+import\s+)(.+)$/);
  if (fromM) {
    const parts = fromM[2]
      .split(',')
      .map((p) => p.trim())
      .filter((p) => {
        const alias = p.split(/\s+as\s+/).pop()?.trim();
        return alias !== symbol;
      });
    if (parts.length === 0) lines.splice(idx, 1);
    else lines[idx] = `${fromM[1]}${parts.join(', ')}`;
    return lines.join('\n');
  }

  const impM = line.match(/^(\s*import\s+)(.+)$/);
  if (impM) {
    const parts = impM[2]
      .split(',')
      .map((p) => p.trim())
      .filter((p) => {
        const bound = p.split(/\s+as\s+/).pop()?.split('.')[0]?.trim();
        return bound !== symbol;
      });
    if (parts.length === 0) lines.splice(idx, 1);
    else lines[idx] = `${impM[1]}${parts.join(', ')}`;
    return lines.join('\n');
  }

  if (trimmed === symbol || trimmed === `${symbol},`) {
    lines.splice(idx, 1);
    return lines.join('\n');
  }
  return source;
}

/**
 * Generates language-specific Quick Fixes for non-Python files (JSON, Lua, JS/TS, CSS).
 */
function getUniversalQuickFixes(
  source: string,
  cursor: number,
  language: CodeLanguage,
  lineDiags: CodeDiagnostic[]
): QuickFixAction[] {
  const actions: QuickFixAction[] = [];

  for (const diag of lineDiags) {
    // JSON, JSONC, package.json, tsconfig.json fixes
    if (language === 'json' || diag.source === 'json') {
      if (diag.code === 'JSON-TRAILING-COMMA') {
        actions.push({
          id: `fix_json_trail_${diag.line}`,
          title: 'Remove trailing comma',
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) =>
              ln.replace(/,(\s*)$/, '$1').replace(/,(\s*[\]}])/, '$1')
            );
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Removed trailing comma' };
          },
        });
      }

      if (diag.code === 'JSON-COMMA') {
        // `universalDiagnosticsJson` already sets `diag.line` to the previous token's line.
        const targetLine = Math.max(1, diag.line);
        actions.push({
          id: `fix_json_comma_${targetLine}`,
          title: `Insert missing comma at end of line ${targetLine}`,
          detail: `JSON · Line ${targetLine}`,
          apply: () => {
            const lines = source.split('\n');
            let idx = targetLine - 1;
            while (idx > 0 && !lines[idx]?.trim()) idx--;
            if (lines[idx] !== undefined) {
              const trimmed = lines[idx].trimEnd();
              if (!trimmed.endsWith(',') && !trimmed.endsWith('{') && !trimmed.endsWith('[')) {
                lines[idx] = `${trimmed},`;
              }
            }
            const nextText = lines.join('\n');
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 1)), toast: 'Inserted missing comma' };
          },
        });
      }

      if (diag.code === 'JSON-KEY-QUOTE' && diag.symbol) {
        const key = diag.symbol;
        actions.push({
          id: `fix_json_key_quote_${diag.line}_${key}`,
          title: `Quote JSON key "${key}"`,
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const nextText = replaceLineAt(source, diag.line, (ln) =>
              ln.replace(new RegExp(`(?<!")\\b${escaped}\\b(?!")`), `"${key}"`)
            );
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 2)), toast: `Quoted key "${key}"` };
          },
        });
      }

      if (diag.code === 'JSON-QUOTE') {
        actions.push({
          id: `fix_json_single_quote_${diag.line}`,
          title: 'Convert single quotes to double quotes (")',
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) =>
              ln.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_m, inner: string) => `"${inner.replace(/"/g, '\\"')}"`)
            );
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Converted single quotes to double quotes' };
          },
        });
      }

      if (diag.code === 'JSON-COMMENT') {
        actions.push({
          id: `fix_json_comment_${diag.line}`,
          title: 'Remove comment (not valid in strict JSON)',
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const lines = source.split('\n');
            const ln = lines[diag.line - 1] ?? '';
            const trimmed = ln.trim();
            const nextText =
              trimmed.startsWith('//') || (trimmed.startsWith('/*') && trimmed.endsWith('*/'))
                ? removeLineAt(source, diag.line)
                : replaceLineAt(source, diag.line, (line) =>
                    line.replace(/\s*\/\/.*$/, '').replace(/\s*\/\*[\s\S]*?\*\//g, '')
                  );
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Removed JSON comment' };
          },
        });
      }

      if (diag.code === 'JSON-DUP-KEY' && diag.symbol) {
        const key = diag.symbol;
        actions.push({
          id: `fix_json_dup_${diag.line}_${key}`,
          title: `Remove duplicate key "${key}"`,
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const nextText = removeLineAt(source, diag.line);
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Removed duplicate key "${key}"` };
          },
        });
      }

      if (diag.code === 'JSON-BOOL-TYPO' && diag.symbol) {
        const rawSym = diag.symbol;
        const fixed = JSON_BOOL_TYPO_MAP[rawSym.toLowerCase()];
        if (fixed) {
          actions.push({
            id: `fix_json_bool_${diag.line}_${rawSym}`,
            title: `Replace "${rawSym}" with ${fixed}`,
            detail: `JSON · Line ${diag.line}`,
            apply: () => {
              const escaped = rawSym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const nextText = replaceLineAt(source, diag.line, (ln) =>
                ln.replace(new RegExp(`\\b${escaped}\\b`), fixed)
              );
              return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Replaced "${rawSym}" with ${fixed}` };
            },
          });
        }
      }

      if (diag.code === 'JSON-COLON') {
        actions.push({
          id: `fix_json_colon_${diag.line}`,
          title: 'Insert missing colon (:)',
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) =>
              ln.replace(/^(\s*"[^"]+"\s*)(.+)$/, '$1: $2')
            );
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 2)), toast: 'Inserted missing colon' };
          },
        });
      }

      if (diag.code === 'PKG-TYPO' && diag.symbol) {
        const fixed = JSON_PKG_TYPO_MAP[diag.symbol.toLowerCase()];
        if (fixed) {
          actions.push({
            id: `fix_pkg_typo_${diag.line}_${diag.symbol}`,
            title: `Rename "${diag.symbol}" to "${fixed}"`,
            detail: `package.json · Line ${diag.line}`,
            apply: () => {
              const nextText = replaceLineAt(source, diag.line, (ln) =>
                ln.replace(`"${diag.symbol}"`, `"${fixed}"`)
              );
              return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Renamed to "${fixed}"` };
            },
          });
        }
      }
    }

    // Lua / init.lua fixes
    if (language === 'lua' || diag.source === 'lua') {
      if (diag.message.includes('"==="')) {
        actions.push({
          id: `fix_lua_eq_${diag.line}`,
          title: 'Replace "===" with "=="',
          detail: `Lua · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace('===', '=='));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Replaced === with ==' };
          },
        });
      }
      if (diag.message.includes('"!="')) {
        actions.push({
          id: `fix_lua_neq_${diag.line}`,
          title: 'Replace "!=" with "~="',
          detail: `Lua · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace('!=', '~='));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Replaced != with ~=' };
          },
        });
      }
      if (diag.symbol) {
        const fixedNs = LUA_NS_TYPO_MAP[diag.symbol.toLowerCase()];
        if (fixedNs) {
          const isOpt = ['op', 'ot', 'otp', 'optt'].includes(diag.symbol.toLowerCase());
          actions.push({
            id: `fix_lua_ns_${diag.line}_${diag.symbol}`,
            title: isOpt ? `Change "vim.${diag.symbol}" to "vim.opt"` : `Change "${diag.symbol}" to "${fixedNs}"`,
            detail: `Lua · Line ${diag.line}`,
            apply: () => {
              const nextText = replaceLineAt(source, diag.line, (ln) =>
                isOpt
                  ? ln.replace(new RegExp(`vim\\.${diag.symbol}\\.`), 'vim.opt.')
                  : ln.replace(new RegExp(`\\b${diag.symbol}\\b`), fixedNs)
              );
              return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Fixed to ${isOpt ? 'vim.opt' : fixedNs}` };
            },
          });
        }
      }
    }

    // JS / TS fixes
    if (language === 'javascript' || language === 'typescript' || diag.source === 'js' || diag.source === 'ts') {
      if (diag.symbol === 'console.lg') {
        actions.push({
          id: `fix_jsts_log_${diag.line}`,
          title: 'Change "console.lg" to "console.log"',
          detail: `Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(/\bconsole\.lg\b/, 'console.log'));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 1)), toast: 'Fixed console.log' };
          },
        });
      } else if (diag.symbol && JS_TS_TYPO_MAP[diag.symbol]) {
        const fixed = JS_TS_TYPO_MAP[diag.symbol];
        actions.push({
          id: `fix_jsts_typo_${diag.line}_${diag.symbol}`,
          title: `Change "${diag.symbol}" to "${fixed}"`,
          detail: `Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(new RegExp(`\\b${diag.symbol}\\b`), fixed));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Changed to "${fixed}"` };
          },
        });
      }
    }

    // CSS missing semicolon
    if ((language === 'css' || diag.source === 'css') && diag.message.toLowerCase().includes('missing semicolon')) {
      actions.push({
        id: `fix_css_semi_${diag.line}`,
        title: 'Add missing semicolon (;)',
        detail: `CSS · Line ${diag.line}`,
        apply: () => {
          const nextText = replaceLineAt(source, diag.line, (ln) => (ln.trimEnd().endsWith(';') ? ln : `${ln.trimEnd()};`));
          return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 1)), toast: 'Added semicolon' };
        },
      });
    }
  }

  return actions;
}

/**
 * Returns applicable Quick-Fix code actions for diagnostics on `line1Based`.
 */
export function getQuickFixesAtLine(
  source: string,
  cursor: number,
  line1Based: number,
  language: CodeLanguage,
  diagnostics: CodeDiagnostic[],
  files: FileWithPath[]
): QuickFixAction[] {
  const lineDiags = diagnostics.filter((d) => d.line === line1Based);
  if (language !== 'python') {
    return getUniversalQuickFixes(source, cursor, language, lineDiags);
  }

  const actions: QuickFixAction[] = [];

  for (const diag of lineDiags) {
    if (diag.code === 'F821' && diag.symbol) {
      const sym = diag.symbol;
      const stdlibStmt = PYTHON_KNOWN_AUTO_IMPORTS[sym];
      if (stdlibStmt) {
        actions.push({
          id: `fix_imp_std_${sym}`,
          title: `Add import: ${stdlibStmt}`,
          detail: 'Auto-import from stdlib',
          apply: () => {
            const res = insertAutoImportIntoPython(source, stdlibStmt, cursor);
            return {
              nextText: res.nextText,
              nextCursor: Math.max(0, Math.min(res.nextText.length, cursor + res.cursorDelta)),
              toast: `Added ${stdlibStmt}`,
            };
          },
        });
      }
      const symDefRe = new RegExp(`^(?:async\\s+)?(?:def|class)\\s+${sym}\\b`, 'm');
      for (const f of files) {
        if (f.language !== 'python' || f.content === source) continue;
        if (symDefRe.test(f.content)) {
          const modStem = f.name.replace(/\.py$/i, '');
          if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(modStem)) {
            const stmt = `from ${modStem} import ${sym}`;
            actions.push({
              id: `fix_imp_ws_${f.id}_${sym}`,
              title: `Add import: ${stmt}`,
              detail: `From ${f.path}`,
              apply: () => {
                const res = insertAutoImportIntoPython(source, stmt, cursor);
                return {
                  nextText: res.nextText,
                  nextCursor: Math.max(0, Math.min(res.nextText.length, cursor + res.cursorDelta)),
                  toast: `Added ${stmt}`,
                };
              },
            });
          }
        }
      }
    }

    if (diag.code === 'F401' && diag.symbol) {
      const sym = diag.symbol;
      actions.push({
        id: `fix_rm_unused_${diag.line}_${sym}`,
        title: `Remove unused import '${sym}'`,
        detail: `Line ${diag.line}`,
        apply: () => {
          const nextText = removeUnusedPythonImportOnLine(source, diag.line, sym);
          return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Removed unused import '${sym}'` };
        },
      });
    }

    if (diag.code === 'E711') {
      actions.push({
        id: `fix_e711_${diag.line}`,
        title: "Replace with 'is None' / 'is not None'",
        detail: `PEP 8 · Line ${diag.line}`,
        apply: () => {
          const nextText = replaceLineAt(source, diag.line, (ln) =>
            ln.replace(/==\s*None\b/g, 'is None').replace(/!=\s*None\b/g, 'is not None')
          );
          return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Updated None comparison' };
        },
      });
    }

    if (diag.code === 'E722') {
      actions.push({
        id: `fix_e722_${diag.line}`,
        title: "Change bare 'except:' to 'except Exception:'",
        detail: `Line ${diag.line}`,
        apply: () => {
          const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(/except\s*:/, 'except Exception:'));
          return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Updated bare except clause' };
        },
      });
    }
  }

  const allUnused = diagnostics.filter((d) => d.code === 'F401' && d.symbol);
  if (allUnused.length >= 2) {
    actions.push({
      id: 'fix_rm_all_unused',
      title: `Remove all unused imports (${allUnused.length})`,
      detail: 'Organize imports in file',
      apply: () => {
        let nextText = source;
        const sorted = [...allUnused].sort((a, b) => b.line - a.line);
        for (const u of sorted) {
          if (u.symbol) nextText = removeUnusedPythonImportOnLine(nextText, u.line, u.symbol);
        }
        return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Removed ${allUnused.length} unused imports` };
      },
    });
  }

  return actions;
}
