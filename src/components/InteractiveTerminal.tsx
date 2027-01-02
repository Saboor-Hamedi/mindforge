/**
 * @file src/components/InteractiveTerminal.tsx
 * @description Multi-session interactive terminal orchestrator supporting native Tauri
 * xterm.js PTYs, browser-bridge shells, per-project session scoping, and split panes.
 *
 * Modularized layout (all files strictly <= 700 lines):
 * - `src/components/InteractiveTerminal.tsx` (state, workspace scoping & layout wiring)
 * - `src/features/terminal/useTerminalSessionActions.ts` (session CRUD, kill-all, shortcuts)
 * - `src/features/terminal/useTerminalResizeHandlers.ts` (height, sidebar & split drag handlers)
 * - `src/features/terminal/TerminalPanesViewport.tsx` (primary/split xterm.js viewport)
 * - `src/features/terminal/TerminalHeaderBar.tsx` & `TerminalSessionsSidebar.tsx`
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileWithPath,
  TerminalSessionConfig,
  TerminalShellProfile,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { setAppConfig } from '../utils/appConfigStore';
import { isTauriRuntime } from '../utils/tauriBridge';
import { TerminalHeaderBar } from '../features/terminal/TerminalHeaderBar';
import { type XtermRestartRequest } from '../features/terminal/XtermPtyPane';
import { TerminalPanesViewport } from '../features/terminal/TerminalPanesViewport';
import { ProblemsPanel } from '../features/diagnostics/ProblemsPanel';
import { useTerminalResizeHandlers } from '../features/terminal/useTerminalResizeHandlers';
import { useTerminalSessionActions } from '../features/terminal/useTerminalSessionActions';
import { MenuEntry } from './ui';
import {
  PREFS_STORAGE_KEY,
  RuntimeSessionState,
  SESSION_COLORS,
  SESSIONS_STORAGE_KEY,
  TerminalEntry,
  TerminalHeaderTabsVisibility,
  TerminalPanelTab,
  closeRemoteTerminalSession,
  getSessionsForWorkspace,
  getTerminalWorkspaceKey,
  loadSavedPrefs,
  loadSavedSessions,
  pruneWorkspaceRecord,
} from '../features/terminal/terminalHelpers';
import { TerminalSessionsSidebar } from '../features/terminal/TerminalSessionsSidebar';
import { buildTerminalSessionMenuItems } from '../features/terminal/terminalSessionMenu';
import {
  fetchShellProfiles,
  getFallbackProfiles,
  loadDefaultProfileId,
  resolveEffectiveDefaultProfile,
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
  const [focusedPane, setFocusedPane] = useState<'primary' | 'split'>('primary');
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const [clearSignals, setClearSignals] = useState<Record<string, number>>({});
  const [searchSignals, setSearchSignals] = useState<Record<string, number>>({});
  const [restartRequests, setRestartRequests] = useState<Record<string, XtermRestartRequest>>({});
  const [ptyMetaMap, setPtyMetaMap] = useState<
    Record<string, { shellLabel: string; profileId: string; cwd: string }>
  >({});
  const [unreadActivityMap, setUnreadActivityMap] = useState<Record<string, boolean>>({});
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
  const [sessionsOpen, setSessionsOpen] = useState<boolean>(initialPrefs.sessionsOpen);
  const [sessionsWidth, setSessionsWidth] = useState<number>(initialPrefs.sessionsWidth);
  const [visibleTabs, setVisibleTabs] = useState<TerminalHeaderTabsVisibility>(() => ({
    terminal: initialPrefs.visibleTabs?.terminal ?? true,
    problems: initialPrefs.visibleTabs?.problems ?? true,
    debug: initialPrefs.visibleTabs?.debug ?? true,
  }));
  const [activeTab, setActiveTab] = useState<TerminalPanelTab>(() => {
    const saved = initialPrefs.activeTab;
    if (saved === 'problems' || saved === 'debug' || saved === 'terminal') return saved;
    return 'terminal';
  });
  const [problemCount, setProblemCount] = useState(0);

  const handleToggleHeaderTab = useCallback((tab: TerminalPanelTab) => {
    setVisibleTabs((prev) => {
      const next = { ...prev, [tab]: !prev[tab] };
      // Always keep at least one panel tab visible on the header
      if (!next.terminal && !next.problems && !next.debug) return prev;
      if (tab === activeTab && !next[tab]) {
        const fallback = (['terminal', 'problems', 'debug'] as TerminalPanelTab[]).find((t) => next[t]);
        if (fallback) setActiveTab(fallback);
      }
      return next;
    });
  }, [activeTab]);

  useEffect(() => {
    const onShowProblemsTab = (ev: Event) => {
      const explicit = (ev as CustomEvent<{ open?: boolean }>).detail?.open;
      setActiveTab((prev) => (explicit === false ? 'terminal' : prev === 'problems' && explicit === undefined ? 'terminal' : 'problems'));
    };
    window.addEventListener('mindforge:toggle-problems', onShowProblemsTab);
    return () => window.removeEventListener('mindforge:toggle-problems', onShowProblemsTab);
  }, []);

  // Rename / context menu / color picker state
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
      setSavedDefaultProfileId((ev as CustomEvent<string | null>).detail ?? null);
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

  // Guaranteed remote PTY teardown on unmount or page unload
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
    if (prevKey !== activeWorkspaceKey) setSplitSessionId(validSplit);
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
      activeTab,
      visibleTabs,
    });
  }, [activeSessionId, activeWorkspaceKey, visibleSessions, panelHeight, sessionsOpen, sessionsWidth, activeTab, visibleTabs]);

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
        return { ...prev, [sessionId]: updater(cur) };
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

  const {
    isResizingHeight,
    isResizingSessions,
    isResizingSplit,
    startHeightResize,
    startSessionsResize,
    startSplitResize,
  } = useTerminalResizeHandlers({
    panelHeight,
    isMaximized,
    sessionsWidth,
    splitContainerRef,
    setPanelHeight,
    setIsMaximized,
    setSessionsWidth,
    setSplitRatio,
  });

  const {
    handleLaunchProfile,
    handleAddDefaultSession,
    handleSetDefaultProfile,
    handleResetDefaultProfile,
    handleRefreshProfiles,
    handleDuplicateSession,
    handleCloseSession,
    handleToggleSplitTerminal,
    handleClearSession,
    handleKillAllTerminals,
    handleRestartSession,
    handleWebSpecialCommand,
  } = useTerminalSessionActions({
    nativePtyMode,
    activeWorkspaceKey,
    activeWorkspaceKeyRef,
    terminalCwd,
    terminalCwdRef,
    sessions,
    sessionsRef,
    visibleSessions,
    visibleSessionsRef,
    activeSession,
    activeSessionId,
    activeRuntime,
    splitSessionId,
    effectiveDefaultProfile,
    runtimeMap,
    runtimeMapRef,
    ptyMetaMap,
    activeSessionByWsRef,
    splitSessionByWsRef,
    openedRemoteSessionsRef,
    confirmKillAll,
    isRunningPython,
    onStopPython,
    onClear,
    onClose,
    onKillAllTerminals,
    onConfirmKillAllChange,
    onExecuteCommand,
    onOpenWorkspacePath,
    onToast,
    setProfiles,
    setSavedDefaultProfileId,
    setSessions,
    setActiveSessionId,
    setSplitSessionId,
    setFocusedPane,
    setSessionsOpen,
    setRuntimeMap,
    setPtyMetaMap,
    setUnreadActivityMap,
    setClearSignals,
    setRestartRequests,
    updateRuntime,
  });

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

  const handleFocusPane = useCallback((pane: 'primary' | 'split', sessionId?: string) => {
    setFocusedPane(pane);
    if (pane === 'primary' && sessionId) setActiveSessionId(sessionId);
  }, []);

  const handleMarkUnread = useCallback((sessionId: string) => {
    setUnreadActivityMap((prev) => (prev[sessionId] ? prev : { ...prev, [sessionId]: true }));
  }, []);

  const handleShellMeta = useCallback(
    (sessionId: string, meta: { shellLabel: string; profileId: string; cwd: string }) => {
      setPtyMetaMap((prev) => ({ ...prev, [sessionId]: meta }));
      if (meta.cwd) updateRuntime(sessionId, (prev) => ({ ...prev, cwd: meta.cwd }));
    },
    [updateRuntime]
  );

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

      <TerminalHeaderBar
        palette={palette}
        sessionsOpen={sessionsOpen}
        onToggleSessions={() => setSessionsOpen((v) => !v)}
        activeSession={activeSession}
        activeProfileId={ptyMetaMap[activeSession.id]?.profileId || activeSession.profileId}
        activeRuntime={activeRuntime}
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
          setActiveTab('terminal');
          const targetId = focusedPane === 'split' && splitSessionId ? splitSessionId : activeSession.id;
          setSearchSignals((prev) => ({ ...prev, [targetId]: (prev[targetId] ?? 0) + 1 }));
        }}
        onClearSession={() => handleClearSession(activeSession.id)}
        onKillAllTerminals={() => void handleKillAllTerminals()}
        sessionCount={visibleSessions.length}
        isMaximized={isMaximized}
        onToggleMaximized={() => setIsMaximized((m) => !m)}
        onClose={onClose}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        visibleTabs={visibleTabs}
        onToggleHeaderTab={handleToggleHeaderTab}
        problemCount={problemCount}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {activeTab === 'terminal' && (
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
        )}

        <div className={activeTab === 'terminal' ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
          <TerminalPanesViewport
            splitContainerRef={splitContainerRef}
            sessions={sessions}
            activeWorkspaceKey={activeWorkspaceKey}
            activeSessionId={activeSession.id}
            splitSessionId={splitSessionId}
            splitRatio={splitRatio}
            isResizingSplit={isResizingSplit}
            focusedPane={focusedPane}
            nativePtyMode={nativePtyMode}
            panelVisible={panelVisible && activeTab === 'terminal'}
            savedDefaultProfileId={savedDefaultProfileId}
            terminalCwd={terminalCwd}
            fallbackGitBranch={terminalProfile?.gitBranch || ''}
            palette={palette}
            fontFamily={fontFamily}
            fontSize={fontSize}
            cursorStyle={cursorStyle}
            cursorBlink={cursorBlink}
            scrollback={scrollback}
            runtimeMap={runtimeMap}
            clearSignals={clearSignals}
            searchSignals={searchSignals}
            restartRequests={restartRequests}
            visibleSessionsRef={visibleSessionsRef}
            openedRemoteSessionsRef={openedRemoteSessionsRef}
            onStartSplitResize={startSplitResize}
            onResetSplitRatio={() => setSplitRatio(0.5)}
            onFocusPane={handleFocusPane}
            onMarkUnread={handleMarkUnread}
            onJumpToFileLine={onJumpToFileLine}
            onRestartSession={handleRestartSession}
            onShellMeta={handleShellMeta}
            onUpdateRuntime={updateRuntime}
            onSpecialCommand={handleWebSpecialCommand}
            onCloseSession={handleCloseSession}
            onClosePanel={onClose}
          />
        </div>

        {activeTab === 'problems' && (
          <ProblemsPanel
            open={true}
            embedded={true}
            files={files}
            palette={palette}
            enableRuff={true}
            onCountChange={setProblemCount}
            onJumpToProblem={(fileId, offset) => {
              const target = files.find((f) => f.id === fileId);
              if (target) {
                const line = target.content.slice(0, offset).split('\n').length;
                onJumpToFileLine(target.path || target.name, line);
              }
            }}
            onClose={() => setActiveTab('terminal')}
          />
        )}

        {activeTab === 'debug' && (
          <div
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-[12px]"
            style={{ backgroundColor: palette.bg, color: palette.muted }}
          >
            <span className="font-medium" style={{ color: palette.text }}>
              Debug Console
            </span>
            <p className="max-w-sm text-[11.5px] opacity-80">
              Start a debug session from the active file or run <code className="font-mono">:debug</code> to inspect variables, breakpoints, and call stacks here.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
