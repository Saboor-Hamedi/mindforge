/**
 * DocsReferenceViews.tsx
 * -----------------------------------------------------------------------------
 * Reference tables inside Docs & Brain (`DocsHubView`):
 * - `SettingsSchemaReferenceView`: Searchable `settings.json` <-> `init.lua` schema
 * - `CommandsShortcutsReferenceView`: Searchable `:commands` (with one-click Run) & shortcuts
 */

import React from 'react';
import { Search } from 'lucide-react';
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
}) => (
  <div className="mx-auto max-w-3xl space-y-5">
    <div>
      <h1 className="text-[20px] font-bold tracking-tight" style={{ color: palette.text }}>
        Settings Schema Reference
      </h1>
      <p className="mt-1 text-[12px]" style={{ color: palette.muted }}>
        Every setting key in <code className="font-mono">settings.json</code> and its Neovim{' '}
        <code className="font-mono">init.lua</code> equivalent.
      </p>
    </div>

    <div className="flex flex-wrap items-center gap-2">
      <div
        className="flex min-w-[200px] flex-1 items-center gap-2 rounded-md px-2.5 py-1.5"
        style={{ backgroundColor: hexWithAlpha(palette.surface, 0.55) }}
      >
        <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
        <input
          value={refFilter}
          onChange={(e) => onChangeFilter(e.target.value)}
          placeholder="Filter keys (e.g. dimInactiveLines, twilight, fontSize)..."
          className="w-full bg-transparent text-xs outline-none"
          style={{ color: palette.text }}
        />
      </div>
      <div className="flex flex-wrap gap-1">
        {SETTINGS_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => onSelectCategory(cat)}
            className="cursor-pointer rounded-md px-2 py-1 text-[10.5px] font-medium"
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

    <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}>
      {filteredDocs.map((doc) => (
        <div
          key={doc.key}
          className="py-3"
          style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <code className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
              {doc.key}
            </code>
            <code className="font-mono text-[11px]" style={{ color: palette.highlight }}>
              {doc.luaKey}
            </code>
          </div>
          <p className="mt-1 text-[12px]" style={{ color: palette.muted }}>
            {doc.description}
          </p>
        </div>
      ))}
    </div>
  </div>
));

interface CommandsShortcutsReferenceProps {
  refFilter: string;
  filteredCommands: typeof COMMAND_CATALOG;
  filteredShortcuts: typeof KEYBOARD_SHORTCUTS;
  palette: ThemePalette;
  onChangeFilter: (next: string) => void;
  onExecuteCommand: (cmd: string) => void;
}

export const CommandsShortcutsReferenceView: React.FC<CommandsShortcutsReferenceProps> = React.memo(({
  refFilter,
  filteredCommands,
  filteredShortcuts,
  palette,
  onChangeFilter,
  onExecuteCommand,
}) => (
  <div className="mx-auto max-w-3xl space-y-6">
    <div>
      <h1 className="text-[20px] font-bold tracking-tight" style={{ color: palette.text }}>
        Commands & Shortcuts
      </h1>
      <p className="mt-1 text-[12px]" style={{ color: palette.muted }}>
        Press <code className="font-mono">:</code> in Neovim mode or{' '}
        <code className="font-mono">Ctrl+Shift+P</code> to run any command.
      </p>
    </div>

    <div
      className="flex items-center gap-2 rounded-md px-2.5 py-1.5"
      style={{ backgroundColor: hexWithAlpha(palette.surface, 0.55) }}
    >
      <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
      <input
        value={refFilter}
        onChange={(e) => onChangeFilter(e.target.value)}
        placeholder="Filter :commands or shortcuts..."
        className="w-full bg-transparent text-xs outline-none"
        style={{ color: palette.text }}
      />
    </div>

    <div className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
        Commands ({filteredCommands.length})
      </div>
      <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}>
        {filteredCommands.map((c) => (
          <div
            key={c.cmd}
            className="flex items-center justify-between gap-3 py-2"
            style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}
          >
            <div className="min-w-0">
              <code className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
                {c.usage}
              </code>
              <p className="text-[11.5px]" style={{ color: palette.muted }}>
                {c.description}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onExecuteCommand(c.cmd)}
              className="shrink-0 cursor-pointer rounded px-2 py-1 text-[10.5px] font-medium hover:bg-[var(--mf-hover-strong)]"
              style={{ color: palette.text }}
            >
              Run
            </button>
          </div>
        ))}
      </div>
    </div>

    <div className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
        Keyboard Shortcuts ({filteredShortcuts.length})
      </div>
      <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}>
        {filteredShortcuts.map((s, idx) => (
          <div
            key={`${s.action}_${idx}`}
            className="flex items-center justify-between gap-3 py-2 text-[12px]"
            style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}
          >
            <span style={{ color: palette.text }}>{s.action}</span>
            <div className="flex shrink-0 items-center gap-1">
              {s.keys.map((k) => (
                <kbd
                  key={k}
                  className="rounded px-1.5 py-0.5 font-mono text-[10.5px]"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.8),
                    color: palette.accent,
                  }}
                >
                  {k}
                </kbd>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
));
