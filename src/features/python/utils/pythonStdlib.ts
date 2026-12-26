/**
 * @file src/features/python/utils/pythonStdlib.ts
 * @description In-browser Python 3 stdlib modules (math, json, re, random, statistics,
 * collections.Counter, datetime, pathlib.Path, open()) and call-frame tracing helpers.
 * @structure feature: python / utils / css
 * @calledBy pythonRuntimeHelpers.ts
 */
import { FileWithPath } from '../../../types';
import { DebugCallFrame, DebugTraceStep, DebugVarEntry } from './pythonTypes';
import { getPyTypeName, safeCloneForWatch } from './pythonDebugHelpers';
import { pyRepr } from './pythonExprTransform';

export interface PythonStdlibContext {
  workspaceFiles: FileWithPath[];
  traceMode: boolean;
  traceSteps: DebugTraceStep[];
  callStack: DebugCallFrame[];
  lineState: { current: number };
  MAX_TRACE_STEPS: number;
  setTraceTruncated: (v: boolean) => void;
  getStdout: () => string;
}

export function createPythonStdlib(ctx: PythonStdlibContext) {
  const {
    workspaceFiles,
    traceMode,
    traceSteps,
    callStack,
    lineState,
    MAX_TRACE_STEPS,
    setTraceTruncated,
    getStdout,
  } = ctx;
  const markTraceTruncated = () => setTraceTruncated(true);
    const KW_TAG = Symbol('py_kw');
    const __kw = (key: string, value: unknown) => ({ [KW_TAG]: true, key, value });
    const __unpackArgs = (rawArgs: unknown[]) => {
      const pos: unknown[] = [];
      const kw: Record<string, unknown> = {};
      for (const a of rawArgs) {
        if (a && typeof a === 'object' && KW_TAG in (a as Record<symbol, unknown>)) {
          const k = a as { key: string; value: unknown };
          kw[k.key] = k.value;
        } else {
          pos.push(a);
        }
      }
      return { pos, kw };
    };

    const FIELD_FACTORY_TAG = Symbol('py_field_factory');
    const field = (...rawArgs: unknown[]) => {
      const { kw } = __unpackArgs(rawArgs);
      if (typeof kw.default_factory === 'function') {
        return { [FIELD_FACTORY_TAG]: kw.default_factory };
      }
      return kw.default;
    };
    const __resolveDefault = (val: unknown) => {
      if (val && typeof val === 'object' && FIELD_FACTORY_TAG in (val as Record<symbol, unknown>)) {
        const fn = (val as Record<symbol, () => unknown>)[FIELD_FACTORY_TAG];
        return fn();
      }
      return val;
    };

    // Workspace-backed pathlib.Path & open() implementation
    const findWorkspaceFile = (rawPath: string) => {
      const normalized = rawPath.replace(/^\.\//, '');
      return workspaceFiles.find(
        (f) => f.path === normalized || f.path.endsWith(`/${normalized}`) || f.name === normalized
      );
    };

    const createPathObj = (rawPath: string) => {
      const normalized = rawPath.replace(/^\.\//, '');
      const segments = normalized.split('/').filter(Boolean);
      const name = segments[segments.length - 1] ?? '';
      const dotIdx = name.lastIndexOf('.');
      const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
      const suffix = dotIdx > 0 ? name.slice(dotIdx) : '';
      const parent = segments.length > 1 ? segments.slice(0, -1).join('/') : '.';

      const findFile = () => findWorkspaceFile(normalized);

      return {
        name,
        stem,
        suffix,
        parent,
        exists: () => Boolean(findFile()),
        is_file: () => Boolean(findFile()),
        read_text: () => {
          const found = findFile();
          if (!found) throw new Error(`FileNotFoundError: [Errno 2] No such file in workspace: '${rawPath}'`);
          return found.content;
        },
        rglob: (pattern: string) => {
          const ext = pattern.replace(/^\*/, '');
          return workspaceFiles
            .filter((f) => (!ext || f.path.endsWith(ext)) && (normalized === '.' || !normalized || f.path.startsWith(normalized)))
            .map((f) => createPathObj(f.path));
        },
        glob: (pattern: string) => {
          const ext = pattern.replace(/^\*/, '');
          return workspaceFiles
            .filter((f) => !ext || f.path.endsWith(ext))
            .map((f) => createPathObj(f.path));
        },
        toString: () => normalized,
        __repr__: () => `PosixPath('${normalized}')`,
      };
    };

    const openFile = (rawPath: string) => {
      const found = findWorkspaceFile(String(rawPath));
      if (!found) throw new Error(`FileNotFoundError: [Errno 2] No such file in workspace: '${rawPath}'`);
      const text = found.content;
      return {
        read: () => text,
        readlines: () => text.split('\n').map((l) => l + '\n'),
        close: () => undefined,
        [Symbol.iterator]: () => text.split('\n')[Symbol.iterator](),
      };
    };

    // Python re module
    const wrapMatch = (m: RegExpExecArray | RegExpMatchArray) => ({
      group: (idx = 0) => m[idx] ?? '',
      groups: () => m.slice(1),
      span: () => [m.index ?? 0, (m.index ?? 0) + m[0].length],
      __repr__: () => `<re.Match span=(${m.index ?? 0}, ${(m.index ?? 0) + m[0].length}), match=${pyRepr(m[0], false)}>`,
    });

    const compileRe = (pattern: string) => {
      const makeGlobal = () => new RegExp(pattern, 'g');
      return {
        pattern,
        finditer: (text: string) => {
          const rx = makeGlobal();
          const out: ReturnType<typeof wrapMatch>[] = [];
          let m: RegExpExecArray | null;
          while ((m = rx.exec(text)) !== null) {
            out.push(wrapMatch(m));
            if (m[0].length === 0) rx.lastIndex++;
          }
          return out;
        },
        findall: (text: string) => {
          const rx = makeGlobal();
          const out: string[] = [];
          let m: RegExpExecArray | null;
          while ((m = rx.exec(text)) !== null) {
            out.push(m.length > 1 ? m[1] : m[0]);
            if (m[0].length === 0) rx.lastIndex++;
          }
          return out;
        },
        search: (text: string) => {
          const m = new RegExp(pattern).exec(text);
          return m ? wrapMatch(m) : null;
        },
        match: (text: string) => {
          const m = new RegExp(`^(?:${pattern})`).exec(text);
          return m ? wrapMatch(m) : null;
        },
        sub: (repl: string, text: string) => text.replace(makeGlobal(), repl),
        split: (text: string) => text.split(new RegExp(pattern)),
      };
    };

    const reModule = {
      compile: compileRe,
      finditer: (pat: string, text: string) => compileRe(pat).finditer(text),
      findall: (pat: string, text: string) => compileRe(pat).findall(text),
      search: (pat: string, text: string) => compileRe(pat).search(text),
      match: (pat: string, text: string) => compileRe(pat).match(text),
      sub: (pat: string, repl: string, text: string) => compileRe(pat).sub(repl, text),
      split: (pat: string, text: string) => compileRe(pat).split(text),
    };

    const mathModule = {
      pi: Math.PI,
      e: Math.E,
      tau: Math.PI * 2,
      inf: Infinity,
      nan: NaN,
      sqrt: Math.sqrt,
      pow: Math.pow,
      floor: Math.floor,
      ceil: Math.ceil,
      fabs: Math.abs,
      sin: Math.sin,
      cos: Math.cos,
      tan: Math.tan,
      log: (x: number, base?: number) => (base ? Math.log(x) / Math.log(base) : Math.log(x)),
      log10: Math.log10,
      log2: Math.log2,
      exp: Math.exp,
      isnan: Number.isNaN,
      isinf: (x: number) => !Number.isFinite(x) && !Number.isNaN(x),
      gcd: (a: number, b: number) => {
        let x = Math.abs(Math.trunc(a));
        let y = Math.abs(Math.trunc(b));
        while (y) {
          const t = y;
          y = x % y;
          x = t;
        }
        return x;
      },
      factorial: (n: number) => {
        let res = 1;
        for (let k = 2; k <= n; k++) res *= k;
        return res;
      },
    };

    const jsonModule = {
      loads: (s: string) => JSON.parse(s),
      dumps: (...rawArgs: unknown[]) => {
        const { pos, kw } = __unpackArgs(rawArgs);
        const indent = typeof kw.indent === 'number' ? kw.indent : undefined;
        return JSON.stringify(pos[0], null, indent);
      },
    };

    const randomModule = {
      random: () => Math.random(),
      randint: (a: number, b: number) => Math.floor(Math.random() * (b - a + 1)) + a,
      randrange: (a: number, b?: number) => {
        const lo = b === undefined ? 0 : a;
        const hi = b === undefined ? a : b;
        return Math.floor(Math.random() * (hi - lo)) + lo;
      },
      uniform: (a: number, b: number) => a + Math.random() * (b - a),
      choice: <T,>(seq: T[]) => seq[Math.floor(Math.random() * seq.length)],
      sample: <T,>(seq: T[], k: number) => {
        const copy = [...seq];
        for (let idx = copy.length - 1; idx > 0; idx--) {
          const j = Math.floor(Math.random() * (idx + 1));
          [copy[idx], copy[j]] = [copy[j], copy[idx]];
        }
        return copy.slice(0, k);
      },
      shuffle: <T,>(seq: T[]) => {
        for (let idx = seq.length - 1; idx > 0; idx--) {
          const j = Math.floor(Math.random() * (idx + 1));
          [seq[idx], seq[j]] = [seq[j], seq[idx]];
        }
      },
    };

    const statisticsModule = {
      mean: (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length),
      median: (arr: number[]) => {
        const s = [...arr].sort((a, b) => a - b);
        const mid = Math.floor(s.length / 2);
        return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
      },
      variance: (arr: number[]) => {
        const m = arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
        return arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / Math.max(1, arr.length - 1);
      },
      stdev: (arr: number[]) => {
        const m = arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
        return Math.sqrt(arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / Math.max(1, arr.length - 1));
      },
    };

    const Counter = (iterable: Iterable<unknown> = []) => {
      const counts: Record<string, number> = {};
      for (const item of iterable) {
        const key = String(item);
        counts[key] = (counts[key] ?? 0) + 1;
      }
      return Object.assign(counts, {
        most_common: (n?: number) => {
          const sorted = Object.entries(counts)
            .filter(([k]) => !k.startsWith('__') && typeof counts[k] === 'number')
            .sort((a, b) => b[1] - a[1]);
          return n !== undefined ? sorted.slice(0, n) : sorted;
        },
        total: () => Object.values(counts).filter((v) => typeof v === 'number').reduce((a, b) => a + b, 0),
        __repr__: () => {
          const entries = Object.entries(counts)
            .filter(([, v]) => typeof v === 'number')
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `${pyRepr(k, false)}: ${v}`);
          return `Counter({${entries.join(', ')}})`;
        },
      });
    };

    const collectionsModule = { Counter };

    const datetimeModule = {
      datetime: {
        now: () => {
          const d = new Date();
          return {
            year: d.getFullYear(),
            month: d.getMonth() + 1,
            day: d.getDate(),
            hour: d.getHours(),
            minute: d.getMinutes(),
            second: d.getSeconds(),
            isoformat: () => d.toISOString(),
            strftime: (fmt: string) =>
              fmt
                .replace('%Y', String(d.getFullYear()))
                .replace('%m', String(d.getMonth() + 1).padStart(2, '0'))
                .replace('%d', String(d.getDate()).padStart(2, '0'))
                .replace('%H', String(d.getHours()).padStart(2, '0'))
                .replace('%M', String(d.getMinutes()).padStart(2, '0'))
                .replace('%S', String(d.getSeconds()).padStart(2, '0')),
            __repr__: () => d.toISOString().replace('T', ' ').slice(0, 19),
          };
        },
      },
      date: {
        today: () => new Date().toISOString().slice(0, 10),
      },
    };

    const __UNDEF = Symbol('py_undef');
    const prevValueByFrame = new Map<string, Map<string, string>>();

    const __pushFrame = (name: string, line: number) => {
      callStack.push({ name, line });
    };
    const __popFrame = () => {
      if (callStack.length > 1) callStack.pop();
    };
    const __trace = (line: number, scopeFn: () => Record<string, unknown>) => {
      if (!traceMode) return;
      if (traceSteps.length >= MAX_TRACE_STEPS) {
        markTraceTruncated();
        return;
      }
      const topFrame = callStack[callStack.length - 1];
      if (topFrame) topFrame.line = line;

      let rawScope: Record<string, unknown> = {};
      try {
        rawScope = scopeFn();
      } catch {
        rawScope = {};
      }

      const frameKey = `${callStack.length}:${topFrame?.name ?? '<module>'}`;
      const prevMap = prevValueByFrame.get(frameKey) ?? new Map<string, string>();
      const nextMap = new Map<string, string>();
      const locals: DebugVarEntry[] = [];
      const rawLocals: Record<string, unknown> = {};

      for (const [k, v] of Object.entries(rawScope)) {
        if (v === __UNDEF) continue;
        const rendered = pyRepr(v, false);
        const clipped = rendered.length > 140 ? rendered.slice(0, 137) + '…' : rendered;
        const prevVal = prevMap.get(k);
        const changed = prevVal !== undefined ? prevVal !== clipped : traceSteps.length > 0;
        nextMap.set(k, clipped);
        locals.push({
          name: k,
          value: clipped,
          type: getPyTypeName(v),
          changed,
        });
        rawLocals[k] = safeCloneForWatch(v);
      }
      prevValueByFrame.set(frameKey, nextMap);

      traceSteps.push({
        stepIndex: traceSteps.length,
        line,
        funcName: topFrame?.name ?? '<module>',
        depth: callStack.length - 1,
        callStack: callStack.map((f) => ({ ...f })).reverse(),
        locals,
        rawLocals,
        stdout: getStdout(),
      });
    };

  return {
    KW_TAG,
    __kw,
    __unpackArgs,
    FIELD_FACTORY_TAG,
    field,
    __resolveDefault,
    findWorkspaceFile,
    createPathObj,
    openFile,
    wrapMatch,
    compileRe,
    reModule,
    mathModule,
    jsonModule,
    randomModule,
    statisticsModule,
    Counter,
    collectionsModule,
    datetimeModule,
    __UNDEF,
    __pushFrame,
    __popFrame,
    __trace,
  };
}
