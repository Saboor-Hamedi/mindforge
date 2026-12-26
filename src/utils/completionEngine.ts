/**
 * @file src/utils/completionEngine.ts
 * @description Thin backwards-compatible barrel re-exporting from `src/features/editor/utils/`.
 */
export {
  getCodeCompletions,
  insertAutoImportIntoPython,
  parseActivePythonImports,
} from '../features/editor/utils/completionEngine';
export type { CodeCompletionResult } from '../features/editor/utils/completionEngine';
