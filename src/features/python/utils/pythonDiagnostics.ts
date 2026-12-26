/**
 * @file src/features/python/utils/pythonDiagnostics.ts
 * @description Logical-line builder, syntax/Ruff analyzer (including keyword misuse), and formatter for Python.
 * @structure feature: python / utils / css
 * @calledBy pythonCompiler.ts, pythonEngine.ts, src/components/CodeEditor.tsx, tests/ide.test.ts
 */
import { CodeDiagnostic } from '../../../types';
import { LogicalLine, PYTHON_HARD_KEYWORDS } from './pythonTypes';

const PYTHON_BUILTINS_SET = new Set([
  // Soft keywords & special identifiers
  'match', 'case', 'type', '_', 'self', 'cls',
  '__name__', '__file__', '__doc__', '__package__', '__spec__', '__all__',
  '__annotations__', '__builtins__', '__dict__', '__class__', '__init__',
  'Ellipsis', 'NotImplemented',
  // Built-in functions & types
  'abs', 'aiter', 'all', 'anext', 'any', 'ascii', 'bin', 'bool', 'breakpoint',
  'bytearray', 'bytes', 'callable', 'chr', 'classmethod', 'compile', 'complex',
  'delattr', 'dict', 'dir', 'divmod', 'enumerate', 'eval', 'exec', 'filter',
  'float', 'format', 'frozenset', 'getattr', 'globals', 'hasattr', 'hash',
  'help', 'hex', 'id', 'input', 'int', 'isinstance', 'issubclass', 'iter',
  'len', 'list', 'locals', 'map', 'max', 'memoryview', 'min', 'next', 'object',
  'oct', 'open', 'ord', 'pow', 'print', 'property', 'range', 'repr', 'reversed',
  'round', 'set', 'setattr', 'slice', 'sorted', 'staticmethod', 'str', 'sum',
  'super', 'tuple', 'vars', 'zip', '__import__',
  // Built-in exceptions & warnings
  'BaseException', 'BaseExceptionGroup', 'Exception', 'ExceptionGroup',
  'ArithmeticError', 'AssertionError', 'AttributeError', 'BlockingIOError',
  'BrokenPipeError', 'BufferError', 'BytesWarning', 'ChildProcessError',
  'ConnectionAbortedError', 'ConnectionError', 'ConnectionRefusedError',
  'ConnectionResetError', 'DeprecationWarning', 'EOFError', 'EncodingWarning',
  'EnvironmentError', 'FileExistsError', 'FileNotFoundError', 'FloatingPointError',
  'FutureWarning', 'GeneratorExit', 'IOError', 'ImportError', 'ImportWarning',
  'IndentationError', 'IndexError', 'InterruptedError', 'IsADirectoryError',
  'KeyError', 'KeyboardInterrupt', 'LookupError', 'MemoryError',
  'ModuleNotFoundError', 'NameError', 'NotADirectoryError', 'NotImplementedError',
  'OSError', 'OverflowError', 'PendingDeprecationWarning', 'PermissionError',
  'ProcessLookupError', 'RecursionError', 'ReferenceError', 'ResourceWarning',
  'RuntimeError', 'RuntimeWarning', 'StopAsyncIteration', 'StopIteration',
  'SyntaxError', 'SyntaxWarning', 'SystemError', 'SystemExit', 'TabError',
  'TimeoutError', 'TypeError', 'UnboundLocalError', 'UnicodeDecodeError',
  'UnicodeEncodeError', 'UnicodeError', 'UnicodeTranslateError', 'UnicodeWarning',
  'UserWarning', 'ValueError', 'Warning', 'WindowsError', 'ZeroDivisionError',
]);

export const PYTHON_KNOWN_AUTO_IMPORTS: Record<string, string> = {
  os: 'import os',
  sys: 'import sys',
  re: 'import re',
  json: 'import json',
  math: 'import math',
  time: 'import time',
  uuid: 'import uuid',
  csv: 'import csv',
  copy: 'import copy',
  random: 'import random',
  logging: 'import logging',
  hashlib: 'import hashlib',
  sqlite3: 'import sqlite3',
  asyncio: 'import asyncio',
  pathlib: 'import pathlib',
  datetime: 'import datetime',
  itertools: 'import itertools',
  functools: 'import functools',
  collections: 'import collections',
  statistics: 'import statistics',
  subprocess: 'import subprocess',
  dataclasses: 'import dataclasses',
  typing: 'import typing',
  Path: 'from pathlib import Path',
  PurePath: 'from pathlib import PurePath',
  dataclass: 'from dataclasses import dataclass',
  field: 'from dataclasses import field',
  asdict: 'from dataclasses import asdict',
  Counter: 'from collections import Counter',
  defaultdict: 'from collections import defaultdict',
  deque: 'from collections import deque',
  namedtuple: 'from collections import namedtuple',
  OrderedDict: 'from collections import OrderedDict',
  Optional: 'from typing import Optional',
  Union: 'from typing import Union',
  Any: 'from typing import Any',
  Callable: 'from typing import Callable',
  Iterable: 'from typing import Iterable',
  Iterator: 'from typing import Iterator',
  Sequence: 'from typing import Sequence',
  Mapping: 'from typing import Mapping',
  Literal: 'from typing import Literal',
  TypeVar: 'from typing import TypeVar',
  Protocol: 'from typing import Protocol',
  Final: 'from typing import Final',
  timedelta: 'from datetime import timedelta',
  timezone: 'from datetime import timezone',
  lru_cache: 'from functools import lru_cache',
  cache: 'from functools import cache',
  partial: 'from functools import partial',
  reduce: 'from functools import reduce',
  wraps: 'from functools import wraps',
};

