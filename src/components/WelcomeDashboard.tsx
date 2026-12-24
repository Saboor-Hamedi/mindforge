import React, { useEffect } from 'react';
import { Upload } from 'lucide-react';
import { Note, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';

const ASCII_BANNER = ` __  __ _           _ _____
|  \\/  (_)_ __   __| |  ___|__  _ __ __ _  ___
| |\\/| | | '_ \\ / _\` | |_ / _ \\| '__/ _\` |/ _ \\
| |  | | | | | | (_| |  _| (_) | | | (_| |  __/
|_|  |_|_|_| |_|\\__,_|_|  \\___/|_|  \\__, |\\___|
                                    |___/`;

interface WelcomeDashboardProps {
  notes: Note[];
  palette: ThemePalette;
  fontFamily: string;
  onNewNote: () => void;
  onFindNote: () => void;
  onToggleTerminal: () => void;
  onToggleAi: () => void;
  onOpenDocs: () => void;
  onOpenSettings: () => void;
  onToggleZen: () => void;
  onOpenNote: (id: number) => void;
}

export const WelcomeDashboard: React.FC<WelcomeDashboardProps> = ({
  notes,
  palette,
  fontFamily,
  onNewNote,
  onFindNote,
  onToggleTerminal,
  onToggleAi,
  onOpenDocs,
  onOpenSettings,
  onToggleZen,
  onOpenNote,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key.toLowerCase()) {
        case 'n':
          e.preventDefault();
          onNewNote();
          break;
        case 'f':
          e.preventDefault();
          onFindNote();
          break;
        case 't':
          e.preventDefault();
          onToggleTerminal();
          break;
        case 'a':
          e.preventDefault();
          onToggleAi();
          break;
        case 'd':
          e.preventDefault();
          onOpenDocs();
          break;
        case 's':
          e.preventDefault();
          onOpenSettings();
          break;
        case 'z':
          e.preventDefault();
          onToggleZen();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNewNote, onFindNote, onToggleTerminal, onToggleAi, onOpenDocs, onOpenSettings, onToggleZen]);

  const actions = [
    { key: 'n', label: 'New Note', hint: 'Ctrl+N', onClick: onNewNote },
    { key: 'f', label: 'Find Note', hint: 'Ctrl+P', onClick: onFindNote },
    { key: 't', label: 'Embedded Terminal', hint: ':term', onClick: onToggleTerminal },
    { key: 'a', label: 'AI Assistant', hint: 'Ctrl+Shift+I', onClick: onToggleAi },
    { key: 'd', label: 'Documentation', hint: ':doc', onClick: onOpenDocs },
    { key: 's', label: 'Preferences', hint: 'Ctrl+,', onClick: onOpenSettings },
    { key: 'z', label: 'Zen Focus Mode', hint: 'Ctrl+.', onClick: onToggleZen },
  ];

  return (
    <div
      className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 select-none"
      style={{
        backgroundColor: palette.bg,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      <pre
        className="mb-4 text-[10px] leading-tight sm:text-xs"
        style={{ color: palette.accent }}
      >
        {ASCII_BANNER}
      </pre>

      <div className="mb-7 text-xs tracking-wide" style={{ color: palette.muted }}>
        MINDFORGE &nbsp;•&nbsp; Fast, Minimalist Notes &nbsp;•&nbsp; {notes.length} notes
      </div>

      <div className="w-full max-w-sm space-y-1.5">
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={a.onClick}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-xs transition-colors"
            style={{
              backgroundColor: 'transparent',
              color: palette.text,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = hexWithAlpha(palette.surface, 0.9);
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
            }}
          >
            <div className="flex items-center gap-3">
              <span className="font-semibold" style={{ color: palette.accent }}>
                [{a.key}]
              </span>
              <span>{a.label}</span>
            </div>
            <span className="text-[11px]" style={{ color: hexWithAlpha(palette.muted, 0.7) }}>
              {a.hint}
            </span>
          </button>
        ))}
      </div>

      {notes.length > 0 && (
        <div className="mt-8 w-full max-w-sm">
          <div className="mb-2 text-[10px] uppercase tracking-widest" style={{ color: palette.muted }}>
            Recent Notes
          </div>
          <div className="flex flex-wrap gap-1.5">
            {notes.slice(0, 5).map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onOpenNote(n.id)}
                className="cursor-pointer rounded px-2.5 py-1 text-[11px] transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: palette.surface,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
                  color: palette.text,
                }}
              >
                {n.topic}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-8 flex items-center gap-2 text-[11px]" style={{ color: hexWithAlpha(palette.muted, 0.75) }}>
        <Upload className="h-3.5 w-3.5" />
        <span>Drag &amp; drop Markdown (.md) files anywhere to import</span>
      </div>
    </div>
  );
};
