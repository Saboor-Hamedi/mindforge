/**
 * @file src/components/InteractiveTerminal.tsx
 * @description Multi-session interactive terminal panel supporting native Tauri xterm.js PTYs,
 * VS Code-style shell profiles (PowerShell, Git Bash, CMD, WSL, Zsh, Bash, Fish), default
 * profile management, clean profile reset, background execution, SQL result grids, and split panes.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { GripVertical } from 'lucide-react';
import {
  DatabaseConnection,
  FileWithPath,
  SqlDialect,
  TerminalSessionConfig,
  TerminalShellProfile,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { SQL_DIALECT_META, SqlResultSet } from '../utils/sqlEngine';
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import { requestConfirmDialog } from '../utils/confirmDialog';
import { isTauriRuntime } from '../utils/tauriBridge';
import { SqlResultGrid } from './SqlResultGrid';
import { TerminalOutputEntry } from '../features/terminal/TerminalOutputEntry';
import { TerminalHeaderBar } from '../features/terminal/TerminalHeaderBar';
import { TerminalPromptBar } from '../features/terminal/TerminalPromptBar';
import { XtermPtyPane, type XtermRestartRequest } from '../features/terminal/XtermPtyPane';
import { MenuEntry } from './ui';
import {
  DEFAULT_SESSIONS,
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
  renderClickableTerminalLine,
} from '../features/terminal/terminalHelpers';
import { TerminalSessionsSidebar } from '../features/terminal/TerminalSessionsSidebar';
import {
  buildTerminalSessionMenuItems,
  resolveAndOpenWorkspaceFromTerminal,
} from '../features/terminal/terminalSessionMenu';
import {
  fetchShellProfiles,
  getFallbackProfiles,
  loadDefaultProfileId,
  resolveEffectiveDefaultProfile,
  saveDefaultProfileId,
} from '../features/terminal/terminalProfiles';
import { useWebTerminalStream } from '../features/terminal/useWebTerminalStream';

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
  onKillAllTerminals?: () => void;
  onOpenTerminalSettings?: () => void;
  panelVisible?: boolean;
  files: FileWithPath[];
  palette: ThemePalette;
  fontFamily: string;
  fontSize?: number;
  cursorStyle?: 'block' | 'bar' | 'underline';
  cursorBlink?: boolean;
  scrollback?: number;
  confirmKillAll?: boolean;
  onConfirmKillAllChange?: (next: boolean) => void;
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
  onKillAllTerminals,
  onOpenTerminalSettings,
  panelVisible = true,
  files,
  palette,
  fontFamily,
  fontSize = 13,
  cursorStyle = 'block',
  cursorBlink = true,
  scrollback = 10000,
  confirmKillAll = true,
  onConfirmKillAllChange,
  onToast,
}) => {
  const initialPrefs = useRef(loadSavedPrefs()).current;
  const nativePtyMode = useRef(isTauriRuntime()).current;

  const [profiles, setProfiles] = useState<TerminalShellProfile[]>(getFallbackProfiles);
  const [savedDefaultProfileId, setSavedDefaultProfileId] = useState<string | null>(loadDefaultProfileId);
  const [sessions, setSessions] = useState<TerminalSessionConfig[]>(loadSavedSessions);
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const list = loadSavedSessions();
    return list.some((s) => s.id === initialPrefs.activeSessionId)
      ? initialPrefs.activeSessionId
      : list[0].id;
  });
  const [splitSessionId, setSplitSessionId] = useState<string | null>(null);
  const [splitRatio, setSplitRatio] = useState<number>(0.5);
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const [focusedPane, setFocusedPane] = useState<'primary' | 'split'>('primary');
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const [clearSignals, setClearSignals] = useState<Record<string, number>>({});
  const [searchSignals, setSearchSignals] = useState<Record<string, number>>({});
  const [restartRequests, setRestartRequests] = useState<Record<string, XtermRestartRequest>>({});
  const [ptyMetaMap, setPtyMetaMap] = useState<Record<string, { shellLabel: string; profileId: string; cwd: string }>>({});
  const [unreadActivityMap, setUnreadActivityMap] = useState<Record<string, boolean>>({});

  // Per-session independent runtime state
  const [runtimeMap, setRuntimeMap] = useState<Record<string, RuntimeSessionState>>({});
  const runtimeMapRef = useRef(runtimeMap);
  runtimeMapRef.current = runtimeMap;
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

  // Auto-detect all installed shells on mount & stay synced with Settings -> Terminal
  useEffect(() => {
    let alive = true;
    void fetchShellProfiles(false).then((detected) => {
      if (alive && detected.length > 0) setProfiles(detected);
    });
    const onDefaultChanged = (ev: Event) => {
      const nextId = (ev as CustomEvent<string | null>).detail ?? null;
      setSavedDefaultProfileId(nextId);
    };
    window.addEventListener('mindforge:terminal-default-profile-changed', onDefaultChanged);
    return () => {
      alive = false;
      window.removeEventListener('mindforge:terminal-default-profile-changed', onDefaultChanged);
    };
  }, []);

  const effectiveDefaultProfile = useMemo(
    () => resolveEffectiveDefaultProfile(profiles, savedDefaultProfileId),
    [profiles, savedDefaultProfileId]
  );

  // Guaranteed teardown on unmount or page unload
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
        for (const id of ids) closeRemoteTerminalSession(id, useBeacon);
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

  // Clear unread background badge when switching to a session
  useEffect(() => {
    setUnreadActivityMap((prev) => {
      if (!prev[activeSession.id]) return prev;
      const next = { ...prev };
      delete next[activeSession.id];
      return next;
    });
  }, [activeSession.id]);

  // Forward IDE Python/SQL externalEntries into the primary session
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
        return {
          ...prev,
          [sessionId]: boundedEntries === next.entries ? next : { ...next, entries: boundedEntries },
        };
      });
    },
    []
  );

  const { runInBashSession } = useWebTerminalStream({
    runtimeMapRef,
    abortMapRef,
    openedRemoteSessionsRef,
    autoScrollRef,
    setSessions,
    updateRuntime,
    onExecuteCommand,
  });

  useEffect(() => {
    if (activeTab === 'console' && scrollRef.current && autoScrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeRuntime.entries, activeTab, activeSession.id]);

  useEffect(() => {
    if (activeTab === 'console' && !renamingId && !colorPickerId && !nativePtyMode) {
      window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 16);
    }
  }, [activeSession.id, activeTab, renamingId, colorPickerId, nativePtyMode]);

  useEffect(() => {
    if (renamingId) {
      window.setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 16);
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

  const startSplitResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    setIsResizingSplit(true);
    const onMove = (ev: PointerEvent) => {
      const nextRatio = (ev.clientX - rect.left) / rect.width;
      setSplitRatio(Math.max(0.2, Math.min(0.8, nextRatio)));
    };
    const onUp = () => {
      setIsResizingSplit(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  // Profile & Session CRUD
  const handleLaunchProfile = useCallback(
    (profile: TerminalShellProfile) => {
      const num = sessionsRef.current.length + 1;
      const color = SESSION_COLORS[sessionsRef.current.length % SESSION_COLORS.length].hex;
      const id = `sess_${Date.now().toString(36)}_${num}`;
      const next: TerminalSessionConfig = {
        id,
        name: `${profile.id} ${num}`,
        color,
        shell: profile.id,
        profileId: profile.id,
      };
      setSessions((prev) => [...prev, next]);
      setActiveSessionId(id);
      onTabChange('console');
    },
    [onTabChange]
  );

  const handleAddDefaultSession = useCallback(() => {
    if (effectiveDefaultProfile) {
      handleLaunchProfile(effectiveDefaultProfile);
      return;
    }
    const num = sessionsRef.current.length + 1;
    const color = SESSION_COLORS[sessionsRef.current.length % SESSION_COLORS.length].hex;
    const id = `sess_${Date.now().toString(36)}_${num}`;
    setSessions((prev) => [...prev, { id, name: `shell ${num}`, color, shell: 'bash' }]);
    setActiveSessionId(id);
    onTabChange('console');
  }, [effectiveDefaultProfile, handleLaunchProfile, onTabChange]);

  const handleNewSqlSession = useCallback(() => {
    const num = sessionsRef.current.length + 1;
    const color = SESSION_COLORS[sessionsRef.current.length % SESSION_COLORS.length].hex;
    const id = `sess_${Date.now().toString(36)}_sql_${num}`;
    setSessions((prev) => [...prev, { id, name: `sql ${num}`, color, shell: 'sql', profileId: 'sql' }]);
    setActiveSessionId(id);
    onTabChange('sql');
  }, [onTabChange]);

  const handleSetDefaultProfile = useCallback(
    (profile: TerminalShellProfile) => {
      saveDefaultProfileId(profile.id);
      setSavedDefaultProfileId(profile.id);
      onToast(`Default terminal profile set to ${profile.name}`);
    },
    [onToast]
  );

  const handleResetDefaultProfile = useCallback(() => {
    saveDefaultProfileId(null);
    setSavedDefaultProfileId(null);
    onToast('Default terminal profile reset to system auto-detect');
  }, [onToast]);

  const handleRefreshProfiles = useCallback(() => {
    void fetchShellProfiles(true).then((detected) => {
      setProfiles(detected);
      onToast(`Detected ${detected.length} shell profile${detected.length === 1 ? '' : 's'}`);
    });
  }, [onToast]);

  const handleDuplicateSession = (sourceId: string) => {
    const src = sessions.find((s) => s.id === sourceId);
    if (!src) return;
    const id = `sess_${Date.now().toString(36)}_dup`;
    setSessions((prev) => [
      ...prev,
      {
        id,
        name: `${src.name} copy`,
        color: src.color,
        shell: src.shell,
        profileId: src.profileId,
        cwd: ptyMetaMap[sourceId]?.cwd || runtimeMap[sourceId]?.cwd || src.cwd,
      },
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
      setUnreadActivityMap((prev) => {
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
    const num = sessions.length + 1;
    const color = SESSION_COLORS[sessions.length % SESSION_COLORS.length].hex;
    const id = `sess_${Date.now().toString(36)}_split_${num}`;
    const profId = effectiveDefaultProfile?.id || ptyMetaMap[activeSession.id]?.profileId || 'bash';
    setSessions((prev) => [
      ...prev,
      {
        id,
        name: `${profId} ${num}`,
        color,
        shell: profId,
        profileId: profId,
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

  const handleKillAllTerminals = useCallback(async () => {
    const count = sessionsRef.current.length;
    if (confirmKillAll) {
      const confirmed = await requestConfirmDialog({
        title: 'Kill All Terminals',
        subtitle: `${count} active session${count === 1 ? '' : 's'}`,
        message: `Terminate all ${count} open terminal session${count === 1 ? '' : 's'} and stop any running processes?`,
        confirmLabel: 'Kill All',
        cancelLabel: 'Cancel',
        destructive: true,
        dontAskAgainLabel: 'Never ask me again',
        dontAskAgainConfigKey: 'mindforge_terminal_skip_kill_all_confirm_v1',
      });
      if (!confirmed) return;
      if (getAppConfig<boolean>('mindforge_terminal_skip_kill_all_confirm_v1', false)) {
        onConfirmKillAllChange?.(false);
      }
    }

    for (const [id, ctrl] of Object.entries(abortMapRef.current)) {
      ctrl?.abort();
      abortMapRef.current[id] = null;
    }
    if (isRunningPython) onStopPython();

    if (nativePtyMode) {
      await invoke('pty_kill_all').catch(() => {});
    } else {
      const ids = new Set<string>([
        ...openedRemoteSessionsRef.current,
        ...sessionsRef.current.filter((s) => s.shell !== 'sql').map((s) => s.id),
      ]);
      for (const id of ids) closeRemoteTerminalSession(id, false);
      openedRemoteSessionsRef.current.clear();
    }

    setSplitSessionId(null);
    setFocusedPane('primary');
    setRuntimeMap({});
    setPtyMetaMap({});
    setUnreadActivityMap({});
    setSessions(DEFAULT_SESSIONS);
    setActiveSessionId(DEFAULT_SESSIONS[0].id);
    setAppConfig(SESSIONS_STORAGE_KEY, DEFAULT_SESSIONS);
    onClear();
    onToast(`Killed all ${count} terminal session${count === 1 ? '' : 's'}`);
    if (onKillAllTerminals) onKillAllTerminals();
    else onClose();
  }, [confirmKillAll, isRunningPython, nativePtyMode, onClear, onClose, onConfirmKillAllChange, onKillAllTerminals, onStopPython, onToast]);

  const handleRestartSession = useCallback(
    async (sessionId: string, opts?: { cleanProfile?: boolean; profileId?: string }) => {
      if (nativePtyMode) {
        setRestartRequests((prev) => ({
          ...prev,
          [sessionId]: {
            seq: (prev[sessionId]?.seq ?? 0) + 1,
            cleanProfile: Boolean(opts?.cleanProfile),
            profileId: opts?.profileId,
          },
        }));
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
    },
    [nativePtyMode, updateRuntime]
  );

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
      void resolveAndOpenWorkspaceFromTerminal({
        sessionId: sid,
        target: rawArg,
        cwd: fallbackCwd,
        onOpenWorkspacePath,
      }).then((result) => {
        updateRuntime(sid, (prev) => ({
          ...prev,
          entries: appendScrollback(
            prev.entries,
            result.ok
              ? { id: `ok_${Date.now()}`, kind: 'info', text: `Opened workspace: ${result.path}` }
              : { id: `err_${Date.now()}`, kind: 'error', text: `mind: ${result.error}` }
          ),
        }));
      });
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
      // fall through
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
      void handleRestartSession(activeSession.id);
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
      : `Shell: ${ptyMetaMap[activeSession.id]?.shellLabel ?? effectiveDefaultProfile?.name ?? terminalProfile?.shellLabel ?? 'shell'}`;

  const ptyProfileMap = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(ptyMetaMap)) out[k] = v.profileId || v.shellLabel;
    return out;
  }, [ptyMetaMap]);

  const menuSession = sessionMenu ? sessions.find((s) => s.id === sessionMenu.id) ?? null : null;
  const sessionMenuItems: MenuEntry[] = buildTerminalSessionMenuItems({
    menuSession,
    menuPoint: sessionMenu,
    totalSessions: sessions.length,
    nativePtyMode,
    onStartRename: (sess) => {
      setRenameDraft(sess.name);
      setRenamingId(sess.id);
    },
    onOpenColorPicker: (id, pos) => {
      setColorPickerPos(pos);
      setColorPickerId(id);
    },
    onDuplicate: handleDuplicateSession,
    onClear: handleClearSession,
    onRestart: (sess) => {
      void handleRestartSession(sess.id);
      onToast(`Restarted ${sess.name}`);
    },
    onResetProfileClean: (sess) => {
      void handleRestartSession(sess.id, { cleanProfile: true });
      onToast(`Reset ${sess.name} with clean shell profile`);
    },
    onClose: handleCloseSession,
  });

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
        className="absolute inset-x-0 -top-[2px] z-10 h-[5px] cursor-ns-resize transition-colors hover:bg-[var(--mf-hover-strong)]"
        style={{ backgroundColor: isResizingHeight ? hexWithAlpha(palette.accent, 0.55) : undefined }}
      />

      <TerminalHeaderBar
        palette={palette}
        sessionsOpen={sessionsOpen}
        onToggleSessions={() => setSessionsOpen((v) => !v)}
        activeTab={activeTab}
        onTabChange={onTabChange}
        activeSession={activeSession}
        activeProfileId={ptyMetaMap[activeSession.id]?.profileId || activeSession.profileId}
        activeRuntime={activeRuntime}
        sqlResultCount={sqlResultSets.length}
        totalSqlRows={totalSqlRows}
        displayCwd={displayCwd}
        displayBranch={displayBranch}
        profileSummary={profileSummary}
        activeDatabase={activeDatabase}
        dialectColor={dialectMeta.color}
        dialectLabel={dialectMeta.label}
        dialectShortLabel={dialectMeta.shortLabel}
        isRunningPython={isRunningPython}
        onStopActive={() => {
          if (activeRuntime.running) void handleRestartSession(activeSession.id);
          if (isRunningPython) onStopPython();
        }}
        nativePtyMode={nativePtyMode}
        splitSessionId={splitSessionId}
        onToggleSplitTerminal={handleToggleSplitTerminal}
        profiles={profiles}
        defaultProfile={effectiveDefaultProfile}
        savedDefaultProfileId={savedDefaultProfileId}
        onAddDefaultSession={handleAddDefaultSession}
        onLaunchProfile={handleLaunchProfile}
        onSetDefaultProfile={handleSetDefaultProfile}
        onResetDefaultProfile={handleResetDefaultProfile}
        onResetActiveProfileClean={() => {
          void handleRestartSession(activeSession.id, { cleanProfile: true });
          onToast(`Reset ${activeSession.name} with clean shell profile`);
        }}
        onRefreshProfiles={handleRefreshProfiles}
        onNewSqlSession={handleNewSqlSession}
        onOpenTerminalSettings={onOpenTerminalSettings}
        onOpenSearch={() => {
          const targetId = focusedPane === 'split' && splitSessionId ? splitSessionId : activeSession.id;
          setSearchSignals((prev) => ({ ...prev, [targetId]: (prev[targetId] ?? 0) + 1 }));
        }}
        onClearSession={() => handleClearSession(activeSession.id)}
        onKillAllTerminals={() => void handleKillAllTerminals()}
        sessionCount={sessions.length}
        isMaximized={isMaximized}
        onToggleMaximized={() => setIsMaximized((m) => !m)}
        onClose={onClose}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <TerminalSessionsSidebar
          sessions={sessions}
          activeSessionId={activeSession.id}
          runtimeMap={runtimeMap}
          ptyProfileMap={ptyProfileMap}
          unreadActivityMap={unreadActivityMap}
          palette={palette}
          sessionsOpen={sessionsOpen}
          sessionsWidth={sessionsWidth}
          isResizingSessions={isResizingSessions}
          onStartResize={startSessionsResize}
          onResetWidth={() => setSessionsWidth(184)}
          onAddDefaultSession={handleAddDefaultSession}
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
          <div ref={splitContainerRef} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            {(() => {
              const hasSplit = Boolean(splitSessionId && splitSessionId !== activeSession.id);
              return (
                <>
                  {sessions.filter((s) => s.shell !== 'sql').map((sess) => {
                    const isPrimaryVisible = sess.id === activeSession.id;
                    const isSplitVisible = Boolean(hasSplit && sess.id === splitSessionId);
                    const isVisible = isPrimaryVisible || isSplitVisible;
                    const isFocused = isSplitVisible ? focusedPane === 'split' : isPrimaryVisible && focusedPane === 'primary';
                    const resolvedShell = sess.profileId || (sess.id === 'sess_main' && savedDefaultProfileId ? savedDefaultProfileId : sess.shell);
                    return (
                      <div
                        key={sess.id}
                        className="relative flex min-h-0 min-w-0 flex-col overflow-hidden"
                        style={{
                          display: isVisible ? 'flex' : 'none',
                          order: isSplitVisible ? 3 : 1,
                          flex: hasSplit
                            ? isPrimaryVisible
                              ? `0 0 calc(${splitRatio * 100}% - 5px)`
                              : '1 1 0%'
                            : '1 1 0%',
                        }}
                      >
                        <XtermPtyPane
                          sessionKey={sess.id}
                          cwd={sess.cwd || terminalCwd || undefined}
                          workspaceRootPath={terminalCwd || null}
                          shell={resolvedShell}
                          palette={palette}
                          fontFamily={fontFamily}
                          fontSize={fontSize}
                          cursorStyle={cursorStyle}
                          cursorBlink={cursorBlink}
                          scrollback={scrollback}
                          visible={panelVisible && isVisible}
                          focused={panelVisible && isFocused}
                          clearSignal={clearSignals[sess.id] ?? 0}
                          searchOpenSignal={searchSignals[sess.id] ?? 0}
                          restartRequest={restartRequests[sess.id]}
                          onFocus={() => {
                            if (isSplitVisible) setFocusedPane('split');
                            else {
                              setFocusedPane('primary');
                              setActiveSessionId(sess.id);
                            }
                          }}
                          onActivity={() => {
                            setUnreadActivityMap((prev) => (prev[sess.id] ? prev : { ...prev, [sess.id]: true }));
                          }}
                          onJumpToFileLine={onJumpToFileLine}
                          onRequestRestart={(opts) => {
                            void handleRestartSession(sess.id, opts);
                          }}
                          onShellMeta={(meta) => {
                            setPtyMetaMap((prev) => ({ ...prev, [sess.id]: meta }));
                            if (meta.cwd) updateRuntime(sess.id, (prev) => ({ ...prev, cwd: meta.cwd }));
                          }}
                        />
                      </div>
                    );
                  })}

                  {hasSplit && (
                    <div
                      onPointerDown={startSplitResize}
                      onDoubleClick={() => setSplitRatio(0.5)}
                      title="Drag to resize split terminal (double-click to reset)"
                      className="group relative flex w-2.5 shrink-0 cursor-ew-resize items-center justify-center select-none"
                      style={{
                        order: 2,
                        backgroundColor: isResizingSplit ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors"
                        style={{
                          backgroundColor: isResizingSplit
                            ? palette.accent
                            : hexWithAlpha(palette.border, 0.72),
                        }}
                      />
                      <span
                        className="relative z-10 flex h-7 w-2.5 items-center justify-center rounded-full transition-colors group-hover:opacity-100"
                        style={{
                          backgroundColor: isResizingSplit ? palette.accent : palette.sidebarBg,
                          border: `1px solid ${isResizingSplit ? palette.accent : hexWithAlpha(palette.border, 0.8)}`,
                          color: isResizingSplit ? palette.bg : palette.muted,
                        }}
                      >
                        <GripVertical className="h-3 w-3" />
                      </span>
                    </div>
                  )}
                </>
              );
            })()}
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

            <TerminalPromptBar
              palette={palette}
              fontFamily={fontFamily}
              completions={completions}
              input={input}
              onInputChange={(val) => {
                setInput(val);
                if (completions.length > 0) setCompletions([]);
              }}
              onSelectCompletion={(c) => {
                const parts = input.split(/(\s+)/);
                parts[parts.length - 1] = c;
                setInput(parts.join(''));
                setCompletions([]);
                inputRef.current?.focus();
              }}
              onKeyDown={handleKeyDown}
              inputRef={inputRef}
              activePythonEnvName={activePythonEnvName ?? undefined}
              displayCwd={displayCwd}
              displayBranch={displayBranch}
              profileSummary={profileSummary}
              running={activeRuntime.running}
              sessionColor={activeSession.color}
            />
          </div>
        )}
      </div>
    </div>
  );
};
