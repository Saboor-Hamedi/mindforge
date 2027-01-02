import { useCallback, useEffect, useRef, useState } from 'react';
import { getAppConfig } from '../utils/appConfigStore';
import { DatabaseConnection, FileWithPath, SqlDialect } from '../types';
import { TerminalEntry } from '../components/InteractiveTerminal';
import { cancelActivePythonRun, runPythonInWorker } from '../utils/workerClient';
import { executeLiveSqlQuery, runSqlScript } from '../utils/sqlEngine';
import { TestRunResult } from '../utils/testRunner';
import {
  isTauriRuntime,
  joinDiskPath,
  openHtmlInBrowser,
  PythonEnvInfo,
  runRealPythonScript,
  stopRealPythonScript,
  streamRealPythonScript,
  tauriRunShellCommand,
} from '../utils/tauriBridge';
import { buildRunCommandForShell, dispatchToLivePty } from '../features/terminal/ptyCommandBus';
import {
  DEFAULT_TERMINAL_PROFILE,
  executeInlineJsTs,
  fetchTerminalProfile,
  type TerminalProfileInfo,
  tryHandleVirtualTerminalCommand,
} from './terminalRunnerHelpers';

export type { TerminalProfileInfo };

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
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [isRunningPython, setIsRunningPython] = useState(false);
  const [terminalCwd, setTerminalCwd] = useState<string>('');
  const [terminalProfile, setTerminalProfile] = useState<TerminalProfileInfo>(DEFAULT_TERMINAL_PROFILE);
  const [activePythonEnv, setActivePythonEnv] = useState<PythonEnvInfo | null>(() =>
    getAppConfig<PythonEnvInfo | null>('mindforge_active_python_env_v1', null)
  );
  const activeRunIdRef = useRef<string | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    void fetchTerminalProfile(workspaceRootPath).then((data) => {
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
    });
    return () => {
      alive = false;
    };
  }, [workspaceRootPath]);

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
    void stopRealPythonScript(runId ?? undefined);
    cancelActivePythonRun();
    setIsRunningPython(false);
    appendTerminalEntry('■ Process stopped by user.', 'info');
    showToast('Python process stopped');
  }, [appendTerminalEntry, showToast]);

  const runPythonFileAsync = useCallback(
    async (source: string, filePath: string) => {
      if (activeRunIdRef.current || activeAbortRef.current) {
        const prevId = activeRunIdRef.current;
        activeAbortRef.current?.abort();
        activeAbortRef.current = null;
        activeRunIdRef.current = null;
        if (prevId) void stopRealPythonScript(prevId);
      }

      setTerminalOpen(true);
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

          setTerminalEntries((prev) => prev.filter((e) => e.id !== entryId));
        }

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
    },
    [activeDatabase, sqlDialect, sqlAutoLimit, appendTerminalEntry]
  );

  const runActiveCodeFile = useCallback(() => {
    if (!activeFile) {
      setTerminalOpen(true);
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
      appendTerminalEntry(`▶ Sourced ${activeFile.path} into live IDE configuration.`, 'info');
      return;
    }
    if (activeFile.language !== 'javascript' && activeFile.language !== 'typescript') {
      appendTerminalEntry('Open a .py, .sql, .js, .ts, or .lua file to execute it.', 'info');
      return;
    }
    const res = executeInlineJsTs(activeFile);
    appendTerminalEntry(res.text, res.kind);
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

      const handled = await tryHandleVirtualTerminalCommand({
        verb,
        rest,
        arg,
        files,
        activeFile,
        activeDatabase,
        sqlDialect,
        terminalCwd,
        setTerminalCwd,
        terminalProfile,
        workspaceRootPath,
        activePythonEnv,
        setActivePythonEnv,
        setTerminalEntries,
        appendTerminalEntry,
        runQuickSql,
        runPythonFileAsync,
        setTestResultsById,
        showToast,
      });
      if (handled) return;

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
          if (verb === 'git') {
            void fetchTerminalProfile(effectiveDiskCwd).then((p) => {
              if (!p) return;
              setTerminalProfile((prev) => ({
                ...prev,
                gitBranch: p.gitBranch ?? prev.gitBranch,
                ohMyPosh: p.ohMyPosh ?? prev.ohMyPosh,
              }));
            });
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
    terminalEntries,
    setTerminalEntries,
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