export function buildLogicalLines(source: string): LogicalLine[] {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n');
  const result: LogicalLine[] = [];

  let buf = '';
  let bufIndent = 0;
  let bufStartLine = 1;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let activeTriple: '"""' | "'''" | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const lineNum = i + 1;
    const isFresh: boolean =
      buf.length === 0 && activeTriple === null && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0;

    if (isFresh) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      bufIndent = raw.length - raw.trimStart().length;
      bufStartLine = lineNum;
    }

    const wasInTriple = activeTriple !== null;
    // Scan the current line to strip comments outside strings and track delimiter / triple-quote state
    let lineSegment = '';
    let singleQuote: "'" | '"' | null = null;
    let c = 0;
    const scanTarget: string = isFresh ? raw.trimStart() : raw;

    while (c < scanTarget.length) {
      const ch = scanTarget[c];

      if (activeTriple) {
        if (scanTarget.slice(c, c + 3) === activeTriple) {
          lineSegment += activeTriple;
          activeTriple = null;
          c += 3;
          continue;
        }
        if (ch === '\\' && c + 1 < scanTarget.length) {
          lineSegment += ch + scanTarget[c + 1];
          c += 2;
          continue;
        }
        lineSegment += ch;
        c++;
        continue;
      }

      if (singleQuote) {
        if (ch === '\\' && c + 1 < scanTarget.length) {
          lineSegment += ch + scanTarget[c + 1];
          c += 2;
          continue;
        }
        lineSegment += ch;
        if (ch === singleQuote) singleQuote = null;
        c++;
        continue;
      }

      // Check triple-quoted string opening
      const tri: string = scanTarget.slice(c, c + 3);
      if (tri === '"""' || tri === "'''") {
        activeTriple = tri;
        lineSegment += tri;
        c += 3;
        continue;
      }

      if (ch === "'" || ch === '"') {
        singleQuote = ch;
        lineSegment += ch;
        c++;
        continue;
      }

      if (ch === '#') {
        break;
      }

      if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);

      lineSegment += ch;
      c++;
    }

    const trimmedEnd = lineSegment.trimEnd();
    const hasLineContinuation = !activeTriple && trimmedEnd.endsWith('\\');
    const cleanPart = hasLineContinuation ? trimmedEnd.slice(0, -1).trimEnd() : trimmedEnd;

    if (buf.length === 0) {
      buf = cleanPart;
    } else if (wasInTriple || activeTriple) {
      buf += '\n' + lineSegment;
    } else {
      buf += ' ' + cleanPart.trimStart();
    }

    const balanced = parenDepth === 0 && bracketDepth === 0 && braceDepth === 0 && activeTriple === null && !hasLineContinuation;
    if (balanced) {
      const finalText = buf.trim();
      if (finalText) {
        result.push({
          text: finalText,
          indent: bufIndent,
          startLine: bufStartLine,
          endLine: lineNum,
        });
      }
      buf = '';
    }
  }

  if (buf.trim()) {
    result.push({
      text: buf.trim(),
      indent: bufIndent,
      startLine: bufStartLine,
      endLine: rawLines.length,
    });
  }

  return result;
}

// Fast real-time static analyzer for Python files (PyForge LSP + optional Ruff rules).
// Multi-line & triple-quote aware so valid multi-line lists, dicts, calls, and strings never false-alarm.

/**
 * Strips comments and non-interpolated string interiors from a single Python line,
 * preserving `{expr}` interiors inside f-strings so identifier usage counts stay 100% accurate.
 */
