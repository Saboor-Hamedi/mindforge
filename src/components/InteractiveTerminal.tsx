import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Columns2,
  Copy,
  Database,
  Edit3,
  GripVertical,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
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
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import { isTauriRuntime } from '../utils/tauriBridge';
import { SqlResultGrid } from './SqlResultGrid';
import { TerminalOutputEntry } from '../features/terminal/TerminalOutputEntry';
import { XtermPtyPane } from '../features/terminal/XtermPtyPane';
import { DropdownContainer, MenuContainer, MenuEntry } from './ui';

export interface TerminalEntry {
  id: string;
  kind: 'output' | 'command' | 'error' | 'info';
  text: string;
}

interface RuntimeSessionState {
  entries: TerminalEntry[];
  cwd: string;
  gitBranch: string;
  running: boolean;
  history: string[];
  lastElapsedMs?: number;
  lastExitCode?: number;
}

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

const SESSION_COLORS: Array<{ label: string; hex: string }> = [
  { label: 'Emerald', hex: '#34D399' },
  { label: 'Cyan', hex: '#22D3EE' },
  { label: 'Blue', hex: '#60A5FA' },
  { label: 'Violet', hex: '#A78BFA' },
  { label: 'Rose', hex: '#FB7185' },
  { label: 'Amber', hex: '#FBBF24' },
  { label: 'Orange', hex: '#FB923C' },
  { label: 'Lime', hex: '#A3E635' },
  { label: 'Pink', hex: '#F472B6' },
  { label: 'Slate', hex: '#94A3B8' },
];

const SESSIONS_STORAGE_KEY = 'mindforge_terminal_sessions_v2';
const PREFS_STORAGE_KEY = 'mindforge_terminal_prefs_v2';

interface TerminalPrefs {
  activeSessionId: string;
  panelHeight: number;
  sessionsOpen: boolean;
  sessionsWidth: number;
}

const DEFAULT_SESSIONS: TerminalSessionConfig[] = [
  { id: 'sess_main', name: 'bash', color: '#34D399', shell: 'bash' },
];

const DEFAULT_PREFS: TerminalPrefs = {
  activeSessionId: 'sess_main',
  panelHeight: 272,
  sessionsOpen: true,
  sessionsWidth: 184,
};

function loadSavedSessions(): TerminalSessionConfig[] {
  const saved = getAppConfig<TerminalSessionConfig[]>(SESSIONS_STORAGE_KEY, DEFAULT_SESSIONS);
  if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_SESSIONS;
  const clean = saved.filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string');
  return clean.length > 0 ? clean : DEFAULT_SESSIONS;
}

function loadSavedPrefs(): TerminalPrefs {
  const saved = getAppConfig<Partial<TerminalPrefs>>(PREFS_STORAGE_KEY, DEFAULT_PREFS);
  return {
    activeSessionId: typeof saved.activeSessionId === 'string' ? saved.activeSessionId : 'sess_main',
    panelHeight: typeof saved.panelHeight === 'number' ? Math.max(140, Math.min(720, saved.panelHeight)) : 272,
    sessionsOpen: typeof saved.sessionsOpen === 'boolean' ? saved.sessionsOpen : true,
    sessionsWidth: typeof saved.sessionsWidth === 'number' ? Math.max(118, Math.min(340, saved.sessionsWidth)) : 184,
  };
}

function formatShortCwd(fullPath: string): string {
  if (!fullPath) return '~';
  const norm = fullPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = norm.split('/').filter(Boolean);
  if (parts.length <= 2) return norm || '/';
  return `…/${parts.slice(-2).join('/')}`;
}

