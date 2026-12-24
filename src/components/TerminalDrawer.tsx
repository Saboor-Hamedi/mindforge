import React, { useEffect, useRef, useState } from 'react';
import { Play, Terminal as TerminalIcon, X } from 'lucide-react';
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
  const [lines, setLines] = useState<TerminalLine[]>([
    {
      id: 1,
      kind: 'out',
      text: 'MINDFORGE IDE Shell — type "help", "python", "run", "tree", "source" (init.lua), or ":plugins".',
    },
  ]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (externalOutput) {
      setLines((prev) => [...prev, { id: Date.now(), kind: 'out', text: externalOutput }]);
      onConsumeExternalOutput();
    }
  }, [externalOutput, onConsumeExternalOutput]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, lines]);

  if (!open) return null;

  const push = (entries: Array<{ kind: TerminalLine['kind']; text: string }>) => {
    setLines((prev) => [
      ...prev,
      ...entries.map((e, i) => ({ id: Date.now() + i, kind: e.kind, text: e.text })),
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
              '  tree               Print nested directory & file tree',
              '  ls                 List all workspace files with line counts',
              '  cat <path>         Print file contents',
              '  touch <path>       Create a new file (e.g. touch src/math.ts)',
              '  mkdir <folder>     Create a new directory',
              '  grep <pattern>     Search across all workspace files',
              '  run / python       Execute active Python (.py) or JavaScript (.js) file',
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
        else push([{ kind: 'out', text: target.content.slice(0, 1400) }]);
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

  return (
    <div
      className="flex h-52 shrink-0 flex-col"
      style={{
        backgroundColor: palette.sidebarBg,
        borderTop: `1px solid ${palette.border}`,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      <div
        className="flex items-center justify-between px-3.5 py-1.5 text-[11px]"
        style={{ backgroundColor: palette.surface, borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}
      >
        <div className="flex items-center gap-2 font-semibold" style={{ color: palette.accent }}>
          <TerminalIcon className="h-3.5 w-3.5" />
          <span>IDE Terminal</span>
        </div>
        <div className="flex items-center gap-2">
          {(activeFile?.language === 'python' || activeFile?.language === 'javascript') && (
            <button
              type="button"
              onClick={onRunActiveCode}
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px]"
              style={{ backgroundColor: hexWithAlpha(palette.accent, 0.18), color: palette.accent }}
            >
              <Play className="h-3 w-3" />
              Run {activeFile.name}
            </button>
          )}
          <button type="button" onClick={onClose} className="cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100" style={{ color: palette.muted }}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-2 text-xs leading-relaxed">
        {lines.map((l) => (
          <pre
            key={l.id}
            className="m-0 whitespace-pre-wrap break-words"
            style={{ color: l.kind === 'cmd' ? palette.accent : l.kind === 'err' ? '#F87171' : palette.text }}
          >
            {l.text}
          </pre>
        ))}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runLine(input);
          setInput('');
        }}
        className="flex items-center gap-2 px-3.5 py-1.5 text-xs"
        style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.55)}` }}
      >
        <span className="font-semibold" style={{ color: palette.accent }}>
          mindforge$
        </span>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
          }}
          placeholder='Try "tree", "run", "source", "touch src/demo.py", or "grep wikilink"...'
          className="flex-1 bg-transparent outline-none"
          style={{ color: palette.text }}
        />
      </form>
    </div>
  );
};
