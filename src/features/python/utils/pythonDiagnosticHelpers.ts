/**
 * @file src/features/python/utils/pythonDiagnosticHelpers.ts
 * @description Builtin sets, known auto-imports, logical-line builder, f-string-aware
 * comment/string stripper, and PEP-8 formatter extracted from pythonDiagnostics.ts.
 */
import { LogicalLine } from './pythonTypes';

export const PYTHON_BUILTINS_SET = new Set([
  'match', 'case', 'type', '_', 'self', 'cls',
  '__name__', '__file__', '__doc__', '__package__', '__spec__', '__all__',
  '__annotations__', '__builtins__', '__dict__', '__class__', '__init__',
  'Ellipsis', 'NotImplemented',
  'abs', 'aiter', 'all', 'anext', 'any', 'ascii', 'bin', 'bool', 'breakpoint',
  'bytearray', 'bytes', 'callable', 'chr', 'classmethod', 'compile', 'complex',
  'delattr', 'dict', 'dir', 'divmod', 'enumerate', 'eval', 'exec', 'filter',
  'float', 'format', 'frozenset', 'getattr', 'globals', 'hasattr', 'hash',
  'help', 'hex', 'id', 'input', 'int', 'isinstance', 'issubclass', 'iter',
  'len', 'list', 'locals', 'map', 'max', 'memoryview', 'min', 'next', 'object',
  'oct', 'open', 'ord', 'pow', 'print', 'property', 'range', 'repr', 'reversed',
  'round', 'set', 'setattr', 'slice', 'sorted', 'staticmethod', 'str', 'sum',
  'super', 'tuple', 'vars', 'zip', '__import__',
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
  os: 'import os', sys: 'import sys', re: 'import re', json: 'import json',
  math: 'import math', time: 'import time', uuid: 'import uuid', csv: 'import csv',
  copy: 'import copy', random: 'import random', logging: 'import logging',
  hashlib: 'import hashlib', sqlite3: 'import sqlite3', asyncio: 'import asyncio',
  pathlib: 'import pathlib', datetime: 'import datetime', itertools: 'import itertools',
  functools: 'import functools', collections: 'import collections',
  statistics: 'import statistics', subprocess: 'import subprocess',
  dataclasses: 'import dataclasses', typing: 'import typing',
  Path: 'from pathlib import Path', PurePath: 'from pathlib import PurePath',
  dataclass: 'from dataclasses import dataclass', field: 'from dataclasses import field',
  asdict: 'from dataclasses import asdict', Counter: 'from collections import Counter',
  defaultdict: 'from collections import defaultdict', deque: 'from collections import deque',
  namedtuple: 'from collections import namedtuple', OrderedDict: 'from collections import OrderedDict',
  Optional: 'from typing import Optional', Union: 'from typing import Union',
  Any: 'from typing import Any', Callable: 'from typing import Callable',
  Iterable: 'from typing import Iterable', Iterator: 'from typing import Iterator',
  Sequence: 'from typing import Sequence', Mapping: 'from typing import Mapping',
  Literal: 'from typing import Literal', TypeVar: 'from typing import TypeVar',
  Protocol: 'from typing import Protocol', Final: 'from typing import Final',
  timedelta: 'from datetime import timedelta', timezone: 'from datetime import timezone',
  lru_cache: 'from functools import lru_cache', cache: 'from functools import cache',
  partial: 'from functools import partial', reduce: 'from functools import reduce',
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
      if (ch === '#') break;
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

    if (buf.length === 0) buf = cleanPart;
    else if (wasInTriple || activeTriple) buf += '\n' + lineSegment;
    else buf += ' ' + cleanPart.trimStart();

    if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0 && activeTriple === null && !hasLineContinuation) {
      const finalText = buf.trim();
      if (finalText) result.push({ text: finalText, indent: bufIndent, startLine: bufStartLine, endLine: lineNum });
      buf = '';
    }
  }

  if (buf.trim()) result.push({ text: buf.trim(), indent: bufIndent, startLine: bufStartLine, endLine: rawLines.length });
  return result;
}

/**
 * Strips comments and non-interpolated string interiors from a single Python line,
 * preserving `{expr}` interiors inside f-strings so identifier usage counts stay accurate.
 */
export function extractCodeFromLine(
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
        if ((ch === '{' && raw[c + 1] === '{') || (ch === '}' && raw[c + 1] === '}')) { c += 2; continue; }
        if (ch === '{') { fBraceDepth++; code += ' ('; c++; continue; }
        if (ch === '}' && fBraceDepth > 0) { fBraceDepth--; code += ') '; c++; continue; }
        if (fBraceDepth > 0) {
          if (ch === '!' && (raw[c + 1] === 'r' || raw[c + 1] === 's' || raw[c + 1] === 'a')) {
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
      if (ch === '\\' && c + 1 < raw.length) { c += 2; continue; }
      c++;
      continue;
    }

    if (singleQuote) {
      if (ch === '\\' && c + 1 < raw.length) { c += 2; continue; }
      if (fBraceDepth === 0 && ch === singleQuote) { singleQuote = null; singleIsF = false; code += '""'; c++; continue; }
      if (singleIsF) {
        if ((ch === '{' && raw[c + 1] === '{') || (ch === '}' && raw[c + 1] === '}')) { c += 2; continue; }
        if (ch === '{') { fBraceDepth++; code += ' ('; c++; continue; }
        if (ch === '}' && fBraceDepth > 0) { fBraceDepth--; code += ') '; c++; continue; }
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

  return {
    code,
    unterminatedSingle: singleQuote !== null && !raw.trimEnd().endsWith('\\'),
    wasEntirelyTriple: startedInTriple && state.activeTriple !== null && code.trim() === '',
  };
}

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

    const leadingMatch = line.match(/^([ \t]*)/);
    const leading = (leadingMatch ? leadingMatch[1] : '').replace(/\t/g, '    ');
    const body = line.slice(leadingMatch ? leadingMatch[0].length : 0);

    if (leading.length === 0 && /^(def |class |@dataclass)/.test(body) && formatted.length > 0) {
      const prev1 = formatted[formatted.length - 1];
      const prev2 = formatted[formatted.length - 2];
      if (prev1 !== '' && !prev1.startsWith('@')) formatted.push('', '');
      else if (prev1 === '' && prev2 !== '' && !prev2?.startsWith('@')) formatted.push('');
    }

    let out = '';
    let q: string | null = null;
    for (let c = 0; c < body.length; c++) {
      const ch = body[c];
      if (q) {
        out += ch;
        if (ch === '\\' && c + 1 < body.length) { out += body[++c]; continue; }
        if (ch === q) q = null;
        continue;
      }
      if (ch === '"' || ch === "'") { q = ch; out += ch; continue; }
      if (ch === '#') { out += body.slice(c); break; }
      if (ch === ',' && body[c + 1] && body[c + 1] !== ' ' && body[c + 1] !== '\n') { out += ', '; continue; }
      out += ch;
    }
    formatted.push(leading + out);
  }
  return formatted.join('\n').replace(/\n{3,}$/, '\n');
}