function extractCodeFromLine(
  raw: string,
  state: { activeTriple: '"""' | "'''" | null; activeTripleIsF: boolean }
): { code: string; unterminatedSingle: boolean; wasEntirelyTriple: boolean } {
  let code = '';
  let singleQuote: "'" | '"' | null = null;
  let singleIsF = false;
  let fBraceDepth = 0;
  let c = 0;
  const startedInTriple = state.activeTriple !== null;

  while (c < raw.length) {
    const ch = raw[c];

    if (state.activeTriple) {
      if (fBraceDepth === 0 && raw.slice(c, c + 3) === state.activeTriple) {
        state.activeTriple = null;
        state.activeTripleIsF = false;
        code += ' "" ';
        c += 3;
        continue;
      }
      if (state.activeTripleIsF) {
        if (ch === '{' && raw[c + 1] === '{') {
          c += 2;
          continue;
        }
        if (ch === '}' && raw[c + 1] === '}') {
          c += 2;
          continue;
        }
        if (ch === '{') {
          fBraceDepth++;
          code += ' (';
          c++;
          continue;
        }
        if (ch === '}' && fBraceDepth > 0) {
          fBraceDepth--;
          code += ') ';
          c++;
          continue;
        }
        if (fBraceDepth > 0) {
          if (ch === '!' && (raw[c + 1] === 'r' || raw[c + 1] === 's' || raw[c + 1] === 'a')) {
            // Stop at conversion/format spec
            while (c < raw.length && raw[c] !== '}') c++;
            continue;
          }
          if (ch === ':' && fBraceDepth === 1) {
            while (c < raw.length && raw[c] !== '}') c++;
            continue;
          }
          code += ch;
          c++;
          continue;
        }
      }
      if (ch === '\\' && c + 1 < raw.length) {
        c += 2;
        continue;
      }
      c++;
      continue;
    }

    if (singleQuote) {
      if (ch === '\\' && c + 1 < raw.length) {
        c += 2;
        continue;
      }
      if (fBraceDepth === 0 && ch === singleQuote) {
        singleQuote = null;
        singleIsF = false;
        code += '""';
        c++;
        continue;
      }
      if (singleIsF) {
        if (ch === '{' && raw[c + 1] === '{') {
          c += 2;
          continue;
        }
        if (ch === '}' && raw[c + 1] === '}') {
          c += 2;
          continue;
        }
        if (ch === '{') {
          fBraceDepth++;
          code += ' (';
          c++;
          continue;
        }
        if (ch === '}' && fBraceDepth > 0) {
          fBraceDepth--;
          code += ') ';
          c++;
          continue;
        }
        if (fBraceDepth > 0) {
          if ((ch === '!' || ch === ':') && fBraceDepth === 1) {
            while (c < raw.length && raw[c] !== '}' && raw[c] !== singleQuote) c++;
            continue;
          }
          code += ch;
          c++;
          continue;
        }
      }
      c++;
      continue;
    }

    // Detect string prefix (`f`, `r`, `b`, `u`, `fr`, `rf`, `br`, `rb`)
    let prefixLen = 0;
    let isFPrefix = false;
    const prevCh = c > 0 ? raw[c - 1] : '';
    if (!/[A-Za-z0-9_]/.test(prevCh)) {
      const p2 = raw.slice(c, c + 2);
      const p1 = raw[c];
      if (/^(?:[fFrR]{2}|[bBrR]{2})$/.test(p2) && (raw[c + 2] === '"' || raw[c + 2] === "'")) {
        prefixLen = 2;
        isFPrefix = p2.toLowerCase().includes('f');
      } else if (/^[fFrRbBuU]$/.test(p1) && (raw[c + 1] === '"' || raw[c + 1] === "'")) {
        prefixLen = 1;
        isFPrefix = p1.toLowerCase() === 'f';
      }
    }

    const quoteIdx = c + prefixLen;
    const tri = raw.slice(quoteIdx, quoteIdx + 3);
    if (tri === '"""' || tri === "'''") {
      state.activeTriple = tri;
      state.activeTripleIsF = isFPrefix;
      c = quoteIdx + 3;
      continue;
    }

    const qCh = raw[quoteIdx];
    if (qCh === "'" || qCh === '"') {
      singleQuote = qCh;
      singleIsF = isFPrefix;
      c = quoteIdx + 1;
      continue;
    }

    if (ch === '#') break;
    code += ch;
    c++;
  }

  const unterminatedSingle = singleQuote !== null && !raw.trimEnd().endsWith('\\');
  const wasEntirelyTriple = startedInTriple && state.activeTriple !== null && code.trim() === '';
  return { code, unterminatedSingle, wasEntirelyTriple };
}

