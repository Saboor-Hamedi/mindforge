/**
 * TerminalPanesViewport.tsx
 * -----------------------------------------------------------------------------
 * Renders the primary + optional split xterm.js terminal panes (native Tauri
 * PTY via `XtermPtyPane` or browser bridge via `WebXtermPane`) plus the
 * draggable vertical split handle between them.
 *
 * Important performance detail:
 * All sessions stay mounted with `display: none` when inactive so background
 * dev servers, Cargo builds, and shell histories are never destroyed when
 * switching tabs or projects.
 */

import React from 'react';
import { GripVertical } from 'lucide-react';
import { TerminalSessionConfig, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { XtermPtyPane, type XtermRestartRequest } from './XtermPtyPane';
import { WebXtermPane } from './WebXtermPane';
import {
  DEFAULT_TERMINAL_WORKSPACE_KEY,
  RuntimeSessionState,
} from './terminalHelpers';

interface TerminalPanesViewportProps {
  splitContainerRef: React.RefObject<HTMLDivElement | null>;
  sessions: TerminalSessionConfig[];
  activeWorkspaceKey: string;
  activeSessionId: string;
  splitSessionId: string | null;
  splitRatio: number;
  isResizingSplit: boolean;
  focusedPane: 'primary' | 'split';
  nativePtyMode: boolean;
  panelVisible: boolean;
  savedDefaultProfileId: string | null;
  terminalCwd: string;
  fallbackGitBranch: string;
  palette: ThemePalette;
  fontFamily: string;
  fontSize: number;
  cursorStyle: 'block' | 'bar' | 'underline';
  cursorBlink: boolean;
  scrollback: number;
  runtimeMap: Record<string, RuntimeSessionState>;
  clearSignals: Record<string, number>;
  searchSignals: Record<string, number>;
  restartRequests: Record<string, XtermRestartRequest>;
  visibleSessionsRef: React.MutableRefObject<TerminalSessionConfig[]>;
  openedRemoteSessionsRef: React.MutableRefObject<Set<string>>;
  onStartSplitResize: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResetSplitRatio: () => void;
  onFocusPane: (pane: 'primary' | 'split', sessionId?: string) => void;
  onMarkUnread: (sessionId: string) => void;
  onJumpToFileLine: (filePathOrName: string, line1Based: number) => void;
  onRestartSession: (sessionId: string, opts?: { cleanProfile?: boolean; profileId?: string }) => Promise<void> | void;
  onShellMeta: (sessionId: string, meta: { shellLabel: string; profileId: string; cwd: string }) => void;
  onUpdateRuntime: (sessionId: string, updater: (prev: RuntimeSessionState) => RuntimeSessionState) => void;
  onSpecialCommand: (sessionId: string, cmd: string) => boolean;
  onCloseSession: (sessionId: string) => void;
  onClosePanel: () => void;
}

export const TerminalPanesViewport: React.FC<TerminalPanesViewportProps> = React.memo(({
  splitContainerRef,
  sessions,
  activeWorkspaceKey,
  activeSessionId,
  splitSessionId,
  splitRatio,
  isResizingSplit,
  focusedPane,
  nativePtyMode,
  panelVisible,
  savedDefaultProfileId,
  terminalCwd,
  fallbackGitBranch,
  palette,
  fontFamily,
  fontSize,
  cursorStyle,
  cursorBlink,
  scrollback,
  runtimeMap,
  clearSignals,
  searchSignals,
  restartRequests,
  visibleSessionsRef,
  openedRemoteSessionsRef,
  onStartSplitResize,
  onResetSplitRatio,
  onFocusPane,
  onMarkUnread,
  onJumpToFileLine,
  onRestartSession,
  onShellMeta,
  onUpdateRuntime,
  onSpecialCommand,
  onCloseSession,
  onClosePanel,
}) => {
  const hasSplit = Boolean(splitSessionId && splitSessionId !== activeSessionId);

  return (
    <div ref={splitContainerRef} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {sessions.map((sess) => {
        const belongsToActiveWs =
          (sess.workspaceKey || DEFAULT_TERMINAL_WORKSPACE_KEY) === activeWorkspaceKey;
        const isPrimaryVisible = belongsToActiveWs && sess.id === activeSessionId;
        const isSplitVisible = Boolean(belongsToActiveWs && hasSplit && sess.id === splitSessionId);
        const isVisible = isPrimaryVisible || isSplitVisible;
        const isFocused = isSplitVisible
          ? focusedPane === 'split'
          : isPrimaryVisible && focusedPane === 'primary';
        const resolvedShell =
          sess.profileId ||
          (sess.id === 'sess_main' && savedDefaultProfileId ? savedDefaultProfileId : sess.shell);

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
                onFocus={() => onFocusPane(isSplitVisible ? 'split' : 'primary', sess.id)}
                onActivity={() => onMarkUnread(sess.id)}
                onJumpToFileLine={onJumpToFileLine}
                onRequestRestart={(opts) => {
                  void onRestartSession(sess.id, opts);
                }}
                onShellMeta={(meta) => onShellMeta(sess.id, meta)}
              />
            ) : (
              <WebXtermPane
                sessionId={sess.id}
                cwd={sess.cwd || terminalCwd || undefined}
                gitBranch={runtimeMap[sess.id]?.gitBranch || fallbackGitBranch}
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
                onFocus={() => onFocusPane(isSplitVisible ? 'split' : 'primary', sess.id)}
                onActivity={() => onMarkUnread(sess.id)}
                onJumpToFileLine={onJumpToFileLine}
                onCwdChange={(nextCwd, nextBranch) => {
                  openedRemoteSessionsRef.current.add(sess.id);
                  onUpdateRuntime(sess.id, (prev) => ({
                    ...prev,
                    cwd: nextCwd,
                    gitBranch: nextBranch ?? prev.gitBranch,
                  }));
                }}
                onRunningChange={(running, exitCode, elapsedMs) => {
                  openedRemoteSessionsRef.current.add(sess.id);
                  onUpdateRuntime(sess.id, (prev) => ({
                    ...prev,
                    running,
                    lastExitCode: exitCode !== undefined ? exitCode : prev.lastExitCode,
                    lastElapsedMs: elapsedMs !== undefined ? elapsedMs : prev.lastElapsedMs,
                  }));
                }}
                onSpecialCommand={(cmd) => onSpecialCommand(sess.id, cmd)}
                onExit={() => {
                  if (visibleSessionsRef.current.length > 1) onCloseSession(sess.id);
                  else onClosePanel();
                }}
              />
            )}
          </div>
        );
      })}

      {hasSplit && (
        <div
          onPointerDown={onStartSplitResize}
          onDoubleClick={onResetSplitRatio}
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
    </div>
  );
});
