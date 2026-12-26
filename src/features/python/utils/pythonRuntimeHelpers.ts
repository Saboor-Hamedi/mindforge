/**
 * @file src/features/python/utils/pythonRuntimeHelpers.ts
 * @description Builtin Python functions (print, len, range, sorted, zip, enumerate, map,
 * filter, type, isinstance, etc.) wired to stdlib modules for sandboxed execution.
 * @structure feature: python / utils / css
 * @calledBy pythonEngine.ts
 */
import { DatabaseConnection, FileWithPath, SqlDialect } from '../../../types';
import {
  buildDatabaseUri,
  executeParameterizedSql,
  SQL_DIALECT_META,
} from '../../../utils/sqlEngine';
import { DebugCallFrame, DebugTraceStep } from './pythonTypes';
import { pyFormatSpec, pyRepr } from './pythonExprTransform';
import { createPythonStdlib } from './pythonStdlib';

export interface PythonRuntimeContext {
  filePath: string;
  activeDatabase?: DatabaseConnection | null;
  workspaceFiles: FileWithPath[];
  traceMode: boolean;
  traceSteps: DebugTraceStep[];
  callStack: DebugCallFrame[];
  lineState: { current: number };
  MAX_TRACE_STEPS: number;
  setTraceTruncated: (v: boolean) => void;
  appendStdout: (s: string) => void;
  getStdout: () => string;
}

