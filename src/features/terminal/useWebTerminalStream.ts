/**
 * @file src/features/terminal/useWebTerminalStream.ts
 * @description Background-safe SSE command streaming helper for web-mode InteractiveTerminal.
 * Uses `setTimeout` coalescing instead of `requestAnimationFrame` so running tests and builds
 * continue streaming normally even when the browser tab or IDE window is in the background.
 */
import { useCallback, useRef } from 'react';
import { TerminalSessionConfig } from '../../types';
import {
  RuntimeSessionState,
  TerminalEntry,
  appendScrollback,
  readSseStream,
} from './terminalHelpers';

interface UseWebTerminalStreamArgs {
  runtimeMapRef: React.MutableRefObject<Record<string, RuntimeSessionState>>;
  abortMapRef: React.MutableRefObject<Record<string, AbortController | null>>;
  openedRemoteSessionsRef: React.MutableRefObject<Set<string>>;
  autoScrollRef: React.MutableRefObject<boolean>;
  setSessions: React.Dispatch<React.SetStateAction<TerminalSessionConfig[]>>;
  updateRuntime: (
    sessionId: string,
    updater: (prev: RuntimeSessionState) => RuntimeSessionState
  ) => void;
  onExecuteCommand: (rawCmd: string) => void;
}

export function useWebTerminalStream({
  runtimeMapRef,
  abortMapRef,
  openedRemoteSessionsRef,
  autoScrollRef,
  setSessions,
  updateRuntime,
  onExecuteCommand,
}: UseWebTerminalStreamArgs) {
  const flushTimersRef = useRef<Record<string, number | null>>({});

  const runInBashSession = useCallback(
    async (sessionId: string, cmd: string) => {
      const outId = `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const controller = new AbortController();
      abortMapRef.current[sessionId] = controller;
      openedRemoteSessionsRef.current.add(sessionId);

      let accumulated = '';
      let hasErrorStream = false;

      const clearFlushTimer = () => {
        const existing = flushTimersRef.current[sessionId];
        if (existing !== null && existing !== undefined) {
          window.clearTimeout(existing);
          flushTimersRef.current[sessionId] = null;
        }
      };

      const flushOutputChunk = () => {
        flushTimersRef.current[sessionId] = null;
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
          body: JSON.stringify({
            sessionId,
            command: cmd,
            cwd: runtimeMapRef.current[sessionId]?.cwd || undefined,
          }),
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
            if (flushTimersRef.current[sessionId] == null) {
              // Use setTimeout instead of requestAnimationFrame so background tabs never stall
              flushTimersRef.current[sessionId] = window.setTimeout(flushOutputChunk, 16);
            }
          } else if (event === 'done') {
            clearFlushTimer();
            const exitCode = typeof data.exitCode === 'number' ? data.exitCode : 0;
            const elapsedMs = typeof data.elapsedMs === 'number' ? data.elapsedMs : undefined;
            const nextCwd = typeof data.cwd === 'string' ? data.cwd : '';
            const gitBranch = typeof data.gitBranch === 'string' ? data.gitBranch : '';
            const finalDisplay = accumulated.replace(/\n$/, '');
            if (nextCwd) {
              setSessions((prev) =>
                prev.map((s) => (s.id === sessionId ? { ...s, cwd: nextCwd } : s))
              );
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
                  ? prev.entries.map((e) =>
                      e.id === outId ? { ...e, text: finalDisplay, kind: finalKind } : e
                    )
                  : appendScrollback(prev.entries, { id: outId, kind: finalKind, text: finalDisplay });
              } else if (exitCode !== 0) {
                entries = appendScrollback(prev.entries, {
                  id: outId,
                  kind: 'error',
                  text: `exited with code ${exitCode}`,
                });
              }
              return {
                ...prev,
                running: false,
                cwd: nextCwd || prev.cwd,
                gitBranch,
                lastElapsedMs: elapsedMs,
                lastExitCode: exitCode,
                entries,
              };
            });
          }
        });
      } catch (err) {
        clearFlushTimer();
        if ((err as { name?: string })?.name === 'AbortError') return;
        updateRuntime(sessionId, (prev) => ({ ...prev, running: false }));
        onExecuteCommand(cmd);
      } finally {
        clearFlushTimer();
        if (abortMapRef.current[sessionId] === controller) abortMapRef.current[sessionId] = null;
        updateRuntime(sessionId, (prev) => (prev.running ? { ...prev, running: false } : prev));
      }
    },
    [
      runtimeMapRef,
      abortMapRef,
      openedRemoteSessionsRef,
      autoScrollRef,
      setSessions,
      updateRuntime,
      onExecuteCommand,
    ]
  );

  return { runInBashSession };
}
