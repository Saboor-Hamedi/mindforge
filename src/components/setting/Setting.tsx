/**
 * @file src/components/setting/Setting.tsx
 * @description Main container for MindForge Settings. Coordinates the left `SettingTabs` rail,
 * the high-contrast right `SettingPanel` container, and every dedicated `Setting*` tab module.
 */
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Database,
  Download,
  EyeOff,
  FileCode2,
  KeyRound,
  Keyboard,
  Palette,
  Search,
  Sliders,
  Terminal,
  X,
} from 'lucide-react';
import { IdeKeybinding, KeybindingActionId } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { countExcludedNodes } from '../../utils/excludeFilter';
import { DEFAULT_SETTINGS } from '../../utils/storage';
import {
  DEFAULT_KEYBINDINGS,
  eventToKeyCombo,
  findDuplicateKeybinding,
  formatKeyComboDisplay,
  importVsCodeKeybindingsJson,
  importVsCodeSettingsJson,
  normalizeKeyCombo,
} from '../../utils/vscodeImport';
import { WorkbenchSplitView } from '../WorkbenchSplitView';
import {
  mapSectionToTab,
  SettingNavItem,
  SettingProps,
  SettingTabId,
} from './SettingTypes';
import { SettingTabs } from './SettingTabs';
import { SettingPanel } from './SettingPanel';
import { buildSettingQuickSearchMatches } from './settingQuickSearch';
import { SettingAppearance } from './tabs/SettingAppearance';
import { SettingEditor } from './tabs/SettingEditor';
import { SettingTerminal } from './tabs/SettingTerminal';
import { SettingKeybindings } from './tabs/SettingKeybindings';
import { SettingDefaultInitLua } from './tabs/SettingDefaultInitLua';
import { KeybindingRecorderModal } from './KeybindingRecorderModal';
import { SettingExclusions } from './tabs/SettingExclusions';
import { SettingDatabases } from './tabs/SettingDatabases';
import { SettingAgent } from './tabs/SettingAgent';
import { SettingSync } from './tabs/SettingSync';
import { SettingUpdate } from './tabs/SettingUpdate';

