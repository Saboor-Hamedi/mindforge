/**
 * @file src/utils/completionEngine.ts
 * @description Thin backwards-compatible barrel re-exporting from `src/features/editor/utils/`.
 */
export {
  getCodeCompletions,
  insertAutoImportIntoPython,
  isPythonImportLine,
  parseActivePythonImports,
  stripCompletionForImport,
} from '../features/editor/utils/completionEngine';
export {
  computeRelativeModulePath,
  expandEmmetAbbreviation,
  getEmmetCompletion,
  getQuickFixesAtLine,
  getSmartPathCompletions,
  insertAutoImportIntoTsJs,
  parseActiveTsJsImports,
} from '../features/editor/utils/smartIntelligence';
export type { QuickFixAction } from '../features/editor/utils/smartIntelligence';
export type { CodeCompletionResult } from '../features/editor/utils/completionEngine';
