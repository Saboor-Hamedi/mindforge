import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Edit3,
  Plus,
  Search,
  Settings,
  Shield,
  Trash2,
} from 'lucide-react';
import { AppMode, Note, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { fuzzyScore } from '../utils/wikilinks';

interface SidebarProps {
  open: boolean;
  width: number;
  notes: Note[];
  activeNoteId: number | null;
  appMode: AppMode;
  palette: ThemePalette;
  fontFamily: string;
  onSelectNote: (id: number) => void;
  onCreateNote: () => void;
  onRenameNote: (note: Note) => void;
  onDeleteNote: (note: Note) => void;
  onSetAppMode: (mode: AppMode) => void;
  onOpenSettings: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  width,
  notes,
  activeNoteId,
  appMode,
  palette,
  fontFamily,
  onSelectNote,
  onCreateNote,
  onRenameNote,
  onDeleteNote,
  onSetAppMode,
  onOpenSettings,
}) => {
  const [filter, setFilter] = useState('');

  const filteredNotes = useMemo(() => {
    const q = filter.trim();
    if (!q) return notes;
    return notes
      .map((n) => ({ note: n, score: fuzzyScore(q, `${n.topic} ${n.body.slice(0, 120)}`) }))
      .filter((x): x is { note: Note; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.note);
  }, [notes, filter]);

  if (!open) return null;

  return (
    <aside
      className="flex h-full shrink-0 flex-col select-none"
      style={{
        width: `${width}px`,
        backgroundColor: palette.sidebarBg,
        borderRight: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      {/* Brand Header */}
      <div className="flex items-center justify-center px-4 pt-4 pb-3">
        <button
          type="button"
          onClick={() => onSetAppMode('normal')}
          className="cursor-pointer text-sm font-bold tracking-[0.2em] transition-opacity hover:opacity-85"
          style={{ color: palette.accent }}
        >
          MINDFORGE
        </button>
      </div>

      {/* Quick Navigation Views */}
      <div className="space-y-0.5 px-2.5 pb-3 text-xs">
        <button
          type="button"
          onClick={() => onSetAppMode(appMode === 'stats' ? 'normal' : 'stats')}
          className="flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-left transition-colors"
          style={{
            backgroundColor: appMode === 'stats' ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
            color: appMode === 'stats' ? palette.accent : palette.text,
          }}
        >
          <BarChart3 className="h-3.5 w-3.5" style={{ color: palette.accent }} />
          <span>Stats</span>
        </button>
        <button
          type="button"
          onClick={() => onSetAppMode(appMode === 'doc' ? 'normal' : 'doc')}
          className="flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-left transition-colors"
          style={{
            backgroundColor: appMode === 'doc' ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
            color: appMode === 'doc' ? palette.accent : palette.text,
          }}
        >
          <BookOpen className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
          <span>Docs</span>
        </button>
        <button
          type="button"
          onClick={() => onSetAppMode(appMode === 'scan_report' || appMode === 'scan_history' ? 'normal' : 'scan_report')}
          className="flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-left transition-colors"
          style={{
            backgroundColor:
              appMode === 'scan_report' || appMode === 'scan_history'
                ? hexWithAlpha(palette.accent, 0.16)
                : 'transparent',
            color: appMode === 'scan_report' || appMode === 'scan_history' ? palette.accent : palette.text,
          }}
        >
          <Shield className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
          <span>WebScan</span>
        </button>
      </div>

      {/* Documents Header + Search */}
      <div className="px-3 pb-2">
        <div className="mb-2 flex items-center justify-between text-[11px] font-semibold tracking-wider">
          <span style={{ color: palette.muted }}>
            DOCUMENTS ({filteredNotes.length}/{notes.length})
          </span>
          <button
            type="button"
            onClick={onCreateNote}
            title="New Note (Ctrl+N)"
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:opacity-100"
            style={{ color: palette.accent }}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <div
          className="flex items-center gap-1.5 rounded px-2 py-1"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
          }}
        >
          <Search className="h-3 w-3 shrink-0" style={{ color: palette.muted }} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter notes..."
            className="w-full bg-transparent text-[11px] outline-none"
            style={{ color: palette.text }}
          />
        </div>
      </div>

      {/* Note List */}
      <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {filteredNotes.map((note) => {
          const isActive = appMode === 'normal' && note.id === activeNoteId;
          return (
            <div
              key={note.id}
              onClick={() => onSelectNote(note.id)}
              className="group flex cursor-pointer items-center justify-between rounded px-2.5 py-1.5 text-xs transition-colors"
              style={{
                backgroundColor: isActive ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                borderLeft: isActive ? `2px solid ${palette.accent}` : '2px solid transparent',
                color: isActive ? palette.accent : palette.text,
              }}
            >
              <span className="truncate">{note.topic}</span>
              <div className="ml-1 flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                <button
                  type="button"
                  title="Rename (F2)"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRenameNote(note);
                  }}
                  className="cursor-pointer rounded p-0.5 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <Edit3 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Delete"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteNote(note);
                  }}
                  className="cursor-pointer rounded p-0.5 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer Settings Button */}
      <div
        className="flex items-center justify-between px-3 py-2"
        style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.65)}` }}
      >
        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings (Ctrl+,)"
          className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs transition-opacity hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Settings className="h-4 w-4" />
          <span className="text-[11px]">Settings</span>
        </button>
        <span className="text-[10px]" style={{ color: hexWithAlpha(palette.muted, 0.7) }}>
          v0.1.14
        </span>
      </div>
    </aside>
  );
};
