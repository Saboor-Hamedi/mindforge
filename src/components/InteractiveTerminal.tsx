/**
 * @file src/components/InteractiveTerminal.tsx
 * @description Multi-session interactive terminal panel supporting native Tauri xterm.js PTYs,
 * VS Code-style shell profiles (PowerShell, Git Bash, CMD, WSL, Zsh, Bash, Fish), default
 * profile management, clean profile reset, background execution, and split panes.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { GripVertical } from 'lucide-react';
import {
  FileWithPath,
  TerminalSessionConfig,
  TerminalShellProfile,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import { requestConfirmDialog } from '../utils/confirmDialog';
import { isTauriRuntime } from '../utils/tauriBridge';
import { TerminalHeaderBar } from '../features/terminal/TerminalHeaderBar';
import { XtermPtyPane, type XtermRestartRequest } from '../features/terminal/XtermPtyPane';
import { WebXtermPane } from '../features/terminal/WebXtermPane';
import { MenuEntry } from './ui';
import {
  DEFAULT_SESSIONS,
  DEFAULT_TERMINAL_WORKSPACE_KEY,
  PREFS_STORAGE_KEY,
  RuntimeSessionState,
  SESSION_COLORS,
  SESSIONS_STORAGE_KEY,
  TerminalEntry,
  closeRemoteTerminalSession,
  formatShortCwd,
  getSessionsForWorkspace,
  getTerminalWorkspaceKey,
  loadSavedPrefs,
  loadSavedSessions,
  pruneWorkspaceRecord,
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

export type { TerminalEntry };

interface InteractiveTerminalProps {
  entries: TerminalEntry[];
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
  entries: _externalEntries,
  isRunningPython,
  onStopPython,
  terminalCwd = '',
  terminalProfile,
  activePythonEnvName: _activePythonEnvName = null,
  onExecuteCommand,
  onJumpToFileLine,
  onOpenWorkspacePath,
  onAskMentorAboutError: _onAskMentorAboutError,
  onClear,
  onClose,
  onKillAllTerminals,
  onOpenTerminalSettings,
  panelVisible = true,
  files: _files,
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

  const activeWorkspaceKey = useMemo(() => getTerminalWorkspaceKey(terminalCwd), [terminalCwd]);
  const activeWorkspaceKeyRef = useRef(activeWorkspaceKey);
  activeWorkspaceKeyRef.current = activeWorkspaceKey;
  const terminalCwdRef = useRef(terminalCwd);
  terminalCwdRef.current = terminalCwd;

  const activeSessionByWsRef = useRef<Record<string, string>>({
    ...(initialPrefs.activeSessionByWorkspace ?? {}),
  });
  const splitSessionByWsRef = useRef<Record<string, string | null>>({});

  const [profiles, setProfiles] = useState<TerminalShellProfile[]>(getFallbackProfiles);
  const [savedDefaultProfileId, setSavedDefaultProfileId] = useState<string | null>(loadDefaultProfileId);
  const [sessions, setSessions] = useState<TerminalSessionConfig[]>(() => {
    const loaded = loadSavedSessions();
    const initialKey = getTerminalWorkspaceKey(terminalCwd);
    // Stamp legacy unkeyed sessions onto the initial workspace once so existing users keep them.
    return loaded.map((s) =>
      s.workspaceKey
        ? s
        : {
            ...s,
            workspaceKey: initialKey,
            cwd: s.cwd || terminalCwd || undefined,
          }
    );
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const initialKey = getTerminalWorkspaceKey(terminalCwd);
    const loaded = loadSavedSessions().map((s) => (s.workspaceKey ? s : { ...s, workspaceKey: initialKey }));
    const scoped = getSessionsForWorkspace(loaded, initialKey);
    const savedForWs = initialPrefs.activeSessionByWorkspace?.[initialKey];
    if (savedForWs && scoped.some((s) => s.id === savedForWs)) return savedForWs;
    if (scoped.some((s) => s.id === initialPrefs.activeSessionId)) return initialPrefs.activeSessionId;
    return scoped[0]?.id ?? loaded[0].id;
  });
  const [splitSessionId, setSplitSessionId] = useState<string | null>(null);
  const activeSessionIdRef = useRef<string>(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const splitSessionIdRef = useRef<string | null>(splitSessionId);
  splitSessionIdRef.current = splitSessionId;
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
  const sessionsRef = useRef<TerminalSessionConfig[]>(sessions);
  sessionsRef.current = sessions;
  const openedRemoteSessionsRef = useRef<Set<string>>(new Set());

  const visibleSessions = useMemo(
    () => getSessionsForWorkspace(sessions, activeWorkspaceKey),
    [sessions, activeWorkspaceKey]
  );
  const visibleSessionsRef = useRef(visibleSessions);
  visibleSessionsRef.current = visibleSessions;

  // UI prefs (persisted to AppData)
  const [panelHeight, setPanelHeight] = useState<number>(initialPrefs.panelHeight);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isResizingHeight, setIsResizingHeight] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState<boolean>(initialPrefs.sessionsOpen);
  const [sessionsWidth, setSessionsWidth] = useState<number>(initialPrefs.sessionsWidth);
  const [isResizingSessions, setIsResizingSessions] = useState(false);

  // Rename / menu / color picker state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [sessionMenu, setSessionMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);
  const [colorPickerPos, setColorPickerPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const renameInputRef = useRef<HTMLInputElement | null>(null);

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
      if (!nativePtyMode) {
        const ids = new Set<string>([
          ...openedRemoteSessionsRef.current,
          ...sessionsRef.current.map((s) => s.id),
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

  // Keep per-workspace active & split terminal selection synced whenever the user switches projects
  const prevWorkspaceKeyRef = useRef<string>(activeWorkspaceKey);
  useEffect(() => {
    const prevKey = prevWorkspaceKeyRef.current;
    if (prevKey !== activeWorkspaceKey) {
      // Save outgoing project's split session before swapping view
      splitSessionByWsRef.current[prevKey] = splitSessionIdRef.current;
      prevWorkspaceKeyRef.current = activeWorkspaceKey;
      setRenamingId(null);
      setSessionMenu(null);
      setColorPickerId(null);
      setFocusedPane('primary');
    }

    const existingForWs = getSessionsForWorkspace(sessionsRef.current, activeWorkspaceKey);
    if (existingForWs.length === 0) {
      const hash = Math.abs(
        activeWorkspaceKey.split('').reduce((acc, ch) => ((acc * 31 + ch.charCodeAt(0)) | 0), 7)
      ).toString(36);
      const prof = effectiveDefaultProfile;
      const newSess: TerminalSessionConfig = {
        id: `sess_ws_${hash}_${Date.now().toString(36).slice(-4)}`,
        name: prof?.id || 'bash',
        color: SESSION_COLORS[sessionsRef.current.length % SESSION_COLORS.length].hex,
        shell: prof?.id || 'bash',
        profileId: prof?.id,
        cwd: terminalCwd || undefined,
        workspaceKey: activeWorkspaceKey,
      };
      activeSessionByWsRef.current[activeWorkspaceKey] = newSess.id;
      setSessions((prev) =>
        getSessionsForWorkspace(prev, activeWorkspaceKey).length > 0 ? prev : [...prev, newSess]
      );
      setActiveSessionId(newSess.id);
      setSplitSessionId(null);
      return;
    }

    const rememberedActive = activeSessionByWsRef.current[activeWorkspaceKey];
    const targetActive =
      rememberedActive && existingForWs.some((s) => s.id === rememberedActive)
        ? rememberedActive
        : existingForWs[0].id;
    activeSessionByWsRef.current[activeWorkspaceKey] = targetActive;
    if (prevKey !== activeWorkspaceKey || !existingForWs.some((s) => s.id === activeSessionIdRef.current)) {
      setActiveSessionId(targetActive);
    }

    const rememberedSplit = splitSessionByWsRef.current[activeWorkspaceKey] ?? null;
    const validSplit =
      rememberedSplit &&
      rememberedSplit !== targetActive &&
      existingForWs.some((s) => s.id === rememberedSplit)
        ? rememberedSplit
        : null;
    if (prevKey !== activeWorkspaceKey) {
      setSplitSessionId(validSplit);
    }
  }, [activeWorkspaceKey, terminalCwd, effectiveDefaultProfile]);

  useEffect(() => {
    setAppConfig(SESSIONS_STORAGE_KEY, sessions);
  }, [sessions]);

  useEffect(() => {
    if (visibleSessions.some((s) => s.id === activeSessionId)) {
      delete activeSessionByWsRef.current[activeWorkspaceKey];
      activeSessionByWsRef.current[activeWorkspaceKey] = activeSessionId;
    }
    const boundedByWs = pruneWorkspaceRecord(activeSessionByWsRef.current);
    activeSessionByWsRef.current = boundedByWs;
    setAppConfig(PREFS_STORAGE_KEY, {
      activeSessionId,
      activeSessionByWorkspace: boundedByWs,
      panelHeight,
      sessionsOpen,
      sessionsWidth,
    });
  }, [activeSessionId, activeWorkspaceKey, visibleSessions, panelHeight, sessionsOpen, sessionsWidth]);

  const activeSession =
    visibleSessions.find((s) => s.id === activeSessionId) ??
    visibleSessions[0] ??
    sessions.find((s) => s.id === activeSessionId) ??
    sessions[0];
  const activeRuntime: RuntimeSessionState = runtimeMap[activeSession.id] ?? {
    entries: [],
    cwd: activeSession.cwd || terminalCwd || '',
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

  // Ref-backed handlers for global terminal keybindings (Alt+M cycle, new, split, clear, kill, toggle sessions, focus)
  const termActionsRef = useRef({
    activeSessionId,
    handleAddDefaultSession: () => {},
    handleToggleSplitTerminal: () => {},
    handleClearSession: (_id: string) => {},
    handleCloseSession: (_id: string) => {},
  });
  termActionsRef.current.activeSessionId = activeSession.id;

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
        return {
          ...prev,
          [sessionId]: updater(cur),
        };
      });
    },
    []
  );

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
      const wsKey = activeWorkspaceKeyRef.current;
      const wsSessions = visibleSessionsRef.current;
      const num = wsSessions.length + 1;
      const color = SESSION_COLORS[wsSessions.length % SESSION_COLORS.length].hex;
      const id = `sess_${Date.now().toString(36)}_${num}`;
      const next: TerminalSessionConfig = {
        id,
        name: `${profile.id} ${num}`,
        color,
        shell: profile.id,
        profileId: profile.id,
        cwd: terminalCwdRef.current || undefined,
        workspaceKey: wsKey,
      };
      activeSessionByWsRef.current[wsKey] = id;
      setSessions((prev) => [...prev, next]);
      setActiveSessionId(id);
    },
    []
  );

  const handleAddDefaultSession = useCallback(() => {
    if (effectiveDefaultProfile) {
      handleLaunchProfile(effectiveDefaultProfile);
      return;
    }
    const wsKey = activeWorkspaceKeyRef.current;
    const wsSessions = visibleSessionsRef.current;
    const num = wsSessions.length + 1;
    const color = SESSION_COLORS[wsSessions.length % SESSION_COLORS.length].hex;
    const id = `sess_${Date.now().toString(36)}_${num}`;
    activeSessionByWsRef.current[wsKey] = id;
    setSessions((prev) => [
      ...prev,
      {
        id,
        name: `shell ${num}`,
        color,
        shell: 'bash',
        cwd: terminalCwdRef.current || undefined,
        workspaceKey: wsKey,
      },
    ]);
    setActiveSessionId(id);
  }, [effectiveDefaultProfile, handleLaunchProfile]);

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
    const wsKey = src.workspaceKey || activeWorkspaceKey;
    const id = `sess_${Date.now().toString(36)}_dup`;
    activeSessionByWsRef.current[wsKey] = id;
    setSessions((prev) => [
      ...prev,
      {
        id,
        name: `${src.name} copy`,
        color: src.color,
        shell: src.shell,
        profileId: src.profileId,
        cwd: ptyMetaMap[sourceId]?.cwd || runtimeMap[sourceId]?.cwd || src.cwd || terminalCwd || undefined,
        workspaceKey: wsKey,
      },
    ]);
    setActiveSessionId(id);
  };

  const handleCloseSession = useCallback(
    (id: string) => {
      const wsKey = activeWorkspaceKeyRef.current;
      const wsSessions = visibleSessionsRef.current;
      if (wsSessions.length <= 1) return;
      setSplitSessionId((prev) => {
        if (prev === id) {
          splitSessionByWsRef.current[wsKey] = null;
          setFocusedPane('primary');
          return null;
        }
        return prev;
      });
      if (!nativePtyMode) {
        openedRemoteSessionsRef.current.delete(id);
        closeRemoteTerminalSession(id, false);
      }
      setSessions((prev) => {
        const filtered = prev.filter((s) => s.id !== id);
        const remainingForWs = getSessionsForWorkspace(filtered, wsKey);
        if (activeSessionId === id && remainingForWs.length > 0) {
          const nextId = remainingForWs[remainingForWs.length - 1].id;
          activeSessionByWsRef.current[wsKey] = nextId;
          setActiveSessionId(nextId);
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
      splitSessionByWsRef.current[activeWorkspaceKey] = null;
      setSplitSessionId(null);
      setFocusedPane('primary');
      if (visibleSessions.length > 1) handleCloseSession(closingId);
      return;
    }
    const num = visibleSessions.length + 1;
    const color = SESSION_COLORS[visibleSessions.length % SESSION_COLORS.length].hex;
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
        workspaceKey: activeWorkspaceKey,
      },
    ]);
    splitSessionByWsRef.current[activeWorkspaceKey] = id;
    setSplitSessionId(id);
    setFocusedPane('split');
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

  termActionsRef.current.handleAddDefaultSession = handleAddDefaultSession;
  termActionsRef.current.handleToggleSplitTerminal = handleToggleSplitTerminal;
  termActionsRef.current.handleClearSession = handleClearSession;
  termActionsRef.current.handleCloseSession = handleCloseSession;

  useEffect(() => {
    const onCycle = (ev: Event) => {
      const dir = (ev as CustomEvent<{ dir?: number }>).detail?.dir === -1 ? -1 : 1;
      const list = visibleSessionsRef.current;
      if (list.length <= 1) return;
      const curId = termActionsRef.current.activeSessionId;
      const curIdx = Math.max(0, list.findIndex((s) => s.id === curId));
      const nextIdx = (curIdx + dir + list.length) % list.length;
      const target = list[nextIdx];
      if (target) {
        activeSessionByWsRef.current[activeWorkspaceKeyRef.current] = target.id;
        setActiveSessionId(target.id);
        setFocusedPane('primary');
      }
    };
    const onNew = () => termActionsRef.current.handleAddDefaultSession();
    const onSplit = () => termActionsRef.current.handleToggleSplitTerminal();
    const onClearEv = () => termActionsRef.current.handleClearSession(termActionsRef.current.activeSessionId);
    const onCloseEv = () => termActionsRef.current.handleCloseSession(termActionsRef.current.activeSessionId);
    const onToggleSessions = () => setSessionsOpen((v) => !v);

    window.addEventListener('mindforge:cycle-terminal-session', onCycle);
    window.addEventListener('mindforge:new-terminal-session', onNew);
    window.addEventListener('mindforge:split-terminal', onSplit);
    window.addEventListener('mindforge:clear-terminal', onClearEv);
    window.addEventListener('mindforge:close-terminal-session', onCloseEv);
    window.addEventListener('mindforge:toggle-terminal-sessions', onToggleSessions);
    return () => {
      window.removeEventListener('mindforge:cycle-terminal-session', onCycle);
      window.removeEventListener('mindforge:new-terminal-session', onNew);
      window.removeEventListener('mindforge:split-terminal', onSplit);
      window.removeEventListener('mindforge:clear-terminal', onClearEv);
      window.removeEventListener('mindforge:close-terminal-session', onCloseEv);
      window.removeEventListener('mindforge:toggle-terminal-sessions', onToggleSessions);
    };
  }, []);

  const handleKillAllTerminals = useCallback(async () => {
    const wsKey = activeWorkspaceKeyRef.current;
    const wsSessions = visibleSessionsRef.current;
    const count = wsSessions.length;
    if (confirmKillAll) {
      const confirmed = await requestConfirmDialog({
        title: 'Kill Project Terminals',
        subtitle: `${count} active session${count === 1 ? '' : 's'}`,
        message: `Terminate all ${count} open terminal session${count === 1 ? '' : 's'} in this project and stop any running processes?`,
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

    if (isRunningPython) onStopPython();

    const wsIds = new Set(wsSessions.map((s) => s.id));
    if (nativePtyMode) {
      for (const id of wsIds) {
        await invoke('pty_kill', { sessionKey: id }).catch(() => {});
      }
    } else {
      for (const id of wsIds) {
        closeRemoteTerminalSession(id, false);
        openedRemoteSessionsRef.current.delete(id);
      }
    }

    const otherSessions = sessionsRef.current.filter((s) => !wsIds.has(s.id));
    const prof = effectiveDefaultProfile;
    const replacement: TerminalSessionConfig = {
      id:
        wsKey === DEFAULT_TERMINAL_WORKSPACE_KEY
          ? DEFAULT_SESSIONS[0].id
          : `sess_ws_${Date.now().toString(36)}`,
      name: prof?.id || 'bash',
      color: SESSION_COLORS[0].hex,
      shell: prof?.id || 'bash',
      profileId: prof?.id,
      cwd: terminalCwdRef.current || undefined,
      workspaceKey: wsKey,
    };
    const nextSessions = [...otherSessions, replacement];
    activeSessionByWsRef.current[wsKey] = replacement.id;
    splitSessionByWsRef.current[wsKey] = null;

    setSplitSessionId(null);
    setFocusedPane('primary');
    setRuntimeMap((prev) => {
      const next = { ...prev };
      for (const id of wsIds) delete next[id];
      return next;
    });
    setPtyMetaMap((prev) => {
      const next = { ...prev };
      for (const id of wsIds) delete next[id];
      return next;
    });
    setUnreadActivityMap((prev) => {
      const next = { ...prev };
      for (const id of wsIds) delete next[id];
      return next;
    });
    setSessions(nextSessions);
    setActiveSessionId(replacement.id);
    setAppConfig(SESSIONS_STORAGE_KEY, nextSessions);
    onClear();
    onToast(`Killed ${count} terminal session${count === 1 ? '' : 's'} in this project`);
    if (onKillAllTerminals) onKillAllTerminals();
    else onClose();
  }, [confirmKillAll, effectiveDefaultProfile, isRunningPython, nativePtyMode, onClear, onClose, onConfirmKillAllChange, onKillAllTerminals, onStopPython, onToast]);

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
      updateRuntime(sessionId, (prev) => ({
        ...prev,
        running: false,
      }));
      await fetch('/api/terminal/interrupt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      }).catch(() => {});
    },
    [nativePtyMode, updateRuntime]
  );

  const handleWebSpecialCommand = useCallback(
    (sessId: string, trimmed: string): boolean => {
      const verb = trimmed.toLowerCase().split(/\s+/)[0];
      if ((verb === 'mind' || verb === 'mindforge') && onOpenWorkspacePath) {
        const argMatch = trimmed.match(/^(?:mindforge|mind)(?:\s+(.*))?$/i);
        const rawArg = (argMatch?.[1] ?? '.').trim().replace(/^(['"])(.*)\1$/, '$2') || '.';
        const fallbackCwd = runtimeMapRef.current[sessId]?.cwd || terminalCwd;
        void resolveAndOpenWorkspaceFromTerminal({
          sessionId: sessId,
          target: rawArg,
          cwd: fallbackCwd,
          onOpenWorkspacePath,
        }).then((result) => {
          if (result.ok) onToast(`Opened workspace: ${result.path}`);
          else onToast(`mind: ${result.error}`);
        });
        return true;
      }
      if (
        trimmed.startsWith(':') ||
        ['sql', 'db', 'reset-db', 'conda', 'anaconda', 'mamba', 'py', 'help', '?'].includes(verb)
      ) {
        onExecuteCommand(trimmed);
        return true;
      }
      return false;
    },
    [onExecuteCommand, onOpenWorkspacePath, onToast, terminalCwd]
  );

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

  const menuSession = sessionMenu ? visibleSessions.find((s) => s.id === sessionMenu.id) ?? null : null;
  const sessionMenuItems: MenuEntry[] = buildTerminalSessionMenuItems({
    menuSession,
    menuPoint: sessionMenu,
    totalSessions: visibleSessions.length,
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

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <TerminalSessionsSidebar
          sessions={visibleSessions}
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
          onSelectSession={(sess) => {
            activeSessionByWsRef.current[activeWorkspaceKey] = sess.id;
            setActiveSessionId(sess.id);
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

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <TerminalHeaderBar
            palette={palette}
            sessionsOpen={sessionsOpen}
            onToggleSessions={() => setSessionsOpen((v) => !v)}
            activeSession={activeSession}
            activeProfileId={ptyMetaMap[activeSession.id]?.profileId || activeSession.profileId}
            activeRuntime={activeRuntime}
            displayCwd={displayCwd}
            displayBranch={displayBranch}
            profileSummary={profileSummary}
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
            onOpenTerminalSettings={onOpenTerminalSettings}
            onOpenSearch={() => {
              const targetId = focusedPane === 'split' && splitSessionId ? splitSessionId : activeSession.id;
              setSearchSignals((prev) => ({ ...prev, [targetId]: (prev[targetId] ?? 0) + 1 }));
            }}
            onClearSession={() => handleClearSession(activeSession.id)}
            onKillAllTerminals={() => void handleKillAllTerminals()}
            sessionCount={visibleSessions.length}
            isMaximized={isMaximized}
            onToggleMaximized={() => setIsMaximized((m) => !m)}
            onClose={onClose}
          />

        <div ref={splitContainerRef} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {(() => {
            const hasSplit = Boolean(splitSessionId && splitSessionId !== activeSession.id);
            return (
              <>
                {sessions.map((sess) => {
                  const belongsToActiveWs = (sess.workspaceKey || DEFAULT_TERMINAL_WORKSPACE_KEY) === activeWorkspaceKey;
                  const isPrimaryVisible = belongsToActiveWs && sess.id === activeSession.id;
                  const isSplitVisible = Boolean(belongsToActiveWs && hasSplit && sess.id === splitSessionId);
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
                      {nativePtyMode ? (
                        <XtermPtyPane
                          sessionKey={sess.id}
                          cwd={sess.cwd || terminalCwd || undefined}
                          workspaceRootPath={sess.cwd || terminalCwd || null}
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
                      ) : (
                        <WebXtermPane
                          sessionId={sess.id}
                          cwd={sess.cwd || terminalCwd || undefined}
                          gitBranch={runtimeMap[sess.id]?.gitBranch || terminalProfile?.gitBranch || ''}
                          workspaceRootPath={sess.cwd || terminalCwd || null}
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
                          sessionColor={sess.color}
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
                          onCwdChange={(nextCwd, nextBranch) => {
                            openedRemoteSessionsRef.current.add(sess.id);
                            updateRuntime(sess.id, (prev) => ({
                              ...prev,
                              cwd: nextCwd,
                              gitBranch: nextBranch ?? prev.gitBranch,
                            }));
                          }}
                          onRunningChange={(running, exitCode, elapsedMs) => {
                            openedRemoteSessionsRef.current.add(sess.id);
                            updateRuntime(sess.id, (prev) => ({
                              ...prev,
                              running,
                              lastExitCode: exitCode !== undefined ? exitCode : prev.lastExitCode,
                              lastElapsedMs: elapsedMs !== undefined ? elapsedMs : prev.lastElapsedMs,
                            }));
                          }}
                          onSpecialCommand={(cmd) => handleWebSpecialCommand(sess.id, cmd)}
                          onExit={() => {
                            if (visibleSessionsRef.current.length > 1) handleCloseSession(sess.id);
                            else onClose();
                          }}
                        />
                      )}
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
        </div>
      </div>
    </div>
  );
};
