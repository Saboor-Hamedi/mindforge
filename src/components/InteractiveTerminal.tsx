import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Database,
  Loader2,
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

export interface TerminalEntry {
  id: string;
  kind: 'output' | 'command' | 'error' | 'info';
  text: string;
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
  // Match Python tracebacks (`File "foo/bar.py", line 14`) or `path/file.ext:14`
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (activeTab === 'console' && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, activeTab]);

  const submitCommand = () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    setHistory((prev) => [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 60));
    setHistoryIdx(-1);
    setInput('');
    onExecuteCommand(trimmed);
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
      // Tab-complete workspace file paths for python/cat/ls commands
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
      onClear();
    }
  };

  const dialectMeta = SQL_DIALECT_META[activeDatabase?.dialect ?? sqlDialect];
  const totalSqlRows = sqlResultSets.reduce((acc, s) => acc + s.rows.length, 0);

  return (
    <div
      className="flex h-64 shrink-0 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.sidebarBg,
        borderTop: `1px solid ${palette.border}`,
      }}
    >
      {/* Top Bar: Console / SQL Results Tabs + Worker Stop Control */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-2 px-3 text-[11px] select-none"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.55)}` }}
      >
        <div className="flex items-center gap-1">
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

        <div className="flex items-center gap-2">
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
              onClick={onClear}
              data-tooltip="Clear console (Ctrl+L)"
              className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 opacity-70 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}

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

      {/* Body: Interactive Console REPL OR Interactive SQL Results Grid */}
      {activeTab === 'sql' ? (
        <SqlResultGrid
          resultSets={sqlResultSets}
          activeDatabase={activeDatabase}
          sqlDialect={sqlDialect}
          palette={palette}
          onRunQuickQuery={onRunQuickSql}
          onToast={onToast}
        />
      ) : (
        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          onClick={() => {
            // Focus prompt when clicking empty terminal space (without breaking text selection)
            if (window.getSelection()?.toString()) return;
            inputRef.current?.focus();
          }}
        >
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 overflow-y-auto px-4 py-2.5 text-xs leading-relaxed"
            style={{ fontFamily: `"${fontFamily}", monospace` }}
          >
            {entries.length === 0 ? (
              <div style={{ color: palette.muted }}>
                Interactive Console ready. Type{' '}
                <span style={{ color: palette.accent }}>help</span>,{' '}
                <span style={{ color: palette.accent }}>ls</span>,{' '}
                <span style={{ color: palette.accent }}>py 2 ** 16</span>,{' '}
                <span style={{ color: palette.accent }}>python &lt;file.py&gt;</span>, or{' '}
                <span style={{ color: palette.accent }}>sql SELECT * FROM users;</span>.
              </div>
            ) : (
              entries.map((entry) => (
                <div
                  key={entry.id}
                  className="group mb-1.5 flex items-start justify-between gap-2 whitespace-pre-wrap break-words"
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
                      title="Ask Engineering Mentor to diagnose this error (guides you without vibe-coding)"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Ask Mentor</span>
                    </button>
                  )}
                </div>
              ))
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
  );
};
