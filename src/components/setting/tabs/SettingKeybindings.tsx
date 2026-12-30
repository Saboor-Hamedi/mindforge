/**
 * @file src/components/setting/tabs/SettingKeybindings.tsx
 * @description Organized, cross-platform (Windows / macOS / Linux) Shortcuts tab inside SettingPanel.
 * Displays shortcuts grouped by category, supports instant filtering, one-click Lua snippet copying
 * for `init.lua`, and opens KeybindingRecorderModal on row click.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, RotateCcw, Search, X } from 'lucide-react';
import { IdeKeybinding, KeybindingActionId, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import {
  DEFAULT_KEYBINDINGS,
  formatKeyComboDisplay,
} from '../../../features/settings/utils/settingsKeybindings';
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

const CATEGORY_ORDER: IdeKeybinding['category'][] = [
  'Navigation',
  'Files',
  'View',
  'Editor',
  'Git',
  'Tools',
];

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
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const focusFilter = () => {
      const el = filterInputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    };
    const raf = window.requestAnimationFrame(focusFilter);
    const onSwitchTab = (ev: Event) => {
      const section = (ev as CustomEvent<{ section?: string }>).detail?.section;
      if (section === 'keybindings') {
        window.requestAnimationFrame(focusFilter);
      }
    };
    window.addEventListener('mindforge:open-settings-tab', onSwitchTab);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('mindforge:open-settings-tab', onSwitchTab);
    };
  }, []);

  const modifiedCount = useMemo(
    () =>
      filteredKeybindings.filter((kb) => {
        const def = DEFAULT_KEYS_MAP.get(kb.id);
        return typeof def === 'string' && def !== kb.keys;
      }).length,
    [filteredKeybindings]
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const kb of filteredKeybindings) {
      counts.set(kb.category, (counts.get(kb.category) ?? 0) + 1);
    }
    return counts;
  }, [filteredKeybindings]);

  const categories = useMemo(
    () => CATEGORY_ORDER.filter((c) => categoryCounts.has(c)),
    [categoryCounts]
  );

  const visibleBindings = useMemo(() => {
    if (scopeFilter === 'all') return filteredKeybindings;
    if (scopeFilter === 'modified') {
      return filteredKeybindings.filter((kb) => {
        const def = DEFAULT_KEYS_MAP.get(kb.id);
        return typeof def === 'string' && def !== kb.keys;
      });
    }
    return filteredKeybindings.filter((kb) => kb.category === scopeFilter);
  }, [filteredKeybindings, scopeFilter]);

  const groupedBindings = useMemo(() => {
    const groups: Array<{ category: string; items: IdeKeybinding[] }> = [];
    for (const cat of CATEGORY_ORDER) {
      const items = visibleBindings.filter((kb) => kb.category === cat);
      if (items.length > 0) groups.push({ category: cat, items });
    }
    return groups;
  }, [visibleBindings]);

  const handleCopyLua = (kb: IdeKeybinding, e: React.MouseEvent) => {
    e.stopPropagation();
    const snippet = `mindforge.keymap("${kb.id}", "${kb.keys}")`;
    void navigator.clipboard?.writeText(snippet);
    setCopiedId(kb.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === kb.id ? null : cur)), 1400);
  };

  const renderRow = (kb: IdeKeybinding, isLast: boolean) => {
    const isEditing = recordingId === kb.id;
    const defaultKey = DEFAULT_KEYS_MAP.get(kb.id);
    const isModified = typeof defaultKey === 'string' && defaultKey !== kb.keys;
    const parts = kb.keys ? formatKeyComboDisplay(kb.keys).split('+') : [];
    const isCopied = copiedId === kb.id;

    return (
      <div
        key={kb.id}
        onClick={() => onStartRecording(kb.id)}
        className="group flex cursor-pointer items-center justify-between gap-3 px-2 py-2 transition-colors duration-100"
        style={{
          backgroundColor: isEditing ? hexWithAlpha(palette.surface, 0.55) : 'transparent',
          borderBottom: isLast
            ? undefined
            : `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.22 : 0.14)}`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="truncate text-[12.5px] font-medium group-hover:opacity-100"
            style={{ color: isEditing ? palette.accent : palette.text }}
          >
            {kb.label}
          </span>
          <span
            className="hidden shrink-0 font-mono text-[10px] opacity-0 transition-opacity group-hover:opacity-55 sm:inline"
            style={{ color: palette.muted }}
          >
            {kb.id}
          </span>
          {isModified && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              title={`Modified (default: ${defaultKey ? formatKeyComboDisplay(defaultKey) : 'Unbound'})`}
              style={{ backgroundColor: palette.accent }}
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => handleCopyLua(kb, e)}
            title={`Copy init.lua snippet: mindforge.keymap("${kb.id}", "${kb.keys}")`}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] opacity-0 transition-opacity hover:bg-[var(--mf-hover-strong)] group-hover:opacity-75"
            style={{ color: isCopied ? palette.accent : palette.muted }}
          >
            {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          </button>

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
            className="inline-flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-1 transition-colors"
            style={{
              border: `1px solid ${
                isEditing
                  ? hexWithAlpha(palette.accent, 0.65)
                  : hexWithAlpha(palette.border, 0.32)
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
  };

  return (
    <div>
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
            ref={filterInputRef}
            value={kbFilter}
            onChange={(e) => onFilterChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && kbFilter) {
                e.preventDefault();
                e.stopPropagation();
                onFilterChange('');
              }
            }}
            placeholder="Search shortcuts, actions, or keys..."
            aria-label="Search keyboard shortcuts"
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

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div
          className="inline-flex flex-wrap items-center gap-0.5 rounded-[5px] p-0.5"
          style={{
            backgroundColor: palette.bg,
            boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.42)}`,
          }}
        >
          {[
            { id: 'all', label: `All (${filteredKeybindings.length})` },
            ...(modifiedCount > 0 ? [{ id: 'modified', label: `Modified (${modifiedCount})` }] : []),
            ...categories.map((c) => ({ id: c, label: `${c} (${categoryCounts.get(c) ?? 0})` })),
          ].map((chip) => {
            const active = scopeFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setScopeFilter(chip.id)}
                className={`cursor-pointer rounded-[4px] px-2 py-1 text-[11px] transition-colors duration-100 hover:opacity-100 ${
                  active ? 'font-semibold' : 'font-medium opacity-65'
                }`}
                style={{
                  backgroundColor: 'transparent',
                  color: active ? palette.accent : palette.text,
                }}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {visibleBindings.length === 0 ? (
        <div
          className="px-4 py-8 text-center text-[12.5px]"
          style={{ color: hexWithAlpha(palette.text, 0.6) }}
        >
          No shortcuts match this filter.
        </div>
      ) : (
        groupedBindings.map((group) => (
          <SettingGroup
            key={group.category}
            label={group.category}
            description={`${group.items.length} shortcut${group.items.length === 1 ? '' : 's'}`}
            palette={palette}
          >
            {group.items.map((kb, idx) => renderRow(kb, idx === group.items.length - 1))}
          </SettingGroup>
        ))
      )}
    </div>
  );
};
