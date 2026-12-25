import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Database,
  GripHorizontal,
  GripVertical,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  Sparkles,
  Square,
  Table2,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import { DatabaseConnection, FileWithPath, SqlDialect, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { SQL_DIALECT_META, SqlResultSet } from '../utils/sqlEngine';
import { SqlResultGrid } from './SqlResultGrid';
import { extractMissingPythonPackage, getPlainEnglishErrorHint } from '../features/learn/errorHints';

export interface TerminalEntry {
  id: string;
  kind: 'output' | 'command' | 'error' | 'info';
  text: string;
}

interface TerminalSession {
  id: string;
  name: string;
  shell: 'shell' | 'python' | 'sql';
  localEntries: TerminalEntry[];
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
  onExecuteCommand: (rawCmd: string) => void;
  onRunQuickSql: (sql: string) => void;
  onJumpToFileLine: (filePathOrName: string, line1Based: number) => void;
  onAskMentorAboutError?: (errorText: string) => void;
  onClear: () => void;
  onClose: () => void;
  files: FileWithPath[];
  palette: ThemePalette;
  fontFamily: string;
  onToast: (msg: string) => void;
}

/**
 * Splits a terminal line into clickable `file:line` and Python `File "path", line N` links.
 */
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
    if (m.index > lastIndex) {
      parts.push(line.slice(lastIndex, m.index));
    }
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
  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

export const InteractiveTerminal: React.FC<InteractiveTerminalProps> = ({
  entries,
  activeTab,
  onTabChange,
  sqlResultSets,
  activeDatabase,
  sqlDialect,
  isRunningPython,
  onStopPython,
  onExecuteCommand,
  onRunQuickSql,
  onJumpToFileLine,
  onAskMentorAboutError,
  onClear,
  onClose,
  files,
  palette,
  fontFamily,
  onToast,
}) => {
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);

  // Resizable panel height + maximize state
  const [panelHeight, setPanelHeight] = useState<number>(264);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isResizingHeight, setIsResizingHeight] = useState(false);

  // Resizable left sessions sidebar
  const [sessionsOpen, setSessionsOpen] = useState(true);
  const [sessionsWidth, setSessionsWidth] = useState<number>(172);
  const [isResizingSessions, setIsResizingSessions] = useState(false);
  const [sessions, setSessions] = useState<TerminalSession[]>([
    { id: 'sess_main', name: 'shell 1', shell: 'shell', localEntries: [] },
  ]);
  const [activeSessionId, setActiveSessionId] = useState<string>('sess_main');
  const nextSessionNumRef = useRef(2);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const isPrimarySession = activeSession.id === 'sess_main';
  const visibleEntries = isPrimarySession ? entries : activeSession.localEntries;

  useEffect(() => {
    if (activeTab === 'console' && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visibleEntries, activeTab, activeSessionId]);

  // Vertical terminal height resize handler (top knob)
  const startHeightResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = isMaximized ? Math.round(window.innerHeight * 0.62) : panelHeight;
    setIsMaximized(false);
    setIsResizingHeight(true);

    const onMove = (ev: PointerEvent) => {
      const delta = startY - ev.clientY;
      const maxH = Math.max(260, Math.round(window.innerHeight * 0.78));
      setPanelHeight(Math.max(140, Math.min(maxH, startHeight + delta)));
    };
    const onUp = () => {
      setIsResizingHeight(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Horizontal left-sessions pane resize handler
  const startSessionsResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sessionsWidth;
    setIsResizingSessions(true);

    const onMove = (ev: PointerEvent) => {
      const delta = ev.clientX - startX;
      setSessionsWidth(Math.max(112, Math.min(340, startW + delta)));
    };
    const onUp = () => {
      setIsResizingSessions(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleAddSession = (shell: TerminalSession['shell'] = 'shell') => {
    const n = nextSessionNumRef.current++;
    const id = `sess_${Date.now().toString(36)}_${n}`;
    const label = shell === 'python' ? `python ${n}` : shell === 'sql' ? `sql ${n}` : `shell ${n}`;
    const next: TerminalSession = {
      id,
      name: label,
      shell,
      localEntries: [
        {
          id: `init_${id}`,
          kind: 'info',
          text: `Started ${label} session. Commands run in this tab; primary output stays in shell 1.`,
        },
      ],
    };
    setSessions((prev) => [...prev, next]);
    setActiveSessionId(id);
    if (shell === 'sql') onTabChange('sql');
    else onTabChange('console');
  };

  const handleCloseSession = (id: string) => {
    if (sessions.length <= 1) return;
    setSessions((prev) => {
      const filtered = prev.filter((s) => s.id !== id);
      if (activeSessionId === id && filtered.length > 0) {
        setActiveSessionId(filtered[filtered.length - 1].id);
      }
      return filtered;
    });
  };

  const submitCommand = () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    setHistory((prev) => [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 60));
    setHistoryIdx(-1);
    setInput('');

    if (!isPrimarySession) {
      const cmdEntry: TerminalEntry = {
        id: `cmd_${Date.now()}_${Math.random()}`,
        kind: 'command',
        text: `$ ${trimmed}`,
      };
      if (trimmed === 'clear' || trimmed === 'cls') {
        setSessions((prev) =>
          prev.map((s) => (s.id === activeSession.id ? { ...s, localEntries: [] } : s))
        );
        return;
      }
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id ? { ...s, localEntries: [...s.localEntries, cmdEntry] } : s
        )
      );
      if (activeSession.shell === 'sql' && !trimmed.toLowerCase().startsWith('sql ')) {
        onRunQuickSql(trimmed);
        return;
      }
    }
    onExecuteCommand(trimmed);
  };

  const handleClearActive = () => {
    if (isPrimarySession) {
      onClear();
    } else {
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSession.id ? { ...s, localEntries: [] } : s))
      );
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitCommand();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const nextIdx = Math.min(history.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setInput(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setInput(history[nextIdx]);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const parts = input.split(/\s+/);
      const last = parts[parts.length - 1] ?? '';
      if (!last) return;
      const match = files.find(
        (f) => f.path.toLowerCase().startsWith(last.toLowerCase()) || f.name.toLowerCase().startsWith(last.toLowerCase())
      );
      if (match) {
        parts[parts.length - 1] = match.path;
        setInput(parts.join(' '));
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      handleClearActive();
    }
  };

  const dialectMeta = SQL_DIALECT_META[activeDatabase?.dialect ?? sqlDialect];
  const totalSqlRows = sqlResultSets.reduce((acc, s) => acc + s.rows.length, 0);

  return (
    <div
      className="relative flex shrink-0 flex-col overflow-hidden"
      style={{
        height: isMaximized ? '62vh' : `${panelHeight}px`,
        backgroundColor: palette.sidebarBg,
        borderTop: `1px solid ${isResizingHeight ? palette.accent : palette.border}`,
      }}
    >
      {/* Top Vertical Resize Bar + Centered Tactile Knob */}
      <div
        onPointerDown={startHeightResize}
        onDoubleClick={() => {
          setIsMaximized(false);
          setPanelHeight(264);
        }}
        title="Drag to resize terminal height (double-click to reset)"
        className="group relative flex h-2.5 shrink-0 cursor-ns-resize items-center justify-center select-none"
        style={{
          backgroundColor: isResizingHeight ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
        }}
      >
        <div
          className="flex h-1.5 w-12 items-center justify-center rounded-full transition-colors"
          style={{
            backgroundColor: isResizingHeight
              ? palette.accent
              : hexWithAlpha(palette.border, 0.85),
          }}
        >
          <GripHorizontal
            className="h-3 w-3 opacity-75 group-hover:opacity-100"
            style={{ color: isResizingHeight ? palette.bg : palette.muted }}
          />
        </div>
      </div>

      {/* Top Bar: Console / SQL Results Tabs + Controls */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-2 px-3 text-[11px] select-none"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.55)}` }}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSessionsOpen((v) => !v)}
            data-tooltip={sessionsOpen ? 'Hide terminal sessions' : 'Show terminal sessions'}
            className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition-colors"
            style={{
              backgroundColor: sessionsOpen ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
              color: sessionsOpen ? palette.accent : palette.muted,
            }}
          >
            <PanelLeft className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => onTabChange('console')}
            className="flex cursor-pointer items-center gap-1.5 rounded px-2 py-0.5 font-medium transition-colors"
            style={{
              backgroundColor: activeTab === 'console' ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
              color: activeTab === 'console' ? palette.accent : palette.muted,
            }}
          >
            <TerminalIcon className="h-3 w-3" />
            <span>Console</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange('sql')}
            className="flex cursor-pointer items-center gap-1.5 rounded px-2 py-0.5 font-medium transition-colors"
            style={{
              backgroundColor: activeTab === 'sql' ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
              color: activeTab === 'sql' ? palette.accent : palette.muted,
            }}
          >
            <Table2 className="h-3 w-3" />
            <span>SQL Results</span>
            {sqlResultSets.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums opacity-80">({totalSqlRows})</span>
            )}
          </button>

          <span className="mx-1.5 h-3 w-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.65) }} />

          <span className="flex items-center gap-1.5 font-mono text-[10.5px]" style={{ color: palette.muted }}>
            <Database className="h-3 w-3" style={{ color: dialectMeta.color }} />
            <span>{activeDatabase ? `${activeDatabase.name} (${dialectMeta.shortLabel})` : dialectMeta.label}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isRunningPython && (
            <button
              type="button"
              onClick={onStopPython}
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold text-rose-200 transition-colors hover:bg-rose-500/30"
              style={{ backgroundColor: 'rgba(244, 63, 94, 0.2)' }}
              title="Terminate background Python worker"
            >
              <Loader2 className="h-3 w-3 animate-spin text-rose-400" />
              <Square className="h-2.5 w-2.5 fill-rose-400 text-rose-400" />
              <span>Stop</span>
            </button>
          )}

          {activeTab === 'console' && (
            <button
              type="button"
              onClick={handleClearActive}
              data-tooltip="Clear console (Ctrl+L)"
              className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 opacity-70 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsMaximized((m) => !m)}
            data-tooltip={isMaximized ? 'Restore terminal height' : 'Maximize terminal'}
            className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 opacity-70 transition-opacity hover:opacity-100"
            style={{ color: palette.muted }}
          >
            {isMaximized ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            data-tooltip="Close panel (Ctrl+J)"
            className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 opacity-70 transition-opacity hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Terminal Body: Resizable Left Sessions Pane + Output/SQL Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Resizable Sessions Sidebar */}
        {sessionsOpen && (
          <>
            <div
              className="flex shrink-0 flex-col overflow-hidden select-none"
              style={{
                width: `${sessionsWidth}px`,
                backgroundColor: hexWithAlpha(palette.bg, 0.42),
                borderRight: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              }}
            >
              <div
                className="flex h-7 shrink-0 items-center justify-between px-2.5 text-[10px] font-semibold tracking-wider uppercase"
                style={{
                  color: palette.muted,
                  borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
                }}
              >
                <span>Sessions ({sessions.length})</span>
                <button
                  type="button"
                  onClick={() => handleAddSession('shell')}
                  title="New terminal session"
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded opacity-75 transition-opacity hover:opacity-100"
                  style={{ color: palette.accent }}
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
              <div className="mf-no-scrollbar flex-1 space-y-0.5 overflow-y-auto p-1.5">
                {sessions.map((sess) => {
                  const isActive = sess.id === activeSession.id;
                  return (
                    <div
                      key={sess.id}
                      onClick={() => {
                        setActiveSessionId(sess.id);
                        if (sess.shell === 'sql') onTabChange('sql');
                        else onTabChange('console');
                      }}
                      className="group flex cursor-pointer items-center justify-between gap-1.5 rounded-md px-2 py-1 text-[11px] transition-colors"
                      style={{
                        backgroundColor: isActive ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                        color: isActive ? palette.text : palette.muted,
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <TerminalIcon
                          className="h-3 w-3 shrink-0"
                          style={{ color: isActive ? palette.accent : palette.muted }}
                        />
                        <span className="truncate font-mono text-[11px]">{sess.name}</span>
                      </div>
                      {sessions.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCloseSession(sess.id);
                          }}
                          className="opacity-0 transition-opacity group-hover:opacity-75 hover:opacity-100"
                          style={{ color: palette.muted }}
                          title={`Close ${sess.name}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Vertical Resize Handle + Knob for Left Sessions Pane */}
            <div
              onPointerDown={startSessionsResize}
              onDoubleClick={() => setSessionsWidth(172)}
              title="Drag to resize sessions panel"
              className="group flex w-2 shrink-0 cursor-ew-resize items-center justify-center select-none"
              style={{
                backgroundColor: isResizingSessions ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
              }}
            >
              <GripVertical
                className="h-3.5 w-3.5 opacity-40 transition-opacity group-hover:opacity-100"
                style={{ color: isResizingSessions ? palette.accent : palette.muted }}
              />
            </div>
          </>
        )}

        {/* Right: Interactive Console REPL OR SQL Results Grid */}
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
              className="min-h-0 flex-1 overflow-y-auto px-4 py-2.5 text-xs leading-relaxed"
              style={{ fontFamily: `"${fontFamily}", monospace` }}
            >
              {visibleEntries.length === 0 ? (
                <div style={{ color: palette.muted }}>
                  Interactive Console ready ({activeSession.name}). Type{' '}
                  <span style={{ color: palette.accent }}>help</span>,{' '}
                  <span style={{ color: palette.accent }}>ls</span>,{' '}
                  <span style={{ color: palette.accent }}>py 2 ** 16</span>,{' '}
                  <span style={{ color: palette.accent }}>python &lt;file.py&gt;</span>, or{' '}
                  <span style={{ color: palette.accent }}>sql SELECT 1;</span>.
                </div>
              ) : (
                visibleEntries.map((entry) => {
                  const hint = entry.kind === 'error' ? getPlainEnglishErrorHint(entry.text) : null;
                  const missingPkg = entry.kind === 'error' ? extractMissingPythonPackage(entry.text) : null;
                  return (
                  <div
                    key={entry.id}
                    className="group mb-1.5 space-y-1"
                  >
                    <div
                      className="flex items-start justify-between gap-2 whitespace-pre-wrap break-words"
                      style={{
                        color:
                          entry.kind === 'error'
                            ? '#FB7185'
                            : entry.kind === 'command'
                              ? palette.accent
                              : entry.kind === 'info'
                                ? palette.muted
                                : palette.text,
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        {entry.text.split('\n').map((line, i) => (
                          <div key={i}>
                            {renderClickableTerminalLine(line, onJumpToFileLine, palette.accent)}
                          </div>
                        ))}
                      </div>
                      {entry.kind === 'error' && onAskMentorAboutError && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAskMentorAboutError(entry.text);
                          }}
                          className="mt-0.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-2 py-0.5 font-sans text-[10.5px] font-medium transition-opacity hover:opacity-100"
                          style={{
                            backgroundColor: hexWithAlpha(palette.accent, 0.16),
                            color: palette.accent,
                          }}
                          title="Ask Engineering Mentor to diagnose this error"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Ask Mentor</span>
                        </button>
                      )}
                    </div>
                    {hint && (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md px-2.5 py-1.5 font-sans text-[11px]"
                        style={{
                          backgroundColor: hexWithAlpha('#F59E0B', 0.1),
                          border: `1px solid ${hexWithAlpha('#F59E0B', 0.28)}`,
                          color: palette.text,
                        }}
                      >
                        <span className="min-w-0 flex-1">{hint}</span>
                        {missingPkg && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onExecuteCommand(`pip install ${missingPkg}`);
                              onToast(`Installing ${missingPkg}…`);
                            }}
                            className="shrink-0 cursor-pointer rounded px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-opacity hover:opacity-100"
                            style={{
                              backgroundColor: hexWithAlpha(palette.accent, 0.2),
                              color: palette.accent,
                            }}
                          >
                            pip install {missingPkg}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  );
                })
              )}
            </div>

            {/* Interactive Shell / Python REPL / SQL Input Prompt */}
            <div
              className="flex shrink-0 items-center gap-2 px-3.5 py-1.5 text-xs"
              style={{
                borderTop: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                backgroundColor: hexWithAlpha(palette.bg, 0.5),
                fontFamily: `"${fontFamily}", monospace`,
              }}
            >
              <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="help · ls · cat <file> · grep <text> · py <expr> · python <file> · sql <query>"
                className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:opacity-50"
                style={{ color: palette.text }}
                spellCheck={false}
                autoComplete="off"
              />
              <span className="hidden text-[10px] sm:inline" style={{ color: palette.muted }}>
                ↑↓ history · Tab complete
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
