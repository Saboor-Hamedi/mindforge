import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

interface XtermPtyPaneProps {
  sessionKey: string;
  cwd?: string;
  shell?: string;
  palette: ThemePalette;
  fontFamily: string;
  fontSize?: number;
  visible: boolean;
  focused: boolean;
  clearSignal?: number;
  restartSignal?: number;
  onFocus?: () => void;
  onShellMeta?: (meta: { shellLabel: string; cwd: string }) => void;
  onExit?: (exitCode: number | null) => void;
}

function buildXtermTheme(palette: ThemePalette): ITheme {
  const isLight = Boolean(palette.isLight);
  return {
    background: palette.bg,
    foreground: palette.text,
    cursor: palette.accent,
    cursorAccent: palette.bg,
    selectionBackground: hexWithAlpha(palette.accent, isLight ? 0.28 : 0.34),
    selectionForeground: undefined,
    black: isLight ? '#1E293B' : '#0F172A',
    red: isLight ? '#DC2626' : '#F87171',
    green: isLight ? '#16A34A' : '#4ADE80',
    yellow: isLight ? '#CA8A04' : '#FACC15',
    blue: isLight ? '#2563EB' : '#60A5FA',
    magenta: isLight ? '#9333EA' : '#C084FC',
    cyan: isLight ? '#0891B2' : '#22D3EE',
    white: isLight ? '#475569' : '#E2E8F0',
    brightBlack: isLight ? '#64748B' : '#64748B',
    brightRed: isLight ? '#EF4444' : '#FB7185',
    brightGreen: isLight ? '#22C55E' : '#86EFAC',
    brightYellow: isLight ? '#EAB308' : '#FDE047',
    brightBlue: isLight ? '#3B82F6' : '#93C5FD',
    brightMagenta: isLight ? '#A855F7' : '#D8B4FE',
    brightCyan: isLight ? '#06B6D4' : '#67E8F9',
    brightWhite: isLight ? '#0F172A' : '#F8FAFC',
  };
}

