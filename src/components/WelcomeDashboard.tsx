import React, { useEffect } from 'react';
import { Upload } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getLanguageBadge } from '../utils/workspace';
import { formatKeyComboDisplay } from '../features/settings/utils/settingsKeybindings';

interface WelcomeDashboardProps {
  files: FileWithPath[];
  palette: ThemePalette;
  fontFamily: string;
  onNewFile: () => void;
  onFindFile: () => void;
  onOpenInitLua: () => void;
  onOpenGraph: () => void;
  onToggleTerminal: () => void;
  onOpenDocs: () => void;
  onOpenSettings: () => void;
  onOpenFile: (id: string) => void;
}

export const WelcomeDashboard: React.FC<WelcomeDashboardProps> = ({
  files,
  palette,
  fontFamily,
  onNewFile,
  onFindFile,
  onOpenInitLua,
  onOpenGraph,
  onToggleTerminal,
  onOpenDocs,
  onOpenSettings,
  onOpenFile,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key.toLowerCase()) {
        case 'n': e.preventDefault(); onNewFile(); break;
        case 'f': e.preventDefault(); onFindFile(); break;
        case 'l': e.preventDefault(); onOpenInitLua(); break;
        case 'g': e.preventDefault(); onOpenGraph(); break;
        case 't': e.preventDefault(); onToggleTerminal(); break;
        case 'd': e.preventDefault(); onOpenDocs(); break;
        case 's': e.preventDefault(); onOpenSettings(); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNewFile, onFindFile, onOpenInitLua, onOpenGraph, onToggleTerminal, onOpenDocs, onOpenSettings]);

  const actions = [
    { key: 'n', label: 'New File', hint: formatKeyComboDisplay('ctrl+n'), onClick: onNewFile },
    { key: 'f', label: 'Find File or Symbol', hint: formatKeyComboDisplay('ctrl+p'), onClick: onFindFile },
    { key: 'l', label: 'Edit Neovim init.lua', hint: ':lua', onClick: onOpenInitLua },
    { key: 'g', label: 'Code ↔ Docs Graph', hint: ':graph', onClick: onOpenGraph },
    { key: 't', label: 'Embedded Terminal', hint: formatKeyComboDisplay('ctrl+j'), onClick: onToggleTerminal },
    { key: 'd', label: 'Built-in Guides', hint: ':doc', onClick: onOpenDocs },
    { key: 's', label: 'IDE Preferences', hint: formatKeyComboDisplay('ctrl+,'), onClick: onOpenSettings },
  ];

  return (
    <div
      className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 py-10 select-none"
      style={{ backgroundColor: palette.bg, fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
    >
      {/* Full-canvas huge background watermark behind everything */}
      <img
        src="/icon.png"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none fixed top-1/2 left-1/2 z-0 -translate-x-1/2 -translate-y-1/2 object-contain"
        style={{
          width: 'min(78vw, 78vh, 640px)',
          height: 'min(78vw, 78vh, 640px)',
          opacity: palette.isLight ? 0.13 : 0.16,
          filter: palette.isLight
            ? 'drop-shadow(0 20px 50px rgba(15, 23, 42, 0.12))'
            : 'drop-shadow(0 24px 60px rgba(0, 0, 0, 0.55))',
        }}
      />

      <div className="relative z-10 flex w-full flex-col items-center">
        <div
          className="mb-1 text-[22px] font-semibold tracking-[-0.03em]"
          style={{ color: palette.text }}
        >
          MindForge
        </div>

        <div className="mb-7 text-xs tracking-wide tabular-nums" style={{ color: palette.muted }}>
          Code · Comment Wikilinks · Neovim Lua · {files.length} files
        </div>

      <div className="w-full max-w-sm space-y-1.5">
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={a.onClick}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-xs transition-colors"
            style={{ color: palette.text }}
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
            <kbd
              className="inline-flex h-[18px] items-center rounded-[4px] px-1.5 font-mono text-[10px] leading-none"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
                color: hexWithAlpha(palette.muted, 0.85),
              }}
            >
              {a.hint}
            </kbd>
          </button>
        ))}
      </div>

      {files.length > 0 && (
        <div className="mt-8 w-full max-w-md">
          <div className="mb-2 text-[11px]" style={{ color: palette.muted }}>
            Workspace Files
          </div>
          <div className="flex flex-wrap gap-2">
            {files.slice(0, 6).map((f) => {
              const badge = getLanguageBadge(f.language);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenFile(f.id)}
                  className="flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-[11px] transition-opacity hover:opacity-85"
                  style={{
                    backgroundColor: palette.surface,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
                    color: palette.text,
                  }}
                >
                  <span className="text-[10px] font-bold" style={{ color: badge.color }}>
                    {badge.short}
                  </span>
                  <span>{f.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-8 flex items-center gap-2 text-[11px]" style={{ color: hexWithAlpha(palette.muted, 0.75) }}>
        <Upload className="h-3.5 w-3.5" />
        <span>Drag &amp; drop .ts, .js, .py, .css, .lua, or .md files anywhere to import</span>
      </div>
      </div>
    </div>
  );
};
