import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Maximize2, Minimize2, Terminal as TerminalIcon, Trash2, X } from 'lucide-react';
import { FileWithPath, ThemePalette, WorkspaceNode } from '../types';
import { hexWithAlpha } from '../data/themes';
import { countWords } from '../utils/wikilinks';

interface TerminalLine {
  id: number;
  kind: 'cmd' | 'out' | 'err';
  text: string;
}

interface TerminalDrawerProps {
  open: boolean;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFile: FileWithPath | null;
  palette: ThemePalette;
  fontFamily: string;
  externalOutput: string | null;
  onConsumeExternalOutput: () => void;
  onClose: () => void;
  onExecuteColonCommand: (raw: string) => void;
  onRunActiveCode: () => void;
}

export const TerminalDrawer: React.FC<TerminalDrawerProps> = ({
  open,
  nodes,
  files,
  activeFile,
  palette,
  fontFamily,
  externalOutput,
  onConsumeExternalOutput,
  onClose,
  onExecuteColonCommand,
  onRunActiveCode,
}) => {
  const [input, setInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [drawerHeight, setDrawerHeight] = useState<number>(224);
  const [maximized, setMaximized] = useState(false);
  const [copiedOut, setCopiedOut] = useState(false);
  const [lines, setLines] = useState<TerminalLine[]>([
    {
      id: 1,
      kind: 'out',
      text: 'MINDFORGE Shell — type "run", "python", "tree", "ls", "grep <q>", "source", or "help".',
    },
  ]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragStartRef = useRef<{ startY: number; startHeight: number } | null>(null);

  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    dragStartRef.current = { startY: e.clientY, startHeight: maximized ? 420 : drawerHeight };
    setMaximized(false);

    const onMove = (ev: MouseEvent) => {
      if (!dragStartRef.current) return;
      const delta = dragStartRef.current.startY - ev.clientY;
      const clamped = Math.max(130, Math.min(540, dragStartRef.current.startHeight + delta));
      setDrawerHeight(clamped);
    };
    const onUp = () => {
      dragStartRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleCopyAllOutput = () => {
    const plain = lines.map((l) => l.text).join('\n');
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(plain);
    }
    setCopiedOut(true);
    window.setTimeout(() => setCopiedOut(false), 1400);
  };

  useEffect(() => {
    if (externalOutput) {
      const isErr = externalOutput.startsWith('✖ ') || externalOutput.includes('Traceback (most recent call last):');
      setLines((prev) => [...prev, { id: Date.now() + Math.random(), kind: isErr ? 'err' : 'out', text: externalOutput }]);
      onConsumeExternalOutput();
    }
  }, [externalOutput, onConsumeExternalOutput]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, lines]);

  if (!open) return null;

  const push = (entries: Array<{ kind: TerminalLine['kind']; text: string }>) => {
    setLines((prev) => [
      ...prev,
      ...entries.map((e, i) => ({ id: Date.now() + i + Math.random(), kind: e.kind, text: e.text })),
    ]);
  };

  const renderAsciiTree = (): string => {
    const out: string[] = ['.'];
    const walk = (parentId: string | null, prefix: string) => {
      const children = nodes
        .filter((n) => n.parentId === parentId)
        .sort((a, b) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : a.name.localeCompare(b.name)));
      children.forEach((child, idx) => {
        const last = idx === children.length - 1;
        out.push(`${prefix}${last ? '└── ' : '├── '}${child.name}${child.kind === 'folder' ? '/' : ''}`);
        if (child.kind === 'folder') walk(child.id, `${prefix}${last ? '    ' : '│   '}`);
      });
    };
    walk(null, '');
    return out.join('\n');
  };

  const runLine = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setCmdHistory((prev) => [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 40));
    setHistoryCursor(-1);
    push([{ kind: 'cmd', text: `mindforge$ ${trimmed}` }]);

    if (trimmed.startsWith(':')) {
      onExecuteColonCommand(trimmed);
      push([{ kind: 'out', text: `Dispatched ${trimmed}` }]);
      return;
    }

    const [cmd, ...rest] = trimmed.split(/\s+/);
    const arg = rest.join(' ');

    switch (cmd.toLowerCase()) {
      case 'help':
        push([
          {
            kind: 'out',
            text: [
              'IDE Terminal Commands:',
              '  run / python       Execute active .py, .ts, .js, .sql, or .lua file',
              '  tree               Print nested workspace directory tree',
              '  ls                 List all workspace files with line counts',
              '  cat <path>         Print file contents',
              '  touch <path>       Create a new file (e.g. touch python/demo.py)',
              '  mkdir <folder>     Create a new directory',
              '  grep <pattern>     Search across all workspace files',
              '  plugins            Open Plugin Marketplace',
              '  source             Reload .mindforge/init.lua live',
              '  scan <url>         Run WebScan security audit',
              '  theme <name>       Switch IDE theme live',
              '  wc                 Count lines, words, chars in active file',
              '  clear              Clear terminal output',
            ].join('\n'),
          },
        ]);
        break;
      case 'clear':
      case 'cls':
        setLines([]);
        break;
      case 'tree':
        push([{ kind: 'out', text: renderAsciiTree() }]);
        break;
      case 'ls':
        push([
          {
            kind: 'out',
            text: files
              .map((f) => `${f.language.padEnd(11)} ${String(f.content.split('\n').length).padStart(4)}L  ${f.path}`)
              .join('\n'),
          },
        ]);
        break;
      case 'cat': {
        const target = arg
          ? files.find((f) => f.path.toLowerCase().includes(arg.toLowerCase()))
          : activeFile;
        if (!target) push([{ kind: 'err', text: `cat: "${arg}" not found` }]);
        else push([{ kind: 'out', text: target.content.slice(0, 1600) }]);
        break;
      }
      case 'touch':
        if (!arg) push([{ kind: 'err', text: 'Usage: touch <path/filename.ext>' }]);
        else {
          onExecuteColonCommand(`:new ${arg}`);
          push([{ kind: 'out', text: `Created ${arg}` }]);
        }
        break;
      case 'mkdir':
        if (!arg) push([{ kind: 'err', text: 'Usage: mkdir <folder-name>' }]);
        else {
          onExecuteColonCommand(`:mkdir ${arg}`);
          push([{ kind: 'out', text: `Created directory ${arg}` }]);
        }
        break;
      case 'grep': {
        if (!arg) {
          push([{ kind: 'err', text: 'Usage: grep <pattern>' }]);
          break;
        }
        const q = arg.toLowerCase();
        const hits: string[] = [];
        for (const f of files) {
          f.content.split('\n').forEach((l, idx) => {
            if (l.toLowerCase().includes(q)) hits.push(`${f.path}:${idx + 1}: ${l.trim().slice(0, 96)}`);
          });
        }
        push([{ kind: 'out', text: hits.length ? hits.slice(0, 24).join('\n') : '(no matches)' }]);
        break;
      }
      case 'run':
      case 'python':
      case 'python3':
      case 'py':
        onRunActiveCode();
        break;
      case 'plugins':
      case 'marketplace':
        onExecuteColonCommand(':plugins');
        push([{ kind: 'out', text: 'Opened Plugin Marketplace' }]);
        break;
      case 'source':
        onExecuteColonCommand(':source');
        push([{ kind: 'out', text: 'Sourced .mindforge/init.lua' }]);
        break;
      case 'wc':
        if (!activeFile) push([{ kind: 'err', text: 'No active file open.' }]);
        else
          push([
            {
              kind: 'out',
              text: `${activeFile.content.split('\n').length} lines  ${countWords(activeFile.content)} words  ${activeFile.content.length} chars  (${activeFile.path})`,
            },
          ]);
        break;
      case 'scan':
        if (!arg) push([{ kind: 'err', text: 'Usage: scan <url>' }]);
        else onExecuteColonCommand(`:scan ${arg}`);
        break;
      case 'theme':
        if (!arg) push([{ kind: 'err', text: 'Usage: theme <name>' }]);
        else onExecuteColonCommand(`:theme ${arg}`);
        break;
      default:
        push([{ kind: 'err', text: `Unknown command: ${cmd}. Type "help".` }]);
    }
  };

  const renderStructuredBlock = (entry: TerminalLine) => {
    if (entry.kind === 'cmd') {
      return (
        <div key={entry.id} className="mt-1.5 font-semibold" style={{ color: palette.accent }}>
          {entry.text}
        </div>
      );
    }

    const rawLines = entry.text.split('\n');
    return (
      <div key={entry.id} className="my-1.5 space-y-0.5">
        {rawLines.map((ln, idx) => {
          const isSuccessHeader = ln.startsWith('▶ ');
          const isErrorHeader = ln.startsWith('✖ ');
          const isTracebackFrame = /^\s+File\s+"/.test(ln);
          const isErrorLine =
            entry.kind === 'err' &&
            (isErrorHeader || /^(SyntaxError|RuntimeError|TypeError|NameError|ValueError|AssertionError|Traceback)/.test(ln));

          if (isSuccessHeader || isErrorHeader) {
            return (
              <div
                key={idx}
                className="flex items-center gap-2 rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums"
                style={{
                  backgroundColor: isErrorHeader
                    ? hexWithAlpha('#F87171', 0.12)
                    : hexWithAlpha(palette.accent, 0.11),
                  color: isErrorHeader ? '#F87171' : palette.accent,
                }}
              >
                <span>{ln}</span>
              </div>
            );
          }

          return (
            <pre
              key={idx}
              className="m-0 whitespace-pre-wrap break-words pl-1.5"
              style={{
                color: isErrorLine
                  ? '#D47B84'
                  : isTracebackFrame
                    ? palette.muted
                    : entry.kind === 'err'
                      ? '#DCA0A7'
                      : palette.text,
              }}
            >
              {ln}
            </pre>
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="relative flex shrink-0 flex-col"
      style={{
        height: maximized ? '55%' : `${drawerHeight}px`,
        backgroundColor: palette.sidebarBg,
        borderTop: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.35 : 0.28)}`,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      {/* Top Vertical Resize Handle */}
      <div
        onMouseDown={handleStartResize}
        title="Drag to resize terminal"
        className="absolute -top-1 right-0 left-0 z-10 h-2 cursor-ns-resize transition-colors"
      />
      <div
        className="flex h-7 shrink-0 items-center justify-between px-3 text-[11px]"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.45),
          borderBottom: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.3 : 0.22)}`,
        }}
      >
        <div className="flex items-center gap-1.5 font-medium" style={{ color: hexWithAlpha(palette.text, 0.88) }}>
          <TerminalIcon className="h-3 w-3 opacity-75" style={{ color: palette.accent }} />
          <span>Output &amp; Shell</span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={handleCopyAllOutput}
            title="Copy terminal output"
            className="mf-menu-row flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] opacity-65 hover:opacity-100"
            style={{ color: copiedOut ? palette.accent : palette.muted }}
          >
            {copiedOut ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => setMaximized((m) => !m)}
            title={maximized ? 'Restore terminal height' : 'Expand terminal'}
            className="mf-menu-row flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] opacity-65 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            {maximized ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => setLines([])}
            title="Clear output"
            className="mf-menu-row flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] opacity-65 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <Trash2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close terminal"
            className="mf-menu-row flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] opacity-65 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="invisible-scroll flex-1 overflow-y-auto px-3.5 py-2 text-xs leading-relaxed">
        {lines.map(renderStructuredBlock)}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runLine(input);
          setInput('');
        }}
        className="flex items-center gap-2 px-3.5 py-1.5 text-xs"
        style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
      >
        <span className="font-semibold" style={{ color: palette.accent }}>
          mindforge$
        </span>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onClose();
            } else if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
              e.preventDefault();
              const nextIdx = Math.min(historyCursor + 1, cmdHistory.length - 1);
              setHistoryCursor(nextIdx);
              setInput(cmdHistory[nextIdx]);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (historyCursor <= 0) {
                setHistoryCursor(-1);
                setInput('');
              } else {
                const nextIdx = historyCursor - 1;
                setHistoryCursor(nextIdx);
                setInput(cmdHistory[nextIdx]);
              }
            }
          }}
          placeholder='Try "run", "tree", "grep wikilink", "source", or ":theme dracula"...'
          className="flex-1 bg-transparent outline-none"
          style={{ color: palette.text }}
        />
      </form>
    </div>
  );
};