function renderClickableTerminalLine(
  line: string,
  onJump: (path: string, lineNum: number) => void,
  accentColor: string
): React.ReactNode {
  const tokenRe =
    /(File\s+"([^"]+)",\s+line\s+(\d+))|((?:[\w.-]+\/)*[\w.-]+\.(?:py|ts|tsx|js|jsx|sql|lua|md|json|css|html|rs):(\d+))/g;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  let keyIdx = 0;

  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > lastIndex) parts.push(line.slice(lastIndex, m.index));
    if (m[1]) {
      const targetPath = m[2];
      const lineNum = Number(m[3]);
      parts.push(
        <button
          key={`lnk_${keyIdx++}`}
          type="button"
          onClick={() => onJump(targetPath, lineNum)}
          className="cursor-pointer underline decoration-dotted underline-offset-2 transition-opacity hover:opacity-80"
          style={{ color: accentColor }}
          title={`Jump to ${targetPath}:${lineNum}`}
        >
          {m[1]}
        </button>
      );
    } else if (m[4]) {
      const fullMatch = m[4];
      const colonIdx = fullMatch.lastIndexOf(':');
      const targetPath = fullMatch.slice(0, colonIdx);
      const lineNum = Number(m[5]);
      parts.push(
        <button
          key={`lnk_${keyIdx++}`}
          type="button"
          onClick={() => onJump(targetPath, lineNum)}
          className="cursor-pointer underline decoration-dotted underline-offset-2 transition-opacity hover:opacity-80"
          style={{ color: accentColor }}
          title={`Jump to ${targetPath}:${lineNum}`}
        >
          {fullMatch}
        </button>
      );
    }
    lastIndex = m.index + m[0].length;
  }

  if (lastIndex === 0) return line;
  if (lastIndex < line.length) parts.push(line.slice(lastIndex));
  return parts;
}

