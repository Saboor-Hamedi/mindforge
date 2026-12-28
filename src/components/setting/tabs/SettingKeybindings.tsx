/**
 * @file src/components/setting/tabs/SettingKeybindings.tsx
 * @description Shortcuts tab inside SettingPanel. Clicking any shortcut row opens the
 * centered KeybindingRecorderModal for clean rebinding, swapping, and conflict resolution.
 */
import React from 'react';
import { Keyboard, RotateCcw, Search, X } from 'lucide-react';
import { IdeKeybinding, KeybindingActionId, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { DEFAULT_KEYBINDINGS, formatKeyComboDisplay } from '../../../utils/vscodeImport';
import { SettingGroup, settingButtonStyle } from '../SettingPrimitives';

interface SettingKeybindingsProps {
  filteredKeybindings: IdeKeybinding[];
  kbFilter: string;
  recordingId: KeybindingActionId | null;
  palette: ThemePalette;
  onFilterChange: (next: string) => void;
  onStartRecording: (id: KeybindingActionId) => void;
  onResetSingle: (id: KeybindingActionId) => void;
  onResetDefaults: (defaults: IdeKeybinding[]) => void;
}

const DEFAULT_KEYS_MAP = new Map<KeybindingActionId, string>(
  DEFAULT_KEYBINDINGS.map((d) => [d.id, d.keys])
);

export const SettingKeybindings: React.FC<SettingKeybindingsProps> = ({
  filteredKeybindings,
  kbFilter,
  recordingId,
  palette,
  onFilterChange,
  onStartRecording,
  onResetSingle,
  onResetDefaults,
}) => {
  const [scopeFilter, setScopeFilter] = React.useState<string>('all');

  const modifiedCount = React.useMemo(
    () =>
      filteredKeybindings.filter((kb) => {
        const def = DEFAULT_KEYS_MAP.get(kb.id);
        return typeof def === 'string' && def !== kb.keys;
      }).length,
    [filteredKeybindings]
  );

  const categories = React.useMemo(() => {
    const set = new Set<string>();
    for (const kb of filteredKeybindings) set.add(kb.category);
    return Array.from(set);
  }, [filteredKeybindings]);

  const visibleBindings = React.useMemo(() => {
    if (scopeFilter === 'all') return filteredKeybindings;
    if (scopeFilter === 'modified') {
      return filteredKeybindings.filter((kb) => {
        const def = DEFAULT_KEYS_MAP.get(kb.id);
        return typeof def === 'string' && def !== kb.keys;
      });
    }
    return filteredKeybindings.filter((kb) => kb.category === scopeFilter);
  }, [filteredKeybindings, scopeFilter]);

  return (
  <div>
    <div
      className="mb-3 flex items-center justify-between gap-3 rounded-[8px] px-4 py-2.5 text-[11.5px]"
      style={{
        backgroundColor: hexWithAlpha(palette.accent, 0.08),
        border: `1px solid ${hexWithAlpha(palette.accent, 0.24)}`,
        color: hexWithAlpha(palette.text, 0.85),
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Keyboard className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
        <span>Click any shortcut to edit it in the recorder modal. Press</span>
        <kbd
          className="rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold"
          style={{
            backgroundColor: palette.bg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            color: palette.accent,
          }}
        >
          Ctrl+?
        </kbd>
        <span>anywhere to jump here.</span>
      </div>
    </div>

    <div className="mb-2.5 flex items-center gap-2">
      <div
        className="flex flex-1 items-center gap-2 rounded-[6px] px-3 py-2"
        style={{
          backgroundColor: palette.isLight
            ? hexWithAlpha('#FFFFFF', 0.9)
            : hexWithAlpha(palette.sidebarBg, 0.72),
          border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        }}
      >
        <Search className="h-3.5 w-3.5 opacity-60" style={{ color: palette.muted }} />
        <input
          value={kbFilter}
          onChange={(e) => onFilterChange(e.target.value)}
          placeholder="Filter commands or keys..."
          className="w-full bg-transparent text-[12.5px] outline-none"
          style={{ color: palette.text }}
        />
        {kbFilter && (
          <button
            type="button"
            onClick={() => onFilterChange('')}
            className="cursor-pointer opacity-60 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => {
          setScopeFilter('all');
          onResetDefaults(DEFAULT_KEYBINDINGS);
        }}
        className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-3 py-2 text-[11.5px] font-semibold transition-opacity hover:opacity-95"
        style={settingButtonStyle(palette)}
      >
        <RotateCcw className="h-3 w-3" />
        <span>Reset All</span>
      </button>
    </div>

    <div className="mb-3 flex flex-wrap items-center gap-1.5">
      {[
        { id: 'all', label: `All (${filteredKeybindings.length})` },
        ...(modifiedCount > 0 ? [{ id: 'modified', label: `Modified (${modifiedCount})` }] : []),
        ...categories.map((c) => ({ id: c, label: c })),
      ].map((chip) => {
        const active = scopeFilter === chip.id;
        return (
          <button
            key={chip.id}
            type="button"
            onClick={() => setScopeFilter(chip.id)}
            className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.bg, 0.65),
              border: `1px solid ${
                active ? hexWithAlpha(palette.accent, 0.52) : hexWithAlpha(palette.border, 0.34)
              }`,
              color: active ? palette.text : hexWithAlpha(palette.text, 0.68),
            }}
          >
            {chip.label}
          </button>
        );
      })}
    </div>

    <SettingGroup
      label="Keybindings"
      description={`${visibleBindings.length} shown`}
      palette={palette}
    >
      {visibleBindings.length === 0 ? (
        <div
          className="px-4 py-8 text-center text-[12.5px]"
          style={{ color: hexWithAlpha(palette.text, 0.6) }}
        >
          No shortcuts match this filter.
        </div>
      ) : (
        visibleBindings.map((kb, idx) => {
          const isEditing = recordingId === kb.id;
          const isLast = idx === visibleBindings.length - 1;
          const defaultKey = DEFAULT_KEYS_MAP.get(kb.id);
          const isModified = typeof defaultKey === 'string' && defaultKey !== kb.keys;
          const parts = kb.keys ? formatKeyComboDisplay(kb.keys).split('+') : [];

          return (
            <div
              key={kb.id}
              onClick={() => onStartRecording(kb.id)}
              className="group flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: isEditing
                  ? hexWithAlpha(palette.accent, 0.12)
                  : 'transparent',
                borderBottom: isLast
                  ? undefined
                  : `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="truncate text-[12.5px] font-semibold" style={{ color: palette.text }}>
                  {kb.label}
                </span>
                <span
                  className="rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.65),
                    color: hexWithAlpha(palette.text, 0.62),
                  }}
                >
                  {kb.category}
                </span>
                {isModified && (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    title={`Modified (default: ${defaultKey ? formatKeyComboDisplay(defaultKey) : 'Unbound'})`}
                    style={{ backgroundColor: palette.accent }}
                  />
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {isModified && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onResetSingle(kb.id);
                    }}
                    title={`Reset to default (${defaultKey ? formatKeyComboDisplay(defaultKey) : 'Unbound'})`}
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] opacity-0 transition-opacity hover:bg-[var(--mf-hover-strong)] group-hover:opacity-80"
                    style={{ color: palette.muted }}
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartRecording(kb.id);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-1 transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    border: `1px solid ${
                      isEditing
                        ? hexWithAlpha(palette.accent, 0.65)
                        : hexWithAlpha(palette.border, 0.35)
                    }`,
                    backgroundColor: hexWithAlpha(palette.bg, 0.72),
                  }}
                >
                  {parts.length > 0 ? (
                    parts.map((p, pIdx) => (
                      <React.Fragment key={`${p}-${pIdx}`}>
                        {pIdx > 0 && (
                          <span className="text-[9.5px]" style={{ color: hexWithAlpha(palette.muted, 0.65) }}>
                            +
                          </span>
                        )}
                        <kbd
                          className="font-mono text-[10.5px] font-semibold leading-none"
                          style={{ color: isModified ? palette.accent : palette.text }}
                        >
                          {p}
                        </kbd>
                      </React.Fragment>
                    ))
                  ) : (
                    <span className="font-mono text-[10.5px] italic" style={{ color: hexWithAlpha(palette.muted, 0.8) }}>
                      Unbound
                    </span>
                  )}
                </button>
              </div>
            </div>
          );
        })
      )}
    </SettingGroup>
  </div>
  );
};
