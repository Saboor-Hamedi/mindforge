import { useCallback, useEffect, useRef, useState } from 'react';
import { getAppConfig, removeAppConfig, setAppConfig } from '../utils/appConfigStore';
import { DatabaseConnection, FileWithPath, SqlDialect } from '../types';
import { TerminalEntry } from '../components/InteractiveTerminal';
import {
  cancelActivePythonRun,
  runPythonInWorker,
  searchWorkspaceInWorker,
} from '../utils/workerClient';
import {
  executeLiveSqlQuery,
  resetSqlSandboxDb,
  runSqlScript,
  SQL_DIALECT_META,
  SqlResultSet,
} from '../utils/sqlEngine';
import {
  discoverWorkspaceTests,
  executeDiscoveredTest,
  TestRunResult,
} from '../utils/testRunner';
import {
  detectPythonEnvs,
  isTauriRuntime,
  joinDiskPath,
  openHtmlInBrowser,
  PythonEnvInfo,
  runRealPythonScript,
  stopRealPythonScript,
  streamRealPythonScript,
  tauriGetSystemInfo,
  tauriRunShellCommand,
} from '../utils/tauriBridge';
import { buildRunCommandForShell, dispatchToLivePty } from '../features/terminal/ptyCommandBus';

export interface TerminalProfileInfo {
  user: string;
  host: string;
  shellLabel: string;
  shellPath?: string;
  gitBranch: string;
  bashrcExists: boolean;
  bashrcPath: string;
  profileFiles?: string[];
  ohMyPosh?: boolean;
}

const DEFAULT_TERMINAL_PROFILE: TerminalProfileInfo = {
  user: 'dev',
  host: 'mindforge',
  shellLabel: typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('win') ? 'MINGW64' : 'bash',
  gitBranch: '',
  bashrcExists: false,
  bashrcPath: '~/.bashrc',
};

function normalizeRelPosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function resolvePosixPath(baseRel: string, targetRaw: string): string {
  const cleaned = targetRaw.trim().replace(/\\/g, '/');
  if (!cleaned || cleaned === '~' || cleaned === '~/') return '';
  const startParts =
    cleaned.startsWith('/') || cleaned.startsWith('~/')
      ? []
      : baseRel
        ? normalizeRelPosix(baseRel).split('/').filter(Boolean)
        : [];
  const rel = cleaned.startsWith('~/') ? cleaned.slice(2) : cleaned.replace(/^\/+/, '');
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') startParts.pop();
    else startParts.push(seg);
  }
  return startParts.join('/');
}

interface UseTerminalRunnerOptions {
  files: FileWithPath[];
  activeFile: FileWithPath | null;
  activeDatabase: DatabaseConnection | null;
  sqlDialect: SqlDialect;
  sqlAutoLimit?: number;
  workspaceRootPath?: string | null;
  applyLuaConfig: (source?: string) => void;
  setTestResultsById: React.Dispatch<React.SetStateAction<Record<string, TestRunResult>>>;
  executeCommandRef: React.MutableRefObject<(raw: string) => void>;
  showToast: (msg: string) => void;
}

