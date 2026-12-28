/**
 * @file src/components/InteractiveTerminal.tsx
 * @description Multi-session interactive terminal panel supporting native Tauri xterm.js PTYs,
 * streaming web bash fallback, SQL result grids, split panes, bounded scrollback, and guaranteed
 * abort/session teardown on unmount or page unload.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  Copy,
  Database,
  Edit3,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  RotateCcw,
  Square,
  Table2,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  DatabaseConnection,
  FileWithPath,
  SqlDialect,
  TerminalSessionConfig,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { SQL_DIALECT_META, SqlResultSet } from '../utils/sqlEngine';
import { setAppConfig } from '../utils/appConfigStore';
import { isTauriRuntime } from '../utils/tauriBridge';
import { SqlResultGrid } from './SqlResultGrid';
import { TerminalOutputEntry } from '../features/terminal/TerminalOutputEntry';
import { XtermPtyPane } from '../features/terminal/XtermPtyPane';
import { MenuEntry } from './ui';
import {
  MAX_HISTORY_ENTRIES,
  MAX_SCROLLBACK_ENTRIES,
  PREFS_STORAGE_KEY,
  RuntimeSessionState,
  SESSION_COLORS,
  SESSIONS_STORAGE_KEY,
  TerminalEntry,
  appendScrollback,
  closeRemoteTerminalSession,
  formatShortCwd,
  loadSavedPrefs,
  loadSavedSessions,
  readSseStream,
  renderClickableTerminalLine,
} from '../features/terminal/terminalHelpers';
import { TerminalSessionsSidebar } from '../features/terminal/TerminalSessionsSidebar';

export type { TerminalEntry };

interface InteractiveTerminalProps {
  entries: TerminalEntry[];
  activeTab: 'console' | 'sql';
  onTabChange: (tab: 'console' | 'sql') => void;
  sqlResultSets: SqlResultSet[];
  activeDatabase: DatabaseConnection | null;
  sqlDialect: SqlDialect;
  isRunningPython: boolean;
  onStopPython: () => void;
  terminalCwd?: string;
  terminalProfile?: {
    user: string;
    host: string;
    shellLabel: string;
    gitBranch: string;
    bashrcExists: boolean;
    profileFiles?: string[];
    shellPath?: string;
  };
  activePythonEnvName?: string | null;
  onExecuteCommand: (rawCmd: string) => void;
  onRunQuickSql: (sql: string) => void;
  onJumpToFileLine: (filePathOrName: string, line1Based: number) => void;
  onOpenWorkspacePath?: (absPath: string) => Promise<void> | void;
  onAskMentorAboutError?: (errorText: string) => void;
  onClear: () => void;
  onClose: () => void;
  panelVisible?: boolean;
  files: FileWithPath[];
  palette: ThemePalette;
  fontFamily: string;
  fontSize?: number;
  onToast: (msg: string) => void;
}

export const InteractiveTerminal: React.FC<InteractiveTerminalProps> = ({
  entries: externalEntries,
  activeTab,
  onTabChange,
  sqlResultSets,
  activeDatabase,
  sqlDialect,
  isRunningPython,
  onStopPython,
  terminalCwd = '',
  terminalProfile,
  activePythonEnvName = null,
  onExecuteCommand,
  onRunQuickSql,
  onJumpToFileLine,
  onOpenWorkspacePath,
  onAskMentorAboutError,
  onClear,
  onClose,
  panelVisible = true,
  files,
  palette,
  fontFamily,
  fontSize = 13,
  onToast,
}) => {
  const initialPrefs = useRef(loadSavedPrefs()).current;
  const nativePtyMode = useRef(isTauriRuntime()).current;

  const [sessions, setSessions] = useState<TerminalSessionConfig[]>(loadSavedSessions);
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const list = loadSavedSessions();
    return list.some((s) => s.id === initialPrefs.activeSessionId)
      ? initialPrefs.activeSessionId
      : list[0].id;
  });
  const [splitSessionId, setSplitSessionId] = useState<string | null>(null);
  const [focusedPane, setFocusedPane] = useState<'primary' | 'split'>('primary');
  const [clearSignals, setClearSignals] = useState<Record<string, number>>({});
  const [restartSignals, setRestartSignals] = useState<Record<string, number>>({});
  const [ptyMetaMap, setPtyMetaMap] = useState<Record<string, { shellLabel: string; cwd: string }>>({});

  // Per-session independent runtime state (live entries, cwd, gitBranch, running, history)
  const [runtimeMap, setRuntimeMap] = useState<Record<string, RuntimeSessionState>>({});
  const abortMapRef = useRef<Record<string, AbortController | null>>({});
  const sessionsRef = useRef<TerminalSessionConfig[]>(sessions);
  sessionsRef.current = sessions;
  const openedRemoteSessionsRef = useRef<Set<string>>(new Set());

  // UI prefs (persisted to AppData)
  const [panelHeight, setPanelHeight] = useState<number>(initialPrefs.panelHeight);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isResizingHeight, setIsResizingHeight] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState<boolean>(initialPrefs.sessionsOpen);
  const [sessionsWidth, setSessionsWidth] = useState<number>(initialPrefs.sessionsWidth);
  const [isResizingSessions, setIsResizingSessions] = useState(false);

  // Input & rename / menu / color picker state
  const [input, setInput] = useState('');
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [sessionMenu, setSessionMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);
  const [colorPickerPos, setColorPickerPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [completions, setCompletions] = useState<string[]>([]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const autoScrollRef = useRef(true);
  const lastExternalCountRef = useRef(0);

  // Guaranteed teardown of active streams & remote backend shells on unmount or page reload/close
  useEffect(() => {
    const teardownAll = (useBeacon: boolean) => {
      for (const [id, ctrl] of Object.entries(abortMapRef.current)) {
        ctrl?.abort();
        abortMapRef.current[id] = null;
      }
      if (!nativePtyMode) {
        const ids = new Set<string>([
          ...openedRemoteSessionsRef.current,
          ...sessionsRef.current.filter((s) => s.shell !== 'sql').map((s) => s.id),
        ]);
        for (const id of ids) {
          closeRemoteTerminalSession(id, useBeacon);
        }
        openedRemoteSessionsRef.current.clear();
      }
    };
    const onBeforeUnload = () => teardownAll(true);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      teardownAll(false);
    };
  }, [nativePtyMode]);

  useEffect(() => {
    setAppConfig(SESSIONS_STORAGE_KEY, sessions);
  }, [sessions]);

  useEffect(() => {
    setAppConfig(PREFS_STORAGE_KEY, {
      activeSessionId,
      panelHeight,
      sessionsOpen,
      sessionsWidth,
    });
  }, [activeSessionId, panelHeight, sessionsOpen, sessionsWidth]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const activeRuntime: RuntimeSessionState = runtimeMap[activeSession.id] ?? {
    entries: [],
    cwd: activeSession.cwd || '',
    gitBranch: terminalProfile?.gitBranch || '',
    running: false,
    history: [],
  };

  // Forward IDE Python/SQL externalEntries smoothly into the primary session (bounded scrollback)
  useEffect(() => {
    if (externalEntries.length === 0) {
      if (lastExternalCountRef.current > 0) {
        lastExternalCountRef.current = 0;
        setRuntimeMap((prev) => {
          const cur = prev['sess_main'];
          if (!cur) return prev;
          return {
            ...prev,
            sess_main: { ...cur, entries: cur.entries.filter((e) => !e.id.startsWith('ext_')) },
          };
        });
      }
      return;
    }
    const primaryId = sessions[0]?.id ?? 'sess_main';
    setRuntimeMap((prev) => {
      const cur = prev[primaryId] ?? {
        entries: [],
        cwd: sessions[0]?.cwd || '',
        gitBranch: terminalProfile?.gitBranch || '',
        running: false,
        history: [],
      };
      const localOnly = cur.entries.filter((e) => !e.id.startsWith('ext_'));
      const mapped = externalEntries.map((e) => ({ ...e, id: `ext_${e.id}` }));
      return {
        ...prev,
        [primaryId]: { ...cur, entries: appendScrollback(localOnly, mapped) },
      };
    });
    lastExternalCountRef.current = externalEntries.length;
  }, [externalEntries, sessions, terminalProfile?.gitBranch]);

  const updateRuntime = useCallback(
    (sessionId: string, updater: (prev: RuntimeSessionState) => RuntimeSessionState) => {
      setRuntimeMap((prev) => {
        const cur: RuntimeSessionState = prev[sessionId] ?? {
          entries: [],
          cwd: '',
          gitBranch: '',
          running: false,
          history: [],
        };
        const next = updater(cur);
        const boundedEntries =
          next.entries.length > MAX_SCROLLBACK_ENTRIES
            ? next.entries.slice(next.entries.length - MAX_SCROLLBACK_ENTRIES)
            : next.entries;
        return { ...prev, [sessionId]: boundedEntries === next.entries ? next : { ...next, entries: boundedEntries } };
      });
    },
    []
  );

  useEffect(() => {
    if (activeTab === 'console' && scrollRef.current && autoScrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeRuntime.entries, activeTab, activeSession.id]);

  useEffect(() => {
    if (activeTab === 'console' && !renamingId && !colorPickerId) {
      window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    }
  }, [activeSession.id, activeTab, renamingId, colorPickerId]);

  useEffect(() => {
    if (renamingId) {
      window.requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [renamingId]);

  // Resize handlers
  const startHeightResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = isMaximized ? Math.round(window.innerHeight * 0.62) : panelHeight;
    setIsMaximized(false);
    setIsResizingHeight(true);
    const onMove = (ev: PointerEvent) => {
      const maxH = Math.max(260, Math.round(window.innerHeight * 0.78));
      setPanelHeight(Math.max(140, Math.min(maxH, startHeight + (startY - ev.clientY))));
    };
    const onUp = () => {
      setIsResizingHeight(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startSessionsResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = sessionsWidth;
      setIsResizingSessions(true);
      const onMove = (ev: PointerEvent) => {
        setSessionsWidth(Math.max(118, Math.min(340, startW + (ev.clientX - startX))));
      };
      const onUp = () => {
        setIsResizingSessions(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [sessionsWidth]
  );

  // Session CRUD
  const handleAddSession = useCallback(
    (shell: TerminalSessionConfig['shell'] = 'bash') => {
      const usedNums = sessionsRef.current.length + 1;
      const color = SESSION_COLORS[sessionsRef.current.length % SESSION_COLORS.length].hex;
      const id = `sess_${Date.now().toString(36)}_${usedNums}`;
      const name = shell === 'sql' ? `sql ${usedNums}` : shell === 'python' ? `python ${usedNums}` : `bash ${usedNums}`;
      const next: TerminalSessionConfig = { id, name, color, shell };
      setSessions((prev) => [...prev, next]);
      setActiveSessionId(id);
      if (shell === 'sql') onTabChange('sql');
      else onTabChange('console');
    },
    [onTabChange]
  );

  const handleDuplicateSession = (sourceId: string) => {
    const src = sessions.find((s) => s.id === sourceId);
    if (!src) return;
    const id = `sess_${Date.now().toString(36)}_dup`;
    setSessions((prev) => [
      ...prev,
      { id, name: `${src.name} copy`, color: src.color, shell: src.shell, cwd: runtimeMap[sourceId]?.cwd || src.cwd },
    ]);
    setActiveSessionId(id);
  };

  const handleCloseSession = useCallback(
    (id: string) => {
      if (sessionsRef.current.length <= 1) return;
      setSplitSessionId((prev) => {
        if (prev === id) {
          setFocusedPane('primary');
          return null;
        }
        return prev;
      });
      abortMapRef.current[id]?.abort();
      abortMapRef.current[id] = null;
      if (!nativePtyMode) {
        openedRemoteSessionsRef.current.delete(id);
        closeRemoteTerminalSession(id, false);
      }
      setSessions((prev) => {
        const filtered = prev.filter((s) => s.id !== id);
        if (activeSessionId === id && filtered.length > 0) {
          setActiveSessionId(filtered[filtered.length - 1].id);
        }
        return filtered;
      });
      setRuntimeMap((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setPtyMetaMap((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    },
    [activeSessionId, nativePtyMode]
  );

  const handleToggleSplitTerminal = () => {
    if (splitSessionId) {
      const closingId = splitSessionId;
      setSplitSessionId(null);
      setFocusedPane('primary');
      if (sessions.length > 1) handleCloseSession(closingId);
      return;
    }
    const usedNums = sessions.length + 1;
    const color = SESSION_COLORS[sessions.length % SESSION_COLORS.length].hex;
    const id = `sess_${Date.now().toString(36)}_split_${usedNums}`;
    const baseName = nativePtyMode ? (ptyMetaMap[activeSession.id]?.shellLabel || 'shell') : 'bash';
    setSessions((prev) => [
      ...prev,
      {
        id,
        name: `${baseName} ${usedNums}`,
        color,
        shell: activeSession.shell === 'sql' ? 'bash' : activeSession.shell,
        cwd: ptyMetaMap[activeSession.id]?.cwd || activeRuntime.cwd || terminalCwd || undefined,
      },
    ]);
    setSplitSessionId(id);
    setFocusedPane('split');
    onTabChange('console');
  };

  const commitRename = useCallback(() => {
    if (!renamingId) return;
    const cleaned = renameDraft.trim();
    if (cleaned) {
      setSessions((prev) => prev.map((s) => (s.id === renamingId ? { ...s, name: cleaned } : s)));
    }
    setRenamingId(null);
  }, [renamingId, renameDraft]);

  const handleSetSessionColor = useCallback((id: string, color: string) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, color } : s)));
    setColorPickerId(null);
  }, []);

  const handleClearSession = (sessionId: string) => {
    if (sessionId === sessions[0]?.id) onClear();
    setClearSignals((prev) => ({ ...prev, [sessionId]: (prev[sessionId] ?? 0) + 1 }));
    updateRuntime(sessionId, (prev) => ({ ...prev, entries: [] }));
  };

  const handleInterruptSession = async (sessionId: string) => {
    if (nativePtyMode) {
      setRestartSignals((prev) => ({ ...prev, [sessionId]: (prev[sessionId] ?? 0) + 1 }));
      return;
    }
    abortMapRef.current[sessionId]?.abort();
    abortMapRef.current[sessionId] = null;
    updateRuntime(sessionId, (prev) => ({
      ...prev,
      running: false,
      entries: appendScrollback(prev.entries, { id: `int_${Date.now()}`, kind: 'info', text: '^C' }),
    }));
    await fetch('/api/terminal/interrupt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    }).catch(() => {});
  };

  // Streaming Bash command runner backed by persistent server session
  const runInBashSession = async (sessionId: string, cmd: string) => {
    const outId = `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const controller = new AbortController();
    abortMapRef.current[sessionId] = controller;
    openedRemoteSessionsRef.current.add(sessionId);

    let accumulated = '';
    let hasErrorStream = false;
    let rafFlushId: number | null = null;
    const flushOutputChunk = () => {
      rafFlushId = null;
      const display = accumulated.replace(/\n$/, '');
      updateRuntime(sessionId, (prev) => {
        const exists = prev.entries.some((e) => e.id === outId);
        const nextEntries = exists
          ? prev.entries.map((e) => (e.id === outId ? { ...e, text: display } : e))
          : appendScrollback(prev.entries, { id: outId, kind: 'output', text: display });
        return { ...prev, entries: nextEntries };
      });
    };

    updateRuntime(sessionId, (prev) => ({
      ...prev,
      running: true,
      lastExitCode: undefined,
      entries: appendScrollback(prev.entries, {
        id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        kind: 'command',
        text: `$ ${cmd}`,
      }),
    }));
    autoScrollRef.current = true;

    try {
      const resp = await fetch('/api/terminal/exec-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, command: cmd, cwd: runtimeMap[sessionId]?.cwd || undefined }),
        signal: controller.signal,
      });

      if (!resp.ok || !resp.body) {
        onExecuteCommand(cmd);
        updateRuntime(sessionId, (prev) => ({ ...prev, running: false }));
        return;
      }

      await readSseStream(resp, (event, data) => {
        if (event === 'data') {
          const chunk = typeof data.chunk === 'string' ? data.chunk : '';
          if (!chunk) return;
          if (data.stream === 'stderr') hasErrorStream = true;
          accumulated += chunk;
          if (rafFlushId === null) rafFlushId = window.requestAnimationFrame(flushOutputChunk);
        } else if (event === 'done') {
          if (rafFlushId !== null) {
            window.cancelAnimationFrame(rafFlushId);
            rafFlushId = null;
          }
          const exitCode = typeof data.exitCode === 'number' ? data.exitCode : 0;
          const elapsedMs = typeof data.elapsedMs === 'number' ? data.elapsedMs : undefined;
          const nextCwd = typeof data.cwd === 'string' ? data.cwd : '';
          const gitBranch = typeof data.gitBranch === 'string' ? data.gitBranch : '';
          const finalDisplay = accumulated.replace(/\n$/, '');
          if (nextCwd) {
            setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, cwd: nextCwd } : s)));
          }
          updateRuntime(sessionId, (prev) => {
            const exists = prev.entries.some((e) => e.id === outId);
            const finalKind: TerminalEntry['kind'] =
              exitCode !== 0 && !finalDisplay.includes('\x1b')
                ? 'error'
                : hasErrorStream && exitCode !== 0
                  ? 'error'
                  : 'output';
            let entries = prev.entries;
            if (finalDisplay) {
              entries = exists
                ? prev.entries.map((e) => (e.id === outId ? { ...e, text: finalDisplay, kind: finalKind } : e))
                : appendScrollback(prev.entries, { id: outId, kind: finalKind, text: finalDisplay });
            } else if (exitCode !== 0) {
              entries = appendScrollback(prev.entries, { id: outId, kind: 'error', text: `exited with code ${exitCode}` });
            }
            return { ...prev, running: false, cwd: nextCwd || prev.cwd, gitBranch, lastElapsedMs: elapsedMs, lastExitCode: exitCode, entries };
          });
        }
      });
    } catch (err) {
      if (rafFlushId !== null) {
        window.cancelAnimationFrame(rafFlushId);
        rafFlushId = null;
      }
      if ((err as { name?: string })?.name === 'AbortError') return;
      updateRuntime(sessionId, (prev) => ({ ...prev, running: false }));
      onExecuteCommand(cmd);
    } finally {
      if (rafFlushId !== null) window.cancelAnimationFrame(rafFlushId);
      if (abortMapRef.current[sessionId] === controller) abortMapRef.current[sessionId] = null;
      updateRuntime(sessionId, (prev) => (prev.running ? { ...prev, running: false } : prev));
    }
  };

  const submitCommand = () => {
    const trimmed = input.trim();
    if (!trimmed) {
      updateRuntime(activeSession.id, (prev) => ({
        ...prev,
        entries: appendScrollback(prev.entries, { id: `nl_${Date.now()}`, kind: 'info', text: '' }),
      }));
      return;
    }

    setCompletions([]);
    setHistoryIdx(-1);
    setInput('');
    updateRuntime(activeSession.id, (prev) => ({
      ...prev,
      history: [trimmed, ...prev.history.filter((c) => c !== trimmed)].slice(0, MAX_HISTORY_ENTRIES),
    }));

    const verb = trimmed.toLowerCase().split(/\s+/)[0];
    if (verb === 'clear' || verb === 'cls') return handleClearSession(activeSession.id);
    if (verb === 'exit') return sessions.length > 1 ? handleCloseSession(activeSession.id) : onClose();

    if ((verb === 'mind' || verb === 'mindforge') && onOpenWorkspacePath) {
      const argMatch = trimmed.match(/^(?:mindforge|mind)(?:\s+(.*))?$/i);
      const rawArg = (argMatch?.[1] ?? '.').trim().replace(/^(['"])(.*)\1$/, '$2') || '.';
      const sid = activeSession.id;
      const fallbackCwd = runtimeMap[sid]?.cwd || terminalCwd;
      updateRuntime(sid, (prev) => ({
        ...prev,
        entries: appendScrollback(prev.entries, {
          id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'command',
          text: `$ ${trimmed}`,
        }),
      }));
      autoScrollRef.current = true;
      void (async () => {
        try {
          const resp = await fetch('/api/terminal/resolve-path', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: sid, target: rawArg, cwd: fallbackCwd }),
          });
          const data = (await resp.json().catch(() => null)) as { ok?: boolean; path?: string; error?: string } | null;
          if (!resp.ok || !data?.ok || !data.path) {
            updateRuntime(sid, (prev) => ({
              ...prev,
              entries: appendScrollback(prev.entries, {
                id: `err_${Date.now()}`,
                kind: 'error',
                text: `mind: ${data?.error || 'Could not resolve directory'}`,
              }),
            }));
            return;
          }
          await onOpenWorkspacePath(data.path);
          updateRuntime(sid, (prev) => ({
            ...prev,
            entries: appendScrollback(prev.entries, {
              id: `ok_${Date.now()}`,
              kind: 'info',
              text: `Opened workspace: ${data.path}`,
            }),
          }));
        } catch (err) {
          updateRuntime(sid, (prev) => ({
            ...prev,
            entries: appendScrollback(prev.entries, {
              id: `err_${Date.now()}`,
              kind: 'error',
              text: `mind: ${err instanceof Error ? err.message : 'Failed to open workspace'}`,
            }),
          }));
        }
      })();
      return;
    }

    if (
      trimmed.startsWith(':') ||
      ['sql', 'db', 'reset-db', 'conda', 'anaconda', 'mamba', 'py', 'help', '?'].includes(verb)
    ) {
      return onExecuteCommand(trimmed);
    }
    if (activeSession.shell === 'sql') return onRunQuickSql(trimmed);
    void runInBashSession(activeSession.id, trimmed);
  };

  const handleTabComplete = async () => {
    const parts = input.split(/(\s+)/);
    const last = parts[parts.length - 1] ?? '';
    if (!last) return;
    try {
      const resp = await fetch('/api/terminal/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: activeSession.id, partial: last, cwd: activeRuntime.cwd || undefined }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { matches?: Array<{ value: string; isDir: boolean }> };
        const matches = data.matches ?? [];
        if (matches.length === 1) {
          parts[parts.length - 1] = matches[0].value;
          setInput(parts.join(''));
          setCompletions([]);
          return;
        }
        if (matches.length > 1) return setCompletions(matches.map((m) => m.value));
      }
    } catch {
      // fall through to workspace file completion
    }
    const match = files.find(
      (f) => f.path.toLowerCase().startsWith(last.toLowerCase()) || f.name.toLowerCase().startsWith(last.toLowerCase())
    );
    if (match) {
      parts[parts.length - 1] = match.path;
      setInput(parts.join(''));
      setCompletions([]);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitCommand();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) {
      e.preventDefault();
      void handleInterruptSession(activeSession.id);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      handleClearSession(activeSession.id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (activeRuntime.history.length === 0) return;
      const nextIdx = Math.min(activeRuntime.history.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setInput(activeRuntime.history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setInput(activeRuntime.history[nextIdx]);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      void handleTabComplete();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setCompletions([]);
      inputRef.current?.blur();
      document.querySelector<HTMLElement>('[data-editor-input="true"], .cm-content, main textarea')?.focus({ preventScroll: true });
    }
  };

  const dialectMeta = SQL_DIALECT_META[activeDatabase?.dialect ?? sqlDialect];
  const totalSqlRows = useMemo(() => sqlResultSets.reduce((acc, s) => acc + s.rows.length, 0), [sqlResultSets]);
  const displayCwd = activeRuntime.cwd ? formatShortCwd(activeRuntime.cwd) : terminalCwd ? `~/${terminalCwd}` : '~';
  const displayBranch = activeRuntime.gitBranch || terminalProfile?.gitBranch || '';
  const profileSummary = terminalProfile?.profileFiles?.length
    ? `Loaded profile: ${terminalProfile.profileFiles.join(', ')}`
    : terminalProfile?.bashrcExists
      ? `Profile: ${terminalProfile.shellLabel} (ready)`
      : `Shell: ${terminalProfile?.shellLabel ?? 'bash'}`;

  const menuSession = sessionMenu ? sessions.find((s) => s.id === sessionMenu.id) ?? null : null;
  const sessionMenuItems: MenuEntry[] = menuSession
    ? [
        {
          id: 'rename',
          label: 'Rename Session',
          icon: <Edit3 className="h-3.5 w-3.5" />,
          onSelect: () => {
            setRenameDraft(menuSession.name);
            setRenamingId(menuSession.id);
          },
        },
        {
          id: 'color',
          label: 'Change Color…',
          icon: <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: menuSession.color }} />,
          onSelect: () => {
            setColorPickerPos({ x: sessionMenu?.x ?? 200, y: sessionMenu?.y ?? 200 });
            setColorPickerId(menuSession.id);
          },
        },
        {
          id: 'duplicate',
          label: 'Duplicate Session',
          icon: <Copy className="h-3.5 w-3.5" />,
          onSelect: () => handleDuplicateSession(menuSession.id),
        },
        { kind: 'separator', id: 'sep1' },
        {
          id: 'clear',
          label: 'Clear Output',
          icon: <Trash2 className="h-3.5 w-3.5" />,
          onSelect: () => handleClearSession(menuSession.id),
        },
        {
          id: 'restart',
          label: 'Restart Shell',
          icon: <RotateCcw className="h-3.5 w-3.5" />,
          onSelect: () => {
            void handleInterruptSession(menuSession.id);
            onToast(`Restarted ${menuSession.name}`);
          },
        },
        ...(sessions.length > 1
          ? [
              { kind: 'separator' as const, id: 'sep2' },
              {
                id: 'close',
                label: 'Kill & Close',
                icon: <X className="h-3.5 w-3.5" />,
                danger: true,
                onSelect: () => handleCloseSession(menuSession.id),
              },
            ]
          : []),
      ]
    : [];

  return (
    <div
      className="relative flex shrink-0 flex-col overflow-hidden"
      style={{
        height: isMaximized ? '62vh' : `${panelHeight}px`,
        backgroundColor: palette.bg,
        borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
      }}
    >
      <div
        onPointerDown={startHeightResize}
        onDoubleClick={() => {
          setIsMaximized(false);
          setPanelHeight(272);
        }}
        data-tooltip="Drag to resize (double-click to reset)"
        className="absolute inset-x-0 -top-[2px] z-10 h-[5px] cursor-ns-resize transition-colors hover:bg-white/10"
        style={{ backgroundColor: isResizingHeight ? hexWithAlpha(palette.accent, 0.55) : undefined }}
      />

      {/* Header bar */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 text-[11px] select-none"
        style={{ backgroundColor: palette.sidebarBg, borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
      >
        <div className="flex min-w-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setSessionsOpen((v) => !v)}
            data-tooltip={sessionsOpen ? 'Hide sessions' : 'Show sessions'}
            className="mr-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-white/[0.06]"
            style={{
              backgroundColor: sessionsOpen ? hexWithAlpha(palette.text, 0.06) : 'transparent',
              color: sessionsOpen ? palette.text : palette.muted,
            }}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onTabChange('console')}
            className="relative flex h-8 cursor-pointer items-center gap-1.5 px-2.5 font-medium transition-colors"
            style={{ color: activeTab === 'console' ? palette.text : palette.muted }}
          >
            <TerminalIcon className="h-3 w-3 opacity-80" style={{ color: activeTab === 'console' ? activeSession.color : palette.muted }} />
            <span className="truncate">{activeSession.name}</span>
            {activeTab === 'console' && (
              <span className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full" style={{ backgroundColor: activeSession.color }} />
            )}
          </button>

          <button
            type="button"
            onClick={() => onTabChange('sql')}
            className="relative flex h-8 cursor-pointer items-center gap-1.5 px-2.5 font-medium transition-colors"
            style={{ color: activeTab === 'sql' ? palette.text : palette.muted }}
          >
            <Table2 className="h-3 w-3 opacity-80" style={{ color: activeTab === 'sql' ? palette.accent : palette.muted }} />
            <span>SQL</span>
            {sqlResultSets.length > 0 && <span className="font-mono text-[10px] tabular-nums opacity-70">{totalSqlRows}</span>}
            {activeTab === 'sql' && (
              <span className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full" style={{ backgroundColor: palette.accent }} />
            )}
          </button>

          <span className="mx-2 hidden h-3 w-px sm:inline" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />
          <span className="hidden items-center gap-1.5 truncate font-mono text-[10.5px] sm:flex" style={{ color: hexWithAlpha(palette.muted, 0.85) }} title={profileSummary}>
            <span>{displayCwd}</span>
            {displayBranch && <span style={{ color: palette.accent, opacity: 0.85 }}>({displayBranch})</span>}
          </span>
          <span className="hidden items-center gap-1 pl-2 font-mono text-[10px] opacity-65 lg:flex" style={{ color: palette.muted }}>
            <Database className="h-2.5 w-2.5" style={{ color: dialectMeta.color }} />
            <span>{activeDatabase ? dialectMeta.shortLabel : dialectMeta.label}</span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!activeRuntime.running && activeRuntime.lastElapsedMs !== undefined && activeTab === 'console' && (
            <span
              className="mr-1 font-mono text-[10px] tabular-nums"
              style={{ color: activeRuntime.lastExitCode ? '#FB7185' : hexWithAlpha(palette.muted, 0.72) }}
            >
              {activeRuntime.lastExitCode ? `exit ${activeRuntime.lastExitCode} · ` : ''}
              {activeRuntime.lastElapsedMs < 1000 ? `${activeRuntime.lastElapsedMs}ms` : `${(activeRuntime.lastElapsedMs / 1000).toFixed(1)}s`}
            </span>
          )}
          {(activeRuntime.running || isRunningPython) && (
            <button
              type="button"
              onClick={() => {
                if (activeRuntime.running) void handleInterruptSession(activeSession.id);
                if (isRunningPython) onStopPython();
              }}
              className="flex cursor-pointer items-center gap-1 rounded-[4px] px-2 py-0.5 text-[10.5px] font-medium text-rose-300 transition-colors hover:bg-rose-500/20"
              style={{ backgroundColor: 'rgba(244, 63, 94, 0.14)' }}
              title="Stop running command (Ctrl+C)"
            >
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              <Square className="h-2 w-2 fill-current" />
              <span>Stop</span>
            </button>
          )}
          {activeTab === 'console' && nativePtyMode && (
            <button
              type="button"
              onClick={handleToggleSplitTerminal}
              data-tooltip={splitSessionId ? 'Close split terminal' : 'Split terminal'}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-white/[0.06]"
              style={{ color: splitSessionId ? palette.accent : palette.muted, opacity: splitSessionId ? 1 : 0.7 }}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button type="button" onClick={() => handleAddSession('bash')} data-tooltip="New shell session" className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-white/[0.06] hover:opacity-100" style={{ color: palette.muted }}>
            <Plus className="h-3.5 w-3.5" />
          </button>
          {activeTab === 'console' && (
            <button type="button" onClick={() => handleClearSession(activeSession.id)} data-tooltip="Clear output (Ctrl+L)" className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-white/[0.06] hover:opacity-100" style={{ color: palette.muted }}>
              <Trash2 className="h-3 w-3" />
            </button>
          )}
          <button type="button" onClick={() => setIsMaximized((m) => !m)} data-tooltip={isMaximized ? 'Restore height' : 'Maximize terminal'} className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-white/[0.06] hover:opacity-100" style={{ color: palette.muted }}>
            {isMaximized ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>
          <button type="button" onClick={onClose} data-tooltip="Close terminal (Ctrl+J)" className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-white/[0.06] hover:opacity-100" style={{ color: palette.muted }}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <TerminalSessionsSidebar
          sessions={sessions}
          activeSessionId={activeSession.id}
          runtimeMap={runtimeMap}
          palette={palette}
          sessionsOpen={sessionsOpen}
          sessionsWidth={sessionsWidth}
          isResizingSessions={isResizingSessions}
          onStartResize={startSessionsResize}
          onResetWidth={() => setSessionsWidth(184)}
          onAddSession={handleAddSession}
          onSelectSession={(sess) => {
            setActiveSessionId(sess.id);
            onTabChange(sess.shell === 'sql' ? 'sql' : 'console');
          }}
          onCloseSession={handleCloseSession}
          renamingId={renamingId}
          renameDraft={renameDraft}
          renameInputRef={renameInputRef}
          onStartRename={(sess) => {
            setRenameDraft(sess.name);
            setRenamingId(sess.id);
          }}
          onRenameDraftChange={setRenameDraft}
          onCommitRename={commitRename}
          onCancelRename={() => setRenamingId(null)}
          sessionMenu={sessionMenu}
          menuSession={menuSession}
          sessionMenuItems={sessionMenuItems}
          onOpenSessionMenu={setSessionMenu}
          onCloseSessionMenu={() => setSessionMenu(null)}
          colorPickerId={colorPickerId}
          colorPickerPos={colorPickerPos}
          onToggleColorPicker={(id, pos) => {
            setColorPickerPos(pos);
            setColorPickerId((prev) => (prev === id ? null : id));
          }}
          onCloseColorPicker={() => setColorPickerId(null)}
          onSetSessionColor={handleSetSessionColor}
        />

        {activeTab === 'sql' ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <SqlResultGrid resultSets={sqlResultSets} activeDatabase={activeDatabase} sqlDialect={sqlDialect} palette={palette} onRunQuickQuery={onRunQuickSql} onToast={onToast} />
          </div>
        ) : nativePtyMode ? (
          <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            {sessions.filter((s) => s.shell !== 'sql').map((sess) => {
              const isPrimaryVisible = sess.id === activeSession.id;
              const isSplitVisible = Boolean(splitSessionId && sess.id === splitSessionId && splitSessionId !== activeSession.id);
              const isVisible = isPrimaryVisible || isSplitVisible;
              const isFocused = isSplitVisible ? focusedPane === 'split' : isPrimaryVisible && focusedPane === 'primary';
              return (
                <div
                  key={sess.id}
                  className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                  style={{
                    display: isVisible ? 'flex' : 'none',
                    order: isSplitVisible ? 2 : 1,
                    borderLeft: isSplitVisible ? `1px solid ${hexWithAlpha(palette.border, 0.42)}` : undefined,
                  }}
                >
                  <XtermPtyPane
                    sessionKey={sess.id}
                    cwd={sess.cwd || terminalCwd || undefined}
                    shell={sess.shell}
                    palette={palette}
                    fontFamily={fontFamily}
                    fontSize={fontSize}
                    visible={panelVisible && isVisible}
                    focused={panelVisible && isFocused}
                    clearSignal={clearSignals[sess.id] ?? 0}
                    restartSignal={restartSignals[sess.id] ?? 0}
                    onFocus={() => {
                      if (isSplitVisible) setFocusedPane('split');
                      else {
                        setFocusedPane('primary');
                        setActiveSessionId(sess.id);
                      }
                    }}
                    onShellMeta={(meta) => {
                      setPtyMetaMap((prev) => ({ ...prev, [sess.id]: meta }));
                      if (meta.cwd) updateRuntime(sess.id, (prev) => ({ ...prev, cwd: meta.cwd }));
                    }}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            onClick={() => {
              if (!window.getSelection()?.toString()) inputRef.current?.focus();
            }}
          >
            <div
              ref={scrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                autoScrollRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 42;
              }}
              className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2 text-[12px] leading-relaxed"
              style={{ fontFamily: `"${fontFamily}", monospace` }}
            >
              {activeRuntime.entries.length === 0 ? (
                <div className="flex h-full items-start pt-1 text-[11.5px]" style={{ color: hexWithAlpha(palette.muted, 0.72) }}>
                  <span>
                    Ready in <span style={{ color: hexWithAlpha(palette.text, 0.85) }}>{displayCwd}</span>
                    {displayBranch && <> · <span style={{ color: palette.accent }}>{displayBranch}</span></>}
                    {' '}— {terminalProfile?.shellLabel ?? 'bash'}
                  </span>
                </div>
              ) : (
                activeRuntime.entries.map((entry) => (
                  <TerminalOutputEntry
                    key={entry.id}
                    entry={entry}
                    palette={palette}
                    renderClickableLine={(line) => renderClickableTerminalLine(line, onJumpToFileLine, palette.accent)}
                    onJumpToFileLine={onJumpToFileLine}
                    onAskMentorAboutError={onAskMentorAboutError}
                    onExecuteCommand={(cmd) => {
                      void runInBashSession(activeSession.id, cmd);
                    }}
                    onToast={onToast}
                  />
                ))
              )}
            </div>

            {completions.length > 0 && (
              <div
                className="flex shrink-0 flex-wrap gap-x-3 gap-y-0.5 px-3.5 py-1.5 font-mono text-[11px]"
                style={{ backgroundColor: palette.sidebarBg, borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}`, color: palette.text }}
              >
                {completions.slice(0, 12).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const parts = input.split(/(\s+)/);
                      parts[parts.length - 1] = c;
                      setInput(parts.join(''));
                      setCompletions([]);
                      inputRef.current?.focus();
                    }}
                    className="cursor-pointer hover:underline"
                    style={{ color: c.endsWith('/') ? palette.accent : palette.text }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}

            <div
              className="flex shrink-0 items-center gap-2 px-3.5 py-2 text-[12px]"
              style={{ backgroundColor: hexWithAlpha(palette.sidebarBg, 0.52), borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}`, fontFamily: `"${fontFamily}", monospace` }}
            >
              <span className="flex shrink-0 items-center gap-1.5 select-none text-[11.5px]" title={profileSummary}>
                {activePythonEnvName && <span style={{ color: palette.muted }}>({activePythonEnvName})</span>}
                <span className="max-w-[160px] truncate" style={{ color: hexWithAlpha(palette.muted, 0.9) }}>{displayCwd}</span>
                {displayBranch && <span className="hidden text-[11px] sm:inline" style={{ color: hexWithAlpha(palette.accent, 0.85) }}>{displayBranch}</span>}
                <span className="font-semibold" style={{ color: activeRuntime.running ? palette.muted : activeSession.color }}>
                  {activeRuntime.running ? '⋯' : '❯'}
                </span>
              </span>
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (completions.length > 0) setCompletions([]);
                }}
                onKeyDown={handleKeyDown}
                placeholder={activeRuntime.running ? 'Running… (Ctrl+C to stop)' : 'Run a command…'}
                className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:opacity-35"
                style={{ color: palette.text }}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
              />
              <span className="hidden shrink-0 font-mono text-[10px] opacity-40 md:inline" style={{ color: palette.muted }}>
                Tab · ↑↓ · ^L
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
