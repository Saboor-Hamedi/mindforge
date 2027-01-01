/**
 * useTerminalSessionActions.ts
 * -----------------------------------------------------------------------------
 * Encapsulates terminal session CRUD, shell profile switching, split toggles,
 * Kill All confirmation, PTY restarts, special command interception (`mind .`,
 * `:commands`, `sql`, `conda`), and global terminal shortcut window listeners.
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { TerminalSessionConfig, TerminalShellProfile } from '../../types';
import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';
import { requestConfirmDialog } from '../../utils/confirmDialog';
import { type XtermRestartRequest } from './XtermPtyPane';
import {
  DEFAULT_SESSIONS,
  DEFAULT_TERMINAL_WORKSPACE_KEY,
  RuntimeSessionState,
  SESSION_COLORS,
  SESSIONS_STORAGE_KEY,
  closeRemoteTerminalSession,
  getSessionsForWorkspace,
} from './terminalHelpers';
import { resolveAndOpenWorkspaceFromTerminal } from './terminalSessionMenu';
import { fetchShellProfiles, saveDefaultProfileId } from './terminalProfiles';

interface UseTerminalSessionActionsParams {
  nativePtyMode: boolean;
  activeWorkspaceKey: string;
  activeWorkspaceKeyRef: React.MutableRefObject<string>;
  terminalCwd: string;
  terminalCwdRef: React.MutableRefObject<string>;
  sessions: TerminalSessionConfig[];
  sessionsRef: React.MutableRefObject<TerminalSessionConfig[]>;
  visibleSessions: TerminalSessionConfig[];
  visibleSessionsRef: React.MutableRefObject<TerminalSessionConfig[]>;
  activeSession: TerminalSessionConfig;
  activeSessionId: string;
  activeRuntime: RuntimeSessionState;
  splitSessionId: string | null;
  effectiveDefaultProfile: TerminalShellProfile | null;
  runtimeMap: Record<string, RuntimeSessionState>;
  runtimeMapRef: React.MutableRefObject<Record<string, RuntimeSessionState>>;
  ptyMetaMap: Record<string, { shellLabel: string; profileId: string; cwd: string }>;
  activeSessionByWsRef: React.MutableRefObject<Record<string, string>>;
  splitSessionByWsRef: React.MutableRefObject<Record<string, string | null>>;
  openedRemoteSessionsRef: React.MutableRefObject<Set<string>>;
  confirmKillAll: boolean;
  isRunningPython: boolean;
  onStopPython: () => void;
  onClear: () => void;
  onClose: () => void;
  onKillAllTerminals?: () => void;
  onConfirmKillAllChange?: (next: boolean) => void;
  onExecuteCommand: (rawCmd: string) => void;
  onOpenWorkspacePath?: (absPath: string) => Promise<void> | void;
  onToast: (msg: string) => void;
  setProfiles: React.Dispatch<React.SetStateAction<TerminalShellProfile[]>>;
  setSavedDefaultProfileId: React.Dispatch<React.SetStateAction<string | null>>;
  setSessions: React.Dispatch<React.SetStateAction<TerminalSessionConfig[]>>;
  setActiveSessionId: React.Dispatch<React.SetStateAction<string>>;
  setSplitSessionId: React.Dispatch<React.SetStateAction<string | null>>;
  setFocusedPane: React.Dispatch<React.SetStateAction<'primary' | 'split'>>;
  setSessionsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setRuntimeMap: React.Dispatch<React.SetStateAction<Record<string, RuntimeSessionState>>>;
  setPtyMetaMap: React.Dispatch<
    React.SetStateAction<Record<string, { shellLabel: string; profileId: string; cwd: string }>>
  >;
  setUnreadActivityMap: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setClearSignals: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  setRestartRequests: React.Dispatch<React.SetStateAction<Record<string, XtermRestartRequest>>>;
  updateRuntime: (sessionId: string, updater: (prev: RuntimeSessionState) => RuntimeSessionState) => void;
}

export function useTerminalSessionActions(p: UseTerminalSessionActionsParams) {
  const {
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
  } = p;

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
    [activeSessionByWsRef, activeWorkspaceKeyRef, setActiveSessionId, setSessions, terminalCwdRef, visibleSessionsRef]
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
  }, [
    activeSessionByWsRef,
    activeWorkspaceKeyRef,
    effectiveDefaultProfile,
    handleLaunchProfile,
    setActiveSessionId,
    setSessions,
    terminalCwdRef,
    visibleSessionsRef,
  ]);

  const handleSetDefaultProfile = useCallback(
    (profile: TerminalShellProfile) => {
      saveDefaultProfileId(profile.id);
      setSavedDefaultProfileId(profile.id);
      onToast(`Default terminal profile set to ${profile.name}`);
    },
    [onToast, setSavedDefaultProfileId]
  );

  const handleResetDefaultProfile = useCallback(() => {
    saveDefaultProfileId(null);
    setSavedDefaultProfileId(null);
    onToast('Default terminal profile reset to system auto-detect');
  }, [onToast, setSavedDefaultProfileId]);

  const handleRefreshProfiles = useCallback(() => {
    void fetchShellProfiles(true).then((detected) => {
      setProfiles(detected);
      onToast(`Detected ${detected.length} shell profile${detected.length === 1 ? '' : 's'}`);
    });
  }, [onToast, setProfiles]);

  const handleDuplicateSession = useCallback(
    (sourceId: string) => {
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
          cwd:
            ptyMetaMap[sourceId]?.cwd ||
            runtimeMap[sourceId]?.cwd ||
            src.cwd ||
            terminalCwd ||
            undefined,
          workspaceKey: wsKey,
        },
      ]);
      setActiveSessionId(id);
    },
    [activeSessionByWsRef, activeWorkspaceKey, ptyMetaMap, runtimeMap, sessions, setActiveSessionId, setSessions, terminalCwd]
  );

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
    [
      activeSessionByWsRef,
      activeSessionId,
      activeWorkspaceKeyRef,
      nativePtyMode,
      openedRemoteSessionsRef,
      setActiveSessionId,
      setFocusedPane,
      setPtyMetaMap,
      setRuntimeMap,
      setSessions,
      setSplitSessionId,
      setUnreadActivityMap,
      splitSessionByWsRef,
      visibleSessionsRef,
    ]
  );

  const handleToggleSplitTerminal = useCallback(() => {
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
  }, [
    activeRuntime.cwd,
    activeSession.id,
    activeWorkspaceKey,
    effectiveDefaultProfile?.id,
    handleCloseSession,
    ptyMetaMap,
    setFocusedPane,
    setSessions,
    setSplitSessionId,
    splitSessionByWsRef,
    splitSessionId,
    terminalCwd,
    visibleSessions.length,
  ]);

  const handleClearSession = useCallback(
    (sessionId: string) => {
      if (sessionId === sessions[0]?.id) onClear();
      setClearSignals((prev) => ({ ...prev, [sessionId]: (prev[sessionId] ?? 0) + 1 }));
      updateRuntime(sessionId, (prev) => ({ ...prev, entries: [] }));
    },
    [onClear, sessions, setClearSignals, updateRuntime]
  );

  // Ref-backed bridge for global terminal window events (Alt+M cycle, split, clear, kill, etc.)
  const termActionsRef = useRef({
    activeSessionId: activeSession.id,
    handleAddDefaultSession,
    handleToggleSplitTerminal,
    handleClearSession,
    handleCloseSession,
  });
  termActionsRef.current.activeSessionId = activeSession.id;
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
  }, [activeSessionByWsRef, activeWorkspaceKeyRef, setActiveSessionId, setFocusedPane, setSessionsOpen, visibleSessionsRef]);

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
  }, [
    activeSessionByWsRef,
    activeWorkspaceKeyRef,
    confirmKillAll,
    effectiveDefaultProfile,
    isRunningPython,
    nativePtyMode,
    onClear,
    onClose,
    onConfirmKillAllChange,
    onKillAllTerminals,
    onStopPython,
    onToast,
    openedRemoteSessionsRef,
    sessionsRef,
    setActiveSessionId,
    setFocusedPane,
    setPtyMetaMap,
    setRuntimeMap,
    setSessions,
    setSplitSessionId,
    setUnreadActivityMap,
    splitSessionByWsRef,
    terminalCwdRef,
    visibleSessionsRef,
  ]);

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
      updateRuntime(sessionId, (prev) => ({ ...prev, running: false }));
      await fetch('/api/terminal/interrupt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      }).catch(() => {});
    },
    [nativePtyMode, setRestartRequests, updateRuntime]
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
    [onExecuteCommand, onOpenWorkspacePath, onToast, runtimeMapRef, terminalCwd]
  );

  return {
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
  };
}