export function analyzePythonCode(source: string, enableRuff: boolean): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];
  const lines = source.split('\n');

  const importedSymbols: Array<{ name: string; line: number; moduleName: string }> = [];
  const definedNames = new Set<string>();
  const exportedInAll = new Set<string>();
  let hasWildcardImport = false;

  const strippedLines: string[] = new Array(lines.length).fill('');
  const lineIndents: number[] = new Array(lines.length).fill(0);
  const tripleState = { activeTriple: null as '"""' | "'''" | null, activeTripleIsF: false };

  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let openParenLine = 1;

  // Track multi-line `from pkg import (\n a,\n b\n)`
  let multilineImportMod: string | null = null;
  // Track expected block indent after `:` and unreachable statements after return/raise/break/continue
  let expectIndentAfterLine: { line: number; indent: number; keyword: string } | null = null;
  let terminatedIndent: { indent: number; keyword: string } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNum = i + 1;
    const inTripleBefore = tripleState.activeTriple !== null;

    if (!inTripleBefore) {
      const indentStr = raw.match(/^([ \t]+)/)?.[1] ?? '';
      if (indentStr.includes('\t') && indentStr.includes(' ')) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          code: 'E101',
          message: 'TabError: inconsistent use of tabs and spaces in indentation',
        });
      }
      lineIndents[i] = indentStr.replace(/\t/g, '    ').length;
    }

    const prevBalanced = parenDepth === 0 && bracketDepth === 0 && braceDepth === 0;
    const { code, unterminatedSingle, wasEntirelyTriple } = extractCodeFromLine(raw, tripleState);
    strippedLines[i] = code;

    if (unterminatedSingle) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        source: 'pyforge',
        code: 'E999',
        message: 'SyntaxError: unterminated string literal',
      });
      continue;
    }

    for (let c = 0; c < code.length; c++) {
      const ch = code[c];
      if (ch === '(') {
        if (parenDepth === 0) openParenLine = lineNum;
        parenDepth++;
      } else if (ch === ')') parenDepth--;
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth--;
      else if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth--;
    }

    if (parenDepth < 0 || bracketDepth < 0 || braceDepth < 0) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        source: 'pyforge',
        code: 'E999',
        message: 'SyntaxError: unmatched closing delimiter',
      });
      parenDepth = Math.max(0, parenDepth);
      bracketDepth = Math.max(0, bracketDepth);
      braceDepth = Math.max(0, braceDepth);
    }

    const trimmed = code.trim();
    if (!trimmed || wasEntirelyTriple || inTripleBefore) {
      // Allow docstring line right after `def foo():` to satisfy indentation check
      if (inTripleBefore && expectIndentAfterLine && raw.trim()) {
        const docIndent = (raw.match(/^([ \t]*)/)?.[1] ?? '').replace(/\t/g, '    ').length;
        if (docIndent > expectIndentAfterLine.indent) expectIndentAfterLine = null;
      }
      continue;
    }

    const curIndent = lineIndents[i];

    // Check missing indent right after a `def` / `if` / `for` / `class` header line
    if (prevBalanced && expectIndentAfterLine) {
      if (curIndent <= expectIndentAfterLine.indent) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          code: 'E999',
          message: `IndentationError: expected an indented block after '${expectIndentAfterLine.keyword}' statement on line ${expectIndentAfterLine.line}`,
        });
      }
      expectIndentAfterLine = null;
    }

    // Check unreachable code after `return`, `raise`, `break`, or `continue` at same indent
    if (prevBalanced && terminatedIndent !== null) {
      if (curIndent === terminatedIndent.indent && !/^(?:elif|else|except|finally|case)\b/.test(trimmed)) {
        diagnostics.push({
          line: lineNum,
          severity: 'warning',
          source: enableRuff ? 'ruff' : 'pyforge',
          code: 'W0101',
          unused: true,
          message: `W0101: Unreachable code after '${terminatedIndent.keyword}'`,
        });
      }
      if (curIndent <= terminatedIndent.indent) {
        terminatedIndent = null;
      }
    }

    // Continue collecting names inside multi-line `from mod import (...)`
    if (multilineImportMod !== null) {
      const cleanChunk = trimmed.replace(/[()]/g, '');
      cleanChunk.split(',').forEach((part) => {
        const item = part.trim();
        if (!item) return;
        const asParts = item.split(/\s+as\s+/);
        const alias = (asParts[1] ?? asParts[0])?.trim();
        if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
          importedSymbols.push({ name: alias, line: lineNum, moduleName: multilineImportMod! });
          definedNames.add(alias);
        }
      });
      if (trimmed.includes(')')) multilineImportMod = null;
      continue;
    }

    // Parse `__all__ = ["foo", "bar"]` on raw line so re-exported imports aren't flagged unused
    if (/^__all__\s*=/.test(trimmed)) {
      const strRe = /["']([A-Za-z_][A-Za-z0-9_]*)["']/g;
      let sm: RegExpExecArray | null;
      while ((sm = strRe.exec(raw)) !== null) exportedInAll.add(sm[1]);
    }

    // Parse `import a, b as c, pkg.sub`
    const impMatch = trimmed.match(/^import\s+(.+)$/);
    if (impMatch) {
      impMatch[1].split(',').forEach((clause) => {
        const item = clause.trim();
        if (!item) return;
        const asParts = item.split(/\s+as\s+/);
        const rawMod = asParts[0]?.trim() ?? '';
        const boundName = (asParts[1]?.trim() ?? rawMod.split('.')[0]?.trim()) || '';
        if (boundName && /^[A-Za-z_][A-Za-z0-9_]*$/.test(boundName)) {
          importedSymbols.push({ name: boundName, line: lineNum, moduleName: rawMod });
          definedNames.add(boundName);
        }
      });
      strippedLines[i] = ''; // Exclude import declaration itself from usage scan
      continue;
    }

    // Parse `from pkg import a, b as c` or `from pkg import (`
    const fromMatch = trimmed.match(/^from\s+([A-Za-z0-9_.]+)\s+import\s+(.+)$/);
    if (fromMatch) {
      const modName = fromMatch[1];
      const rhs = fromMatch[2].trim();
      if (rhs === '*') {
        hasWildcardImport = true;
      } else {
        const hasOpenParen = rhs.startsWith('(') && !rhs.includes(')');
        const cleanRhs = rhs.replace(/[()]/g, '');
        cleanRhs.split(',').forEach((part) => {
          const item = part.trim();
          if (!item) return;
          const asParts = item.split(/\s+as\s+/);
          const alias = (asParts[1] ?? asParts[0])?.trim();
          if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
            importedSymbols.push({ name: alias, line: lineNum, moduleName: modName });
            definedNames.add(alias);
          }
        });
        if (hasOpenParen) multilineImportMod = modName;
      }
      strippedLines[i] = ''; // Exclude import declaration itself from usage scan
      continue;
    }

    // Keyword misuse checks (`class`/`def` named after keyword, assigning to keyword)
    const classDefMatch = trimmed.match(/^(?:async\s+)?(class|def)\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (classDefMatch) {
      const kwKind = classDefMatch[1];
      const symName = classDefMatch[2];
      if (PYTHON_HARD_KEYWORDS.has(symName)) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          code: 'E999',
          symbol: symName,
          message: `SyntaxError: '${symName}' is a Python keyword and cannot be used as a ${kwKind} name`,
        });
      } else {
        definedNames.add(symName);
      }

      // Check duplicate parameters & collect parameter definitions
      if (kwKind === 'def') {
        const paramSig = trimmed.match(/^(?:async\s+)?def\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)/);
        if (paramSig) {
          const seenParams = new Set<string>();
          paramSig[1].split(',').forEach((rawP) => {
            const cleaned = rawP.trim().replace(/^\*+/, '');
            if (!cleaned || cleaned === '/') return;
            const pm = cleaned.match(/^([A-Za-z_][A-Za-z0-9_]*)/);
            if (pm) {
              const pName = pm[1];
              if (seenParams.has(pName)) {
                diagnostics.push({
                  line: lineNum,
                  severity: 'error',
                  source: 'pyforge',
                  code: 'F811',
                  symbol: pName,
                  message: `SyntaxError: duplicate argument '${pName}' in function definition`,
                });
              }
              seenParams.add(pName);
              definedNames.add(pName);
            }
          });
        }
      }
    } else {
      const assignKwMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/);
      if (assignKwMatch && PYTHON_HARD_KEYWORDS.has(assignKwMatch[1])) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          code: 'E999',
          symbol: assignKwMatch[1],
          message: `SyntaxError: cannot assign to Python keyword '${assignKwMatch[1]}'`,
        });
      }
    }

    // Balanced-line block header & flow checks
    if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      const blockStart = trimmed.match(/^(?:async\s+)?(def|class|if|elif|else|for|while|try|except|finally|with|match|case)\b/);
      if (blockStart) {
        const kw = blockStart[1];
        const isInlineTernary = kw === 'if' && /\belse\b/.test(trimmed) && !trimmed.endsWith(':');
        if (!isInlineTernary && !trimmed.endsWith(':') && !trimmed.endsWith('\\')) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            source: 'pyforge',
            code: 'E999',
            symbol: kw,
            message: `SyntaxError: expected ':' at end of '${kw}' statement`,
          });
        } else if (trimmed.endsWith(':')) {
          // Single-line suite like `if x: return 1` doesn't require next-line indent
          const colonIdx = trimmed.indexOf(':');
          const hasInlineSuite =
            !/^(?:def|class|if|elif|for|while|with|except|case)\b/.test(trimmed)
              ? colonIdx < trimmed.length - 1
              : false;
          if (!hasInlineSuite) {
            expectIndentAfterLine = { line: lineNum, indent: curIndent, keyword: kw };
          }
        }
      }

      const termMatch = trimmed.match(/^(return|raise|break|continue)\b/);
      if (termMatch && curIndent > 0) {
        terminatedIndent = { indent: curIndent, keyword: termMatch[1] };
      }
    }

    // Style & bug-pattern checks
    if (/^except\s*:$/.test(trimmed)) {
      diagnostics.push({
        line: lineNum,
        severity: 'warning',
        source: enableRuff ? 'ruff' : 'pyforge',
        code: 'E722',
        symbol: 'except',
        message: 'E722: Do not use bare `except:`; catch `Exception` or a specific error',
      });
    }
    if (/def\s+[A-Za-z_][A-Za-z0-9_]*\([^)]*=\s*(\[\]|\{\})/.test(trimmed)) {
      diagnostics.push({
        line: lineNum,
        severity: 'warning',
        source: enableRuff ? 'ruff' : 'pyforge',
        code: 'B006',
        message: 'B006: Mutable default argument (`[]` or `{}`) is shared across calls',
      });
    }
    if (enableRuff && /(?:==|!=)\s*None\b/.test(trimmed)) {
      diagnostics.push({
        line: lineNum,
        severity: 'info',
        source: 'ruff',
        code: 'E711',
        symbol: 'None',
        message: "E711: Comparison to `None` — prefer `is None` / `is not None`",
      });
    }
  }

  if (tripleState.activeTriple) {
    diagnostics.push({
      line: lines.length,
      severity: 'error',
      source: 'pyforge',
      code: 'E999',
      message: 'SyntaxError: unterminated triple-quoted string literal',
    });
  } else if (parenDepth > 0 || bracketDepth > 0 || braceDepth > 0) {
    diagnostics.push({
      line: openParenLine,
      severity: 'error',
      source: 'pyforge',
      code: 'E999',
      message: 'SyntaxError: unclosed opening delimiter "(" / "[" / "{"',
    });
  }

  // Pass 2: Collect all variable bindings (assignments, unpackings, for-targets, with/except `as`, lambdas, walrus)
  interface LocalVarCandidate {
    name: string;
    line: number;
    defEndLine: number;
  }
  const localVarCandidates: LocalVarCandidate[] = [];
  const defRanges: Array<{ startLine: number; endLine: number; indent: number; params: Set<string>; globals: Set<string> }> = [];

  for (let i = 0; i < strippedLines.length; i++) {
    const trimmed = strippedLines[i].trim();
    if (!trimmed) continue;
    const defM = trimmed.match(/^(?:async\s+)?def\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)/);
    if (defM) {
      const defIndent = lineIndents[i];
      let endIdx = strippedLines.length - 1;
      for (let j = i + 1; j < strippedLines.length; j++) {
        if (strippedLines[j].trim() && lineIndents[j] <= defIndent) {
          endIdx = j - 1;
          break;
        }
      }
      const params = new Set<string>();
      defM[1].split(',').forEach((p) => {
        const pm = p.trim().replace(/^\*+/, '').match(/^([A-Za-z_][A-Za-z0-9_]*)/);
        if (pm) params.add(pm[1]);
      });
      defRanges.push({ startLine: i + 1, endLine: endIdx + 1, indent: defIndent, params, globals: new Set() });
    }
  }

  const findEnclosingDef = (lineNum: number, indent: number) => {
    for (let d = defRanges.length - 1; d >= 0; d--) {
      const r = defRanges[d];
      if (lineNum > r.startLine && lineNum <= r.endLine && indent > r.indent) return r;
    }
    return null;
  };

  for (let i = 0; i < strippedLines.length; i++) {
    const code = strippedLines[i];
    const trimmed = code.trim();
    if (!trimmed) continue;
    const lineNum = i + 1;
    const encDef = findEnclosingDef(lineNum, lineIndents[i]);

    // global / nonlocal declarations inside function
    const globM = trimmed.match(/^(?:global|nonlocal)\s+(.+)$/);
    if (globM) {
      globM[1].split(',').forEach((g) => {
        const name = g.trim();
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
          definedNames.add(name);
          encDef?.globals.add(name);
        }
      });
      continue;
    }

    // `for a, b in ...` (statements & comprehensions)
    const forMatches = code.matchAll(/\bfor\s+([A-Za-z_][A-Za-z0-9_,\s()[\]*]*?)\s+in\b/g);
    for (const fm of forMatches) {
      const idMatches = fm[1].matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g);
      for (const idm of idMatches) definedNames.add(idm[1]);
    }

    // `as alias` in `with ... as f:` or `except Err as e:` or `case X as y:`
    const asMatches = code.matchAll(/\bas\s+([A-Za-z_][A-Za-z0-9_]*)\b/g);
    for (const am of asMatches) definedNames.add(am[1]);

    // `lambda a, b=1: ...`
    const lamMatches = code.matchAll(/\blambda\s+([^:]+):/g);
    for (const lm of lamMatches) {
      lm[1].split(',').forEach((p) => {
        const pm = p.trim().replace(/^\*+/, '').match(/^([A-Za-z_][A-Za-z0-9_]*)/);
        if (pm) definedNames.add(pm[1]);
      });
    }

    // Walrus `name := expr`
    const walrusMatches = code.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*:=/g);
    for (const wm of walrusMatches) definedNames.add(wm[1]);

    // `case Point(x, y)` or `case [a, b]:` simple identifier bindings
    if (/^case\s+/.test(trimmed)) {
      const caseBody = trimmed.replace(/^case\s+/, '').replace(/:$/, '');
      for (const cm of caseBody.matchAll(/\b([a-z_][A-Za-z0-9_]*)\b/g)) {
        if (!PYTHON_HARD_KEYWORDS.has(cm[1])) definedNames.add(cm[1]);
      }
    }

    // Statement assignment: `x = ...`, `x, y = ...`, `x: int = ...`, `x += ...`
    if (!/^(?:if|elif|while|for|return|assert|raise|def|class|with|except|yield|del|import|from)\b/.test(trimmed)) {
      const assignM = trimmed.match(/^([A-Za-z_][A-Za-z0-9_,\s]*?)\s*(?::\s*[^=]+?)?(?:[+\-*/%&|^]?=|\*\*=|\/\/=|<<=|>>=)(?!=)/);
      if (assignM) {
        const isAug = /[+\-*/%&|^]=$/.test(trimmed.slice(0, assignM[0].length));
        const targets = assignM[1].split(',');
        for (const rawT of targets) {
          const name = rawT.trim();
          if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !PYTHON_HARD_KEYWORDS.has(name)) {
            definedNames.add(name);
            if (
              encDef &&
              !isAug &&
              !name.startsWith('_') &&
              !encDef.params.has(name) &&
              !encDef.globals.has(name)
            ) {
              localVarCandidates.push({ name, line: lineNum, defEndLine: encDef.endLine });
            }
          }
        }
      } else {
        // Bare annotation without `=`, e.g. `count: int`
        const bareAnn = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*[A-Za-z_]/);
        if (bareAnn && !PYTHON_HARD_KEYWORDS.has(bareAnn[1])) {
          definedNames.add(bareAnn[1]);
        }
      }
    }
  }

  // Pass 3: Count real identifier reads across stripped code (ignoring `.attr` and call `kwarg=`)
  // and detect F821 undefined names!
  const globalReadCounts = new Map<string, number>();
  const lineReadSets: Array<Set<string>> = strippedLines.map(() => new Set<string>());
  const reportedUndefined = new Set<string>();

  for (let i = 0; i < strippedLines.length; i++) {
    const code = strippedLines[i];
    const trimmed = code.trim();
    if (!trimmed) continue;
    const lineNum = i + 1;

    // Determine simple LHS assignment span so `x = 1` doesn't count `x` as reading itself!
    let lhsEndOffset = -1;
    let isAugmentedAssign = false;
    if (!/^(?:if|elif|while|for|return|assert|raise|def|class|with|except|yield|del)\b/.test(trimmed)) {
      const lhsM = code.match(/^(\s*[A-Za-z_][A-Za-z0-9_,\s]*?)\s*(?::\s*([^=]+?))?(\*\*=|\/\/=|<<=|>>=|[+\-*/%&|^]?=)(?!=)/);
      if (lhsM) {
        lhsEndOffset = lhsM[1].length;
        isAugmentedAssign = lhsM[3] !== '=';
      }
    }

    // Track paren depth on this line to detect keyword argument labels `func(key=val)`
    let localParen = 0;
    const tokRe = /\.?\b([A-Za-z_][A-Za-z0-9_]*)\b|[()[\]{},]/g;
    let prevSigChar = '';
    let tm: RegExpExecArray | null;

    while ((tm = tokRe.exec(code)) !== null) {
      const full = tm[0];
      if (full === '(' || full === '[' || full === '{') {
        localParen++;
        prevSigChar = full;
        continue;
      }
      if (full === ')' || full === ']' || full === '}') {
        localParen = Math.max(0, localParen - 1);
        prevSigChar = full;
        continue;
      }
      if (full === ',') {
        prevSigChar = ',';
        continue;
      }

      // Skip attribute accesses `.foo`
      if (full.startsWith('.')) {
        prevSigChar = 'id';
        continue;
      }

      const ident = tm[1];
      if (!ident || PYTHON_HARD_KEYWORDS.has(ident)) {
        prevSigChar = ident || '';
        continue;
      }

      const afterSlice = code.slice(tm.index + full.length);

      // Skip declaration names (`def foo`, `class Foo`)
      const beforeWord = code.slice(0, tm.index).trimEnd();
      if (/(?:^|\s)(?:def|class)\s*$/.test(beforeWord)) {
        prevSigChar = 'decl';
        continue;
      }

      // Skip keyword argument names in function calls: `(foo=...` or `, foo=...`
      if (localParen > 0 && (prevSigChar === '(' || prevSigChar === ',') && /^\s*=(?!=)/.test(afterSlice)) {
        prevSigChar = 'kwarg';
        continue;
      }

      // Skip pure LHS target of simple `=` assignment (unless augmented `+=`)
      if (lhsEndOffset !== -1 && tm.index < lhsEndOffset && !isAugmentedAssign) {
        prevSigChar = 'lhs';
        continue;
      }

      // Skip parameter names in `def foo(a, b):` header before `):` (still check default value expressions & annotations!)
      if (/^\s*(?:async\s+)?def\s+/.test(code) && localParen > 0 && (prevSigChar === '(' || prevSigChar === ',')) {
        if (/^\s*(?:[,):]|=)/.test(afterSlice)) {
          prevSigChar = 'param';
          continue;
        }
      }

      globalReadCounts.set(ident, (globalReadCounts.get(ident) ?? 0) + 1);
      lineReadSets[i].add(ident);
      prevSigChar = 'id';

      // F821: Undefined name check
      if (
        !hasWildcardImport &&
        !PYTHON_BUILTINS_SET.has(ident) &&
        !definedNames.has(ident) &&
        !reportedUndefined.has(`${lineNum}:${ident}`)
      ) {
        reportedUndefined.add(`${lineNum}:${ident}`);
        const autoImp = PYTHON_KNOWN_AUTO_IMPORTS[ident];
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          code: 'F821',
          symbol: ident,
          message: autoImp
            ? `F821: '${ident}' is not defined — missing \`${autoImp}\``
            : `F821: Undefined name '${ident}'`,
        });
      }
    }
  }

  // F401: Unused imports (always active for Python — never hidden behind optional Ruff toggle!)
  for (const imp of importedSymbols) {
    if (exportedInAll.has(imp.name) || imp.name.startsWith('_')) continue;
    const uses = globalReadCounts.get(imp.name) ?? 0;
    if (uses === 0) {
      diagnostics.push({
        line: imp.line,
        severity: 'warning',
        source: enableRuff ? 'ruff' : 'pyforge',
        code: 'F401',
        symbol: imp.name,
        unused: true,
        message: `F401: '${imp.name}' imported but unused`,
      });
    }
  }

  // F841: Unused local variables inside functions
  const seenLocalVars = new Set<string>();
  for (const lv of localVarCandidates) {
    const key = `${lv.defEndLine}:${lv.name}`;
    if (seenLocalVars.has(key)) continue;
    seenLocalVars.add(key);

    let readInsideFn = false;
    for (let li = lv.line - 1; li < lv.defEndLine && li < lineReadSets.length; li++) {
      if (lineReadSets[li].has(lv.name)) {
        readInsideFn = true;
        break;
      }
    }
    if (!readInsideFn) {
      diagnostics.push({
        line: lv.line,
        severity: 'warning',
        source: enableRuff ? 'ruff' : 'pyforge',
        code: 'F841',
        symbol: lv.name,
        unused: true,
        message: `F841: Local variable '${lv.name}' is assigned to but never used`,
      });
    }
  }

  diagnostics.sort((a, b) => a.line - b.line);
  return diagnostics.slice(0, 60);
}

