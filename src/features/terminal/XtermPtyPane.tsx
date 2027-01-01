import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MINDFORGE_DRAG_MIME } from '../../utils/dragBus';
import { TerminalSearchBar, type TerminalSearchOptions } from './TerminalSearchBar';
import { TerminalPaneOverlays, type TerminalExitInfo } from './TerminalPaneOverlays';
import { registerActivePtyHandle } from './ptyCommandBus';
import { recordTerminalExit, recordTerminalOutput } from '../agent/terminalContextStore';

export interface XtermRestartRequest {
  seq: number;
  cleanProfile?: boolean;
  profileId?: string;
}

interface XtermPtyPaneProps {
  sessionKey: string;
  cwd?: string;
  workspaceRootPath?: string | null;
  shell?: string;
  palette: ThemePalette;
  fontFamily: string;
  fontSize?: number;
  cursorStyle?: 'block' | 'bar' | 'underline';
  cursorBlink?: boolean;
  scrollback?: number;
  visible: boolean;
  focused: boolean;
  clearSignal?: number;
  searchOpenSignal?: number;
  restartRequest?: XtermRestartRequest;
  onFocus?: () => void;
  onActivity?: () => void;
  onJumpToFileLine?: (filePathOrName: string, line1Based: number) => void;
  onRequestRestart?: (opts?: { cleanProfile?: boolean; profileId?: string }) => void;
  onShellMeta?: (meta: { shellLabel: string; profileId: string; cwd: string }) => void;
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
    brightBlack: '#64748B',
    brightRed: isLight ? '#EF4444' : '#FB7185',
    brightGreen: isLight ? '#22C55E' : '#86EFAC',
    brightYellow: isLight ? '#EAB308' : '#FDE047',
    brightBlue: isLight ? '#3B82F6' : '#93C5FD',
    brightMagenta: isLight ? '#A855F7' : '#D8B4FE',
    brightCyan: isLight ? '#06B6D4' : '#67E8F9',
    brightWhite: isLight ? '#0F172A' : '#F8FAFC',
  };
}