export const Setting: React.FC<SettingProps> = React.memo(({
  isActive = true,
  settings,
  palette,
  sidebarWidth = 236,
  onResizeSidebarWidth,
  allNodes = [],
  appDataIndex = null,
  initialSection,
  onUpdateSettings,
  onSyncSettingsToLua,
  onOpenInitLua,
  onImportInitLuaSource,
  onOpenSettingsDocs,
  onReindexAppData,
  onCreatePythonDbScript,
  onOpenUpdateWizard,
  onOpenMarketplace,
  onExportVault,
  onImportFiles,
  onResetVault,
  onStatusToast,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingTabId>(() => mapSectionToTab(initialSection));
  const [quickSearch, setQuickSearch] = useState('');
  const [customExcludeDraft, setCustomExcludeDraft] = useState('');
  const [kbFilter, setKbFilter] = useState('');
  const [recordingId, setRecordingId] = useState<KeybindingActionId | null>(null);
  const [pendingCombo, setPendingCombo] = useState('');
  const [conflictBinding, setConflictBinding] = useState<IdeKeybinding | null>(null);
  const [pasteMode, setPasteMode] = useState<'none' | 'settings' | 'keys' | 'lua'>('none');
  const [pasteDraft, setPasteDraft] = useState('');
  const [importNote, setImportNote] = useState<{ ok: boolean; msg: string } | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const vscodeSettingsFileRef = useRef<HTMLInputElement | null>(null);
  const vscodeKeysFileRef = useRef<HTMLInputElement | null>(null);
  const nvimLuaFileRef = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const excludedStats = useMemo(
    () => countExcludedNodes(allNodes, settings.excludePatterns ?? []),
    [allNodes, settings.excludePatterns]
  );

  useEffect(() => {
    if (initialSection) setTab(mapSectionToTab(initialSection));
  }, [initialSection]);

  // Allow Ctrl+? (or other commands) to jump directly to a Settings tab even if Settings is already open
  useEffect(() => {
    const onSwitchTab = (ev: Event) => {
      const section = (ev as CustomEvent<{ section?: Parameters<typeof mapSectionToTab>[0] }>).detail?.section;
      if (section) setTab(mapSectionToTab(section));
    };
    window.addEventListener('mindforge:open-settings-tab', onSwitchTab);
    return () => window.removeEventListener('mindforge:open-settings-tab', onSwitchTab);
  }, []);

  useEffect(() => {
    if (!isActive || initialSection === 'keybindings') return;
    const raf = window.requestAnimationFrame(() => {
      searchRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isActive, initialSection]);

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (recordingId) return;
      if (e.key === 'Escape') {
        if (
          document.querySelector(
            '[data-keybinding-recorder="true"], [role="dialog"], [aria-modal="true"], [data-mf-dropdown="true"], [data-mf-submenu="true"]'
          )
        ) {
          return;
        }
        if (quickSearch) setQuickSearch('');
        else if (tab === 'keybindings' && kbFilter) setKbFilter('');
        else onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, recordingId, quickSearch, tab, kbFilter, onClose]);

  const handleResetSection = () => {
    if (tab === 'terminal') {
      onUpdateSettings({
        terminalCursorStyle: 'block',
        terminalCursorBlink: true,
        terminalFontSize: 13,
        terminalScrollback: 10000,
      });
      onStatusToast?.('Terminal settings reset to defaults');
      return;
    }
    if (tab === 'appearance') {
      onUpdateSettings({
        caretKind: DEFAULT_SETTINGS.caretKind,
        caretBlink: DEFAULT_SETTINGS.caretBlink,
        caretAnimations: DEFAULT_SETTINGS.caretAnimations,
        soundProfile: DEFAULT_SETTINGS.soundProfile,
        lunaline: { ...DEFAULT_SETTINGS.lunaline },
      });
      onStatusToast?.('Appearance settings reset to defaults');
    } else if (tab === 'editor') {
      onUpdateSettings({
        fontFamily: DEFAULT_SETTINGS.fontFamily,
        fontSize: DEFAULT_SETTINGS.fontSize,
        zoomLevel: DEFAULT_SETTINGS.zoomLevel,
        tabSize: DEFAULT_SETTINGS.tabSize,
        leaderKey: DEFAULT_SETTINGS.leaderKey,
        sqlDialect: DEFAULT_SETTINGS.sqlDialect,
        wordWrap: DEFAULT_SETTINGS.wordWrap,
        wikilinksInComments: DEFAULT_SETTINGS.wikilinksInComments,
        inlineMode: DEFAULT_SETTINGS.inlineMode,
        showLineNumbers: DEFAULT_SETTINGS.showLineNumbers,
        relativeLineNumbers: DEFAULT_SETTINGS.relativeLineNumbers,
        highlightActiveLine: DEFAULT_SETTINGS.highlightActiveLine,
        dimInactiveLines: DEFAULT_SETTINGS.dimInactiveLines,
        showTabs: DEFAULT_SETTINGS.showTabs,
        showCmdHud: DEFAULT_SETTINGS.showCmdHud,
        sidebarOpen: DEFAULT_SETTINGS.sidebarOpen,
        sidebarWidth: DEFAULT_SETTINGS.sidebarWidth,
        sidebarFontSize: DEFAULT_SETTINGS.sidebarFontSize,
      });
      onStatusToast?.('Editor settings reset to defaults');
    }
  };

  const commitRecordedKeybinding = (mode: 'save' | 'unbind-other' | 'swap' = 'save') => {
    if (!recordingId || !pendingCombo) return;
    const targetBinding = settings.keybindings.find((kb) => kb.id === recordingId);
    if (!targetBinding) return;
    const dup = findDuplicateKeybinding(settings.keybindings, recordingId, pendingCombo);
    if (dup && mode === 'save') {
      setConflictBinding(dup);
      return;
    }
    const prevKeys = targetBinding.keys;
    const next = settings.keybindings.map((kb) => {
      if (kb.id === recordingId) return { ...kb, keys: pendingCombo };
      if (dup && kb.id === dup.id) {
        return { ...kb, keys: mode === 'swap' ? prevKeys : '' };
      }
      return kb;
    });
    onUpdateSettings({ keybindings: next });
    if (dup && mode === 'swap') {
      onStatusToast?.(
        `Swapped shortcuts: ${targetBinding.label} ↔ ${dup.label} (${formatKeyComboDisplay(pendingCombo)})`
      );
    } else if (dup && mode === 'unbind-other') {
      onStatusToast?.(
        `Assigned ${formatKeyComboDisplay(pendingCombo)} to ${targetBinding.label} (unbound ${dup.label})`
      );
    } else {
      onStatusToast?.(`Updated ${targetBinding.label} → ${formatKeyComboDisplay(pendingCombo)}`);
    }
    setRecordingId(null);
    setPendingCombo('');
    setConflictBinding(null);
  };

  useEffect(() => {
    if (!recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        setPendingCombo('');
        setConflictBinding(null);
        return;
      }
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && pendingCombo) {
        const dup = findDuplicateKeybinding(settings.keybindings, recordingId, pendingCombo);
        commitRecordedKeybinding(dup ? 'unbind-other' : 'save');
        return;
      }
      const combo = eventToKeyCombo(e);
      if (!combo) return;
      const norm = normalizeKeyCombo(combo);
      setPendingCombo(norm);
      setConflictBinding(findDuplicateKeybinding(settings.keybindings, recordingId, norm));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingId, pendingCombo, settings.keybindings]);

  const unbindRecording = () => {
    if (!recordingId) return;
    const targetBinding = settings.keybindings.find((kb) => kb.id === recordingId);
    onUpdateSettings({
      keybindings: settings.keybindings.map((kb) =>
        kb.id === recordingId ? { ...kb, keys: '' } : kb
      ),
    });
    if (targetBinding) onStatusToast?.(`Unbound shortcut for ${targetBinding.label}`);
    setRecordingId(null);
    setPendingCombo('');
    setConflictBinding(null);
  };

  const resetSingleKeybinding = (id: KeybindingActionId) => {
    const def = DEFAULT_KEYBINDINGS.find((d) => d.id === id);
    if (!def) return;
    const dup = findDuplicateKeybinding(settings.keybindings, id, def.keys);
    const next = settings.keybindings.map((kb) => {
      if (kb.id === id) return { ...kb, keys: def.keys };
      if (dup && kb.id === dup.id) return { ...kb, keys: '' };
      return kb;
    });
    onUpdateSettings({ keybindings: next });
    onStatusToast?.(`Reset ${def.label} → ${formatKeyComboDisplay(def.keys)}`);
    if (recordingId === id) {
      setRecordingId(null);
      setPendingCombo('');
      setConflictBinding(null);
    }
  };

  const applyVsCodeSettingsText = (raw: string) => {
    const res = importVsCodeSettingsJson(raw, settings);
    if (!res.ok) {
      setImportNote({ ok: false, msg: res.error ?? 'Invalid settings.json' });
      return;
    }
    const installedSet = new Set(settings.installedPlugins);
    const disabledSet = new Set(settings.disabledPlugins);
    res.pluginAdditions.forEach((id) => {
      installedSet.add(id);
      disabledSet.delete(id);
    });
    res.pluginDisables.forEach((id) => disabledSet.add(id));

    onUpdateSettings({
      ...res.patch,
      installedPlugins: Array.from(installedSet),
      disabledPlugins: Array.from(disabledSet),
    });

    const compatSuffix =
      res.unsupportedKeys.length > 0
        ? ` · ${res.unsupportedKeys.length} VS Code-only key${res.unsupportedKeys.length === 1 ? '' : 's'} safely skipped`
        : '';
    const msg = `Applied ${res.appliedKeys.length} setting${res.appliedKeys.length === 1 ? '' : 's'}${compatSuffix}`;
    setImportNote({ ok: true, msg });
    onStatusToast?.(msg);
  };

  const applyVsCodeKeybindingsText = (raw: string) => {
    const res = importVsCodeKeybindingsJson(raw, settings.keybindings);
    if (!res.ok) {
      setImportNote({ ok: false, msg: res.error ?? 'Invalid keybindings.json' });
      return;
    }
    onUpdateSettings({ keybindings: res.nextKeybindings });
    const parts = [`Imported ${res.importedCount} keybinding${res.importedCount === 1 ? '' : 's'}`];
    if (res.conflicts.length > 0) {
      parts.push(`${res.conflicts.length} reassigned`);
    }
    if (res.chordSkippedCount > 0) {
      parts.push(`${res.chordSkippedCount} chord${res.chordSkippedCount === 1 ? '' : 's'} skipped`);
    }
    const otherSkipped = res.skippedCount - res.chordSkippedCount;
    if (otherSkipped > 0) {
      parts.push(`${otherSkipped} unmapped skipped`);
    }
    const msg = parts.join(' · ');
    setImportNote({ ok: true, msg });
    onStatusToast?.(msg);
  };

  const normalizeExcludePath = (raw: string) =>
    raw.trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '').replace(/\/+$/, '');

  const toggleExcludePattern = (pattern: string) => {
    const norm = normalizeExcludePath(pattern);
    if (!norm) return;
    const current = settings.excludePatterns ?? [];
    const exists = current.some((p) => normalizeExcludePath(p).toLowerCase() === norm.toLowerCase());
    const next = exists
      ? current.filter((p) => normalizeExcludePath(p).toLowerCase() !== norm.toLowerCase())
      : [...current, norm];
    onUpdateSettings({ excludePatterns: next });
  };

  const toggleExcludeWorkspacePath = (relPath: string, isCurrentlyExcluded: boolean) => {
    const norm = normalizeExcludePath(relPath);
    if (!norm) return;
    const current = settings.excludePatterns ?? [];
    if (isCurrentlyExcluded) {
      const next = current.filter(
        (p) => normalizeExcludePath(p).toLowerCase() !== norm.toLowerCase()
      );
      if (next.length === current.length) {
        onStatusToast?.(`"${norm}" is hidden by a broader exclusion pattern — remove the matching rule above`);
        return;
      }
      onUpdateSettings({ excludePatterns: next });
      onStatusToast?.(`Visible again in Search, Graph & AI: ${norm}`);
    } else {
      const next = current.some((p) => normalizeExcludePath(p).toLowerCase() === norm.toLowerCase())
        ? current
        : [...current, norm];
      onUpdateSettings({ excludePatterns: next });
      onStatusToast?.(`Hidden from Search, Graph & AI: ${norm}`);
    }
  };

  const addCustomExcludePattern = () => {
    const cleaned = normalizeExcludePath(customExcludeDraft);
    if (!cleaned) return;
    const current = settings.excludePatterns ?? [];
    if (!current.some((p) => normalizeExcludePath(p).toLowerCase() === cleaned.toLowerCase())) {
      onUpdateSettings({ excludePatterns: [...current, cleaned] });
      onStatusToast?.(`Hidden from Search, Graph & AI: ${cleaned}`);
    }
    setCustomExcludeDraft('');
  };

  // Friendly plain-language navigation sections grouped by daily use vs integrations
  const navItems: SettingNavItem[] = useMemo(
    () => [
      {
        id: 'appearance',
        label: 'Appearance',
        subtitle: 'Customize cursor feel, typing sounds, and status bar (install themes from Extensions).',
        icon: <Palette className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'editor',
        label: 'Editor',
        subtitle: 'Adjust fonts, line numbers, indentation, and comfortable reading spacing.',
        icon: <Sliders className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'terminal',
        label: 'Terminal',
        subtitle: 'Default shell profile, cursor style, font size, scrollback, and safety prompts.',
        icon: <Terminal className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'keybindings',
        label: 'Shortcuts',
        subtitle: 'Rebind any keyboard shortcut with automatic conflict warnings.',
        icon: <Keyboard className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'defaultLua',
        label: 'Default init.lua',
        subtitle: 'Un-editable reference of every default option, UI setting, and keyboard shortcut.',
        icon: <FileCode2 className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'exclusions',
        label: 'Exclusions',
        subtitle: 'Choose folders and files to dim in the sidebar and skip in Search & AI.',
        icon: <EyeOff className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'databases',
        label: 'Databases',
        subtitle: 'Connect PostgreSQL, MariaDB, MySQL, or SQLite databases and preview schemas.',
        icon: <Database className="h-4 w-4" />,
        group: 'Integrations & System',
      },
      {
        id: 'agent',
        label: 'AI Agent',
        subtitle: 'Choose your AI mentor provider and keep API keys stored privately on your device.',
        icon: <KeyRound className="h-4 w-4" />,
        group: 'Integrations & System',
      },
      {
        id: 'sync',
        label: 'Config & Sync',
        subtitle: 'Back up your setup, edit init.lua, or import preferences from VS Code.',
        icon: <FileCode2 className="h-4 w-4" />,
        group: 'Integrations & System',
      },
      {
        id: 'update',
        label: 'Update',
        subtitle: 'See your current version and install the latest MindForge release.',
        icon: <Download className="h-4 w-4" />,
        group: 'Integrations & System',
      },
    ],
    []
  );

  const activeNav = navItems.find((n) => n.id === tab) ?? navItems[0];

  const filteredKeybindings = useMemo(() => {
    const q = kbFilter.trim().toLowerCase();
    if (!q) return settings.keybindings;
    return settings.keybindings.filter(
      (k) =>
        k.label.toLowerCase().includes(q) ||
        k.keys.toLowerCase().includes(q) ||
        k.category.toLowerCase().includes(q)
    );
  }, [settings.keybindings, kbFilter]);

  const deferredQuickSearch = useDeferredValue(quickSearch);

  const quickSearchMatches = useMemo(
    () =>
      buildSettingQuickSearchMatches({
        query: deferredQuickSearch,
        settings,
        onUpdateSettings,
        onJumpToTab: setTab,
        onJumpToKeybindings: (filter) => {
          setTab('keybindings');
          setKbFilter(filter);
        },
        onClearSearch: () => setQuickSearch(''),
        onOpenMarketplace,
        onOpenInitLua,
      }),
    [deferredQuickSearch, settings, onUpdateSettings, onOpenMarketplace, onOpenInitLua]
  );

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onImportFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={vscodeSettingsFileRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) applyVsCodeSettingsText(await f.text());
          e.target.value = '';
        }}
      />
      <input
        ref={vscodeKeysFileRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) applyVsCodeKeybindingsText(await f.text());
          e.target.value = '';
        }}
      />
      <input
        ref={nvimLuaFileRef}
        type="file"
        accept=".lua"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            onImportInitLuaSource(await f.text());
            setImportNote({ ok: true, msg: `Imported ${f.name} into .mindforge/init.lua` });
          }
          e.target.value = '';
        }}
      />

      <WorkbenchSplitView
        sidebarWidth={sidebarWidth}
        onResizeSidebarWidth={onResizeSidebarWidth}
        sidebarTitle="Settings"
        activeBreadcrumb={quickSearch.trim() ? `Search "${quickSearch.trim()}"` : activeNav.label}
        palette={palette}
        onClose={onClose}
        topBarActions={
          <button
            type="button"
            onClick={onOpenInitLua}
            className="flex h-6 cursor-pointer items-center gap-1 rounded-[5px] px-2 font-mono text-[10.5px] opacity-80 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.text }}
          >
            <FileCode2 className="h-3 w-3" style={{ color: palette.highlight }} />
            <span>init.lua</span>
          </button>
        }
        sidebarSubHeader={
          <div className="flex w-full items-center gap-1.5 px-1">
            <Search className="h-3 w-3 shrink-0 opacity-60" style={{ color: palette.muted }} />
            <input
              ref={searchRef}
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              placeholder="Try font, theme, cursor..."
              className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
              style={{ color: palette.text }}
            />
            {quickSearch ? (
              <button
                type="button"
                onClick={() => setQuickSearch('')}
                aria-label="Clear search"
                className="cursor-pointer opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="hidden rounded-[4px] px-1 py-px text-[9.5px] font-medium opacity-55 sm:inline-block"
                style={{
                  border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                  color: palette.muted,
                }}
              >
                /
              </kbd>
            )}
          </div>
        }
        sidebarBody={
          <SettingTabs
            navItems={navItems}
            activeTab={tab}
            quickSearch={quickSearch}
            settings={settings}
            palette={palette}
            onSelectTab={(nextTab) => {
              setQuickSearch('');
              setTab(nextTab);
            }}
          />
        }
        sidebarFooter={
          <div
            className="flex items-center gap-1 px-2 py-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
          >
            <button
              type="button"
              onClick={onOpenSettingsDocs}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11px] font-medium opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <BookOpen className="h-3 w-3" />
              <span>Reference Docs</span>
            </button>
          </div>
        }
        contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-7 py-7 sm:px-10"
      >
        <SettingPanel
          activeNav={activeNav}
          quickSearch={quickSearch}
          quickSearchMatches={quickSearchMatches}
          palette={palette}
          onQuickSuggestion={(term) => {
            setQuickSearch(term);
            searchRef.current?.focus();
          }}
          onResetSection={tab === 'appearance' || tab === 'editor' || tab === 'terminal' ? handleResetSection : undefined}
          resetLabel={
            tab === 'appearance'
              ? 'Reset Appearance'
              : tab === 'terminal'
                ? 'Reset Terminal'
                : 'Reset Editor'
          }
        >
          {tab === 'appearance' && (
            <SettingAppearance
              settings={settings}
              palette={palette}
              onUpdateSettings={onUpdateSettings}
            />
          )}
          {tab === 'editor' && (
            <SettingEditor
              settings={settings}
              palette={palette}
              onUpdateSettings={onUpdateSettings}
            />
          )}
          {tab === 'terminal' && (
            <SettingTerminal
              settings={settings}
              palette={palette}
              onUpdateSettings={onUpdateSettings}
              onStatusToast={onStatusToast}
            />
          )}
          {tab === 'keybindings' && (
            <SettingKeybindings
              filteredKeybindings={filteredKeybindings}
              kbFilter={kbFilter}
              recordingId={recordingId}
              palette={palette}
              importNote={importNote}
              onClearImportNote={() => setImportNote(null)}
              onPickVsCodeKeysFile={() => vscodeKeysFileRef.current?.click()}
              onImportVsCodeKeysText={applyVsCodeKeybindingsText}
              onFilterChange={setKbFilter}
              onStartRecording={(id) => {
                setRecordingId(id);
                setPendingCombo('');
                setConflictBinding(null);
              }}
              onResetSingle={resetSingleKeybinding}
              onResetDefaults={(defaults) => {
                onUpdateSettings({ keybindings: defaults });
                onStatusToast?.('Shortcuts reset to defaults');
              }}
            />
          )}
          {tab === 'exclusions' && (
            <SettingExclusions
              settings={settings}
              allNodes={allNodes}
              hiddenCount={excludedStats.hiddenFiles + excludedStats.hiddenFolders}
              customExcludeDraft={customExcludeDraft}
              palette={palette}
              onCustomDraftChange={setCustomExcludeDraft}
              onTogglePattern={toggleExcludePattern}
              onToggleWorkspacePath={toggleExcludeWorkspacePath}
              onAddCustomPattern={addCustomExcludePattern}
              onResetDefaults={(defaults) => onUpdateSettings({ excludePatterns: defaults })}
            />
          )}
          {tab === 'databases' && (
            <SettingDatabases
              settings={settings}
              palette={palette}
              onUpdateSettings={onUpdateSettings}
              onCreatePythonDbScript={onCreatePythonDbScript}
              onStatusToast={onStatusToast}
            />
          )}
          {tab === 'agent' && (
            <SettingAgent palette={palette} onStatusToast={onStatusToast} />
          )}
          {tab === 'update' && (
            <SettingUpdate
              palette={palette}
              onOpenUpdateWizard={onOpenUpdateWizard}
              onStatusToast={onStatusToast}
            />
          )}
          {tab === 'defaultLua' && (
            <SettingDefaultInitLua
              palette={palette}
              fontFamily={settings.fontFamily}
              onOpenInitLua={onOpenInitLua}
              onStatusToast={onStatusToast}
            />
          )}
          {tab === 'sync' && (
            <SettingSync
              appDataIndex={appDataIndex}
              palette={palette}
              pasteMode={pasteMode}
              pasteDraft={pasteDraft}
              importNote={importNote}
              onSetPasteMode={setPasteMode}
              onSetPasteDraft={setPasteDraft}
              onClearImportNote={() => setImportNote(null)}
              onPickImportFiles={() => fileRef.current?.click()}
              onPickVsCodeSettings={() => vscodeSettingsFileRef.current?.click()}
              onPickVsCodeKeys={() => vscodeKeysFileRef.current?.click()}
              onPickLuaFile={() => nvimLuaFileRef.current?.click()}
              onApplyPaste={() => {
                if (pasteMode === 'settings') applyVsCodeSettingsText(pasteDraft);
                else if (pasteMode === 'keys') applyVsCodeKeybindingsText(pasteDraft);
                else if (pasteDraft.trim()) {
                  onImportInitLuaSource(pasteDraft);
                  setImportNote({ ok: true, msg: 'Applied Neovim init.lua configuration' });
                }
                setPasteMode('none');
              }}
              onSyncSettingsToLua={onSyncSettingsToLua}
              onOpenInitLua={onOpenInitLua}
              onOpenSettingsDocs={onOpenSettingsDocs}
              onReindexAppData={onReindexAppData}
              onExportVault={onExportVault}
              onResetVault={onResetVault}
              onStatusToast={onStatusToast}
            />
          )}
        </SettingPanel>
      </WorkbenchSplitView>

      <KeybindingRecorderModal
        binding={recordingId ? settings.keybindings.find((k) => k.id === recordingId) ?? null : null}
        defaultKeys={
          recordingId ? DEFAULT_KEYBINDINGS.find((d) => d.id === recordingId)?.keys : undefined
        }
        pendingCombo={pendingCombo}
        conflictBinding={conflictBinding}
        palette={palette}
        onSelectCombo={(combo) => {
          setPendingCombo(combo);
          setConflictBinding(
            combo && recordingId
              ? findDuplicateKeybinding(settings.keybindings, recordingId, combo)
              : null
          );
        }}
        onCommit={commitRecordedKeybinding}
        onUnbind={unbindRecording}
        onResetDefault={() => {
          if (recordingId) resetSingleKeybinding(recordingId);
        }}
        onClose={() => {
          setRecordingId(null);
          setPendingCombo('');
          setConflictBinding(null);
        }}
      />
    </>
  );
});
