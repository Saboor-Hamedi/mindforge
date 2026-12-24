import React, { useEffect, useRef, useState } from 'react';
import { Terminal as TerminalIcon, X } from 'lucide-react';
import { Note, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { countWords } from '../utils/wikilinks';

interface TerminalLine {
  id: number;
  kind: 'cmd' | 'out' | 'err';
  text: string;
}

interface TerminalDrawerProps {
  open: boolean;
  notes: Note[];
  activeNote: Note | null;
  palette: ThemePalette;
  fontFamily: string;
  onClose: () => void;
  onExecuteColonCommand: (raw: string) => void;
}

export const TerminalDrawer: React.FC<TerminalDrawerProps> = ({
  open,
  notes,
  activeNote,
  palette,
  fontFamily,
  onClose,
  onExecuteColonCommand,
}) => {
  const [input, setInput] = useState('');
  const [lines, setLines] = useState<TerminalLine[]>([
    {
      id: 1,
      kind: 'out',
      text: 'MINDFORGE Embedded Shell v0.1.14 — type "help" for vault & utility commands.',
    },
  ]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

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

  const runLine = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    push([{ kind: 'cmd', text: `mindforge$ ${trimmed}` }]);

    if (trimmed.startsWith(':')) {
      onExecuteColonCommand(trimmed);
      push([{ kind: 'out', text: `Dispatched command ${trimmed}` }]);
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
              'Available commands:',
              '  ls                 List all notes in your vault',
              '  cat <title>        Print contents of a note',
              '  wc                 Show word & character counts for active note',
              '  grep <term>        Search all notes for matching lines',
              '  scan <url>         Launch WebScan security audit',
              '  theme <name>       Switch workspace theme',
              '  date               Print current timestamp',
              '  clear              Clear terminal buffer',
              '  :<cmd>             Run any MINDFORGE colon command',
            ].join('\n'),
          },
        ]);
        break;
      case 'clear':
        setLines([]);
        break;
      case 'ls':
        push([
          {
            kind: 'out',
            text: notes.map((n) => `[${String(n.id).padStart(2, '0')}] ${n.topic} (${countWords(n.body)}w)`).join('\n'),
          },
        ]);
        break;
      case 'cat': {
        const target = arg
          ? notes.find((n) => n.topic.toLowerCase().includes(arg.toLowerCase()))
          : activeNote;
        if (!target) {
          push([{ kind: 'err', text: `cat: note "${arg}" not found` }]);
        } else {
          push([{ kind: 'out', text: target.body.slice(0, 1200) }]);
        }
        break;
      }
      case 'wc': {
        if (!activeNote) {
          push([{ kind: 'err', text: 'No active note open.' }]);
        } else {
          const lineCount = activeNote.body.split('\n').length;
          const words = countWords(activeNote.body);
          push([{ kind: 'out', text: `${lineCount} lines  ${words} words  ${activeNote.body.length} chars  (${activeNote.topic})` }]);
        }
        break;
      }
      case 'grep': {
        if (!arg) {
          push([{ kind: 'err', text: 'Usage: grep <pattern>' }]);
          break;
        }
        const q = arg.toLowerCase();
        const hits: string[] = [];
        for (const n of notes) {
          n.body.split('\n').forEach((l, idx) => {
            if (l.toLowerCase().includes(q)) {
              hits.push(`${n.topic}:${idx + 1}: ${l.trim().slice(0, 90)}`);
            }
          });
        }
        push([{ kind: 'out', text: hits.length ? hits.slice(0, 20).join('\n') : '(no matches)' }]);
        break;
      }
      case 'scan':
        if (!arg) {
          push([{ kind: 'err', text: 'Usage: scan <url>' }]);
        } else {
          onExecuteColonCommand(`:scan ${arg}`);
          push([{ kind: 'out', text: `Launching WebScan for ${arg}...` }]);
        }
        break;
      case 'theme':
        if (!arg) {
          push([{ kind: 'err', text: 'Usage: theme <name> (e.g. tokyonight, dracula, ayu, nord)' }]);
        } else {
          onExecuteColonCommand(`:theme ${arg}`);
          push([{ kind: 'out', text: `Switched theme to ${arg}` }]);
        }
        break;
      case 'date':
        push([{ kind: 'out', text: new Date().toString() }]);
        break;
      case 'whoami':
        push([{ kind: 'out', text: 'mindforge-developer' }]);
        break;
      default:
        push([{ kind: 'err', text: `Command not found: ${cmd}. Type "help" for available commands.` }]);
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
        className="flex items-center justify-between px-3 py-1.5 text-[11px]"
        style={{
          backgroundColor: palette.surface,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
        }}
      >
        <div className="flex items-center gap-2" style={{ color: palette.accent }}>
          <TerminalIcon className="h-3.5 w-3.5" />
          <span className="font-semibold">TERMINAL</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-2 text-xs leading-relaxed">
        {lines.map((l) => (
          <pre
            key={l.id}
            className="m-0 whitespace-pre-wrap break-words"
            style={{
              color: l.kind === 'cmd' ? palette.accent : l.kind === 'err' ? '#F87171' : palette.text,
            }}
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
        className="flex items-center gap-2 px-3 py-1.5 text-xs"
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
          placeholder='Type "help", "ls", "grep sqlite", or ":scan example.com"...'
          className="flex-1 bg-transparent outline-none"
          style={{ color: palette.text }}
        />
      </form>
    </div>
  );
};