export function useTerminalRunner({
  files,
  activeFile,
  activeDatabase,
  sqlDialect,
  sqlAutoLimit,
  workspaceRootPath,
  applyLuaConfig,
  setTestResultsById,
  executeCommandRef,
  showToast,
}: UseTerminalRunnerOptions) {
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalTab, setTerminalTab] = useState<'console' | 'sql'>('console');
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [sqlResultSets, setSqlResultSets] = useState<SqlResultSet[]>([]);
  const [isRunningPython, setIsRunningPython] = useState(false);
  const [terminalCwd, setTerminalCwd] = useState<string>('');
  const [terminalProfile, setTerminalProfile] = useState<TerminalProfileInfo>(DEFAULT_TERMINAL_PROFILE);
  const activeRunIdRef = useRef<string | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  // Load real user/host/shell/.bashrc/git-branch profile for Git Bash-style prompt
  useEffect(() => {
    let alive = true;
    const qs = workspaceRootPath ? `?cwd=${encodeURIComponent(workspaceRootPath)}` : '';
    void fetch(`/api/terminal/profile${qs}`)
      .then(async (resp) => {
        if (!resp.ok) return null;
        const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
        if (!ct.includes('application/json')) return null;
        return (await resp.json()) as Partial<TerminalProfileInfo>;
      })
      .then((data) => {
        if (!alive || !data) return;
        setTerminalProfile({
          user: data.user || 'dev',
          host: data.host || 'mindforge',
          shellLabel: data.shellLabel || DEFAULT_TERMINAL_PROFILE.shellLabel,
          shellPath: data.shellPath,
          gitBranch: data.gitBranch || '',
          bashrcExists: Boolean(data.bashrcExists),
          bashrcPath: data.bashrcPath || '~/.bashrc',
          profileFiles: Array.isArray(data.profileFiles) ? data.profileFiles : [],
          ohMyPosh: Boolean(data.ohMyPosh),
        });
      })
      .catch(() => {
        // offline fallback keeps DEFAULT_TERMINAL_PROFILE
      });
    return () => {
      alive = false;
    };
  }, [workspaceRootPath]);
  const [activePythonEnv, setActivePythonEnv] = useState<PythonEnvInfo | null>(() =>
    getAppConfig<PythonEnvInfo | null>('mindforge_active_python_env_v1', null)
  );

  const appendTerminalEntry = useCallback(
    (text: string, kind: TerminalEntry['kind'] = 'output') => {
      setTerminalEntries((prev) => [
        ...prev.slice(-180),
        { id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, kind, text },
      ]);
    },
    []
  );

  const handleStopPython = useCallback(() => {
    const runId = activeRunIdRef.current;
    activeRunIdRef.current = null;
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    if (runId) {
      void stopRealPythonScript(runId);
    } else {
      void stopRealPythonScript();
    }
    cancelActivePythonRun();
    setIsRunningPython(false);
    appendTerminalEntry('■ Process stopped by user.', 'info');
    showToast('Python process stopped');
  }, [appendTerminalEntry, showToast]);

  const runPythonFileAsync = useCallback(
    async (source: string, filePath: string) => {
      // Stop any previous running process before launching a new one
      if (activeRunIdRef.current || activeAbortRef.current) {
        const prevId = activeRunIdRef.current;
        activeAbortRef.current?.abort();
        activeAbortRef.current = null;
        activeRunIdRef.current = null;
        if (prevId) void stopRealPythonScript(prevId);
      }

      setTerminalOpen(true);
      setTerminalTab('console');
      setIsRunningPython(true);

      const isDiskScript =
        Boolean(workspaceRootPath) &&
        filePath !== '<repl>' &&
        !filePath.startsWith('.mindforge/');
      const diskPath = isDiskScript ? joinDiskPath(workspaceRootPath!, filePath) : null;
      const runStartMs = performance.now();
      const envTag = activePythonEnv
        ? `${activePythonEnv.kind}:${activePythonEnv.name}`
        : 'python';
      const runId = `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const entryId = `term_${runId}`;
      const controller = new AbortController();
      activeRunIdRef.current = runId;
      activeAbortRef.current = controller;

      try {
        // 1. Live SSE streaming runner (essential for FastAPI / Uvicorn / Flask / long-running servers)
        if (!isTauriRuntime()) {
          let accumulated = '';
          let exitCode = 0;
          let stopped = false;

          setTerminalEntries((prev) => [
            ...prev.slice(-180),
            { id: entryId, kind: 'output', text: `▶ ${envTag} ${filePath} (live stream)…` },
          ]);

          const updateEntry = (kind: TerminalEntry['kind'], text: string) => {
            setTerminalEntries((prev) =>
              prev.map((e) => (e.id === entryId ? { ...e, kind, text } : e))
            );
          };

          const streamed = await streamRealPythonScript(
            {
              runId,
              pythonPath: activePythonEnv?.path ?? null,
              scriptPath: diskPath,
              code: diskPath ? null : source,
              cwd: workspaceRootPath ?? null,
              signal: controller.signal,
            },
            {
              onStart: ({ pid }) => {
                const pidLabel = pid ? ` · pid ${pid}` : '';
                updateEntry(
                  'output',
                  accumulated
                    ? `▶ ${envTag} ${filePath}${pidLabel}\n${accumulated}`
                    : `▶ ${envTag} ${filePath}${pidLabel} (running…)`
                );
              },
              onStdout: (chunk) => {
                accumulated += chunk;
                updateEntry('output', `▶ ${envTag} ${filePath}\n${accumulated.trimEnd()}`);
              },
              onStderr: (chunk) => {
                accumulated += chunk;
                updateEntry('output', `▶ ${envTag} ${filePath}\n${accumulated.trimEnd()}`);
              },
              onExit: (info) => {
                exitCode = info.exitCode;
                stopped = info.stopped;
              },
            }
          );

          if (streamed) {
            const elapsedMs = Math.max(1, Math.round(performance.now() - runStartMs));
            const status = stopped
              ? `■ ${envTag} ${filePath} · ${elapsedMs}ms · stopped`
              : exitCode === 0
                ? `▶ ${envTag} ${filePath} · ${elapsedMs}ms · exit 0`
                : `✖ ${envTag} ${filePath} · ${elapsedMs}ms · exit ${exitCode}`;
            updateEntry(
              stopped ? 'info' : exitCode === 0 ? 'output' : 'error',
              accumulated.trimEnd() ? `${status}\n${accumulated.trimEnd()}` : status
            );
            return;
          }

          // Streaming endpoint unavailable -> remove placeholder entry and fall back below
          setTerminalEntries((prev) => prev.filter((e) => e.id !== entryId));
        }

        // 2. Tauri native runner
        const realRes = await runRealPythonScript({
          pythonPath: activePythonEnv?.path ?? null,
          scriptPath: diskPath,
          code: diskPath ? null : source,
          cwd: workspaceRootPath ?? null,
        });
        if (realRes) {
          const elapsedMs = Math.max(1, Math.round(performance.now() - runStartMs));
          const body = [realRes.stdout.trimEnd(), realRes.stderr.trimEnd()].filter(Boolean).join('\n');
          const header = realRes.ok
            ? `▶ ${envTag} ${filePath} · ${elapsedMs}ms · exit 0`
            : `✖ ${envTag} ${filePath} · ${elapsedMs}ms · exit ${realRes.exitCode}`;
          appendTerminalEntry(body ? `${header}\n${body}` : header, realRes.ok ? 'output' : 'error');
          return;
        }
        // 3. Fallback to in-browser Web Worker Python emulator only if no native Python is reachable
        const result = await runPythonInWorker(source, filePath, files, activeDatabase);
        appendTerminalEntry(result.output, result.ok ? 'output' : 'error');
      } finally {
        if (activeRunIdRef.current === runId) activeRunIdRef.current = null;
        if (activeAbortRef.current === controller) activeAbortRef.current = null;
        setIsRunningPython(false);
      }
    },
    [files, activeDatabase, activePythonEnv, workspaceRootPath, appendTerminalEntry]
  );

  const runQuickSql = useCallback(
    async (sqlText: string, label = 'interactive.sql') => {
      setTerminalOpen(true);
      const dialect = activeDatabase?.dialect ?? sqlDialect ?? 'postgresql';
      const tag =
        dialect === 'postgresql'
          ? 'psql'
          : dialect === 'mariadb'
            ? 'mariadb'
            : dialect === 'mysql'
              ? 'mysql'
              : 'sqlite3';

      const result = activeDatabase
        ? await executeLiveSqlQuery(activeDatabase, sqlText, sqlAutoLimit ?? 250)
        : runSqlScript(sqlText, dialect, label, {
            connId: 'default',
            autoLimit: sqlAutoLimit,
          });

      const header = result.ok
        ? `▶ ${tag} ${label} (${result.elapsedMs}ms · ${result.rowCount} row${result.rowCount === 1 ? '' : 's'})`
        : `✖ ${tag} ${label} (${result.elapsedMs}ms)`;
      appendTerminalEntry(`${header}\n${result.output}`, result.ok ? 'output' : 'error');
      if (result.resultSets.length > 0) {
        setSqlResultSets(result.resultSets);
        setTerminalTab('sql');
      } else {
        setTerminalTab('console');
      }
    },
    [activeDatabase, sqlDialect, sqlAutoLimit, appendTerminalEntry]
  );

  const runActiveCodeFile = useCallback(() => {
    if (!activeFile) {
      setTerminalOpen(true);
      setTerminalTab('console');
      appendTerminalEntry('Open a .py, .sql, .js, .html, or .lua file to run it.', 'info');
      return;
    }
    if (activeFile.language === 'html' || /\.html?$/i.test(activeFile.name)) {
      void openHtmlInBrowser({
        relPath: activeFile.path,
        htmlContent: activeFile.content,
        workspaceRoot: workspaceRootPath,
      }).then((res) => {
        if (res.ok) {
          showToast(`Opened ${activeFile.name} in browser`);
          appendTerminalEntry(`▶ Opened ${activeFile.path} in browser (${res.target})`, 'info');
        } else {
          const msg = res.error ? `Browser open failed: ${res.error}` : 'Failed to open HTML in browser';
          showToast(msg);
          appendTerminalEntry(`✖ ${msg}`, 'error');
        }
      });
      return;
    }
    setTerminalOpen(true);
    // In native Tauri desktop mode, execute real workspace scripts directly inside the live xterm PTY
    if (
      isTauriRuntime() &&
      workspaceRootPath &&
      !activeFile.path.startsWith('.mindforge/') &&
      (activeFile.language === 'python' ||
        activeFile.language === 'typescript' ||
        activeFile.language === 'javascript' ||
        activeFile.language === 'bash' ||
        activeFile.language === 'rust')
    ) {
      setTerminalTab('console');
      dispatchToLivePty((profileId) =>
        buildRunCommandForShell({
          relPath: activeFile.path,
          language: activeFile.language,
          activePythonPath: activePythonEnv?.path ?? null,
          profileId,
        }) ?? ''
      );
      return;
    }
    if (activeFile.language === 'python') {
      void runPythonFileAsync(activeFile.content, activeFile.path);
      return;
    }
    if (activeFile.language === 'sql') {
      void runQuickSql(activeFile.content, activeFile.path);
      return;
    }
    if (activeFile.language === 'lua') {
      applyLuaConfig(activeFile.content);
      setTerminalTab('console');
      appendTerminalEntry(`▶ Sourced ${activeFile.path} into live IDE configuration.`, 'info');
      return;
    }
    if (activeFile.language !== 'javascript' && activeFile.language !== 'typescript') {
      setTerminalTab('console');
      appendTerminalEntry(`Open a .py, .sql, .js, .ts, or .lua file to execute it.`, 'info');
      return;
    }
    setTerminalTab('console');
    const startMs = performance.now();
    const logs: string[] = [];
    const fmtArg = (a: unknown) =>
      typeof a === 'object' && a !== null ? JSON.stringify(a, null, 2) : String(a);
    const mockConsole = {
      log: (...args: unknown[]) => logs.push(args.map(fmtArg).join(' ')),
      info: (...args: unknown[]) => logs.push(args.map(fmtArg).join(' ')),
      warn: (...args: unknown[]) => logs.push('[warn] ' + args.map(fmtArg).join(' ')),
      error: (...args: unknown[]) => logs.push('[error] ' + args.map(fmtArg).join(' ')),
      table: (data: unknown) => logs.push(JSON.stringify(data, null, 2)),
    };
    try {
      let runnable = activeFile.content
        .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
        .replace(/\bexport\s+(default\s+)?/g, '');
      if (activeFile.language === 'typescript') {
        runnable = runnable
          .replace(
            /^\s*(?:interface|type)\s+[A-Za-z_][A-Za-z0-9_]*(?:<[^>]+>)?\s*(?:=\s*[^;]+;|\{[\s\S]*?\})/gm,
            ''
          )
          .replace(/(:\s*[A-Za-z_][A-Za-z0-9_<>\[\]|&\s.?]*)(?=\s*[,)=;])/g, '')
          .replace(/\s+as\s+[A-Za-z_][A-Za-z0-9_<>\[\]|&]+/g, '');
      }
      const fn = new Function('console', runnable);
      fn(mockConsole);
      const elapsed = Math.max(1, Math.round(performance.now() - startMs));
      const runnerTag = activeFile.language === 'typescript' ? 'tsx' : 'node';
      appendTerminalEntry(
        `▶ ${runnerTag} ${activeFile.path}  ·  ${elapsed}ms  ·  exit 0\n${
          logs.length ? logs.join('\n') : '(completed cleanly · no stdout)'
        }`,
        'output'
      );
    } catch (err) {
      const elapsed = Math.max(1, Math.round(performance.now() - startMs));
      const runnerTag = activeFile.language === 'typescript' ? 'tsx' : 'node';
      appendTerminalEntry(
        `✖ ${runnerTag} ${activeFile.path}  ·  ${elapsed}ms  ·  exit 1\n${
          err instanceof Error ? `${err.name}: ${err.message}` : String(err)
        }`,
        'error'
      );
    }
  }, [activeFile, activePythonEnv, workspaceRootPath, showToast, runPythonFileAsync, runQuickSql, applyLuaConfig, appendTerminalEntry]);

  const handleTerminalCommand = useCallback(
    async (rawCmd: string) => {
      const trimmed = rawCmd.trim();
      if (!trimmed) return;
      appendTerminalEntry(`$ ${trimmed}`, 'command');

      if (trimmed.startsWith(':')) {
        executeCommandRef.current(trimmed);
        return;
      }

      const [verbRaw, ...rest] = trimmed.split(/\s+/);
      const verb = verbRaw.toLowerCase();
      const arg = trimmed.slice(verbRaw.length).trim();

      if (verb === 'clear' || verb === 'cls') {
        setTerminalEntries([]);
        return;
      }

      if (verb === 'help' || verb === '?') {
        appendTerminalEntry(
          [
            'Interactive MF Console Commands:',
            '  conda activate <env>   Switch active Anaconda/Miniconda/venv Python environment',
            '  conda env list         List all detected Conda, venv, and system Python interpreters',
            '  python envs            Same as conda env list (shows active environment)',
            '  python <file.py>       Run a Python file using the active real Python interpreter',
            '  py <expr/stmt>         Evaluate a Python 3 snippet immediately',
            '  ls [prefix]            List workspace files (click any path:line in output to jump)',
            '  cat <file>             Print file contents with line numbers',
            '  grep <pattern>         Search workspace off-thread via Web Worker',
            '  sql <query>            Run SQL on active database and populate the SQL Results Grid',
            '  db / reset-db          Show active database or reset sandbox tables',
            '  clear                  Clear console output',
            '  :<cmd>                 Run any IDE colon command (e.g. :graph, :settings, :run)',
          ].join('\n'),
          'info'
        );
        return;
      }

      // Smart non-blocking Conda / Anaconda / venv handler (never freezes the UI!)
      if (
        verb === 'conda' ||
        verb === 'anaconda' ||
        verb === 'mamba' ||
        (verb === 'source' && (rest[0] ?? '').toLowerCase() === 'activate') ||
        (verb === 'python' && (rest[0] ?? '').toLowerCase() === 'envs')
      ) {
        const sub = (rest[0] ?? '').toLowerCase();
        const sub2 = (rest[1] ?? '').toLowerCase();

        if (
          (sub === 'env' && sub2 === 'list') ||
          (sub === 'info' && sub2.includes('env')) ||
          sub === 'envs' ||
          sub === 'list'
        ) {
          appendTerminalEntry('Scanning Anaconda, Miniconda, venv, and system Python environments…', 'info');
          const envs = await detectPythonEnvs(workspaceRootPath);
          if (envs.length === 0) {
            appendTerminalEntry('No Python environments detected on this machine.', 'error');
            return;
          }
          const lines = envs.map((e) => {
            const mark = activePythonEnv?.path.toLowerCase() === e.path.toLowerCase() ? '* ' : '  ';
            return `${mark}${e.name.padEnd(18)} [${e.kind.padEnd(6)}] ${e.version ?? ''}  ${e.path}`;
          });
          appendTerminalEntry(
            `Detected Python environments (* = active):\n${lines.join('\n')}\n\nActivate with: conda activate <name>`,
            'output'
          );
          return;
        }

        if (sub === 'activate' || (verb === 'source' && sub === 'activate')) {
          const targetName = (verb === 'source' ? rest[1] : rest[1])?.trim() || 'base';
          const envs = await detectPythonEnvs(workspaceRootPath);
          const match = envs.find(
            (e) =>
              e.name.toLowerCase() === targetName.toLowerCase() ||
              e.path.toLowerCase().includes(targetName.toLowerCase())
          );
          if (!match) {
            const available = envs.map((e) => e.name).join(', ') || '(none)';
            appendTerminalEntry(
              `Environment "${targetName}" not found.\nAvailable environments: ${available}\nTip: run "conda env list" to inspect all paths.`,
              'error'
            );
            return;
          }
          setActivePythonEnv(match);
          setAppConfig('mindforge_active_python_env_v1', match);
          appendTerminalEntry(
            `Activated (${match.kind}) ${match.name}${match.version ? ` · ${match.version}` : ''}\nInterpreter: ${match.path}`,
            'output'
          );
          showToast(`Python env: ${match.name} (${match.kind})`);
          return;
        }

        if (sub === 'deactivate') {
          setActivePythonEnv(null);
          removeAppConfig('mindforge_active_python_env_v1');
          appendTerminalEntry('Deactivated custom Python environment (reverted to default system Python).', 'info');
          showToast('Python env deactivated');
          return;
        }
      }

      if (verb === 'pwd') {
        const rootName = workspaceRootPath
          ? workspaceRootPath.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || 'workspace'
          : 'workspace';
        appendTerminalEntry(
          terminalCwd ? `~/${rootName}/${terminalCwd}` : `~/${rootName}`,
          'info'
        );
        return;
      }

      if (verb === 'cd') {
        const targetRaw = arg.replace(/^["']|["']$/g, '').trim();
        if (!targetRaw || targetRaw === '~' || targetRaw === '/' || targetRaw === '~/') {
          setTerminalCwd('');
          return;
        }
        const resolved = resolvePosixPath(terminalCwd, targetRaw);
        if (!resolved) {
          setTerminalCwd('');
          return;
        }
        const normLower = resolved.toLowerCase();
        const isDir = files.some((f) => f.path.toLowerCase().startsWith(`${normLower}/`));
        if (isDir) {
          setTerminalCwd(resolved);
          return;
        }
        // If user accidentally typed `cd blog/main.py`, step into `blog` and tell them cleanly
        const matchedFile = files.find((f) => f.path.toLowerCase() === normLower);
        if (matchedFile) {
          const parent = matchedFile.path.includes('/')
            ? matchedFile.path.slice(0, matchedFile.path.lastIndexOf('/'))
            : '';
          setTerminalCwd(parent);
          appendTerminalEntry(
            `bash: cd: ${targetRaw}: Not a directory — switched to ${parent ? `${parent}/` : '/'}`,
            'info'
          );
          return;
        }
        appendTerminalEntry(`bash: cd: ${targetRaw}: No such file or directory`, 'error');
        return;
      }

      if ((verb === 'source' || verb === '.') && arg.includes('.bashrc')) {
        appendTerminalEntry(
          terminalProfile.bashrcExists
            ? `Loaded profile: ${terminalProfile.bashrcPath} (${terminalProfile.user}@${terminalProfile.host} ${terminalProfile.shellLabel})`
            : `No ~/.bashrc found at ${terminalProfile.bashrcPath} — using MF IDE Git Bash profile defaults.`,
          'info'
        );
        return;
      }

      if (verb === 'ls') {
        const lsTarget =
          arg && !arg.startsWith('-') ? resolvePosixPath(terminalCwd, arg) : terminalCwd;
        const prefix = lsTarget ? `${lsTarget.toLowerCase()}/` : '';
        const dirs = new Set<string>();
        const directFiles: Array<{ path: string; name: string; lines: number }> = [];

        for (const f of files) {
          const low = f.path.toLowerCase();
          if (prefix && !low.startsWith(prefix)) continue;
          const restPath = prefix ? f.path.slice(prefix.length) : f.path;
          if (!restPath) continue;
          const slashIdx = restPath.indexOf('/');
          if (slashIdx !== -1) {
            dirs.add(`${restPath.slice(0, slashIdx)}/`);
          } else {
            directFiles.push({
              path: f.path,
              name: restPath,
              lines: f.content.split('\n').length,
            });
          }
        }

        const dirLines = Array.from(dirs).sort();
        const fileLines = directFiles
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((f) => `${f.path}:1  (${f.lines}L)`);
        const out = [...dirLines, ...fileLines];

        appendTerminalEntry(
          out.length > 0
            ? out.join('\n')
            : lsTarget
              ? `ls: cannot access '${lsTarget}': No such file or directory`
              : '(empty directory)',
          out.length > 0 ? 'output' : 'info'
        );
        return;
      }

      if (verb === 'cat') {
        if (!arg) {
          appendTerminalEntry('Usage: cat <file-path>', 'error');
          return;
        }
        const resolved = resolvePosixPath(terminalCwd, arg).toLowerCase();
        const norm = arg.toLowerCase();
        const found =
          files.find((f) => f.path.toLowerCase() === resolved) ??
          files.find((f) => f.path.toLowerCase() === norm) ??
          files.find((f) => f.name.toLowerCase() === norm) ??
          files.find((f) => f.path.toLowerCase().includes(norm));
        if (!found) {
          appendTerminalEntry(`cat: ${arg}: No such file in workspace`, 'error');
          return;
        }
        const preview = found.content
          .split('\n')
          .slice(0, 80)
          .map((l, idx) => `${String(idx + 1).padStart(3, ' ')} | ${l}`)
          .join('\n');
        appendTerminalEntry(`${found.path}:1\n${preview}`, 'output');
        return;
      }

      if (verb === 'grep') {
        if (!arg) {
          appendTerminalEntry('Usage: grep <pattern>', 'error');
          return;
        }
        const res = await searchWorkspaceInWorker(files, arg, { maxMatches: 80 });
        if (res.error) {
          appendTerminalEntry(`grep error: ${res.error}`, 'error');
          return;
        }
        if (res.hits.length === 0) {
          appendTerminalEntry(`No matches for "${arg}" across ${files.length} files.`, 'info');
          return;
        }
        appendTerminalEntry(
          res.hits.map((h) => `${h.filePath}:${h.line}  ${h.preview}`).join('\n'),
          'output'
        );
        return;
      }

      if (verb === 'db') {
        const dialect = activeDatabase?.dialect ?? sqlDialect ?? 'postgresql';
        const meta = SQL_DIALECT_META[dialect];
        appendTerminalEntry(
          `Active DB: ${activeDatabase?.name ?? 'Default Sandbox'} (${meta.label} · driver: ${meta.pythonDriver})\nBanner: ${meta.versionBanner}`,
          'info'
        );
        return;
      }

      if (verb === 'reset-db') {
        resetSqlSandboxDb(activeDatabase?.id ?? 'default');
        setSqlResultSets([]);
        appendTerminalEntry('Sandbox database tables reset to initial seed state.', 'info');
        return;
      }

      if (verb === 'sql') {
        if (!arg) {
          appendTerminalEntry('Usage: sql SELECT * FROM users;', 'error');
          return;
        }
        void runQuickSql(arg, 'console.sql');
        return;
      }

      if (verb === 'py') {
        if (!arg) {
          appendTerminalEntry(
            'Usage: py <expression or statement>  (e.g. py sum(x*x for x in range(10)))',
            'error'
          );
          return;
        }
        const looksLikeStmt =
          /^(print\b|for\b|if\b|while\b|def\b|class\b|import\b|from\b|with\b|[A-Za-z_]\w*\s*=[^=])/.test(
            arg
          );
        const snippet = looksLikeStmt ? arg : `print(${arg})`;
        await runPythonFileAsync(snippet, '<repl>');
        return;
      }

      if (verb === 'python' || verb === 'python3') {
        const target = rest.join(' ').trim();
        const resolved = target ? resolvePosixPath(terminalCwd, target).toLowerCase() : '';
        const found = target
          ? files.find((f) => f.path.toLowerCase() === resolved) ??
            files.find((f) => f.path.toLowerCase() === target.toLowerCase()) ??
            files.find((f) => f.name.toLowerCase() === target.toLowerCase())
          : activeFile?.language === 'python'
            ? activeFile
            : null;
        if (!found) {
          appendTerminalEntry(
            target ? `python: can't open file '${target}'` : 'Usage: python <file.py> (or open a .py file)',
            'error'
          );
          return;
        }
        await runPythonFileAsync(found.content, found.path);
        return;
      }

      if (verb === 'npm' && !isTauriRuntime()) {
        const sub = (rest[0] ?? '').toLowerCase();
        const script = sub === 'run' ? (rest[1] ?? '').toLowerCase() : sub;

        if (script === 'test' || script === 't') {
          const suite = discoverWorkspaceTests(files);
          if (suite.length === 0) {
            appendTerminalEntry(
              'No workspace tests found (`def test_*` in .py or `test(...)` in .js/.ts). Open the Test Runner sidebar to create a starter test file.',
              'info'
            );
            return;
          }
          appendTerminalEntry(`Running ${suite.length} discovered workspace test(s)…`, 'info');
          let passed = 0;
          let failed = 0;
          for (const testCase of suite) {
            const file = files.find((f) => f.id === testCase.fileId);
            if (!file) continue;
            setTestResultsById((prev) => ({
              ...prev,
              [testCase.id]: { testId: testCase.id, status: 'running', durationMs: 0 },
            }));
            const res = await executeDiscoveredTest(testCase, file, files, activeDatabase);
            setTestResultsById((prev) => ({ ...prev, [testCase.id]: res }));
            if (res.status === 'pass') {
              passed++;
              appendTerminalEntry(
                `  PASS ${testCase.filePath}:${testCase.line} ${testCase.name} (${res.durationMs}ms)`,
                'output'
              );
            } else {
              failed++;
              appendTerminalEntry(
                `  FAIL ${testCase.filePath}:${res.errorLine ?? testCase.line} ${testCase.name}\n       ${
                  res.error ?? 'Assertion failed'
                }`,
                'error'
              );
            }
          }
          appendTerminalEntry(
            `Test summary: ${passed} passed, ${failed} failed (${suite.length} total).`,
            failed > 0 ? 'error' : 'info'
          );
          return;
        }

        if (script === 'dev' || script === 'start') {
          try {
            const res = await fetch('/api/health');
            const data = (await res.json()) as { ok?: boolean; app?: string };
            appendTerminalEntry(
              data.ok
                ? `Dev server active (${data.app ?? 'mindforge-web'}) on ${window.location.origin}.`
                : 'Dev server responded with non-OK status.',
              data.ok ? 'output' : 'error'
            );
          } catch {
            appendTerminalEntry('Dev server health check failed. Start locally with `npm run dev`.', 'error');
          }
          return;
        }

        if (script === 'publish' || script === 'release') {
          try {
            const res = await fetch('/api/release');
            const ct = res.headers.get('content-type') ?? '';
            if (!res.ok || !ct.toLowerCase().includes('application/json')) {
              throw new Error('Local API server not running');
            }
            const data = (await res.json()) as { version?: string; channel?: string };
            appendTerminalEntry(
              `Release pipeline ready (current v${data.version ?? '1.2.5'} · ${
                data.channel ?? 'stable'
              }). Run \`npm run publish\` locally to release.`,
              'info'
            );
          } catch {
            appendTerminalEntry('Run `npm run publish` in your local shell to tag a release.', 'info');
          }
          return;
        }

        appendTerminalEntry(
          `Available npm scripts: dev, test, build, lint, publish, release, tauri:dev, tauri:build.`,
          'info'
        );
        return;
      }

      if (verb === 'tauri' || verb === 'sysinfo') {
        if (!isTauriRuntime()) {
          appendTerminalEntry(
            'Running in browser preview. Run `npm run tauri:dev` locally to launch the native Tauri v2 desktop app.',
            'info'
          );
          return;
        }
        const info = await tauriGetSystemInfo();
        appendTerminalEntry(
          info
            ? `Tauri v2 Native Desktop · ${info.os}/${info.arch}\nAppData: ${info.appDataDir}\nCWD: ${info.cwd}`
            : 'Tauri v2 runtime active.',
          'info'
        );
        return;
      }

      // Execute any real OS / Git / CLI command (`git init`, `git remote -v`, `pip`, `cargo`, `oh-my-posh`, etc.)
      const shellCmd = verb === 'sh' ? arg : trimmed;
      if (verb === 'sh' && !shellCmd) {
        appendTerminalEntry('Usage: sh <native OS command>', 'error');
        return;
      }
      const effectiveDiskCwd = workspaceRootPath
        ? terminalCwd
          ? joinDiskPath(workspaceRootPath, terminalCwd)
          : workspaceRootPath
        : undefined;

      if (isTauriRuntime()) {
        try {
          const res = await tauriRunShellCommand(shellCmd, effectiveDiskCwd);
          const out = [res.stdout.trimEnd(), res.stderr.trimEnd()].filter(Boolean).join('\n');
          appendTerminalEntry(out || `(completed · exit ${res.exitCode})`, res.ok ? 'output' : 'error');
        } catch (err) {
          appendTerminalEntry(err instanceof Error ? err.message : String(err), 'error');
        }
        return;
      }

      // Browser/Vite dev mode -> execute via local Express Git Bash / OS shell bridge
      try {
        const resp = await fetch('/api/terminal/exec', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ command: shellCmd, cwd: effectiveDiskCwd }),
        });
        const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
        if (resp.ok && ct.includes('application/json')) {
          const data = (await resp.json()) as {
            ok: boolean;
            exitCode: number;
            stdout: string;
            stderr: string;
          };
          const out = [data.stdout?.trimEnd(), data.stderr?.trimEnd()].filter(Boolean).join('\n');
          appendTerminalEntry(
            out || `(done · exit ${data.exitCode})`,
            data.ok ? 'output' : 'error'
          );
          // Refresh Git branch in prompt after git commands (e.g. git init / checkout)
          if (verb === 'git') {
            const qs = effectiveDiskCwd ? `?cwd=${encodeURIComponent(effectiveDiskCwd)}` : '';
            void fetch(`/api/terminal/profile${qs}`)
              .then(async (r) => (r.ok ? (await r.json()) as Partial<TerminalProfileInfo> : null))
              .then((p) => {
                if (!p) return;
                setTerminalProfile((prev) => ({
                  ...prev,
                  gitBranch: p.gitBranch ?? prev.gitBranch,
                  ohMyPosh: p.ohMyPosh ?? prev.ohMyPosh,
                }));
              })
              .catch(() => {});
          }
          return;
        }
      } catch {
        // fall through to unknown command message
      }

      appendTerminalEntry(`Unknown command: "${verb}". Type "help" for available commands.`, 'error');
    },
    [
      appendTerminalEntry,
      executeCommandRef,
      files,
      activeFile,
      activeDatabase,
      sqlDialect,
      terminalCwd,
      terminalProfile,
      workspaceRootPath,
      activePythonEnv,
      runQuickSql,
      runPythonFileAsync,
      setTestResultsById,
      showToast,
    ]
  );

    return {
    terminalOpen,
    setTerminalOpen,
    terminalTab,
    setTerminalTab,
    terminalEntries,
    setTerminalEntries,
    sqlResultSets,
    setSqlResultSets,
    isRunningPython,
    terminalCwd,
    terminalProfile,
    activePythonEnv,
    setActivePythonEnv,
    appendTerminalEntry,
    handleStopPython,
    runPythonFileAsync,
    runQuickSql,
    runActiveCodeFile,
    handleTerminalCommand,
  };
}
