/**
 * @file src/components/setting/Setting.tsx
 * @description Main container for MindForge Settings. Coordinates the left `SettingTabs` rail,
 * the high-contrast right `SettingPanel` container, and every dedicated `Setting*` tab module.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  X,
} from 'lucide-react';
import { IdeKeybinding, KeybindingActionId } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { countExcludedNodes } from '../../utils/excludeFilter';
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
import { SettingPanel, SettingQuickMatch } from './SettingPanel';
import { SettingAppearance } from './tabs/SettingAppearance';
import { SettingEditor } from './tabs/SettingEditor';
import { SettingKeybindings } from './tabs/SettingKeybindings';
import { KeybindingRecorderModal } from './KeybindingRecorderModal';
import { SettingExclusions } from './tabs/SettingExclusions';
import { SettingDatabases } from './tabs/SettingDatabases';
import { SettingAgent } from './tabs/SettingAgent';
import { SettingSync } from './tabs/SettingSync';
import { SettingUpdate } from './tabs/SettingUpdate';

export const Setting: React.FC<SettingProps> = ({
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
    const onGlobalEsc = (e: KeyboardEvent) => {
      if (recordingId) return;
      if (e.key === 'Escape') {
        if (quickSearch) setQuickSearch('');
        else onClose();
      }
    };
    window.addEventListener('keydown', onGlobalEsc);
    return () => window.removeEventListener('keydown', onGlobalEsc);
  }, [recordingId, quickSearch, onClose]);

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
    const skipSuffix = res.skippedCount > 0 ? ` · ${res.skippedCount} unmapped skipped` : '';
    const msg = `Imported ${res.importedCount} keybinding${res.importedCount === 1 ? '' : 's'}${skipSuffix}`;
    setImportNote({ ok: true, msg });
    onStatusToast?.(msg);
  };

  const normalizeExcludePath = (raw: string) =>
    raw.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');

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
      onStatusToast?.(`Visible again in Search & AI: ${norm}`);
    } else {
      const next = current.some((p) => normalizeExcludePath(p).toLowerCase() === norm.toLowerCase())
        ? current
        : [...current, norm];
      onUpdateSettings({ excludePatterns: next });
      onStatusToast?.(`Hidden from Search & AI: ${norm}`);
    }
  };

  const addCustomExcludePattern = () => {
    const cleaned = normalizeExcludePath(customExcludeDraft);
    if (!cleaned) return;
    const current = settings.excludePatterns ?? [];
    if (!current.some((p) => normalizeExcludePath(p).toLowerCase() === cleaned.toLowerCase())) {
      onUpdateSettings({ excludePatterns: [...current, cleaned] });
      onStatusToast?.(`Hidden from Search & AI: ${cleaned}`);
    }
    setCustomExcludeDraft('');
  };

  const navItems: SettingNavItem[] = useMemo(
    () => [
      {
        id: 'appearance',
        label: 'Appearance',
        subtitle: 'Caret physics, keystroke audio, and status bar (install themes from Extensions)',
        icon: <Palette className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'editor',
        label: 'Editor',
        subtitle: 'Typography, modal editing, indentation, and viewport chrome',
        icon: <Sliders className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'keybindings',
        label: 'Shortcuts',
        subtitle: 'Record custom keybindings with live conflict detection',
        icon: <Keyboard className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'exclusions',
        label: 'Exclusions',
        subtitle: 'Files and patterns dimmed in Explorer and hidden from Search, Graph & AI',
        icon: <EyeOff className="h-4 w-4" />,
        group: 'Preferences',
      },
      {
        id: 'databases',
        label: 'Databases',
        subtitle: 'PostgreSQL, MariaDB, MySQL, and SQLite connections, URIs, and schemas',
        icon: <Database className="h-4 w-4" />,
        group: 'Integrations & System',
      },
      {
        id: 'agent',
        label: 'AI Agent',
        subtitle: 'Provider API keys & models saved locally in app.json',
        icon: <KeyRound className="h-4 w-4" />,
        group: 'Integrations & System',
      },
      {
        id: 'sync',
        label: 'Config & Sync',
        subtitle: 'AppData docs index, Neovim init.lua, optional VS Code import, and backups',
        icon: <FileCode2 className="h-4 w-4" />,
        group: 'Integrations & System',
      },
      {
        id: 'update',
        label: 'Update',
        subtitle: 'Check for MindForge updates and install the latest release',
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

  const quickSearchMatches = useMemo<SettingQuickMatch[]>(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return [];
    const items: SettingQuickMatch[] = [
      {
        id: 'agent-key',
        label: 'AI Agent Providers & API Keys',
        sectionLabel: 'AI Agent',
        keywords: 'agent ai key api gemini openai deepseek opencode secret token mentor app.json',
        onAction: () => {
          setTab('agent');
          setQuickSearch('');
        },
        actionText: 'Configure',
      },
      {
        id: 'themes-marketplace',
        label: 'Install Color Themes (Marketplace)',
        sectionLabel: 'Extensions',
        keywords: 'theme color palette dark light marketplace extensions',
        onAction: () => {
          setQuickSearch('');
          onOpenMarketplace();
        },
        actionText: 'Marketplace',
      },
      {
        id: 'caret',
        label: `Caret Style (${settings.caretKind})`,
        sectionLabel: 'Appearance',
        keywords: 'caret cursor block beam neon blink rainbow trail animation effects',
        onAction: () => {
          setTab('appearance');
          setQuickSearch('');
        },
        actionText: 'Jump',
      },
      {
        id: 'sounds',
        label: `Keystroke Audio (${settings.soundProfile})`,
        sectionLabel: 'Appearance',
        keywords: 'sound audio mechanical typewriter keyboard click thocky',
        toggleValue: settings.soundProfile !== 'off',
        onAction: () =>
          onUpdateSettings({
            soundProfile: settings.soundProfile === 'off' ? 'thocky' : 'off',
          }),
      },
      {
        id: 'lunaline',
        label: 'Status Bar',
        sectionLabel: 'Appearance',
        keywords: 'status bar lunaline bottom powerline pill',
        toggleValue: settings.lunaline.enabled,
        onAction: () =>
          onUpdateSettings({ lunaline: { ...settings.lunaline, enabled: !settings.lunaline.enabled } }),
      },
      {
        id: 'font',
        label: `Editor Font (${settings.fontFamily} · ${settings.fontSize}px)`,
        sectionLabel: 'Editor',
        keywords: 'font family size ligatures jetbrains fira victor typography zoom',
        onAction: () => {
          setTab('editor');
          setQuickSearch('');
        },
        actionText: 'Jump',
      },
      {
        id: 'tabs',
        label: 'Show Open File Tabs',
        sectionLabel: 'Editor',
        keywords: 'tabs strip bar header',
        toggleValue: settings.showTabs,
        onAction: () => onUpdateSettings({ showTabs: !settings.showTabs }),
      },
      {
        id: 'wrap',
        label: 'Word Wrap',
        sectionLabel: 'Editor',
        keywords: 'word wrap soft wrap line',
        toggleValue: settings.wordWrap,
        onAction: () => onUpdateSettings({ wordWrap: !settings.wordWrap }),
      },
      {
        id: 'lineNumbers',
        label: 'Show Line Numbers',
        sectionLabel: 'Editor',
        keywords: 'line numbers gutter',
        toggleValue: settings.showLineNumbers,
        onAction: () => onUpdateSettings({ showLineNumbers: !settings.showLineNumbers }),
      },
      {
        id: 'relativeNumbers',
        label: 'Relative Line Numbers',
        sectionLabel: 'Editor',
        keywords: 'relative line numbers vim jump gutter',
        toggleValue: settings.relativeLineNumbers,
        onAction: () => onUpdateSettings({ relativeLineNumbers: !settings.relativeLineNumbers }),
      },
      {
        id: 'activeLine',
        label: 'Highlight Active Line',
        sectionLabel: 'Editor',
        keywords: 'active line highlight cursor line',
        toggleValue: settings.highlightActiveLine,
        onAction: () => onUpdateSettings({ highlightActiveLine: !settings.highlightActiveLine }),
      },
      {
        id: 'caretEffects',
        label: 'Caret Motion Effects',
        sectionLabel: 'Appearance',
        keywords: 'caret animations trail particles glow',
        toggleValue: settings.caretAnimations,
        onAction: () => onUpdateSettings({ caretAnimations: !settings.caretAnimations }),
      },
      {
        id: 'keybindings',
        label: 'Keyboard Shortcuts',
        sectionLabel: 'Shortcuts',
        keywords: 'keys keybindings shortcuts hotkey remap ctrl cmd',
        onAction: () => {
          setTab('keybindings');
          setKbFilter(quickSearch);
          setQuickSearch('');
        },
        actionText: 'Edit',
      },
      {
        id: 'exclusions',
        label: `Excluded Patterns (${(settings.excludePatterns ?? []).length})`,
        sectionLabel: 'Exclusions',
        keywords: 'hide exclude ignore dim node_modules git dist build',
        onAction: () => {
          setTab('exclusions');
          setQuickSearch('');
        },
        actionText: 'Manage',
      },
      {
        id: 'minimap',
        label: 'Code Minimap',
        sectionLabel: 'Editor',
        keywords: 'minimap map overview canvas right edge preview wfxr',
        toggleValue:
          settings.installedPlugins.includes('wfxr.minimap') &&
          !settings.disabledPlugins.includes('wfxr.minimap'),
        onAction: () => {
          const enabled =
            settings.installedPlugins.includes('wfxr.minimap') &&
            !settings.disabledPlugins.includes('wfxr.minimap');
          const installed = new Set(settings.installedPlugins);
          const disabled = new Set(settings.disabledPlugins);
          if (enabled) {
            disabled.add('wfxr.minimap');
          } else {
            installed.add('wfxr.minimap');
            disabled.delete('wfxr.minimap');
          }
          onUpdateSettings({
            installedPlugins: Array.from(installed),
            disabledPlugins: Array.from(disabled),
          });
        },
      },
      {
        id: 'twilight',
        label: 'Dim Inactive Lines (Focus Mode)',
        sectionLabel: 'Editor',
        keywords: 'twilight dim focus inactive lines alt+t telescope zen',
        toggleValue: Boolean(settings.dimInactiveLines),
        onAction: () => onUpdateSettings({ dimInactiveLines: !settings.dimInactiveLines }),
      },
      {
        id: 'sidebar-font-size',
        label: `Sidebar Font Size (${settings.sidebarFontSize ?? 12}px)`,
        sectionLabel: 'Editor',
        keywords: 'sidebar explorer tree font size folder file max 20',
        onAction: () => {
          setTab('editor');
          setQuickSearch('');
        },
        actionText: 'Adjust',
      },
      {
        id: 'tab-size',
        label: `Tab Indentation (${settings.tabSize} spaces)`,
        sectionLabel: 'Editor',
        keywords: 'tab size indent spaces width',
        onAction: () => {
          setTab('editor');
          setQuickSearch('');
        },
        actionText: 'Adjust',
      },
      {
        id: 'sql-dialect',
        label: `SQL Dialect (${settings.sqlDialect})`,
        sectionLabel: 'Editor',
        keywords: 'sql dialect postgres postgresql mysql mariadb sqlite database',
        onAction: () => {
          setTab('editor');
          setQuickSearch('');
        },
        actionText: 'Change',
      },
      {
        id: 'code-folding',
        label: 'Code Folding Controls & Shortcuts',
        sectionLabel: 'Editor',
        keywords: 'fold folding collapse expand {...} za zc zo zm zr',
        onAction: () => {
          setTab('editor');
          setQuickSearch('');
        },
        actionText: 'View',
      },
      {
        id: 'update',
        label: 'Check for Updates',
        sectionLabel: 'Update',
        keywords: 'update upgrade version release latest github installer',
        onAction: () => {
          setTab('update');
          setQuickSearch('');
        },
        actionText: 'Update',
      },
      {
        id: 'init-lua',
        label: 'Open .mindforge/init.lua',
        sectionLabel: 'Config & Sync',
        keywords: 'init.lua lua neovim config vim.opt',
        onAction: () => {
          setQuickSearch('');
          onOpenInitLua();
        },
        actionText: 'Open',
      },
    ];
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.keywords.includes(q) ||
        it.sectionLabel.toLowerCase().includes(q)
    );
  }, [quickSearch, settings, onUpdateSettings, onOpenInitLua, onOpenUpdateWizard, onOpenMarketplace]);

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
            className="flex h-6 cursor-pointer items-center gap-1 rounded-[5px] px-2 font-mono text-[10.5px] opacity-80 transition-opacity hover:bg-white/5 hover:opacity-100"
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
              placeholder="Search settings..."
              className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
              style={{ color: palette.text }}
            />
            {quickSearch && (
              <button
                type="button"
                onClick={() => setQuickSearch('')}
                className="cursor-pointer opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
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
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11px] font-medium opacity-75 transition-opacity hover:bg-white/5 hover:opacity-100"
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
          {tab === 'keybindings' && (
            <SettingKeybindings
              filteredKeybindings={filteredKeybindings}
              kbFilter={kbFilter}
              recordingId={recordingId}
              palette={palette}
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
};
