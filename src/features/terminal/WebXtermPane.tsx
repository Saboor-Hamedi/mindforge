/**
 * @file src/features/terminal/WebXtermPane.tsx
 * @description Genuine inline xterm.js terminal for web mode backed by the server's
 * persistent Bash endpoints (`/api/terminal/exec-stream`, `/complete`, `/interrupt`).
 * Provides a normal interactive shell prompt directly inside xterm — no bottom input bar
 * and no "Ready in ~" banner.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MINDFORGE_DRAG_MIME } from '../../utils/dragBus';
import { TerminalSearchBar, type TerminalSearchOptions } from './TerminalSearchBar';
import { registerActivePtyHandle } from './ptyCommandBus';
import { formatShortCwd, MAX_HISTORY_ENTRIES, readSseStream } from './terminalHelpers';
import {
  recordTerminalCommand,
  recordTerminalExit,
  recordTerminalOutput,
} from '../agent/terminalContextStore';

interface WebXtermPaneProps {
  sessionId: string;
  cwd?: string;
  gitBranch?: string;
  workspaceRootPath?: string | null;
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
  sessionColor: string;
  onFocus?: () => void;
  onActivity?: () => void;
  onJumpToFileLine?: (filePathOrName: string, line1Based: number) => void;
  onCwdChange?: (cwd: string, gitBranch?: string) => void;
  onRunningChange?: (running: boolean, exitCode?: number, elapsedMs?: number) => void;
  onSpecialCommand?: (cmd: string) => boolean;
  onExit?: () => void;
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

function hexToRgbAnsi(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '';
  return `\x1b[38;2;${r};${g};${b}m`;
}

function normalizeCrLf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

export const WebXtermPane: React.FC<WebXtermPaneProps> = React.memo(({
  sessionId,
  cwd,
  gitBranch,
  workspaceRootPath,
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
  sessionColor,
  onFocus,
  onActivity,
  onJumpToFileLine,
  onCwdChange,
  onRunningChange,
  onSpecialCommand,
  onExit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const unregisterBusRef = useRef<(() => void) | null>(null);

  // Live mutable shell state (no React re-render per keystroke)
  const lineRef = useRef('');
  const cursorRef = useRef(0);
  const historyRef = useRef<string[]>([]);
  const historyIdxRef = useRef(-1);
  const draftLineRef = useRef('');
  const runningRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const cwdRef = useRef(cwd || '');
  const branchRef = useRef(gitBranch || '');
  const visibleRef = useRef(visible);
  const focusedRef = useRef(focused);
  const paletteRef = useRef(palette);
  const sessionColorRef = useRef(sessionColor);
  const sessionIdRef = useRef(sessionId);
  const onCwdChangeRef = useRef(onCwdChange);
  const onRunningChangeRef = useRef(onRunningChange);
  const onActivityRef = useRef(onActivity);
  const onJumpToFileLineRef = useRef(onJumpToFileLine);
  const onSpecialCommandRef = useRef(onSpecialCommand);
  const onExitRef = useRef(onExit);

  visibleRef.current = visible;
  focusedRef.current = focused;
  paletteRef.current = palette;
  sessionColorRef.current = sessionColor;
  sessionIdRef.current = sessionId;
  onCwdChangeRef.current = onCwdChange;
  onRunningChangeRef.current = onRunningChange;
  onActivityRef.current = onActivity;
  onJumpToFileLineRef.current = onJumpToFileLine;
  onSpecialCommandRef.current = onSpecialCommand;
  onExitRef.current = onExit;

  const [dragOver, setDragOver] = useState(false);
  const [fontZoomDelta, setFontZoomDelta] = useState(0);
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

  const clampedFontSize = Math.max(10, Math.min(22, Math.round(fontSize + fontZoomDelta)));
  const xtermTheme = useMemo(() => buildXtermTheme(palette), [palette]);

  useEffect(() => {
    if (cwd && !cwdRef.current) cwdRef.current = cwd;
  }, [cwd]);

  useEffect(() => {
    if (gitBranch !== undefined) branchRef.current = gitBranch;
  }, [gitBranch]);

  const getPrompt = useCallback(() => {
    const shortCwd = cwdRef.current ? formatShortCwd(cwdRef.current) : '~';
    const accentAnsi = hexToRgbAnsi(sessionColorRef.current) || '\x1b[32m';
    const mutedAnsi = paletteRef.current.isLight ? '\x1b[90m' : '\x1b[2m';
    const branchPart = branchRef.current ? ` \x1b[36m(${branchRef.current})\x1b[0m` : '';
    return `${mutedAnsi}${shortCwd}\x1b[0m${branchPart} ${accentAnsi}$\x1b[0m `;
  }, []);

  const writePrompt = useCallback((term: Terminal) => {
    term.write(getPrompt());
  }, [getPrompt]);

  const redrawLine = useCallback((term: Terminal, nextLine: string, nextCursor: number) => {
    const clampedCursor = Math.max(0, Math.min(nextLine.length, nextCursor));
    lineRef.current = nextLine;
    cursorRef.current = clampedCursor;
    // Return to col 1, clear line, reprint prompt + buffer, move cursor back if needed
    term.write('\r\x1b[2K' + getPrompt() + nextLine);
    const moveLeft = nextLine.length - clampedCursor;
    if (moveLeft > 0) {
      term.write(`\x1b[${moveLeft}D`);
    }
  }, [getPrompt]);

  const executeCommand = useCallback(async (rawCmd: string, options?: { echoLine?: boolean }) => {
    const term = termRef.current;
    if (!term) return;
    const trimmed = rawCmd.trim();
    if (options?.echoLine) {
      term.write(`${rawCmd}\r\n`);
    }
    if (!trimmed) {
      writePrompt(term);
      return;
    }

    historyRef.current = [trimmed, ...historyRef.current.filter((h) => h !== trimmed)].slice(0, MAX_HISTORY_ENTRIES);
    historyIdxRef.current = -1;
    draftLineRef.current = '';

    const verb = trimmed.toLowerCase().split(/\s+/)[0];
    if (verb === 'clear' || verb === 'cls') {
      term.clear();
      term.write('\x1b[H\x1b[2J');
      writePrompt(term);
      return;
    }
    if (verb === 'exit') {
      onExitRef.current?.();
      return;
    }

    if (onSpecialCommandRef.current?.(trimmed)) {
      writePrompt(term);
      return;
    }

    runningRef.current = true;
    onRunningChangeRef.current?.(true);
    recordTerminalCommand(trimmed);
    const controller = new AbortController();
    abortRef.current = controller;

    let endedWithNewline = true;
    try {
      const resp = await fetch('/api/terminal/exec-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionIdRef.current,
          command: trimmed,
          cwd: cwdRef.current || undefined,
        }),
        signal: controller.signal,
      });

      if (!resp.ok || !resp.body) {
        const errLine = `Failed to execute command (HTTP ${resp.status})`;
        recordTerminalOutput(`${errLine}\n`);
        recordTerminalExit(resp.status || 1);
        term.write(`\x1b[31m${errLine}\x1b[0m\r\n`);
        return;
      }

      await readSseStream(resp, (event, data) => {
        if (event === 'data') {
          const chunk = typeof data.chunk === 'string' ? data.chunk : '';
          if (!chunk) return;
          endedWithNewline = chunk.endsWith('\n') || chunk.endsWith('\r');
          recordTerminalOutput(chunk);
          term.write(normalizeCrLf(chunk));
          if (!visibleRef.current) onActivityRef.current?.();
        } else if (event === 'done') {
          const exitCode = typeof data.exitCode === 'number' ? data.exitCode : 0;
          const elapsedMs = typeof data.elapsedMs === 'number' ? data.elapsedMs : undefined;
          const nextCwd = typeof data.cwd === 'string' ? data.cwd : '';
          const nextBranch = typeof data.gitBranch === 'string' ? data.gitBranch : '';
          recordTerminalExit(exitCode);
          if (nextCwd) {
            cwdRef.current = nextCwd;
            branchRef.current = nextBranch;
            onCwdChangeRef.current?.(nextCwd, nextBranch);
          }
          onRunningChangeRef.current?.(false, exitCode, elapsedMs);
        }
      });
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : String(err);
        recordTerminalOutput(`${msg}\n`);
        recordTerminalExit(1);
        term.write(`\r\n\x1b[31m${msg}\x1b[0m\r\n`);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      runningRef.current = false;
      onRunningChangeRef.current?.(false);
      if (!endedWithNewline) term.write('\r\n');
      if (termRef.current) writePrompt(termRef.current);
    }
  }, [writePrompt]);

  const interruptRunning = useCallback(() => {
    const term = termRef.current;
    if (!term) return;
    if (runningRef.current) {
      abortRef.current?.abort();
      abortRef.current = null;
      runningRef.current = false;
      onRunningChangeRef.current?.(false, 130);
      term.write('^C\r\n');
      void fetch('/api/terminal/interrupt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sessionIdRef.current }),
      }).catch(() => {});
      writePrompt(term);
    } else {
      lineRef.current = '';
      cursorRef.current = 0;
      term.write('^C\r\n');
      writePrompt(term);
    }
  }, [writePrompt]);

  const runTabComplete = useCallback(async () => {
    const term = termRef.current;
    if (!term || runningRef.current) return;
    const before = lineRef.current.slice(0, cursorRef.current);
    const after = lineRef.current.slice(cursorRef.current);
    const match = before.match(/([^\s]+)$/);
    const partial = match ? match[1] : '';
    try {
      const resp = await fetch('/api/terminal/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionIdRef.current,
          partial,
          cwd: cwdRef.current || undefined,
        }),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { matches?: Array<{ value: string }> };
      const matches = (data.matches ?? []).map((m) => m.value);
      if (matches.length === 1) {
        const replaced = before.slice(0, before.length - partial.length) + matches[0];
        redrawLine(term, replaced + after, replaced.length);
      } else if (matches.length > 1) {
        term.write(`\r\n${matches.slice(0, 24).join('  ')}\r\n`);
        redrawLine(term, lineRef.current, cursorRef.current);
      }
    } catch {
      // ignore completion errors
    }
  }, [redrawLine]);

  // Mount xterm.js once per session pane
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;
    let resizeTimer: number | null = null;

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
      if (!disposed) setSearchResults({ index: res.resultIndex, count: res.resultCount });
    });

    // Clickable file:line and Python traceback links inside output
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
          links.push({
            range: {
              start: { x: m.index + 1, y: bufferLineNumber },
              end: { x: m.index + full.length, y: bufferLineNumber },
            },
            text: full,
            activate: () => onJumpToFileLineRef.current?.(targetPath, Math.max(1, lineNum)),
          });
        }
        callback(links.length > 0 ? links : undefined);
      },
    });

    const insertText = (text: string) => {
      if (runningRef.current) return;
      const clean = text.replace(/\r?\n/g, ' ');
      const before = lineRef.current.slice(0, cursorRef.current);
      const after = lineRef.current.slice(cursorRef.current);
      if (!after) {
        lineRef.current += clean;
        cursorRef.current += clean.length;
        term.write(clean);
      } else {
        redrawLine(term, before + clean + after, before.length + clean.length);
      }
    };

    // Custom keybindings: copy/paste, clear, search, zoom, and global IDE pass-through (Alt+M only!)
    term.attachCustomKeyEventHandler((ev: KeyboardEvent) => {
      if (ev.type !== 'keydown') return true;
      const isCtrlOrMeta = ev.ctrlKey || ev.metaKey;
      const key = ev.key.toLowerCase();

      if (isCtrlOrMeta && key === 'c' && !ev.altKey) {
        if (ev.shiftKey || term.hasSelection()) {
          const sel = term.getSelection();
          if (sel) void navigator.clipboard?.writeText(sel).catch(() => {});
          if (!ev.shiftKey) term.clearSelection();
          return false;
        }
        interruptRunning();
        return false;
      }

      if (isCtrlOrMeta && key === 'v' && !ev.altKey) {
        void navigator.clipboard
          ?.readText()
          .then((text) => {
            if (!text) return;
            insertText(text);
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
        term.write('\x1b[H\x1b[2J');
        if (!runningRef.current) redrawLine(term, lineRef.current, cursorRef.current);
        return false;
      }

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

      // Let Alt+M (no Shift) and global IDE shortcuts bubble cleanly to useIdeKeybindings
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
      if (data === '\x03') {
        interruptRunning();
        return;
      }
      if (runningRef.current) return;

      if (data === '\r' || data === '\n') {
        const cmd = lineRef.current;
        lineRef.current = '';
        cursorRef.current = 0;
        term.write('\r\n');
        void executeCommand(cmd);
        return;
      }
      if (data === '\t') {
        void runTabComplete();
        return;
      }
      if (data === '\x7f' || data === '\b') {
        if (cursorRef.current <= 0) return;
        const before = lineRef.current.slice(0, cursorRef.current - 1);
        const after = lineRef.current.slice(cursorRef.current);
        if (!after) {
          lineRef.current = before;
          cursorRef.current -= 1;
          term.write('\b \b');
        } else {
          redrawLine(term, before + after, before.length);
        }
        return;
      }
      // Escape sequences for arrows, Home, End, Delete
      if (data === '\x1b[A') {
        // Up arrow
        const hist = historyRef.current;
        if (hist.length === 0) return;
        if (historyIdxRef.current === -1) draftLineRef.current = lineRef.current;
        const nextIdx = Math.min(hist.length - 1, historyIdxRef.current + 1);
        historyIdxRef.current = nextIdx;
        const entry = hist[nextIdx];
        redrawLine(term, entry, entry.length);
        return;
      }
      if (data === '\x1b[B') {
        // Down arrow
        if (historyIdxRef.current <= -1) return;
        if (historyIdxRef.current === 0) {
          historyIdxRef.current = -1;
          redrawLine(term, draftLineRef.current, draftLineRef.current.length);
        } else {
          historyIdxRef.current -= 1;
          const entry = historyRef.current[historyIdxRef.current];
          redrawLine(term, entry, entry.length);
        }
        return;
      }
      if (data === '\x1b[D') {
        if (cursorRef.current > 0) {
          cursorRef.current -= 1;
          term.write('\x1b[D');
        }
        return;
      }
      if (data === '\x1b[C') {
        if (cursorRef.current < lineRef.current.length) {
          cursorRef.current += 1;
          term.write('\x1b[C');
        }
        return;
      }
      if (data === '\x01' || data === '\x1b[H' || data === '\x1bOH') {
        // Ctrl+A / Home
        redrawLine(term, lineRef.current, 0);
        return;
      }
      if (data === '\x05' || data === '\x1b[F' || data === '\x1bOF') {
        // Ctrl+E / End
        redrawLine(term, lineRef.current, lineRef.current.length);
        return;
      }
      if (data === '\x1b[3~') {
        // Delete
        if (cursorRef.current >= lineRef.current.length) return;
        const before = lineRef.current.slice(0, cursorRef.current);
        const after = lineRef.current.slice(cursorRef.current + 1);
        redrawLine(term, before + after, before.length);
        return;
      }
      if (data === '\x15') {
        // Ctrl+U kill to start
        const after = lineRef.current.slice(cursorRef.current);
        redrawLine(term, after, 0);
        return;
      }
      if (data === '\x0b') {
        // Ctrl+K kill to end
        const before = lineRef.current.slice(0, cursorRef.current);
        redrawLine(term, before, before.length);
        return;
      }
      if (data === '\x17') {
        // Ctrl+W kill previous word
        const before = lineRef.current.slice(0, cursorRef.current);
        const after = lineRef.current.slice(cursorRef.current);
        const trimmed = before.replace(/\s+$/, '').replace(/\S+$/, '');
        redrawLine(term, trimmed + after, trimmed.length);
        return;
      }

      // Printable text (including multi-char paste bursts)
      if (!data.startsWith('\x1b') && data >= ' ') {
        insertText(data);
      }
    });

    const ro = new ResizeObserver(() => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        if (disposed || !visibleRef.current) return;
        if (el.clientWidth < 16 || el.clientHeight < 16) return;
        try {
          fitAddon.fit();
        } catch {
          // ignore
        }
      }, 24);
    });
    ro.observe(el);

    // Show clean inline prompt immediately (zero banner text!)
    writePrompt(term);

    window.setTimeout(() => {
      if (disposed) return;
      try {
        fitAddon.fit();
      } catch {
        // ignore
      }
      if (focusedRef.current && visibleRef.current) term.focus();
    }, 16);

    return () => {
      disposed = true;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      ro.disconnect();
      abortRef.current?.abort();
      abortRef.current = null;
      linkProviderDisposable.dispose();
      searchResultsDisposable.dispose();
      dataDisposable.dispose();
      unregisterBusRef.current?.();
      unregisterBusRef.current = null;
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      searchAddonRef.current = null;
    };
    // Mount once per session pane
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync theme, cursor & scrollback live
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = xtermTheme;
    term.options.cursorStyle = cursorStyle;
    term.options.cursorBlink = cursorBlink;
    term.options.scrollback = Math.max(1000, Math.min(50000, scrollback));
    if (term.rows > 0) term.refresh(0, term.rows - 1);
  }, [xtermTheme, cursorStyle, cursorBlink, scrollback]);

  // Sync font family & size live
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
        } catch {
          // ignore
        }
      }, 16);
      return () => window.clearTimeout(timer);
    }
  }, [fontFamily, clampedFontSize, visible]);

  // External clear trigger
  useEffect(() => {
    if (clearSignal > 0 && termRef.current) {
      termRef.current.clear();
      termRef.current.write('\x1b[H\x1b[2J');
      if (!runningRef.current) redrawLine(termRef.current, lineRef.current, cursorRef.current);
    }
  }, [clearSignal, redrawLine]);

  // External search trigger
  useEffect(() => {
    if (searchOpenSignal > 0 && visible) {
      const sel = termRef.current?.getSelection().trim();
      if (sel && !sel.includes('\n')) setSearchQuery(sel);
      setSearchOpen(true);
    }
  }, [searchOpenSignal, visible]);

  // Focus & fit when becoming visible/active
  useEffect(() => {
    if (!visible) return;
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    const timer = window.setTimeout(() => {
      try {
        fit.fit();
        if (term.rows > 0) term.refresh(0, term.rows - 1);
      } catch {
        // ignore
      }
      if (focused) term.focus();
    }, 16);
    return () => window.clearTimeout(timer);
  }, [visible, focused]);

  // Register on active PTY command bus for Run Code
  useEffect(() => {
    if (!visible && !focused) return;
    unregisterBusRef.current?.();
    unregisterBusRef.current = registerActivePtyHandle({
      profileId: 'bash',
      writeLine: (cmd: string) => {
        void executeCommand(cmd, { echoLine: true });
      },
    });
  }, [visible, focused, executeCommand]);

  // Focus listener for global focusTerminal keybinding
  useEffect(() => {
    const onFocusEv = () => {
      if (visibleRef.current && focusedRef.current) termRef.current?.focus();
    };
    window.addEventListener('mindforge:focus-terminal', onFocusEv);
    return () => window.removeEventListener('mindforge:focus-terminal', onFocusEv);
  }, []);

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

  const handleDropPath = (e: React.DragEvent<HTMLDivElement>) => {
    setDragOver(false);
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
      droppedPath = e.dataTransfer.getData('text/plain').trim();
    }
    if (!droppedPath || !termRef.current || runningRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const quoted = /\s/.test(droppedPath) ? `"${droppedPath.replace(/"/g, '\\"')}"` : droppedPath;
    const before = lineRef.current.slice(0, cursorRef.current);
    const after = lineRef.current.slice(cursorRef.current);
    redrawLine(termRef.current, `${before}${quoted} ${after}`, before.length + quoted.length + 1);
    termRef.current.focus();
  };

  return (
    <div
      onMouseDown={() => onFocus?.()}
      onClick={() => {
        if (!window.getSelection()?.toString()) termRef.current?.focus();
      }}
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
              if (!text || runningRef.current) return;
              const clean = text.replace(/\r?\n/g, ' ');
              const before = lineRef.current.slice(0, cursorRef.current);
              const after = lineRef.current.slice(cursorRef.current);
              redrawLine(term, before + clean + after, before.length + clean.length);
            })
            .catch(() => {});
        }
      }}
      className="relative h-full min-h-0 w-full min-w-0 overflow-hidden px-2.5 py-2"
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
    </div>
  );
});

WebXtermPane.displayName = 'WebXtermPane';
