/**
 * @file src/features/editor/utils/universalDiagnostics.ts
 * @description Unified entry point & re-exports for MindForge's zero-dependency live
 * syntax and semantic validators across JSON/JSONC, Lua (`init.lua`), JS/TS/JSX/TSX,
 * CSS/SCSS, HTML, YAML, and TOML.
 *
 * Modular layout:
 *  - `universalDiagnosticsCommon.ts` — shared dedup/cap helper + balanced-delimiter scanner
 *  - `universalDiagnosticsJson.ts`   — JSON/JSONC & `package.json` parser and semantic checks
 *  - `universalDiagnosticsLangs.ts`  — Lua, JS/TS, CSS, HTML, YAML, and TOML validators
 */
import type { CodeDiagnostic } from '../../../types';
import { analyzeJsonCode } from './universalDiagnosticsJson';
import {
  analyzeCssCode,
  analyzeHtmlCode,
  analyzeJsTsCode,
  analyzeLuaCode,
  analyzeTomlCode,
  analyzeYamlCode,
} from './universalDiagnosticsLangs';

export {
  analyzeJsonCode,
  analyzeLuaCode,
  analyzeJsTsCode,
  analyzeCssCode,
  analyzeHtmlCode,
  analyzeYamlCode,
  analyzeTomlCode,
};

/** Dispatches to the appropriate zero-dependency live analyzer based on language or extension. */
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
    return analyzeJsTsCode(source, true, filePath);
  }
  if (language === 'javascript' || ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs') {
    return analyzeJsTsCode(source, false, filePath);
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