/** Parses SSE events from a streaming Response body chunk-by-chunk with sub-5ms latency. */
async function readSseStream(
  response: Response,
  onEvent: (event: string, data: Record<string, unknown>) => void
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary: number;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      let eventName = 'message';
      let dataLine = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (dataLine) {
        try {
          onEvent(eventName, JSON.parse(dataLine) as Record<string, unknown>);
        } catch {
          // skip malformed frame
        }
      }
    }
  }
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

  // Persist sessions metadata (names, colors, order, shell, cwd) into AppData/settings
  useEffect(() => {
    setAppConfig(SESSIONS_STORAGE_KEY, sessions);
  }, [sessions]);

  // Persist terminal layout prefs into AppData/settings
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

  // Forward IDE Python/SQL externalEntries smoothly into the primary session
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
        [primaryId]: { ...cur, entries: [...localOnly, ...mapped].slice(-320) },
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
        return { ...prev, [sessionId]: updater(cur) };
      });
    },
    []
  );

  // Auto-scroll smoothly only when pinned near bottom
  useEffect(() => {
    if (activeTab === 'console' && scrollRef.current && autoScrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeRuntime.entries, activeTab, activeSession.id]);

  // Focus input when opening or switching sessions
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

  const startSessionsResize = (e: React.PointerEvent<HTMLDivElement>) => {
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
  };

  // Session CRUD
  const handleAddSession = (shell: TerminalSessionConfig['shell'] = 'bash') => {
    const usedNums = sessions.length + 1;
    const color = SESSION_COLORS[sessions.length % SESSION_COLORS.length].hex;
    const id = `sess_${Date.now().toString(36)}_${usedNums}`;
    const name = shell === 'sql' ? `sql ${usedNums}` : shell === 'python' ? `python ${usedNums}` : `bash ${usedNums}`;
    const next: TerminalSessionConfig = { id, name, color, shell };
    setSessions((prev) => [...prev, next]);
    setActiveSessionId(id);
    if (shell === 'sql') onTabChange('sql');
    else onTabChange('console');
  };

  const handleDuplicateSession = (sourceId: string) => {
    const src = sessions.find((s) => s.id === sourceId);
    if (!src) return;
    const id = `sess_${Date.now().toString(36)}_dup`;
    const copy: TerminalSessionConfig = {
      id,
      name: `${src.name} copy`,
      color: src.color,
      shell: src.shell,
      cwd: runtimeMap[sourceId]?.cwd || src.cwd,
    };
    setSessions((prev) => [...prev, copy]);
    setActiveSessionId(id);
  };

  const handleToggleSplitTerminal = () => {
    if (splitSessionId) {
      const closingId = splitSessionId;
      setSplitSessionId(null);
      setFocusedPane('primary');
      if (sessions.length > 1) {
        handleCloseSession(closingId);
      }
      return;
    }
    const usedNums = sessions.length + 1;
    const color = SESSION_COLORS[sessions.length % SESSION_COLORS.length].hex;
    const id = `sess_${Date.now().toString(36)}_split_${usedNums}`;
    const baseName = nativePtyMode ? (ptyMetaMap[activeSession.id]?.shellLabel || 'shell') : 'bash';
    const next: TerminalSessionConfig = {
      id,
      name: `${baseName} ${usedNums}`,
      color,
      shell: activeSession.shell === 'sql' ? 'bash' : activeSession.shell,
      cwd: ptyMetaMap[activeSession.id]?.cwd || activeRuntime.cwd || terminalCwd || undefined,
    };
    setSessions((prev) => [...prev, next]);
    setSplitSessionId(id);
    setFocusedPane('split');
    onTabChange('console');
  };

  const handleCloseSession = (id: string) => {
    if (sessions.length <= 1) return;
    if (splitSessionId === id) {
      setSplitSessionId(null);
      setFocusedPane('primary');
    }
    abortMapRef.current[id]?.abort();
    abortMapRef.current[id] = null;
    if (!nativePtyMode) {
      void fetch('/api/terminal/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: id }),
      }).catch(() => {});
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
  };

  const commitRename = () => {
    if (!renamingId) return;
    const cleaned = renameDraft.trim();
    if (cleaned) {
      setSessions((prev) => prev.map((s) => (s.id === renamingId ? { ...s, name: cleaned } : s)));
    }
    setRenamingId(null);
  };

  const handleSetSessionColor = (id: string, color: string) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, color } : s)));
    setColorPickerId(null);
  };

  const handleClearSession = (sessionId: string) => {
    if (sessionId === sessions[0]?.id) {
      onClear();
    }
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
      entries: [
        ...prev.entries.slice(-319),
        { id: `int_${Date.now()}`, kind: 'info', text: '^C' },
      ],
    }));
    await fetch('/api/terminal/interrupt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    }).catch(() => {});
  };

  // Real streaming Bash command runner (sub-10ms latency via persistent session!)
  const runInBashSession = async (sessionId: string, cmd: string) => {
    const outId = `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const controller = new AbortController();
    abortMapRef.current[sessionId] = controller;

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
          : [...prev.entries.slice(-319), { id: outId, kind: 'output' as const, text: display }];
        return { ...prev, entries: nextEntries };
      });
    };

    updateRuntime(sessionId, (prev) => ({
      ...prev,
      running: true,
      lastExitCode: undefined,
      entries: [
        ...prev.entries.slice(-318),
        { id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, kind: 'command', text: `$ ${cmd}` },
      ],
    }));
    autoScrollRef.current = true;

    try {
      const resp = await fetch('/api/terminal/exec-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          command: cmd,
          cwd: runtimeMap[sessionId]?.cwd || undefined,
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
          if (rafFlushId === null) {
            rafFlushId = window.requestAnimationFrame(flushOutputChunk);
          }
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
                : [...prev.entries.slice(-319), { id: outId, kind: finalKind, text: finalDisplay }];
            } else if (exitCode !== 0) {
              entries = [
                ...prev.entries.slice(-319),
                { id: outId, kind: 'error' as const, text: `exited with code ${exitCode}` },
              ];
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
      if (rafFlushId !== null) {
        window.cancelAnimationFrame(rafFlushId);
        rafFlushId = null;
      }
      if ((err as { name?: string })?.name === 'AbortError') return;
      updateRuntime(sessionId, (prev) => ({ ...prev, running: false }));
      onExecuteCommand(cmd);
    } finally {
      if (rafFlushId !== null) {
        window.cancelAnimationFrame(rafFlushId);
        rafFlushId = null;
      }
      if (abortMapRef.current[sessionId] === controller) {
        abortMapRef.current[sessionId] = null;
      }
      updateRuntime(sessionId, (prev) => (prev.running ? { ...prev, running: false } : prev));
    }
  };

  const submitCommand = () => {
    const trimmed = input.trim();
    if (!trimmed) {
      // Pressing Enter on blank line prints a quiet prompt echo just like real Bash
      updateRuntime(activeSession.id, (prev) => ({
        ...prev,
        entries: [
          ...prev.entries.slice(-319),
          { id: `nl_${Date.now()}`, kind: 'info', text: '' },
        ],
      }));
      return;
    }

    setCompletions([]);
    setHistoryIdx(-1);
    setInput('');
    updateRuntime(activeSession.id, (prev) => ({
      ...prev,
      history: [trimmed, ...prev.history.filter((c) => c !== trimmed)].slice(0, 100),
    }));

    const lower = trimmed.toLowerCase();
    const verb = lower.split(/\s+/)[0];

    // Built-in instant client actions
    if (verb === 'clear' || verb === 'cls') {
      handleClearSession(activeSession.id);
      return;
    }
    if (verb === 'exit') {
      if (sessions.length > 1) handleCloseSession(activeSession.id);
      else onClose();
      return;
    }

    // `mind .` / `mind <path>` / `mindforge <path>` CLI launcher inside the IDE terminal
    if ((verb === 'mind' || verb === 'mindforge') && onOpenWorkspacePath) {
      const argMatch = trimmed.match(/^(?:mindforge|mind)(?:\s+(.*))?$/i);
      const rawArg = (argMatch?.[1] ?? '.').trim().replace(/^(['"])(.*)\1$/, '$2') || '.';
      const sid = activeSession.id;
      const fallbackCwd = runtimeMap[sid]?.cwd || terminalCwd;
      updateRuntime(sid, (prev) => ({
        ...prev,
        entries: [
          ...prev.entries.slice(-318),
          { id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, kind: 'command', text: `$ ${trimmed}` },
        ],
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
              entries: [
                ...prev.entries.slice(-319),
                { id: `err_${Date.now()}`, kind: 'error', text: `mind: ${data?.error || 'Could not resolve directory'}` },
              ],
            }));
            return;
          }
          await onOpenWorkspacePath(data.path);
          updateRuntime(sid, (prev) => ({
            ...prev,
            entries: [
              ...prev.entries.slice(-319),
              { id: `ok_${Date.now()}`, kind: 'info', text: `Opened workspace: ${data.path}` },
            ],
          }));
        } catch (err) {
          updateRuntime(sid, (prev) => ({
            ...prev,
            entries: [
              ...prev.entries.slice(-319),
              { id: `err_${Date.now()}`, kind: 'error', text: `mind: ${err instanceof Error ? err.message : 'Failed to open workspace'}` },
            ],
          }));
        }
      })();
      return;
    }

    // IDE-specific commands stay integrated with the workbench
    if (
      trimmed.startsWith(':') ||
      verb === 'sql' ||
      verb === 'db' ||
      verb === 'reset-db' ||
      verb === 'conda' ||
      verb === 'anaconda' ||
      verb === 'mamba' ||
      verb === 'py' ||
      verb === 'help' ||
      verb === '?'
    ) {
      onExecuteCommand(trimmed);
      return;
    }

    if (activeSession.shell === 'sql') {
      onRunQuickSql(trimmed);
      return;
    }

    // Everything else executes directly inside the persistent real Bash session!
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
        body: JSON.stringify({
          sessionId: activeSession.id,
          partial: last,
          cwd: activeRuntime.cwd || undefined,
        }),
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
        if (matches.length > 1) {
          setCompletions(matches.map((m) => m.value));
          return;
        }
      }
    } catch {
      // fall through to workspace file completion
    }

    const match = files.find(
      (f) =>
        f.path.toLowerCase().startsWith(last.toLowerCase()) ||
        f.name.toLowerCase().startsWith(last.toLowerCase())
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
      const editorEl = document.querySelector<HTMLElement>(
        '[data-editor-input="true"], .cm-content, main textarea'
      );
      editorEl?.focus({ preventScroll: true });
    }
  };

  const dialectMeta = SQL_DIALECT_META[activeDatabase?.dialect ?? sqlDialect];
  const totalSqlRows = sqlResultSets.reduce((acc, s) => acc + s.rows.length, 0);
  const displayCwd = activeRuntime.cwd
    ? formatShortCwd(activeRuntime.cwd)
    : terminalCwd
      ? `~/${terminalCwd}`
      : '~';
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
          icon: (
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: menuSession.color }}
            />
          ),
          onSelect: () => {
            setColorPickerPos({
              x: sessionMenu?.x ?? 200,
              y: sessionMenu?.y ?? 200,
            });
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
      {/* Ultra-slim top resize seam */}
      <div
        onPointerDown={startHeightResize}
        onDoubleClick={() => {
          setIsMaximized(false);
          setPanelHeight(272);
        }}
        data-tooltip="Drag to resize (double-click to reset)"
        className="absolute inset-x-0 -top-[2px] z-10 h-[5px] cursor-ns-resize transition-colors hover:bg-white/10"
        style={{
          backgroundColor: isResizingHeight ? hexWithAlpha(palette.accent, 0.55) : undefined,
        }}
      />

      {/* Sleek minimalist header bar */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 text-[11px] select-none"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
        }}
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
            style={{
              color: activeTab === 'console' ? palette.text : palette.muted,
            }}
          >
            <TerminalIcon className="h-3 w-3 opacity-80" style={{ color: activeTab === 'console' ? activeSession.color : palette.muted }} />
            <span className="truncate">{activeSession.name}</span>
            {activeTab === 'console' && (
              <span
                className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                style={{ backgroundColor: activeSession.color }}
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onTabChange('sql')}
            className="relative flex h-8 cursor-pointer items-center gap-1.5 px-2.5 font-medium transition-colors"
            style={{
              color: activeTab === 'sql' ? palette.text : palette.muted,
            }}
          >
            <Table2 className="h-3 w-3 opacity-80" style={{ color: activeTab === 'sql' ? palette.accent : palette.muted }} />
            <span>SQL</span>
            {sqlResultSets.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums opacity-70">{totalSqlRows}</span>
            )}
            {activeTab === 'sql' && (
              <span
                className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                style={{ backgroundColor: palette.accent }}
              />
            )}
          </button>

          <span className="mx-2 hidden h-3 w-px sm:inline" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />

          <span
            className="hidden items-center gap-1.5 truncate font-mono text-[10.5px] sm:flex"
            style={{ color: hexWithAlpha(palette.muted, 0.85) }}
            title={profileSummary}
          >
            <span>{displayCwd}</span>
            {displayBranch && (
              <span style={{ color: palette.accent, opacity: 0.85 }}>({displayBranch})</span>
            )}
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
              style={{
                color:
                  activeRuntime.lastExitCode && activeRuntime.lastExitCode !== 0
                    ? '#FB7185'
                    : hexWithAlpha(palette.muted, 0.72),
              }}
              title={
                activeRuntime.lastExitCode && activeRuntime.lastExitCode !== 0
                  ? `Exit code ${activeRuntime.lastExitCode}`
                  : 'Last command time'
              }
            >
              {activeRuntime.lastExitCode && activeRuntime.lastExitCode !== 0 ? `exit ${activeRuntime.lastExitCode} · ` : ''}
              {activeRuntime.lastElapsedMs < 1000
                ? `${activeRuntime.lastElapsedMs}ms`
                : `${(activeRuntime.lastElapsedMs / 1000).toFixed(1)}s`}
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
              style={{
                color: splitSessionId ? palette.accent : palette.muted,
                opacity: splitSessionId ? 1 : 0.7,
              }}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => handleAddSession('bash')}
            data-tooltip="New shell session"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-white/[0.06] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          {activeTab === 'console' && (
            <button
              type="button"
              onClick={() => handleClearSession(activeSession.id)}
              data-tooltip="Clear output (Ctrl+L)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-white/[0.06] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsMaximized((m) => !m)}
            data-tooltip={isMaximized ? 'Restore height' : 'Maximize terminal'}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-white/[0.06] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            {isMaximized ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            data-tooltip="Close terminal (Ctrl+J)"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-white/[0.06] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sessionsOpen && (
          <>
            <div
              className="flex shrink-0 flex-col overflow-hidden select-none"
              style={{
                width: `${sessionsWidth}px`,
                backgroundColor: hexWithAlpha(palette.bg, 0.36),
                borderRight: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
              }}
            >
              <div
                className="flex h-7 shrink-0 items-center justify-between px-2.5 text-[10px] font-semibold tracking-wider uppercase"
                style={{
                  color: palette.muted,
                  borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
                }}
              >
                <span>Sessions ({sessions.length})</span>
                <button
                  type="button"
                  onClick={() => handleAddSession('bash')}
                  title="New Bash session"
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded opacity-75 transition-opacity hover:opacity-100"
                  style={{ color: palette.accent }}
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
              <div className="mf-no-scrollbar flex-1 space-y-0.5 overflow-y-auto p-1.5">
                {sessions.map((sess) => {
                  const isActive = sess.id === activeSession.id;
                  const rt = runtimeMap[sess.id];
                  const isRenaming = renamingId === sess.id;
                  return (
                    <div
                      key={sess.id}
                      onClick={() => {
                        setActiveSessionId(sess.id);
                        if (sess.shell === 'sql') onTabChange('sql');
                        else onTabChange('console');
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setRenameDraft(sess.name);
                        setRenamingId(sess.id);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSessionMenu({
                          id: sess.id,
                          x: e.clientX,
                          y: e.clientY,
                        });
                      }}
                      className="group flex cursor-pointer items-center justify-between gap-1 rounded-[5px] px-2 py-1 text-[11px] transition-colors hover:bg-white/[0.04]"
                      style={{
                        backgroundColor: isActive ? hexWithAlpha(sess.color, 0.14) : 'transparent',
                        color: isActive ? palette.text : palette.muted,
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setColorPickerPos({ x: rect.right + 6, y: rect.top });
                            setColorPickerId(colorPickerId === sess.id ? null : sess.id);
                          }}
                          title="Click to change session color"
                          className="flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-125"
                        >
                          {rt?.running ? (
                            <Loader2 className="h-2.5 w-2.5 animate-spin" style={{ color: sess.color }} />
                          ) : (
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: sess.color }}
                            />
                          )}
                        </button>
                        {isRenaming ? (
                          <input
                            ref={renameInputRef}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') commitRename();
                              else if (e.key === 'Escape') setRenamingId(null);
                            }}
                            className="min-w-0 flex-1 rounded bg-black/30 px-1 py-0 font-mono text-[11px] outline-none"
                            style={{ color: palette.text, boxShadow: `0 0 0 1px ${sess.color}` }}
                          />
                        ) : (
                          <span className="truncate font-mono text-[11px]" title="Double-click to rename">
                            {sess.name}
                          </span>
                        )}
                      </div>
                      {!isRenaming && (
                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setSessionMenu({
                                id: sess.id,
                                x: Math.min(rect.right, window.innerWidth - 190),
                                y: Math.min(rect.bottom + 4, window.innerHeight - 220),
                              });
                            }}
                            className="flex h-4 w-4 cursor-pointer items-center justify-center rounded hover:bg-white/10"
                            style={{ color: palette.muted }}
                            title="Session options"
                          >
                            <MoreHorizontal className="h-3 w-3" />
                          </button>
                          {sessions.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCloseSession(sess.id);
                              }}
                              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded hover:bg-white/10"
                              style={{ color: palette.muted }}
                              title={`Close ${sess.name}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              onPointerDown={startSessionsResize}
              onDoubleClick={() => setSessionsWidth(184)}
              title="Drag to resize sessions panel"
              className="group flex w-1.5 shrink-0 cursor-ew-resize items-center justify-center select-none"
              style={{
                backgroundColor: isResizingSessions ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
              }}
            >
              <GripVertical
                className="h-3 w-3 opacity-30 transition-opacity group-hover:opacity-90"
                style={{ color: isResizingSessions ? palette.accent : palette.muted }}
              />
            </div>
          </>
        )}

        {/* Right pane: SQL Results OR Native xterm.js PTY OR Streaming Web Fallback */}
        {activeTab === 'sql' ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <SqlResultGrid
              resultSets={sqlResultSets}
              activeDatabase={activeDatabase}
              sqlDialect={sqlDialect}
              palette={palette}
              onRunQuickQuery={onRunQuickSql}
              onToast={onToast}
            />
          </div>
        ) : nativePtyMode ? (
          <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            {sessions
              .filter((s) => s.shell !== 'sql')
              .map((sess) => {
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
                      borderLeft:
                        isSplitVisible
                          ? `1px solid ${hexWithAlpha(palette.border, 0.42)}`
                          : undefined,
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
                        if (meta.cwd) {
                          updateRuntime(sess.id, (prev) => ({ ...prev, cwd: meta.cwd }));
                        }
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
              if (window.getSelection()?.toString()) return;
              inputRef.current?.focus();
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
                    renderClickableLine={(line) =>
                      renderClickableTerminalLine(line, onJumpToFileLine, palette.accent)
                    }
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

            {/* Tab completion suggestions strip */}
            {completions.length > 0 && (
              <div
                className="flex shrink-0 flex-wrap gap-x-3 gap-y-0.5 px-3.5 py-1.5 font-mono text-[11px]"
                style={{
                  backgroundColor: palette.sidebarBg,
                  borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
                  color: palette.text,
                }}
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

            {/* Clean Ghostty/Zed-inspired prompt */}
            <div
              className="flex shrink-0 items-center gap-2 px-3.5 py-2 text-[12px]"
              style={{
                backgroundColor: hexWithAlpha(palette.sidebarBg, 0.52),
                borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
                fontFamily: `"${fontFamily}", monospace`,
              }}
            >
              <span className="flex shrink-0 items-center gap-1.5 select-none text-[11.5px]" title={profileSummary}>
                {activePythonEnvName && (
                  <span style={{ color: palette.muted }}>({activePythonEnvName})</span>
                )}
                <span className="max-w-[160px] truncate" style={{ color: hexWithAlpha(palette.muted, 0.9) }}>
                  {displayCwd}
                </span>
                {displayBranch && (
                  <span className="hidden text-[11px] sm:inline" style={{ color: hexWithAlpha(palette.accent, 0.85) }}>
                    {displayBranch}
                  </span>
                )}
                <span
                  className="font-semibold"
                  style={{ color: activeRuntime.running ? palette.muted : activeSession.color }}
                >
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

      {/* Session Context Menu (reuses unified MenuContainer) */}
      <MenuContainer
        open={Boolean(sessionMenu && menuSession)}
        point={sessionMenu ? { x: sessionMenu.x, y: sessionMenu.y } : null}
        palette={palette}
        items={sessionMenuItems}
        onClose={() => setSessionMenu(null)}
      />

      {/* Session Color Picker Popover (reuses unified DropdownContainer) */}
      {colorPickerId && (
        <DropdownContainer
          open={Boolean(colorPickerId)}
          palette={palette}
          point={colorPickerPos}
          width={168}
          bodyClassName="p-2"
          onClose={() => setColorPickerId(null)}
        >
          <div className="mb-1.5 text-[10px] font-medium" style={{ color: palette.muted }}>
            Session Color
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {SESSION_COLORS.map((swatch) => {
              const currentColor = sessions.find((s) => s.id === colorPickerId)?.color;
              const selected = currentColor === swatch.hex;
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.label}
                  onClick={() => handleSetSessionColor(colorPickerId, swatch.hex)}
                  className="h-5 w-5 cursor-pointer rounded-full transition-transform hover:scale-115"
                  style={{
                    backgroundColor: swatch.hex,
                    boxShadow: selected ? `0 0 0 2px ${palette.sidebarBg}, 0 0 0 3.5px ${palette.text}` : undefined,
                  }}
                />
              );
            })}
          </div>
        </DropdownContainer>
      )}
    </div>
  );
};
