/**
 * @file src/features/python/utils/pythonTypes.ts
 * @description Shared types, reserved keywords, and debugger interfaces for the Python engine.
 * @structure feature: python / utils / css
 * @calledBy pythonDiagnostics.ts, pythonExprTransform.ts, pythonDebugHelpers.ts, pythonCompiler.ts, pythonEngine.ts
 */

export interface LogicalLine {
  text: string;
  indent: number;
  startLine: number;
  endLine: number;
}

// Splits Python source into logical statements by joining lines with open (), [], {},
// trailing backslash continuations, or multi-line triple-quoted string literals.
// Preserves exact 1-based startLine/endLine numbers for accurate CPython tracebacks.

export const PYTHON_HARD_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break',
  'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally',
  'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal',
  'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
]);


export interface DebugVarEntry {
  name: string;
  value: string;
  type: string;
  changed?: boolean;
}

export interface DebugCallFrame {
  name: string;
  line: number;
}

export interface DebugTraceStep {
  stepIndex: number;
  line: number;
  funcName: string;
  depth: number;
  callStack: DebugCallFrame[];
  locals: DebugVarEntry[];
  rawLocals: Record<string, unknown>;
  stdout: string;
}

export interface PythonDebugTrace {
  ok: boolean;
  steps: DebugTraceStep[];
  output: string;
  elapsedMs: number;
  error?: {
    line: number;
    kind: string;
    message: string;
  };
  truncated?: boolean;
}