export const XtermPtyPane: React.FC<XtermPtyPaneProps> = React.memo(({
  cwd,
  workspaceRootPath,
  shell,
  palette,
  fontFamily,
  fontSize = 13,
  cursorStyle = 'block',
  cursorBlink = true,
  scrollback = 10000,
  visible,
  focused,
  clearSignal = 0,
  searchOpenSignal = 0,
  restartRequest,
  onFocus,
  onActivity,
  onJumpToFileLine,
  onRequestRestart,
  onShellMeta,
  onExit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const ptyIdRef = useRef<string | null>(null);
  const profileIdRef = useRef<string>(shell || 'shell');
  const unregisterBusRef = useRef<(() => void) | null>(null);
  const lastSizeRef = useRef<{ cols: number; rows: number }>({ cols: 0, rows: 0 });
  const visibleRef = useRef(visible);
  const focusedRef = useRef(focused);
  const cwdRef = useRef(cwd);
  const shellRef = useRef(shell);
  const onShellMetaRef = useRef(onShellMeta);
  const onExitRef = useRef(onExit);
  const onActivityRef = useRef(onActivity);
  const onJumpToFileLineRef = useRef(onJumpToFileLine);
  const [spawnError, setSpawnError] = useState<string | null>(null);
  const [booting, setBooting] = useState<boolean>(true);
  const [exitInfo, setExitInfo] = useState<TerminalExitInfo | null>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [hasNewOutputWhileScrolled, setHasNewOutputWhileScrolled] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fontZoomDelta, setFontZoomDelta] = useState(0);
  const scrolledUpRef = useRef(false);
  const pendingWriteBytesRef = useRef(0);
  const ptyPausedRef = useRef(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpts, setSearchOpts] = useState<TerminalSearchOptions>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  });
  const [searchResults, setSearchResults] = useState<{ index: number; count: number }>({
    index: -1,
    count: 0,
  });

  visibleRef.current = visible;
  focusedRef.current = focused;
  cwdRef.current = cwd;
  shellRef.current = shell;
  onShellMetaRef.current = onShellMeta;
  onExitRef.current = onExit;
  onActivityRef.current = onActivity;
  onJumpToFileLineRef.current = onJumpToFileLine;

  const clampedFontSize = Math.max(10, Math.min(22, Math.round(fontSize + fontZoomDelta)));
  const xtermTheme = useMemo(() => buildXtermTheme(palette), [palette]);
  const restartSeq = restartRequest?.seq ?? 0;
  const restartCleanProfile = Boolean(restartRequest?.cleanProfile);
  const restartProfileId = restartRequest?.profileId;

  // Spawn & bind native PTY session for the lifetime of this pane.
  // NEVER respawn on `cwd` prop changes so running tests/servers are never killed when switching tabs or workspaces.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;
    let unlistenData: (() => void) | null = null;
    let unlistenExit: (() => void) | null = null;
    let resizeTimer: number | null = null;
    let bootFallbackTimer: number | null = null;

    setSpawnError(null);
    setExitInfo(null);
    setScrolledUp(false);
    setHasNewOutputWhileScrolled(false);
    scrolledUpRef.current = false;
    pendingWriteBytesRef.current = 0;
    ptyPausedRef.current = false;
    setBooting(true);
    lastSizeRef.current = { cols: 0, rows: 0 };

    const term = new Terminal({
      cursorBlink,
      cursorStyle,
      fontFamily: `"${fontFamily}", "JetBrains Mono", "Fira Code", Menlo, Consolas, monospace`,
      fontSize: clampedFontSize,
      lineHeight: 1.24,
      letterSpacing: 0,
      scrollback: Math.max(1000, Math.min(50000, scrollback)),
      smoothScrollDuration: 0,
      fastScrollSensitivity: 5,
      convertEol: false,
      allowProposedApi: false,
      theme: xtermTheme,
    });

    const fitAddon = new FitAddon();
    const webLinksAddon = new WebLinksAddon();
    const searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);
    term.loadAddon(searchAddon);

    term.open(el);
    termRef.current = term;
    fitRef.current = fitAddon;
    searchAddonRef.current = searchAddon;

    const searchResultsDisposable = searchAddon.onDidChangeResults((res) => {
      if (disposed) return;
      setSearchResults({ index: res.resultIndex, count: res.resultCount });
    });

    // Throttled scroll-only listener (never runs on keystroke echo!)
    let scrollCheckTimer: number | null = null;
    const syncScrollLock = () => {
      if (disposed || scrollCheckTimer !== null) return;
      scrollCheckTimer = window.setTimeout(() => {
        scrollCheckTimer = null;
        if (disposed) return;
        const buf = term.buffer.active;
        const isUp = buf.baseY - buf.viewportY > 2;
        if (isUp !== scrolledUpRef.current) {
          scrolledUpRef.current = isUp;
          setScrolledUp(isUp);
          if (!isUp) setHasNewOutputWhileScrolled(false);
        }
      }, 80);
    };
    const scrollDisposable = term.onScroll(syncScrollLock);

    // Live CWD tracking via OSC 7 (file://host/path) emitted by PowerShell, Bash, Zsh, Fish
    const osc7Disposable = term.parser.registerOscHandler(7, (data) => {
      if (disposed) return false;
      try {
        const idx = data.indexOf('file://');
        if (idx === -1) return false;
        const url = new URL(data.slice(idx).trim());
        let nextPath = decodeURIComponent(url.pathname);
        // Strip leading slash on Windows drive paths like `/C:/Users/...`
        if (/^\/[A-Za-z]:\//.test(nextPath)) nextPath = nextPath.slice(1);
        if (nextPath) {
          onShellMetaRef.current?.({
            shellLabel: profileIdRef.current,
            profileId: profileIdRef.current,
            cwd: nextPath,
          });
        }
      } catch {
        // ignore malformed OSC 7 sequence
      }
      return true;
    });

    // Clickable file:line and Python traceback link provider directly inside native xterm output
    const fileLinkRe =
      /(File\s+"([^"]+)",\s+line\s+(\d+))|((?:[A-Za-z]:[\\/]|[\w.-]+[\\/])*[\w.-]+\.(?:ts|tsx|js|jsx|py|rs|go|java|c|cpp|h|hpp|css|scss|html|json|md|sql|lua|toml|yaml|yml):(\d+)(?::\d+)?)/g;
    const linkProviderDisposable = term.registerLinkProvider({
      provideLinks(bufferLineNumber, callback) {
        const line = term.buffer.active.getLine(bufferLineNumber - 1);
        if (!line) return callback(undefined);
        const text = line.translateToString(true);
        if (!text.includes(':') && !text.includes('File "')) return callback(undefined);
        const links: Array<{
          range: { start: { x: number; y: number }; end: { x: number; y: number } };
          text: string;
          activate: () => void;
        }> = [];
        fileLinkRe.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = fileLinkRe.exec(text)) !== null) {
          const full = m[0];
          const targetPath = m[2] ?? full.replace(/:\d+(?::\d+)?$/, '');
          const lineNum = Number(m[3] ?? m[5] ?? 1);
          const startX = m.index + 1;
          const endX = m.index + full.length;
          links.push({
            range: {
              start: { x: startX, y: bufferLineNumber },
              end: { x: endX, y: bufferLineNumber },
            },
            text: full,
            activate: () => {
              onJumpToFileLineRef.current?.(targetPath, Math.max(1, lineNum));
            },
          });
        }
        callback(links.length > 0 ? links : undefined);
      },
    });

    const sendPtyResize = () => {
      const sid = ptyIdRef.current;
      if (!sid || !visibleRef.current) return;
      if (el.clientWidth < 16 || el.clientHeight < 16) return;
      try {
        fitAddon.fit();
      } catch {
        return;
      }
      const cols = Math.max(2, term.cols);
      const rows = Math.max(2, term.rows);
      if (cols === lastSizeRef.current.cols && rows === lastSizeRef.current.rows) return;
      lastSizeRef.current = { cols, rows };
      void invoke('pty_resize', { sessionId: sid, cols, rows }).catch(() => {});
    };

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
        return true;
      }

      if (isCtrlOrMeta && key === 'v' && !ev.altKey) {
        void navigator.clipboard
          ?.readText()
          .then((text) => {
            if (!text) return;
            const sid = ptyIdRef.current;
            if (sid) {
              void invoke('pty_write', { sessionId: sid, data: text }).catch(() => {});
            }
          })
          .catch(() => {});
        return false;
      }

      if (isCtrlOrMeta && key === 'f' && !ev.shiftKey && !ev.altKey) {
        const sel = term.getSelection().trim();
        if (sel && !sel.includes('\n')) setSearchQuery(sel);
        setSearchOpen(true);
        return false;
      }

      if (isCtrlOrMeta && (key === 'l' || key === 'k') && !ev.shiftKey && !ev.altKey) {
        term.clear();
        return key === 'l';
      }

      // Independent terminal font zoom: Ctrl+= / Ctrl+- / Ctrl+0
      if (isCtrlOrMeta && !ev.altKey && (key === '=' || key === '+')) {
        ev.preventDefault();
        setFontZoomDelta((d) => Math.min(8, d + 1));
        return false;
      }
      if (isCtrlOrMeta && !ev.altKey && key === '-') {
        ev.preventDefault();
        setFontZoomDelta((d) => Math.max(-6, d - 1));
        return false;
      }
      if (isCtrlOrMeta && !ev.altKey && key === '0') {
        ev.preventDefault();
        setFontZoomDelta(0);
        return false;
      }

      // Let global IDE & terminal session shortcuts pass through instead of being swallowed by xterm
      if (ev.altKey && !isCtrlOrMeta && !ev.shiftKey && (key === 'm' || ev.code === 'KeyM')) {
        return false;
      }
      if (
        isCtrlOrMeta &&
        !ev.altKey &&
        ((!ev.shiftKey && (key === 'j' || key === ',' || key === 'p' || key === 'b' || ev.code === 'Backquote')) ||
          (ev.shiftKey &&
            (key === 'p' || key === 'b' || key === 'e' || key === 'g' || key === 'l' || key === '5' || ev.code === 'Backquote')))
      ) {
        return false;
      }
      if (isCtrlOrMeta && ev.altKey && !ev.shiftKey && (key === 'x' || key === 'b')) {
        return false;
      }

      return true;
    });

    const dataDisposable = term.onData((data) => {
      const sid = ptyIdRef.current;
      if (sid) {
        void invoke('pty_write', { sessionId: sid, data }).catch(() => {});
      }
    });

    const ro = new ResizeObserver(() => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        if (disposed) return;
        sendPtyResize();
      }, 24);
    });
    ro.observe(el);

    // Repaint cleanly when returning to the IDE from a browser or background window
    const onWindowRestore = () => {
      if (disposed || !visibleRef.current) return;
      if (document.visibilityState === 'hidden') return;
      sendPtyResize();
      if (term.rows > 0) {
        term.refresh(0, term.rows - 1);
      }
    };
    window.addEventListener('focus', onWindowRestore);
    document.addEventListener('visibilitychange', onWindowRestore);

    void (async () => {
      try {
        try {
          fitAddon.fit();
        } catch {
          // container might still be measuring
        }

        const initCols = Math.max(40, term.cols || 100);
        const initRows = Math.max(8, term.rows || 24);
        lastSizeRef.current = { cols: initCols, rows: initRows };

        const clientSessionId = `pty_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

        const [unData, unExit] = await Promise.all([
          listen<string>(`pty:data:${clientSessionId}`, (event) => {
            if (disposed) return;
            const chunk = event.payload;
            if (typeof chunk === 'string' && chunk.length > 0) {
              setBooting(false);
              if (bootFallbackTimer !== null) {
                window.clearTimeout(bootFallbackTimer);
                bootFallbackTimer = null;
              }
              recordTerminalOutput(chunk);
              // Zero-overhead direct write for interactive keystrokes; watermark backpressure only on large bursts (>4KB)
              if (chunk.length <= 4096 && !ptyPausedRef.current) {
                term.write(chunk);
              } else {
                const HIGH_WATERMARK = 256 * 1024;
                const LOW_WATERMARK = 64 * 1024;
                pendingWriteBytesRef.current += chunk.length;
                if (!ptyPausedRef.current && pendingWriteBytesRef.current >= HIGH_WATERMARK) {
                  ptyPausedRef.current = true;
                  const sid = ptyIdRef.current;
                  if (sid) void invoke('pty_set_paused', { sessionId: sid, paused: true }).catch(() => {});
                }
                term.write(chunk, () => {
                  pendingWriteBytesRef.current = Math.max(0, pendingWriteBytesRef.current - chunk.length);
                  if (ptyPausedRef.current && pendingWriteBytesRef.current <= LOW_WATERMARK) {
                    ptyPausedRef.current = false;
                    const sid = ptyIdRef.current;
                    if (sid) void invoke('pty_set_paused', { sessionId: sid, paused: false }).catch(() => {});
                  }
                });
              }
              if (scrolledUpRef.current) {
                setHasNewOutputWhileScrolled(true);
              }
              if (!visibleRef.current) {
                onActivityRef.current?.();
              }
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
            recordTerminalExit(code);
            setExitInfo({ code });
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

        const targetShell = restartProfileId ?? shellRef.current;
        const spawned = await invoke<{
          sessionId: string;
          shellLabel: string;
          shellPath: string;
          profileId: string;
          cwd: string;
        }>('pty_spawn', {
          sessionId: clientSessionId,
          cwd: cwdRef.current || null,
          shell: targetShell && targetShell !== 'python' ? targetShell : null,
          cols: initCols,
          rows: initRows,
          cleanProfile: restartCleanProfile,
        });

        if (disposed) {
          void invoke('pty_kill', { sessionId: spawned.sessionId }).catch(() => {});
          return;
        }

        ptyIdRef.current = spawned.sessionId;
        profileIdRef.current = spawned.profileId || spawned.shellLabel || 'shell';
        if (visibleRef.current || focusedRef.current) {
          unregisterBusRef.current?.();
          unregisterBusRef.current = registerActivePtyHandle({
            profileId: profileIdRef.current,
            writeLine: (cmd: string) => {
              const sid = ptyIdRef.current;
              if (sid) {
                void invoke('pty_write', { sessionId: sid, data: `${cmd}\r` }).catch(() => {});
              }
            },
          });
        }
        onShellMetaRef.current?.({
          shellLabel: spawned.shellLabel,
          profileId: spawned.profileId || spawned.shellLabel,
          cwd: spawned.cwd,
        });

        bootFallbackTimer = window.setTimeout(() => {
          bootFallbackTimer = null;
          if (!disposed) setBooting(false);
        }, 1200);

        window.setTimeout(() => {
          if (!disposed) {
            sendPtyResize();
            if (focusedRef.current && visibleRef.current) term.focus();
          }
        }, 16);
      } catch (err) {
        if (!disposed) {
          const msg = err instanceof Error ? err.message : String(err);
          setBooting(false);
          setSpawnError(msg);
          setExitInfo({ code: 1, error: msg });
          term.write(`\r\n\x1b[31mFailed to start native PTY: ${msg}\x1b[0m\r\n`);
        }
      }
    })();

    return () => {
      disposed = true;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      if (bootFallbackTimer !== null) window.clearTimeout(bootFallbackTimer);
      if (scrollCheckTimer !== null) window.clearTimeout(scrollCheckTimer);
      window.removeEventListener('focus', onWindowRestore);
      document.removeEventListener('visibilitychange', onWindowRestore);
      ro.disconnect();
      linkProviderDisposable.dispose();
      searchResultsDisposable.dispose();
      scrollDisposable.dispose();
      osc7Disposable.dispose();
      dataDisposable.dispose();
      unlistenData?.();
      unlistenExit?.();
      unregisterBusRef.current?.();
      unregisterBusRef.current = null;
      const sid = ptyIdRef.current;
      ptyIdRef.current = null;
      if (sid) {
        void invoke('pty_kill', { sessionId: sid }).catch(() => {});
      }
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      searchAddonRef.current = null;
    };
    // Respawn ONLY on explicit restart/profile-reset request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restartSeq]);

  // Live theme & cursor/scrollback settings sync without respawning PTY
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = xtermTheme;
    term.options.cursorStyle = cursorStyle;
    term.options.cursorBlink = cursorBlink;
    term.options.scrollback = Math.max(1000, Math.min(50000, scrollback));
    if (term.rows > 0) {
      term.refresh(0, term.rows - 1);
    }
  }, [xtermTheme, cursorStyle, cursorBlink, scrollback]);

  // Live font family & size sync + reflow
  useEffect(() => {
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    term.options.fontFamily = `"${fontFamily}", "JetBrains Mono", "Fira Code", Menlo, Consolas, monospace`;
    term.options.fontSize = clampedFontSize;
    if (visible) {
      const timer = window.setTimeout(() => {
        try {
          fit.fit();
          const sid = ptyIdRef.current;
          if (sid) {
            const cols = Math.max(2, term.cols);
            const rows = Math.max(2, term.rows);
            lastSizeRef.current = { cols, rows };
            void invoke('pty_resize', { sessionId: sid, cols, rows }).catch(() => {});
          }
        } catch {
          // ignore
        }
      }, 16);
      return () => window.clearTimeout(timer);
    }
  }, [fontFamily, clampedFontSize, visible]);

  // Clear trigger
  useEffect(() => {
    if (clearSignal > 0) {
      termRef.current?.clear();
    }
  }, [clearSignal]);

  // External search button trigger from TerminalHeaderBar
  useEffect(() => {
    if (searchOpenSignal > 0 && visible) {
      const sel = termRef.current?.getSelection().trim();
      if (sel && !sel.includes('\n')) setSearchQuery(sel);
      setSearchOpen(true);
    }
  }, [searchOpenSignal, visible]);

  // Run live incremental search whenever query or search options change
  const runSearch = useCallback(
    (direction: 'next' | 'prev', query: string, opts: TerminalSearchOptions, incremental = false) => {
      const addon = searchAddonRef.current;
      if (!addon) return;
      if (!query) {
        addon.clearDecorations();
        setSearchResults({ index: -1, count: 0 });
        return;
      }
      const searchOptions = {
        caseSensitive: opts.caseSensitive,
        wholeWord: opts.wholeWord,
        regex: opts.regex,
        incremental,
        decorations: {
          matchOverviewRuler: hexWithAlpha(palette.accent, 0.55),
          activeMatchColorOverviewRuler: palette.accent,
          matchBackground: hexWithAlpha(palette.accent, 0.25),
          activeMatchBackground: hexWithAlpha(palette.accent, 0.55),
        },
      };
      if (direction === 'next') addon.findNext(query, searchOptions);
      else addon.findPrevious(query, searchOptions);
    },
    [palette.accent]
  );

  useEffect(() => {
    if (!searchOpen) return;
    runSearch('next', searchQuery, searchOpts, true);
  }, [searchOpen, searchQuery, searchOpts, runSearch]);

  // Register this pane as the active live PTY target for Run Code whenever visible/focused
  useEffect(() => {
    if (!visible && !focused) return;
    if (!ptyIdRef.current) return;
    unregisterBusRef.current?.();
    unregisterBusRef.current = registerActivePtyHandle({
      profileId: profileIdRef.current,
      writeLine: (cmd: string) => {
        const sid = ptyIdRef.current;
        if (sid) {
          void invoke('pty_write', { sessionId: sid, data: `${cmd}\r` }).catch(() => {});
        }
      },
    });
  }, [visible, focused]);

  // Re-fit, refresh viewport, and focus when becoming visible/focused
  useEffect(() => {
    if (!visible) return;
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    const timer = window.setTimeout(() => {
      try {
        fit.fit();
        const sid = ptyIdRef.current;
        if (sid) {
          const cols = Math.max(2, term.cols);
          const rows = Math.max(2, term.rows);
          if (cols !== lastSizeRef.current.cols || rows !== lastSizeRef.current.rows) {
            lastSizeRef.current = { cols, rows };
            void invoke('pty_resize', { sessionId: sid, cols, rows }).catch(() => {});
          }
        }
        if (term.rows > 0) {
          term.refresh(0, term.rows - 1);
        }
      } catch {
        // ignore
      }
      if (focused) term.focus();
    }, 16);
    return () => window.clearTimeout(timer);
  }, [visible, focused]);

  const handleDropPath = (e: React.DragEvent<HTMLDivElement>) => {
    setDragOver(false);
    const sid = ptyIdRef.current;
    if (!sid) return;
    let droppedPath = '';
    const mfRaw = e.dataTransfer.getData(MINDFORGE_DRAG_MIME);
    if (mfRaw) {
      try {
        const parsed = JSON.parse(mfRaw) as { path?: string; name?: string };
        const rel = parsed.path || parsed.name || '';
        if (rel) {
          droppedPath = workspaceRootPath
            ? `${workspaceRootPath.replace(/[\\/]+$/, '')}/${rel.replace(/^[\\/]+/, '')}`
            : rel;
        }
      } catch {
        // ignore
      }
    }
    if (!droppedPath) {
      const plain = e.dataTransfer.getData('text/plain').trim();
      if (plain) droppedPath = plain;
    }
    if (!droppedPath) return;
    e.preventDefault();
    e.stopPropagation();
    const isPs = profileIdRef.current === 'pwsh' || profileIdRef.current === 'powershell';
    const norm = isPs || profileIdRef.current === 'cmd' ? droppedPath.replace(/\//g, '\\') : droppedPath;
    const quoted = /\s/.test(norm)
      ? isPs
        ? `'${norm.replace(/'/g, "''")}'`
        : `"${norm.replace(/"/g, '\\"')}"`
      : norm;
    void invoke('pty_write', { sessionId: sid, data: `${quoted} ` }).catch(() => {});
    termRef.current?.focus();
  };

  return (
    <div
      onMouseDown={() => onFocus?.()}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME) || e.dataTransfer.types.includes('text/plain')) {
          e.preventDefault();
          e.stopPropagation();
          if (!dragOver) setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDropPath}
      onContextMenu={(e) => {
        // VS Code-style right-click: copy selection if present, otherwise paste from clipboard
        const term = termRef.current;
        if (!term) return;
        e.preventDefault();
        if (term.hasSelection()) {
          const sel = term.getSelection();
          if (sel) void navigator.clipboard?.writeText(sel).catch(() => {});
          term.clearSelection();
        } else {
          void navigator.clipboard
            ?.readText()
            .then((text) => {
              const sid = ptyIdRef.current;
              if (text && sid) void invoke('pty_write', { sessionId: sid, data: text }).catch(() => {});
            })
            .catch(() => {});
        }
      }}
      className="relative h-full min-h-0 w-full min-w-0 overflow-hidden px-2 py-1.5"
      style={{
        backgroundColor: palette.bg,
        display: visible ? 'block' : 'none',
        boxShadow: dragOver ? `inset 0 0 0 1.5px ${palette.accent}` : undefined,
      }}
    >
      <div ref={containerRef} className="h-full w-full" />
      <TerminalSearchBar
        open={searchOpen}
        query={searchQuery}
        options={searchOpts}
        resultIndex={searchResults.index}
        resultCount={searchResults.count}
        palette={palette}
        onQueryChange={setSearchQuery}
        onToggleOption={(key) => setSearchOpts((prev) => ({ ...prev, [key]: !prev[key] }))}
        onFindNext={() => runSearch('next', searchQuery, searchOpts, false)}
        onFindPrev={() => runSearch('prev', searchQuery, searchOpts, false)}
        onClose={() => {
          setSearchOpen(false);
          searchAddonRef.current?.clearDecorations();
          termRef.current?.focus();
        }}
      />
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
      <TerminalPaneOverlays
        palette={palette}
        scrolledUp={scrolledUp && !exitInfo}
        hasNewOutputWhileScrolled={hasNewOutputWhileScrolled}
        onJumpToBottom={() => {
          termRef.current?.scrollToBottom();
          scrolledUpRef.current = false;
          setScrolledUp(false);
          setHasNewOutputWhileScrolled(false);
          termRef.current?.focus();
        }}
        exitInfo={exitInfo}
        onRestart={(opts) => onRequestRestart?.(opts)}
        onDismissExit={() => setExitInfo(null)}
      />
    </div>
  );
});

XtermPtyPane.displayName = 'XtermPtyPane';