export const XtermPtyPane: React.FC<XtermPtyPaneProps> = ({
  cwd,
  shell,
  palette,
  fontFamily,
  fontSize = 13,
  visible,
  focused,
  clearSignal = 0,
  restartSignal = 0,
  onFocus,
  onShellMeta,
  onExit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const ptyIdRef = useRef<string | null>(null);
  const onShellMetaRef = useRef(onShellMeta);
  const onExitRef = useRef(onExit);
  const [spawnError, setSpawnError] = useState<string | null>(null);
  const [booting, setBooting] = useState<boolean>(true);

  onShellMetaRef.current = onShellMeta;
  onExitRef.current = onExit;

  const clampedFontSize = Math.max(10, Math.min(22, Math.round(fontSize)));
  const xtermTheme = useMemo(() => buildXtermTheme(palette), [palette]);

  // Spawn & bind native PTY session for the lifetime of this pane (re-runs only on explicit restartSignal)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;
    let unlistenData: (() => void) | null = null;
    let unlistenExit: (() => void) | null = null;
    let resizeRaf: number | null = null;
    let bootFallbackTimer: number | null = null;
    let lastCols = 0;
    let lastRows = 0;

    setSpawnError(null);
    setBooting(true);

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'block',
      fontFamily: `"${fontFamily}", "JetBrains Mono", "Fira Code", Menlo, Consolas, monospace`,
      fontSize: clampedFontSize,
      lineHeight: 1.28,
      letterSpacing: 0,
      scrollback: 5000,
      convertEol: false,
      allowProposedApi: false,
      theme: xtermTheme,
    });

    const fitAddon = new FitAddon();
    const webLinksAddon = new WebLinksAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);

    term.open(el);
    termRef.current = term;
    fitRef.current = fitAddon;

    const sendPtyResize = async (invokeFn: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) => {
      const sid = ptyIdRef.current;
      if (!sid) return;
      try {
        fitAddon.fit();
      } catch {
        return;
      }
      const cols = Math.max(2, term.cols);
      const rows = Math.max(2, term.rows);
      if (cols === lastCols && rows === lastRows) return;
      lastCols = cols;
      lastRows = rows;
      await invokeFn('pty_resize', { sessionId: sid, cols, rows }).catch(() => {});
    };

    let invokeRef: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null = null;

    // Real VS Code-style Ctrl+C (copy if selection, else SIGINT \x03), Ctrl+V paste, Ctrl+L clear
    term.attachCustomKeyEventHandler((ev: KeyboardEvent) => {
      if (ev.type !== 'keydown') return true;
      const isCtrlOrMeta = ev.ctrlKey || ev.metaKey;
      const key = ev.key.toLowerCase();

      if (isCtrlOrMeta && key === 'c' && !ev.altKey) {
        if (ev.shiftKey || term.hasSelection()) {
          const sel = term.getSelection();
          if (sel) {
            void navigator.clipboard?.writeText(sel).catch(() => {});
          }
          if (!ev.shiftKey) term.clearSelection();
          return false;
        }
        // Let xterm send real SIGINT (\x03) to the native PTY
        return true;
      }

      if (isCtrlOrMeta && key === 'v' && !ev.altKey) {
        void navigator.clipboard
          ?.readText()
          .then((text) => {
            if (!text) return;
            const sid = ptyIdRef.current;
            if (sid && invokeRef) {
              void invokeRef('pty_write', { sessionId: sid, data: text }).catch(() => {});
            }
          })
          .catch(() => {});
        return false;
      }

      if (isCtrlOrMeta && key === 'l' && !ev.shiftKey && !ev.altKey) {
        term.clear();
        return true;
      }

      // Let IDE global shortcuts like Ctrl+J toggle the terminal drawer cleanly
      if (isCtrlOrMeta && !ev.shiftKey && !ev.altKey && (key === 'j' || key === ',')) {
        return false;
      }

      return true;
    });

    const dataDisposable = term.onData((data) => {
      const sid = ptyIdRef.current;
      if (sid && invokeRef) {
        void invokeRef('pty_write', { sessionId: sid, data }).catch(() => {});
      }
    });

    const ro = new ResizeObserver(() => {
      if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf);
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = null;
        if (disposed || !invokeRef) return;
        if (el.clientWidth < 16 || el.clientHeight < 16) return;
        void sendPtyResize(invokeRef);
      });
    });
    ro.observe(el);

    void (async () => {
      try {
        const [{ invoke }, { listen }] = await Promise.all([
          import('@tauri-apps/api/core'),
          import('@tauri-apps/api/event'),
        ]);
        if (disposed) return;
        invokeRef = invoke;

        try {
          fitAddon.fit();
        } catch {
          // container might still be measuring
        }

        const initCols = Math.max(40, term.cols || 100);
        const initRows = Math.max(8, term.rows || 24);
        lastCols = initCols;
        lastRows = initRows;

        // Pre-generate sessionId and attach BOTH Tauri event listeners BEFORE invoking `pty_spawn`
        // so initial shell prompt bytes emitted immediately after spawn are never dropped.
        const clientSessionId = `pty_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

        const [unData, unExit] = await Promise.all([
          listen<string>(`pty:data:${clientSessionId}`, (event) => {
            if (disposed) return;
            if (typeof event.payload === 'string' && event.payload.length > 0) {
              setBooting(false);
              if (bootFallbackTimer !== null) {
                window.clearTimeout(bootFallbackTimer);
                bootFallbackTimer = null;
              }
              term.write(event.payload);
            }
          }),
          listen<{ exitCode: number | null }>(`pty:exit:${clientSessionId}`, (event) => {
            if (disposed) return;
            const code = event.payload?.exitCode ?? null;
            ptyIdRef.current = null;
            setBooting(false);
            if (bootFallbackTimer !== null) {
              window.clearTimeout(bootFallbackTimer);
              bootFallbackTimer = null;
            }
            term.write(`\r\n\x1b[2m[process exited${code !== null ? ` with code ${code}` : ''}]\x1b[0m\r\n`);
            onExitRef.current?.(code);
          }),
        ]);

        if (disposed) {
          unData();
          unExit();
          return;
        }
        unlistenData = unData;
        unlistenExit = unExit;

        const spawned = await invoke<{
          sessionId: string;
          shellLabel: string;
          shellPath: string;
          cwd: string;
        }>('pty_spawn', {
          sessionId: clientSessionId,
          cwd: cwd || null,
          shell: shell && shell !== 'sql' && shell !== 'python' ? shell : null,
          cols: initCols,
          rows: initRows,
        });

        if (disposed) {
          void invoke('pty_kill', { sessionId: spawned.sessionId }).catch(() => {});
          return;
        }

        ptyIdRef.current = spawned.sessionId;
        onShellMetaRef.current?.({
          shellLabel: spawned.shellLabel,
          cwd: spawned.cwd,
        });

        // Safety net: never leave the booting indicator stuck if a shell starts with a silent prompt
        bootFallbackTimer = window.setTimeout(() => {
          bootFallbackTimer = null;
          if (!disposed) {
            setBooting(false);
          }
        }, 1500);

        // Re-fit once connected so shells like oh-my-posh / pwsh paint prompts at exact viewport width
        window.requestAnimationFrame(() => {
          if (!disposed && invokeRef) {
            void sendPtyResize(invokeRef);
            if (focused) term.focus();
          }
        });
      } catch (err) {
        if (!disposed) {
          const msg = err instanceof Error ? err.message : String(err);
          setBooting(false);
          setSpawnError(msg);
          term.write(`\r\n\x1b[31mFailed to start native PTY: ${msg}\x1b[0m\r\n`);
        }
      }
    })();

    return () => {
      disposed = true;
      if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf);
      if (bootFallbackTimer !== null) window.clearTimeout(bootFallbackTimer);
      ro.disconnect();
      dataDisposable.dispose();
      unlistenData?.();
      unlistenExit?.();
      const sid = ptyIdRef.current;
      ptyIdRef.current = null;
      if (sid && invokeRef) {
        void invokeRef('pty_kill', { sessionId: sid }).catch(() => {});
      }
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
    // Respawn when restartSignal or project cwd changes so the shell always opens in the active project folder
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restartSignal, cwd]);

  // Live theme sync without respawning PTY
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = xtermTheme;
    }
  }, [xtermTheme]);

  // Live font family & size sync + reflow
  useEffect(() => {
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    term.options.fontFamily = `"${fontFamily}", "JetBrains Mono", "Fira Code", Menlo, Consolas, monospace`;
    term.options.fontSize = clampedFontSize;
    if (visible) {
      window.requestAnimationFrame(() => {
        try {
          fit.fit();
          const sid = ptyIdRef.current;
          if (sid) {
            void import('@tauri-apps/api/core')
              .then(({ invoke }) => invoke('pty_resize', { sessionId: sid, cols: Math.max(2, term.cols), rows: Math.max(2, term.rows) }))
              .catch(() => {});
          }
        } catch {
          // ignore
        }
      });
    }
  }, [fontFamily, clampedFontSize, visible]);

  // Clear trigger
  useEffect(() => {
    if (clearSignal > 0) {
      termRef.current?.clear();
    }
  }, [clearSignal]);

  // Re-fit and focus when becoming visible/focused
  useEffect(() => {
    if (!visible) return;
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    const raf = window.requestAnimationFrame(() => {
      try {
        fit.fit();
        const sid = ptyIdRef.current;
        if (sid) {
          void import('@tauri-apps/api/core')
            .then(({ invoke }) => invoke('pty_resize', { sessionId: sid, cols: Math.max(2, term.cols), rows: Math.max(2, term.rows) }))
            .catch(() => {});
        }
      } catch {
        // ignore
      }
      if (focused) term.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [visible, focused]);

  return (
    <div
      onMouseDown={() => onFocus?.()}
      className="relative h-full min-h-0 w-full min-w-0 overflow-hidden px-2 py-1.5"
      style={{
        backgroundColor: palette.bg,
        display: visible ? 'block' : 'none',
      }}
    >
      <div ref={containerRef} className="h-full w-full" />
      {booting && !spawnError && (
        <div
          className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-2 text-[11px]"
          style={{ color: palette.muted }}
        >
          <span
            className="inline-block h-1.5 w-1.5 animate-pulse rounded-full"
            style={{ backgroundColor: palette.accent }}
          />
          <span>Starting shell{cwd ? ` in ${cwd.split(/[\\/]/).filter(Boolean).pop()}` : ''}…</span>
        </div>
      )}
      {spawnError && (
        <div
          className="pointer-events-none absolute right-2 bottom-2 rounded px-2 py-1 text-[10.5px]"
          style={{
            backgroundColor: palette.sidebarBg,
            color: '#FB7185',
            border: `1px solid ${hexWithAlpha('#FB7185', 0.3)}`,
          }}
        >
          {spawnError}
        </div>
      )}
    </div>
  );
};