// Formats values authentically like CPython (True/False/None, single-quoted collection strings, __repr__).

export function formatPythonCode(source: string): string {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n');
  const formatted: string[] = [];
  let inTripleQuote: string | null = null;
  let consecutiveBlanks = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].replace(/[ \t]+$/g, '');
    const trimmed = line.trim();

    if (inTripleQuote) {
      formatted.push(line);
      if (trimmed.includes(inTripleQuote)) inTripleQuote = null;
      continue;
    }

    if (trimmed === '') {
      consecutiveBlanks++;
      if (consecutiveBlanks <= 2) formatted.push('');
      continue;
    }
    consecutiveBlanks = 0;

    if (trimmed.startsWith('"""') || trimmed.startsWith("'''")) {
      const marker = trimmed.slice(0, 3);
      if (trimmed.split(marker).length - 1 === 1) inTripleQuote = marker;
      formatted.push(line);
      continue;
    }

    // Expand leading tabs to 4 spaces
    const leadingMatch = line.match(/^([ \t]*)/);
    const leading = (leadingMatch ? leadingMatch[1] : '').replace(/\t/g, '    ');
    let body = line.slice(leadingMatch ? leadingMatch[0].length : 0);

    // Ensure two blank lines before top-level def/class (PEP 8)
    if (leading.length === 0 && /^(def |class |@dataclass)/.test(body) && formatted.length > 0) {
      const prev1 = formatted[formatted.length - 1];
      const prev2 = formatted[formatted.length - 2];
      if (prev1 !== '' && !prev1.startsWith('@')) {
        formatted.push('', '');
      } else if (prev1 === '' && prev2 !== '' && !prev2?.startsWith('@')) {
        formatted.push('');
      }
    }

    // Safely normalize comma spacing outside string literals & comments
    let out = '';
    let q: string | null = null;
    for (let c = 0; c < body.length; c++) {
      const ch = body[c];
      if (q) {
        out += ch;
        if (ch === '\\' && c + 1 < body.length) {
          out += body[++c];
          continue;
        }
        if (ch === q) q = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        q = ch;
        out += ch;
        continue;
      }
      if (ch === '#') {
        out += body.slice(c);
        break;
      }
      if (ch === ',' && body[c + 1] && body[c + 1] !== ' ' && body[c + 1] !== '\n') {
        out += ', ';
        continue;
      }
      out += ch;
    }

    formatted.push(leading + out);
  }

  return formatted.join('\n').replace(/\n{3,}$/, '\n');
}
