/**
 * @file src/utils/pythonEngine.ts
 * @description Thin backwards-compatible barrel re-exporting the modular Python 3 engine
 * from `src/features/python/utils/python*.ts` (every module strictly under 700 lines).
 * @structure feature: python / utils / css
 */
export {
  analyzePythonCode,
  evaluateDebugWatch,
  formatPythonCode,
  runPythonSnippet,
  tracePythonSnippet,
} from '../features/python/utils/pythonEngine';
export type {
  DebugCallFrame,
  DebugTraceStep,
  DebugVarEntry,
  PythonDebugTrace,
} from '../features/python/utils/pythonTypes';
