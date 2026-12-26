/**
 * @file src/features/python/utils/pythonEngine.ts
 * @description Orchestrator for the modular Python 3 execution and debugging engine.
 * Delegates diagnostics, expression transpilation, compilation, stdlib, and builtins
 * to dedicated python*.ts modules (each strictly under 700 lines).
 * @structure feature: python / utils / css
 * @calledBy src/utils/pythonEngine.ts (re-export barrel)
 */
import { DatabaseConnection, FileWithPath } from '../../../types';
import { DebugCallFrame, DebugTraceStep, PythonDebugTrace } from './pythonTypes';
import { analyzePythonCode, formatPythonCode } from './pythonDiagnostics';
import { evaluateDebugWatch } from './pythonDebugHelpers';
import { compilePythonToJs } from './pythonCompiler';
import { createPythonRuntimeHelpers } from './pythonRuntimeHelpers';

export type {
  DebugVarEntry,
  DebugCallFrame,
  DebugTraceStep,
  PythonDebugTrace,
} from './pythonTypes';
export { analyzePythonCode, formatPythonCode, evaluateDebugWatch };

function executePythonInternal(
  source: string,
  filePath: string,
  workspaceFiles: FileWithPath[],
  activeDatabase: DatabaseConnection | null | undefined,
  traceMode: boolean
): {
  ok: boolean;
  output: string;
  elapsedMs: number;
  steps: DebugTraceStep[];
  truncated: boolean;
  error?: { line: number; kind: string; message: string };
} {
  const start = performance.now();
  const sourceLines = source.split('\n');
  const syntaxErrors = analyzePythonCode(source, false).filter((d) => d.severity === 'error');
  if (syntaxErrors.length > 0) {
    const first = syntaxErrors[0];
    const offendingLine = sourceLines[first.line - 1] ?? '';
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: false,
      elapsedMs,
      steps: [],
      truncated: false,
      error: { line: first.line, kind: 'SyntaxError', message: first.message },
      output: [
        `✖ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 1`,
        `  File "${filePath}", line ${first.line}`,
        offendingLine.trim() ? `    ${offendingLine.trim()}` : '',
        `SyntaxError: ${first.message}`,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  let stdoutBuf = '';
  const lineState = { current: 1 };
  const traceSteps: DebugTraceStep[] = [];
  const callStack: DebugCallFrame[] = [{ name: '<module>', line: 1 }];
  let traceTruncated = false;
  const MAX_TRACE_STEPS = 1200;

  try {
    const { jsLines } = compilePythonToJs(source, traceMode);
    const runtimeHelpers = createPythonRuntimeHelpers({
      filePath,
      activeDatabase,
      workspaceFiles,
      traceMode,
      traceSteps,
      callStack,
      lineState,
      MAX_TRACE_STEPS,
      setTraceTruncated: (v) => {
        traceTruncated = v;
      },
      appendStdout: (s) => {
        stdoutBuf += s;
      },
      getStdout: () => stdoutBuf,
    });

    const fn = new Function(...Object.keys(runtimeHelpers), jsLines.join('\n'));
    fn(...Object.values(runtimeHelpers));

    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    const header = `▶ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 0`;
    const cleanOut = stdoutBuf.endsWith('\n') ? stdoutBuf.slice(0, -1) : stdoutBuf;
    return {
      ok: true,
      elapsedMs,
      steps: traceSteps,
      truncated: traceTruncated,
      output: cleanOut.length > 0 ? `${header}\n${cleanOut}` : `${header}\n(completed cleanly · no stdout)`,
    };
  } catch (err) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    const offendingLine = sourceLines[lineState.current - 1] ?? '';
    const errMsg = err instanceof Error ? err.message : String(err);
    const errKind =
      err instanceof SyntaxError
        ? 'SyntaxError'
        : err instanceof TypeError
          ? 'TypeError'
          : err instanceof ReferenceError
            ? 'NameError'
            : 'RuntimeError';
    return {
      ok: false,
      elapsedMs,
      steps: traceSteps,
      truncated: traceTruncated,
      error: { line: lineState.current, kind: errKind, message: errMsg },
      output: [
        `✖ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 1`,
        'Traceback (most recent call last):',
        `  File "${filePath}", line ${lineState.current}`,
        offendingLine.trim() ? `    ${offendingLine.trim()}` : '',
        `${errKind}: ${errMsg}`,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
}

export function runPythonSnippet(
  source: string,
  filePath: string,
  workspaceFiles: FileWithPath[] = [],
  activeDatabase?: DatabaseConnection | null
): { output: string; ok: boolean; elapsedMs: number } {
  const res = executePythonInternal(source, filePath, workspaceFiles, activeDatabase, false);
  return { output: res.output, ok: res.ok, elapsedMs: res.elapsedMs };
}

/**
 * Executes Python 3 source with full line-by-line instrumentation, capturing live locals,
 * call stack frames, and accumulated stdout at every executed statement for the IDE Debugger.
 */
export function tracePythonSnippet(
  source: string,
  filePath: string,
  workspaceFiles: FileWithPath[] = [],
  activeDatabase?: DatabaseConnection | null
): PythonDebugTrace {
  return executePythonInternal(source, filePath, workspaceFiles, activeDatabase, true);
}
