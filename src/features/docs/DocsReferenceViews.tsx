/**
 * @file src/features/docs/DocsReferenceViews.tsx
 * @description Fast, keyboard-navigable Reference tables inside Agent Brain Docs (`DocsHubView`):
 * - `SettingsSchemaReferenceView`: Searchable `settings.json` <-> `init.lua` schema with ArrowUp/ArrowDown
 * - `CommandsShortcutsReferenceView`: Searchable `:commands` & shortcuts with ArrowUp/ArrowDown/Enter
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Search, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { COMMAND_CATALOG } from '../../utils/commands';
import { SETTINGS_SCHEMA_DOCS } from '../../utils/vscodeImport';
import { KEYBOARD_SHORTCUTS } from '../../data/ideDocs';

const SETTINGS_CATEGORIES = [
  'All',
  'Appearance',
  'Editor',
  'Neovim & Caret',
  'Layout & Status Bar',
  'SQL & Privacy',
  'Extensions',
] as const;

interface SettingsSchemaReferenceProps {
  refFilter: string;
  settingsCat: string;
  filteredDocs: typeof SETTINGS_SCHEMA_DOCS;
  palette: ThemePalette;
  onChangeFilter: (next: string) => void;
  onSelectCategory: (cat: string) => void;
}

export const SettingsSchemaReferenceView: React.FC<SettingsSchemaReferenceProps> = React.memo(({
  refFilter,
  settingsCat,
  filteredDocs,
  palette,
  onChangeFilter,
  onSelectCategory,
}) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveIdx(0);
  }, [refFilter, settingsCat]);

  useEffect(() => {
    rowRefs.current[activeIdx]?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (filteredDocs.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => Math.min(filteredDocs.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Escape' && refFilter) {
      e.preventDefault();
      onChangeFilter('');
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4" onKeyDown={handleKeyDown}>
      <div>
        <h1 className="text-[19px] font-bold tracking-tight" style={{ color: palette.text }}>
          Settings Schema
        </h1>
        <p className="mt-0.5 text-[12px]" style={{ color: palette.muted }}>
          Every <code className="font-mono">settings.json</code> key and its{' '}
          <code className="font-mono">init.lua</code> equivalent. Use ↑/↓ arrows to browse.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div
          className="flex min-w-[200px] flex-1 items-center gap-2 rounded-[6px] px-2.5 py-1.5"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.58),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          }}
        >
          <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
          <input
            ref={inputRef}
            value={refFilter}
            onChange={(e) => onChangeFilter(e.target.value)}
            placeholder="Filter keys (e.g. fontSize, wrap, twilight)..."
            className="w-full bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
          {refFilter && (
            <button
              type="button"
              onClick={() => onChangeFilter('')}
              className="cursor-pointer opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
              aria-label="Clear filter"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          {SETTINGS_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onSelectCategory(cat)}
              className="cursor-pointer rounded-[5px] px-2 py-1 text-[10.5px] font-medium transition-colors"
              style={{
                backgroundColor: settingsCat === cat ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: settingsCat === cat ? palette.accent : palette.muted,
              }}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.2) }}>
        {filteredDocs.map((doc, idx) => {
          const isAct = idx === activeIdx;
          return (
            <div
              key={doc.key}
              ref={(el) => { rowRefs.current[idx] = el; }}
              onClick={() => setActiveIdx(idx)}
              className="rounded-[5px] px-2.5 py-2.5 transition-colors"
              style={{
                backgroundColor: isAct ? hexWithAlpha(palette.accent, 0.11) : 'transparent',
                borderColor: hexWithAlpha(palette.border, 0.2),
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
                  {doc.key}
                </code>
                <code className="font-mono text-[11px]" style={{ color: palette.highlight }}>
                  {doc.luaKey}
                </code>
              </div>
              <p className="mt-0.5 text-[11.5px]" style={{ color: palette.muted }}>
                {doc.description}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
});

interface CommandsShortcutsReferenceProps {
  refFilter: string;
  filteredCommands: typeof COMMAND_CATALOG;
  filteredShortcuts: typeof KEYBOARD_SHORTCUTS;
  palette: ThemePalette;
  onChangeFilter: (next: string) => void;
  onExecuteCommand: (cmd: string) => void;
}

type FlatRefItem =
  | { kind: 'cmd'; id: string; data: (typeof COMMAND_CATALOG)[number] }
  | { kind: 'key'; id: string; data: (typeof KEYBOARD_SHORTCUTS)[number] };

export const CommandsShortcutsReferenceView: React.FC<CommandsShortcutsReferenceProps> = React.memo(({
  refFilter,
  filteredCommands,
  filteredShortcuts,
  palette,
  onChangeFilter,
  onExecuteCommand,
}) => {
  const flatItems = useMemo<FlatRefItem[]>(
    () => [
      ...filteredCommands.map((c) => ({ kind: 'cmd' as const, id: `cmd_${c.cmd}`, data: c })),
      ...filteredShortcuts.map((s, i) => ({ kind: 'key' as const, id: `key_${s.action}_${i}`, data: s })),
    ],
    [filteredCommands, filteredShortcuts]
  );

  const [activeIdx, setActiveIdx] = useState(0);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveIdx(0);
  }, [refFilter]);

  useEffect(() => {
    rowRefs.current[activeIdx]?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (flatItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      setActiveIdx((prev) => Math.min(flatItems.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      setActiveIdx((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      const item = flatItems[activeIdx];
      if (item && item.kind === 'cmd') {
        e.preventDefault();
        onExecuteCommand(item.data.cmd);
      }
    } else if (e.key === 'Escape' && refFilter) {
      e.preventDefault();
      onChangeFilter('');
    }
  };

  const cmdCount = filteredCommands.length;

  return (
    <div className="mx-auto max-w-3xl space-y-5" onKeyDown={handleKeyDown}>
      <div>
        <h1 className="text-[19px] font-bold tracking-tight" style={{ color: palette.text }}>
          Commands &amp; Shortcuts
        </h1>
        <p className="mt-0.5 text-[12px]" style={{ color: palette.muted }}>
          Type to filter, press <kbd className="font-mono">↑</kbd>/<kbd className="font-mono">↓</kbd> to step
          through commands and keymaps, and <kbd className="font-mono">Enter</kbd> to run a command.
        </p>
      </div>

      <div
        className="flex items-center gap-2 rounded-[6px] px-2.5 py-1.5"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.58),
          border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
        }}
      >
        <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
        <input
          ref={inputRef}
          autoFocus
          value={refFilter}
          onChange={(e) => onChangeFilter(e.target.value)}
          placeholder="Search :commands or shortcuts (use ↑/↓ arrows)..."
          aria-label="Search commands and keyboard shortcuts"
          className="w-full bg-transparent text-xs outline-none"
          style={{ color: palette.text }}
        />
        {refFilter && (
          <button
            type="button"
            onClick={() => onChangeFilter('')}
            className="cursor-pointer opacity-60 hover:opacity-100"
            style={{ color: palette.muted }}
            aria-label="Clear filter"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {filteredCommands.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
            Commands ({cmdCount})
          </div>
          <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.18) }}>
            {filteredCommands.map((c, idx) => {
              const isAct = idx === activeIdx;
              return (
                <div
                  key={c.cmd}
                  ref={(el) => { rowRefs.current[idx] = el; }}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => onExecuteCommand(c.cmd)}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-[5px] px-2.5 py-2 transition-colors"
                  style={{
                    backgroundColor: isAct ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                    borderColor: hexWithAlpha(palette.border, 0.18),
                  }}
                >
                  <div className="min-w-0">
                    <code className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
                      {c.usage}
                    </code>
                    <p className="truncate text-[11.5px]" style={{ color: palette.muted }}>
                      {c.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onExecuteCommand(c.cmd);
                    }}
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-[4px] px-2 py-1 text-[10.5px] font-medium hover:bg-[var(--mf-hover-strong)]"
                    style={{
                      color: isAct ? palette.accent : palette.text,
                      opacity: isAct ? 1 : 0.72,
                    }}
                  >
                    <Play className="h-2.5 w-2.5" />
                    <span>Run</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {filteredShortcuts.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
            Keyboard Shortcuts ({filteredShortcuts.length})
          </div>
          <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.18) }}>
            {filteredShortcuts.map((s, idx) => {
              const globalIdx = cmdCount + idx;
              const isAct = globalIdx === activeIdx;
              return (
                <div
                  key={`${s.action}_${idx}`}
                  ref={(el) => { rowRefs.current[globalIdx] = el; }}
                  onMouseEnter={() => setActiveIdx(globalIdx)}
                  onClick={() => setActiveIdx(globalIdx)}
                  className="flex items-center justify-between gap-3 rounded-[5px] px-2.5 py-2 text-[12px] transition-colors"
                  style={{
                    backgroundColor: isAct ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                    borderColor: hexWithAlpha(palette.border, 0.18),
                  }}
                >
                  <span style={{ color: isAct ? palette.text : hexWithAlpha(palette.text, 0.9) }}>
                    {s.action}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {s.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded px-1.5 py-0.5 font-mono text-[10.5px]"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, isAct ? 0.95 : 0.78),
                          color: palette.accent,
                        }}
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {flatItems.length === 0 && (
        <div className="py-10 text-center text-[12px]" style={{ color: palette.muted }}>
          No commands or shortcuts match &ldquo;{refFilter}&rdquo;.
        </div>
      )}
    </div>
  );
});
