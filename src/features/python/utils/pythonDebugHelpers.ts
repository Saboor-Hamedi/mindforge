/**
 * @file src/features/python/utils/pythonDebugHelpers.ts
 * @description Watch expression evaluator and safe variable cloning helpers for the Python debugger.
 * @structure feature: python / utils / css
 * @calledBy pythonEngine.ts, pythonRuntimeHelpers.ts, src/components/PythonDebugPane.tsx
 */
import { pyFormatSpec, pyRepr, transformPyExpr } from './pythonExprTransform';

export function getPyTypeName(val: unknown): string {
  if (val === null || val === undefined) return 'NoneType';
  if (typeof val === 'boolean') return 'bool';
  if (typeof val === 'number') return Number.isInteger(val) ? 'int' : 'float';
  if (typeof val === 'string') return 'str';
  if (Array.isArray(val)) return 'list';
  if (val instanceof Set) return 'set';
  if (typeof val === 'function') return 'function';
  if (typeof val === 'object') {
    const ctor = (val as { constructor?: { name?: string } }).constructor?.name;
    if (ctor && ctor.startsWith('__Cls_')) return ctor.slice(6);
    if (ctor && ctor !== 'Object') return ctor;
    return 'dict';
  }
  return typeof val;
}

export function safeCloneForWatch(val: unknown, depth = 0): unknown {
  if (depth > 3) return pyRepr(val, false);
  if (val === null || val === undefined || typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') {
    return val;
  }
  if (typeof val === 'function') return undefined;
  if (Array.isArray(val)) {
    return val.slice(0, 64).map((item) => safeCloneForWatch(item, depth + 1));
  }
  if (val instanceof Set) {
    return Array.from(val).slice(0, 64).map((item) => safeCloneForWatch(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (k.startsWith('__') || typeof v === 'function') continue;
      if (count++ >= 32) break;
      out[k] = safeCloneForWatch(v, depth + 1);
    }
    return out;
  }
  return String(val);
}

// Evaluates a Python watch expression (e.g., `len(items)`, `total * 2`, `user.name`)
// safely against a debugger step's captured local variables.

export function evaluateDebugWatch(
  expr: string,
  rawLocals: Record<string, unknown>
): { value: string; type: string; error?: string } {
  const trimmed = expr.trim();
  if (!trimmed) return { value: '', type: 'NoneType' };
  try {
    const jsExpr = transformPyExpr(trimmed, false);
    const scopeNames: string[] = [];
    const scopeVals: unknown[] = [];
    for (const [k, v] of Object.entries(rawLocals)) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
        scopeNames.push(k);
        scopeVals.push(v);
      }
    }
    const helpers: Record<string, unknown> = {
      __pyRepr: pyRepr,
      __pyStr: (v: unknown) => pyRepr(v, true),
      __pyFmt: pyFormatSpec,
      __pyMul: (a: unknown, b: unknown) =>
        typeof a === 'string' && typeof b === 'number'
          ? a.repeat(Math.max(0, Math.trunc(b)))
          : typeof b === 'string' && typeof a === 'number'
            ? b.repeat(Math.max(0, Math.trunc(a)))
            : Number(a) * Number(b),
      __pyAt: (seq: unknown, idx: number) => {
        if (typeof seq === 'string' || Array.isArray(seq)) {
          return seq[idx < 0 ? seq.length + idx : idx];
        }
        return undefined;
      },
      __pyIn: (needle: unknown, haystack: unknown) => {
        if (typeof haystack === 'string') return haystack.includes(String(needle));
        if (Array.isArray(haystack)) return haystack.includes(needle);
        if (haystack && typeof haystack === 'object') return String(needle) in (haystack as Record<string, unknown>);
        return false;
      },
      len: (x: unknown) => {
        if (typeof x === 'string' || Array.isArray(x)) return x.length;
        if (x instanceof Set) return x.size;
        if (x && typeof x === 'object') return Object.keys(x).filter((k) => !k.startsWith('__')).length;
        return 0;
      },
      sum: (arr: number[], startVal = 0) => Array.from(arr).reduce((a, b) => a + b, startVal),
      min: (...args: unknown[]) => {
        const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as number[]) : (args as number[]);
        return Math.min(...flat);
      },
      max: (...args: unknown[]) => {
        const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as number[]) : (args as number[]);
        return Math.max(...flat);
      },
      abs: Math.abs,
      round: (n: number, digits = 0) => {
        const factor = 10 ** digits;
        return Math.round(n * factor) / factor;
      },
      str: (v: unknown) => pyRepr(v, true),
      int: (v: unknown, base = 10) => parseInt(String(v), base),
      float: (v: unknown) => parseFloat(String(v)),
      bool: (v: unknown) => Boolean(v),
      list: (v?: Iterable<unknown>) => (v ? Array.from(v) : []),
      sorted: (v: Iterable<unknown>) => Array.from(v).sort(),
      type: (v: unknown) => `<class '${getPyTypeName(v)}'>`,
    };
    const helperKeys = Object.keys(helpers).filter((k) => !scopeNames.includes(k));
    const helperVals = helperKeys.map((k) => helpers[k]);
    const fn = new Function(...helperKeys, ...scopeNames, `return (${jsExpr});`);
    const result = fn(...helperVals, ...scopeVals);
    const rendered = pyRepr(result, false);
    return {
      value: rendered.length > 160 ? rendered.slice(0, 157) + '…' : rendered,
      type: getPyTypeName(result),
    };
  } catch (err) {
    return {
      value: '',
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