export function createPythonRuntimeHelpers(ctx: PythonRuntimeContext): Record<string, unknown> {
  const { filePath, activeDatabase = null, workspaceFiles, lineState, appendStdout } = ctx;
  const {
    __kw,
    __unpackArgs,
    __resolveDefault,
    field,
    Counter,
    createPathObj,
    openFile,
    reModule,
    mathModule,
    jsonModule,
    randomModule,
    statisticsModule,
    collectionsModule,
    datetimeModule,
    __UNDEF,
    __pushFrame,
    __popFrame,
    __trace,
  } = createPythonStdlib(ctx);
  let stdoutBuf = '';
  const flushStdout = (s: string) => {
    stdoutBuf += s;
    appendStdout(s);
  };
  void stdoutBuf;
    const runtimeHelpers: Record<string, unknown> = {
      __line: (n: number) => {
        lineState.current = n;
      },
      __UNDEF,
      __pushFrame,
      __popFrame,
      __trace,
      __kw,
      __unpackArgs,
      __resolveDefault,
      __pyRepr: pyRepr,
      __pyStr: (v: unknown) => pyRepr(v, true),
      __pyFmt: pyFormatSpec,
      __pyMul: (a: unknown, b: unknown) => {
        if (typeof a === 'string' && typeof b === 'number') return a.repeat(Math.max(0, Math.trunc(b)));
        if (typeof b === 'string' && typeof a === 'number') return b.repeat(Math.max(0, Math.trunc(a)));
        return Number(a) * Number(b);
      },
      __pyAt: (seq: unknown, idx: number) => {
        if (typeof seq === 'string' || Array.isArray(seq)) {
          const real = idx < 0 ? seq.length + idx : idx;
          return seq[real];
        }
        return undefined;
      },
      __pySlice: (seq: unknown, s: number | null, e: number | null, step: number | null) => {
        const st = step === null ? 1 : step;
        if (st === 0) throw new Error('ValueError: slice step cannot be zero');
        const isStr = typeof seq === 'string';
        const items = isStr ? Array.from(seq as string) : Array.isArray(seq) ? (seq as unknown[]) : [];
        const len = items.length;
        const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
        const out: unknown[] = [];
        if (st > 0) {
          const startIdx = s === null ? 0 : clamp(s < 0 ? len + s : s, 0, len);
          const endIdx = e === null ? len : clamp(e < 0 ? len + e : e, 0, len);
          for (let k = startIdx; k < endIdx; k += st) out.push(items[k]);
        } else {
          const startIdx = s === null ? len - 1 : clamp(s < 0 ? len + s : s, -1, len - 1);
          const endIdx = e === null ? -1 : clamp(e < 0 ? len + e : e, -1, len - 1);
          for (let k = startIdx; k > endIdx; k += st) out.push(items[k]);
        }
        return isStr ? out.join('') : out;
      },
      __pyReplace: (target: unknown, oldVal: string, newVal: string, count?: number) => {
        const s = String(target);
        if (count === undefined) return s.split(oldVal).join(newVal);
        let res = s;
        for (let k = 0; k < count; k++) {
          const idx = res.indexOf(oldVal);
          if (idx === -1) break;
          res = res.slice(0, idx) + newVal + res.slice(idx + oldVal.length);
        }
        return res;
      },
      __pyIn: (needle: unknown, haystack: unknown) => {
        if (typeof haystack === 'string') return haystack.includes(String(needle));
        if (Array.isArray(haystack)) return haystack.includes(needle);
        if (haystack instanceof Set) return haystack.has(needle);
        if (haystack && typeof haystack === 'object') return String(needle) in (haystack as Record<string, unknown>);
        return false;
      },
      __pySplit: (target: unknown, sep?: string, maxsplit?: number) => {
        const s = String(target);
        if (sep === undefined) return s.trim() ? s.trim().split(/\s+/) : [];
        if (maxsplit === undefined || maxsplit < 0) return s.split(sep);
        const parts: string[] = [];
        let rest = s;
        for (let k = 0; k < maxsplit; k++) {
          const found = rest.indexOf(sep);
          if (found === -1) break;
          parts.push(rest.slice(0, found));
          rest = rest.slice(found + sep.length);
        }
        parts.push(rest);
        return parts;
      },
      __pyItems: (obj: unknown) => (obj && typeof obj === 'object' ? Object.entries(obj as Record<string, unknown>).filter(([k]) => !k.startsWith('__')) : []),
      __pyKeys: (obj: unknown) => (obj && typeof obj === 'object' ? Object.keys(obj as Record<string, unknown>).filter((k) => !k.startsWith('__')) : []),
      __pyValues: (obj: unknown) => (obj && typeof obj === 'object' ? Object.entries(obj as Record<string, unknown>).filter(([k]) => !k.startsWith('__')).map(([, v]) => v) : []),
      __pyGet: (obj: unknown, key: string, fallback: unknown = null) => {
        if (obj && typeof obj === 'object' && key in (obj as Record<string, unknown>)) {
          return (obj as Record<string, unknown>)[key];
        }
        return fallback;
      },
      print: (...rawArgs: unknown[]) => {
        const { pos, kw } = __unpackArgs(rawArgs);
        const sep = typeof kw.sep === 'string' ? kw.sep : ' ';
        const end = typeof kw.end === 'string' ? kw.end : '\n';
        flushStdout(pos.map((a) => pyRepr(a, true)).join(sep) + end);
      },
      open: openFile,
      len: (x: unknown) => {
        if (typeof x === 'string' || Array.isArray(x)) return x.length;
        if (x instanceof Set) return x.size;
        if (x && typeof x === 'object') return Object.keys(x).filter((k) => !k.startsWith('__')).length;
        return 0;
      },
      range: (a: number, b?: number, step = 1) => {
        const startVal = b === undefined ? 0 : a;
        const endVal = b === undefined ? a : b;
        const arr: number[] = [];
        if (step > 0) for (let k = startVal; k < endVal; k += step) arr.push(k);
        else if (step < 0) for (let k = startVal; k > endVal; k += step) arr.push(k);
        return arr;
      },
      sum: (arr: number[], startVal = 0) => Array.from(arr).reduce((acc, v) => acc + v, startVal),
      sorted: (...rawArgs: unknown[]) => {
        const { pos, kw } = __unpackArgs(rawArgs);
        const arr = Array.from(pos[0] as Iterable<unknown>);
        const keyFn = typeof kw.key === 'function' ? (kw.key as (x: unknown) => unknown) : null;
        arr.sort((a, b) => {
          const av = keyFn ? keyFn(a) : a;
          const bv = keyFn ? keyFn(b) : b;
          if (typeof av === 'number' && typeof bv === 'number') return av - bv;
          return String(av).localeCompare(String(bv));
        });
        if (kw.reverse) arr.reverse();
        return arr;
      },
      reversed: <T,>(arr: T[]) => [...arr].reverse(),
      enumerate: (...rawArgs: unknown[]) => {
        const { pos, kw } = __unpackArgs(rawArgs);
        const arr = Array.from(pos[0] as Iterable<unknown>);
        const startIdx = typeof kw.start === 'number' ? kw.start : typeof pos[1] === 'number' ? pos[1] : 0;
        return arr.map((v, idx) => [idx + startIdx, v]);
      },
      zip: (...iters: unknown[][]) => {
        if (iters.length === 0) return [];
        const minLen = Math.min(...iters.map((it) => it.length));
        const res: unknown[][] = [];
        for (let k = 0; k < minLen; k++) res.push(iters.map((it) => it[k]));
        return res;
      },
      map: <T, R>(fn: (x: T) => R, arr: Iterable<T>) => Array.from(arr).map(fn),
      filter: <T,>(fn: ((x: T) => unknown) | null, arr: Iterable<T>) =>
        Array.from(arr).filter((x) => (fn ? Boolean(fn(x)) : Boolean(x))),
      any: (arr: Iterable<unknown>) => Array.from(arr).some(Boolean),
      all: (arr: Iterable<unknown>) => Array.from(arr).every(Boolean),
      int: (v: unknown, base = 10) => parseInt(String(v), base),
      float: (v: unknown) => parseFloat(String(v)),
      str: (v: unknown) => pyRepr(v, true),
      bool: (v: unknown) => Boolean(v),
      list: (v?: Iterable<unknown>) => (v ? Array.from(v) : []),
      dict: (v?: Record<string, unknown>) => (v ? { ...v } : {}),
      set: (v?: Iterable<unknown>) => new Set(v ?? []),
      tuple: (v?: Iterable<unknown>) => (v ? Array.from(v) : []),
      repr: (v: unknown) => pyRepr(v, false),
      type: (v: unknown) => (v === null ? "<class 'NoneType'>" : Array.isArray(v) ? "<class 'list'>" : `<class '${typeof v}'>`),
      isinstance: (obj: unknown, cls: unknown) => {
        if (cls === Array || cls === runtimeHelpers.list) return Array.isArray(obj);
        if (cls === String || cls === runtimeHelpers.str) return typeof obj === 'string';
        if (cls === Number || cls === runtimeHelpers.int || cls === runtimeHelpers.float) return typeof obj === 'number';
        if (cls && typeof cls === 'function' && '__cls' in cls) {
          return obj instanceof (cls as unknown as { __cls: new () => unknown }).__cls;
        }
        return false;
      },
      abs: Math.abs,
      min: (...args: unknown[]) => {
        const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as number[]) : (args as number[]);
        return Math.min(...flat);
      },
      max: (...args: unknown[]) => {
        const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as number[]) : (args as number[]);
        return Math.max(...flat);
      },
      round: (n: number, digits = 0) => {
        const factor = 10 ** digits;
        return Math.round(n * factor) / factor;
      },
      pow: Math.pow,
      divmod: (a: number, b: number) => [Math.floor(a / b), a % b],
      chr: (code: number) => String.fromCharCode(code),
      ord: (ch: string) => ch.charCodeAt(0),
      field,
      Path: (p: string) => createPathObj(p),
      re: reModule,
      math: mathModule,
      json: jsonModule,
      random: randomModule,
      statistics: statisticsModule,
      collections: collectionsModule,
      Counter,
      datetime: datetimeModule,
      ...(() => {
        const makeDbApiDriver = (defaultDialect: SqlDialect) => {
          const connect = (...rawArgs: unknown[]) => {
            const { pos, kw } = __unpackArgs(rawArgs);
            const targetConnId =
              activeDatabase && activeDatabase.dialect === defaultDialect
                ? activeDatabase.id
                : (typeof kw.database === 'string' && kw.database) ||
                  (typeof kw.dbname === 'string' && kw.dbname) ||
                  (typeof pos[0] === 'string' && pos[0]) ||
                  activeDatabase?.id ||
                  'default';
            const readOnly = Boolean(activeDatabase?.id === targetConnId && activeDatabase?.readOnly);

            const makeCursor = () => {
              let lastRows: unknown[][] = [];
              let cursorIdx = 0;
              const curObj: Record<string, unknown> = {
                rowcount: 0,
                lastrowid: null as number | null,
                description: null as Array<[string, null, null, null, null, null, null]> | null,
                execute: (sql: string, params?: unknown[] | Record<string, unknown>) => {
                  const res = executeParameterizedSql(String(sql), params, defaultDialect, targetConnId, {
                    readOnly,
                  });
                  if (!res.ok) {
                    throw new Error(`${SQL_DIALECT_META[defaultDialect].label}Error: ${res.error}`);
                  }
                  lastRows = res.rowTuples;
                  cursorIdx = 0;
                  curObj.rowcount = res.rowCount;
                  curObj.lastrowid = res.lastRowId;
                  curObj.description = res.columns.length
                    ? res.columns.map((col) => [col, null, null, null, null, null, null])
                    : null;
                  return curObj;
                },
                executemany: (sql: string, seqOfParams: unknown[]) => {
                  let total = 0;
                  for (const item of Array.from(seqOfParams ?? [])) {
                    const p = Array.isArray(item) || (item && typeof item === 'object') ? (item as unknown[] | Record<string, unknown>) : [item];
                    const res = executeParameterizedSql(String(sql), p, defaultDialect, targetConnId, {
                      readOnly,
                    });
                    if (!res.ok) {
                      throw new Error(`${SQL_DIALECT_META[defaultDialect].label}Error: ${res.error}`);
                    }
                    total += res.rowCount;
                    curObj.lastrowid = res.lastRowId;
                  }
                  curObj.rowcount = total;
                  lastRows = [];
                  cursorIdx = 0;
                  return curObj;
                },
                fetchall: () => {
                  const rem = lastRows.slice(cursorIdx);
                  cursorIdx = lastRows.length;
                  return rem;
                },
                fetchone: () => {
                  if (cursorIdx >= lastRows.length) return null;
                  return lastRows[cursorIdx++];
                },
                fetchmany: (size = 1) => {
                  const end = Math.min(lastRows.length, cursorIdx + Math.max(0, Number(size) || 1));
                  const slice = lastRows.slice(cursorIdx, end);
                  cursorIdx = end;
                  return slice;
                },
                close: () => {
                  lastRows = [];
                },
                __repr__: () => `<${SQL_DIALECT_META[defaultDialect].pythonDriver}.Cursor dialect='${defaultDialect}'>`,
              };
              return curObj;
            };

            return {
              dialect: defaultDialect,
              database: targetConnId,
              closed: false,
              cursor: () => makeCursor(),
              execute: (sql: string, params?: unknown[] | Record<string, unknown>) => {
                const c = makeCursor();
                return (c.execute as (s: string, p?: unknown[] | Record<string, unknown>) => unknown)(sql, params);
              },
              commit: () => undefined,
              rollback: () => undefined,
              close: () => undefined,
              __repr__: () => `<${SQL_DIALECT_META[defaultDialect].pythonDriver}.Connection '${targetConnId}'>`,
            };
          };
          return { connect, Row: Object };
        };

        const dbDialect = activeDatabase?.dialect ?? 'postgresql';
        const dbUrl = activeDatabase
          ? buildDatabaseUri(activeDatabase)
          : 'postgresql://postgres@localhost:5432/mindforge_dev';
        const envMap: Record<string, string> = {
          DATABASE_URL: dbUrl,
          MF_DATABASE_URL: dbUrl,
          DB_DIALECT: dbDialect,
          MF_DB_DIALECT: dbDialect,
          DB_HOST: activeDatabase?.host ?? 'localhost',
          DB_PORT: String(activeDatabase?.port ?? 5432),
          DB_NAME: activeDatabase?.database ?? 'mindforge_dev',
          DB_USER: activeDatabase?.username ?? 'postgres',
          PYTHONUNBUFFERED: '1',
        };

        const osModule = {
          environ: envMap,
          getenv: (key: string, fallback: unknown = null) => (key in envMap ? envMap[key] : fallback),
          getcwd: () => '/workspace',
          listdir: (dir = '.') => {
            const prefix = dir === '.' || dir === '/' ? '' : `${dir.replace(/^\/+|\/+$/g, '')}/`;
            const entries = new Set<string>();
            for (const f of workspaceFiles) {
              if (!prefix || f.path.startsWith(prefix)) {
                const rel = prefix ? f.path.slice(prefix.length) : f.path;
                const first = rel.split('/')[0];
                if (first) entries.add(first);
              }
            }
            return Array.from(entries).sort();
          },
          path: {
            join: (...parts: string[]) => parts.filter(Boolean).join('/').replace(/\/+/g, '/'),
            basename: (p: string) => p.split('/').pop() ?? '',
            dirname: (p: string) => p.split('/').slice(0, -1).join('/') || '.',
            exists: (p: string) => workspaceFiles.some((f) => f.path === p.replace(/^\.\//, '')),
          },
        };

        const sysModule = {
          argv: [filePath],
          version: '3.12.4 (MINDFORGE Embedded Python)',
          platform: 'mindforge-web',
          path: ['/workspace'],
          exit: (code = 0) => {
            if (code !== 0) throw new Error(`SystemExit(${code})`);
          },
        };

        const csvModule = {
          reader: (lines: string[] | string) => {
            const arr = typeof lines === 'string' ? lines.split(/\r?\n/) : Array.from(lines);
            return arr.filter((l) => l.trim().length > 0).map((l) => l.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '')));
          },
          DictReader: (lines: string[] | string) => {
            const rows = csvModule.reader(lines);
            if (rows.length === 0) return [];
            const header = rows[0];
            return rows.slice(1).map((r) => {
              const obj: Record<string, string> = {};
              header.forEach((h, i) => {
                obj[h] = r[i] ?? '';
              });
              return obj;
            });
          },
        };

        const simpleHash = (seed: number, input: string, len: number) => {
          let h1 = seed >>> 0;
          let h2 = (seed ^ 0x9e3779b9) >>> 0;
          for (let i = 0; i < input.length; i++) {
            const ch = input.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761) >>> 0;
            h2 = Math.imul(h2 ^ ch, 1597334677) >>> 0;
          }
          let out = '';
          while (out.length < len) {
            h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) >>> 0;
            h2 = Math.imul(h2 ^ (h2 >>> 13), 3266489909) >>> 0;
            out += (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
          }
          return out.slice(0, len);
        };

        const hashlibModule = {
          sha256: (data: string) => ({
            hexdigest: () => simpleHash(0x6a09e667, String(data), 64),
          }),
          md5: (data: string) => ({
            hexdigest: () => simpleHash(0x67452301, String(data), 32),
          }),
        };

        const timeModule = {
          time: () => Date.now() / 1000,
          perf_counter: () => performance.now() / 1000,
          sleep: () => undefined,
        };

        const itertoolsModule = {
          chain: (...iters: unknown[][]) => iters.flatMap((it) => Array.from(it)),
          islice: (iter: unknown[], startIdx: number, stopIdx?: number) => {
            const arr = Array.from(iter);
            return stopIdx === undefined ? arr.slice(0, startIdx) : arr.slice(startIdx, stopIdx);
          },
          combinations: (iter: unknown[], r: number) => {
            const arr = Array.from(iter);
            const res: unknown[][] = [];
            const walk = (startAt: number, picked: unknown[]) => {
              if (picked.length === r) {
                res.push([...picked]);
                return;
              }
              for (let i = startAt; i < arr.length; i++) {
                picked.push(arr[i]);
                walk(i + 1, picked);
                picked.pop();
              }
            };
            walk(0, []);
            return res;
          },
        };

        const mysqlDriver = makeDbApiDriver('mysql');
        return {
          sqlite3: makeDbApiDriver('sqlite'),
          psycopg2: makeDbApiDriver('postgresql'),
          psycopg: makeDbApiDriver('postgresql'),
          mariadb: makeDbApiDriver('mariadb'),
          pymysql: mysqlDriver,
          mysql: { connector: mysqlDriver },
          os: osModule,
          sys: sysModule,
          csv: csvModule,
          hashlib: hashlibModule,
          time: timeModule,
          itertools: itertoolsModule,
        };
      })(),
    };

  return runtimeHelpers;
}
