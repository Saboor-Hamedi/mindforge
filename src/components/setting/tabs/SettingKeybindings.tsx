/**
 * @file src/components/setting/tabs/SettingKeybindings.tsx
 * @description Organized, cross-platform (Windows / macOS / Linux) Shortcuts tab inside SettingPanel.
 * Displays shortcuts grouped by category, supports instant filtering, one-click Lua snippet copying
 * for `init.lua`, and opens KeybindingRecorderModal on row click.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, RotateCcw, Search, Upload, X } from 'lucide-react';
import { IdeKeybinding, KeybindingActionId, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import {
  DEFAULT_KEYBINDINGS,
  formatKeyComboDisplay,
} from '../../../features/settings/utils/settingsKeybindings';
import { serializeKeybindingsToVsCodeJson } from '../../../features/settings/utils/settingsJsonSync';
import { SettingGroup, settingButtonStyle } from '../SettingPrimitives';

interface SettingKeybindingsProps {
  filteredKeybindings: IdeKeybinding[];
  kbFilter: string;
  recordingId: KeybindingActionId | null;
  palette: ThemePalette;
  importNote?: { ok: boolean; msg: string } | null;
  onClearImportNote?: () => void;
  onPickVsCodeKeysFile?: () => void;
  onAutoImportVsCodeKeys?: () => void;
  onImportVsCodeKeysText?: (raw: string) => void;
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
  importNote,
  onClearImportNote,
  onPickVsCodeKeysFile,
  onAutoImportVsCodeKeys,
  onImportVsCodeKeysText,
  onFilterChange,
  onStartRecording,
  onResetSingle,
  onResetDefaults,
}) => {
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [activeRowIdx, setActiveRowIdx] = useState<number>(-1);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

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

  const flatOrdered = useMemo(
    () => groupedBindings.flatMap((g) => g.items),
    [groupedBindings]
  );

  useEffect(() => {
    if (activeRowIdx >= flatOrdered.length) {
      setActiveRowIdx(flatOrdered.length > 0 ? 0 : -1);
    }
  }, [flatOrdered.length, activeRowIdx]);

  useEffect(() => {
    if (activeRowIdx >= 0 && flatOrdered[activeRowIdx]) {
      rowRefs.current.get(flatOrdered[activeRowIdx].id)?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeRowIdx, flatOrdered]);

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (recordingId || importOpen || flatOrdered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      setActiveRowIdx((prev) => Math.min(flatOrdered.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      setActiveRowIdx((prev) => Math.max(0, prev <= 0 ? 0 : prev - 1));
    } else if (e.key === 'Enter' && activeRowIdx >= 0 && flatOrdered[activeRowIdx]) {
      e.preventDefault();
      onStartRecording(flatOrdered[activeRowIdx].id);
    }
  };

  const handleCopyLua = (kb: IdeKeybinding, e: React.MouseEvent) => {
    e.stopPropagation();
    const snippet = `mindforge.keymap("${kb.id}", "${kb.keys}")`;
    void navigator.clipboard?.writeText(snippet);
    setCopiedId(kb.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === kb.id ? null : cur)), 1400);
  };

  const handleExportVsCode = () => {
    const json = serializeKeybindingsToVsCodeJson(filteredKeybindings);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'keybindings.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const renderRow = (kb: IdeKeybinding, isLast: boolean) => {
    const isEditing = recordingId === kb.id;
    const isArrowFocused = activeRowIdx >= 0 && flatOrdered[activeRowIdx]?.id === kb.id;
    const defaultKey = DEFAULT_KEYS_MAP.get(kb.id);
    const isModified = typeof defaultKey === 'string' && defaultKey !== kb.keys;
    const parts = kb.keys ? formatKeyComboDisplay(kb.keys).split('+') : [];
    const isCopied = copiedId === kb.id;

    return (
      <div
        key={kb.id}
        ref={(el) => {
          if (el) rowRefs.current.set(kb.id, el);
          else rowRefs.current.delete(kb.id);
        }}
        onClick={() => onStartRecording(kb.id)}
        onMouseEnter={() => {
          const idx = flatOrdered.findIndex((x) => x.id === kb.id);
          if (idx >= 0) setActiveRowIdx(idx);
        }}
        className="group flex cursor-pointer items-center justify-between gap-3 py-2.5 transition-colors duration-100 hover:bg-[var(--mf-hover)] px-2 -mx-2 rounded-[5px]"
        style={{
          backgroundColor: isEditing
            ? hexWithAlpha(palette.text, palette.isLight ? 0.055 : 0.065)
            : isArrowFocused
              ? hexWithAlpha(palette.accent, palette.isLight ? 0.1 : 0.13)
              : undefined,
          borderBottom: isLast
            ? undefined
            : `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.18 : 0.12)}`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="truncate text-[12.5px] font-medium"
            style={{ color: isEditing ? palette.accent : palette.text }}
            title={`init.lua: mindforge.keymap("${kb.id}", "${kb.keys}")\nVS Code: ${kb.vscodeCommand}`}
          >
            {kb.label}
          </span>
          {isModified && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              title={`Modified (default: ${defaultKey ? formatKeyComboDisplay(defaultKey) : 'Unbound'})`}
              style={{ backgroundColor: palette.accent }}
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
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
            className="inline-flex cursor-pointer items-center gap-0.5 rounded-[4px] bg-transparent px-1.5 py-0.5 transition-colors hover:bg-[var(--mf-hover-strong)]"
          >
            {parts.length > 0 ? (
              parts.map((p, pIdx) => (
                <React.Fragment key={`${p}-${pIdx}`}>
                  {pIdx > 0 && (
                    <span className="font-mono text-[10px]" style={{ color: hexWithAlpha(palette.muted, 0.55) }}>
                      +
                    </span>
                  )}
                  <kbd
                    className="bg-transparent font-mono text-[11px] font-medium leading-none"
                    style={{ color: isModified ? palette.accent : hexWithAlpha(palette.text, 0.78) }}
                  >
                    {p}
                  </kbd>
                </React.Fragment>
              ))
            ) : (
              <span className="font-mono text-[11px] italic" style={{ color: hexWithAlpha(palette.muted, 0.65) }}>
                Unbound
              </span>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div onKeyDown={handleListKeyDown}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div
          className="flex min-w-[200px] flex-1 items-center gap-2 rounded-[6px] px-3 py-1.5"
          style={{
            backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.035 : 0.045),
            border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.36 : 0.24)}`,
          }}
        >
          <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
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
            className="w-full bg-transparent text-[12px] outline-none"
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
        {onImportVsCodeKeysText && (
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              ...settingButtonStyle(palette),
              color: importOpen ? palette.accent : palette.text,
            }}
          >
            <Upload className="h-3 w-3 opacity-80" />
            <span>Import VS Code</span>
          </button>
        )}
        <button
          type="button"
          onClick={handleExportVsCode}
          title="Export current keybindings as VS Code keybindings.json"
          className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
          style={settingButtonStyle(palette)}
        >
          <Download className="h-3 w-3 opacity-75" />
          <span>Export</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setScopeFilter('all');
            onResetDefaults(DEFAULT_KEYBINDINGS);
          }}
          className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
          style={settingButtonStyle(palette)}
        >
          <RotateCcw className="h-3 w-3 opacity-75" />
          <span>Reset All</span>
        </button>
      </div>

      {importOpen && onImportVsCodeKeysText && (
        <div
          className="mb-3 rounded-[8px] p-3"
          style={{
            backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.025 : 0.035),
            border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.28 : 0.22)}`,
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium" style={{ color: palette.text }}>
                Import VS Code keybindings.json
              </div>
              <div className="text-[11px]" style={{ color: palette.muted }}>
                Upload your file or paste JSONC below. Existing conflicts are automatically reassigned.
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {onAutoImportVsCodeKeys && (
                <button
                  type="button"
                  onClick={() => {
                    onAutoImportVsCodeKeys();
                    setImportOpen(false);
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-[11.5px] font-semibold transition-colors hover:brightness-110"
                  style={{ backgroundColor: palette.accent, color: '#FFFFFF' }}
                >
                  <Upload className="h-3 w-3" />
                  <span>Grab from VS Code</span>
                </button>
              )}
              {onPickVsCodeKeysFile && (
                <button
                  type="button"
                  onClick={() => onPickVsCodeKeysFile()}
                  className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                  style={settingButtonStyle(palette)}
                >
                  <Upload className="h-3 w-3" />
                  <span>Choose file</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] opacity-65 hover:bg-[var(--mf-hover)] hover:opacity-100"
                style={{ color: palette.muted }}
                aria-label="Close importer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <textarea
            value={pasteDraft}
            onChange={(e) => setPasteDraft(e.target.value)}
            rows={4}
            placeholder={'[\n  { "key": "alt+m", "command": "workbench.action.terminal.focusNext" }\n]'}
            className="w-full resize-y rounded-[6px] px-2.5 py-2 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: palette.bg,
              color: palette.text,
              border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.35 : 0.25)}`,
            }}
          />

          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPasteDraft('');
                setImportOpen(false);
              }}
              className="cursor-pointer rounded-[6px] px-2.5 py-1 text-[11.5px] opacity-75 hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!pasteDraft.trim()}
              onClick={() => {
                if (!pasteDraft.trim()) return;
                onImportVsCodeKeysText(pasteDraft);
                setPasteDraft('');
                setImportOpen(false);
              }}
              className="cursor-pointer rounded-[6px] px-3 py-1 text-[11.5px] font-medium transition-opacity disabled:cursor-default disabled:opacity-40"
              style={{
                backgroundColor: palette.text,
                color: palette.bg,
              }}
            >
              Apply Keymap
            </button>
          </div>
        </div>
      )}

      {importNote && (
        <div
          className="mb-3 flex items-center justify-between gap-2 rounded-[6px] px-3 py-1.5 text-[11.5px]"
          style={{
            backgroundColor: importNote.ok
              ? hexWithAlpha(palette.accent, palette.isLight ? 0.08 : 0.12)
              : 'rgba(244, 63, 94, 0.12)',
            color: importNote.ok ? palette.text : palette.isLight ? '#BE2A3E' : '#FDA4AF',
            border: `1px solid ${
              importNote.ok
                ? hexWithAlpha(palette.accent, 0.22)
                : 'rgba(244, 63, 94, 0.24)'
            }`,
          }}
        >
          <span>{importNote.msg}</span>
          {onClearImportNote && (
            <button
              type="button"
              onClick={onClearImportNote}
              className="cursor-pointer opacity-70 hover:opacity-100"
              aria-label="Dismiss message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div
        className="mb-1 flex flex-wrap items-center gap-1 pb-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.16)}` }}
      >
        {[
          { id: 'all', label: `All`, count: filteredKeybindings.length },
          ...(modifiedCount > 0 ? [{ id: 'modified', label: 'Modified', count: modifiedCount }] : []),
          ...categories.map((c) => ({ id: c, label: c, count: categoryCounts.get(c) ?? 0 })),
        ].map((chip) => {
          const active = scopeFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setScopeFilter(chip.id)}
              className={`cursor-pointer rounded-[5px] px-2 py-1 text-[11.5px] transition-colors duration-100 hover:bg-[var(--mf-hover)] ${
                active ? 'font-medium' : 'font-normal opacity-65'
              }`}
              style={{
                backgroundColor: active
                  ? hexWithAlpha(palette.text, palette.isLight ? 0.07 : 0.08)
                  : 'transparent',
                color: active ? palette.text : palette.muted,
              }}
            >
              {chip.label}
              <span className="ml-1 font-mono text-[10px] opacity-55 tabular-nums">{chip.count}</span>
            </button>
          );
        })}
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
