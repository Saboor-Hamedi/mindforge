import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Braces,
  Check,
  Download,
  EyeOff,
  FileCode2,
  Keyboard,
  Minus,
  Package,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  CaretKind,
  EditorFont,
  IdeKeybinding,
  KeybindingActionId,
  LunaColorMode,
  LunaStyle,
  SqlDialect,
  ThemePalette,
  WorkspaceNode,
} from '../types';
import {
  CORE_THEME_KINDS,
  getThemePalette,
  hexWithAlpha,
  PACK_THEME_KINDS,
  PALETTE_SWATCHES,
} from '../data/themes';
import { SOUND_PROFILES, soundEngine } from '../utils/soundEngine';
import {
  countExcludedNodes,
  DEFAULT_EXCLUDE_PATTERNS,
  PRESET_EXCLUDE_PATTERNS,
} from '../utils/excludeFilter';
import {
  DEFAULT_KEYBINDINGS,
  eventToKeyCombo,
  findDuplicateKeybinding,
  formatKeyComboDisplay,
  importVsCodeKeybindingsJson,
  importVsCodeSettingsJson,
  normalizeKeyCombo,
} from '../utils/vscodeImport';

export type SettingsSection =
  | 'appearance'
  | 'editor'
  | 'exclusions'
  | 'keybindings'
  | 'vscode'
  | 'lua'
  | 'carets'
  | 'sounds'
  | 'lunaline'
  | 'workspace';

type StudioTab = 'look' | 'editor' | 'keys' | 'exclusions' | 'sync';

function mapSectionToTab(s?: SettingsSection): StudioTab {
  if (!s) return 'look';
  if (s === 'appearance' || s === 'carets' || s === 'sounds' || s === 'lunaline') return 'look';
  if (s === 'editor') return 'editor';
  if (s === 'keybindings') return 'keys';
  if (s === 'exclusions') return 'exclusions';
  return 'sync';
}

const CARET_PRESETS: Array<{ id: CaretKind; label: string; color?: string }> = [
  { id: 'neon', label: 'Neon' },
  { id: 'beam', label: 'Beam' },
  { id: 'block', label: 'Block' },
  { id: 'underline', label: 'Line' },
  { id: 'fire', label: 'Fire', color: '#FF7A29' },
  { id: 'candle', label: 'Candle', color: '#FF7A29' },
  { id: 'water', label: 'Water', color: '#38BDF8' },
  { id: 'ice', label: 'Ice', color: '#67E8F9' },
  { id: 'electric', label: 'Electric', color: '#93C5FD' },
  { id: 'matrix', label: 'Matrix', color: '#22C55E' },
  { id: 'snow', label: 'Snow', color: '#CBD5E1' },
  { id: 'rainbow', label: 'Prism', color: '#EC4899' },
  { id: 'glitch', label: 'Glitch', color: '#A855F7' },
  { id: 'heartbeat', label: 'Pulse', color: '#F43F5E' },
];

interface SettingsStudioProps {
  settings: AppSettings;
  palette: ThemePalette;
  initLuaSource: string;
  allNodes?: WorkspaceNode[];
  initialSection?: SettingsSection;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSyncSettingsToLua: () => void;
  onOpenInitLua: () => void;
  onOpenSettingsJson: () => void;
  onSyncSettingsToJson: () => void;
  onImportInitLuaSource: (luaSource: string) => void;
  onOpenSettingsDocs: () => void;
  onOpenUpdateWizard: () => void;
  onOpenMarketplace: () => void;
  onExportVault: () => void;
  onImportFiles: (files: FileList) => void;
  onResetVault: () => void;
  onStatusToast?: (msg: string) => void;
  onClose: () => void;
}

const Switch: React.FC<{
  checked: boolean;
  accent: string;
  surface: string;
  border: string;
  onChange: (next: boolean) => void;
}> = ({ checked, accent, surface, border, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150"
    style={{
      backgroundColor: checked ? accent : surface,
      border: `1px solid ${checked ? accent : hexWithAlpha(border, 0.8)}`,
    }}
  >
    <span
      className="inline-block h-3 w-3 rounded-full bg-white shadow-xs transition-transform duration-150"
      style={{ transform: checked ? 'translateX(15px)' : 'translateX(2px)' }}
    />
  </button>
);

export const SettingsStudio: React.FC<SettingsStudioProps> = ({
  settings,
  palette,
  allNodes = [],
  initialSection,
  onUpdateSettings,
  onSyncSettingsToLua,
  onOpenInitLua,
  onOpenSettingsJson,
  onSyncSettingsToJson,
  onImportInitLuaSource,
  onOpenSettingsDocs,
  onOpenUpdateWizard,
  onOpenMarketplace,
  onExportVault,
  onImportFiles,
  onResetVault,
  onStatusToast,
  onClose,
}) => {
  const [tab, setTab] = useState<StudioTab>(() => mapSectionToTab(initialSection));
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

  const excludedStats = useMemo(
    () => countExcludedNodes(allNodes, settings.excludePatterns ?? []),
    [allNodes, settings.excludePatterns]
  );

  useEffect(() => {
    if (initialSection) {
      setTab(mapSectionToTab(initialSection));
    }
  }, [initialSection]);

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
      const combo = eventToKeyCombo(e);
      if (!combo) return;
      const norm = normalizeKeyCombo(combo);
      setPendingCombo(norm);
      setConflictBinding(findDuplicateKeybinding(settings.keybindings, recordingId, norm));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingId, settings.keybindings]);

  const commitRecordedKeybinding = (forceReplace = false) => {
    if (!recordingId || !pendingCombo) return;
    const dup = findDuplicateKeybinding(settings.keybindings, recordingId, pendingCombo);
    if (dup && !forceReplace) {
      setConflictBinding(dup);
      return;
    }
    const next = settings.keybindings.map((kb) => {
      if (kb.id === recordingId) return { ...kb, keys: pendingCombo };
      if (dup && kb.id === dup.id && forceReplace) return { ...kb, keys: '' };
      return kb;
    });
    onUpdateSettings({ keybindings: next });
    onStatusToast?.(`Updated shortcut → ${formatKeyComboDisplay(pendingCombo)}`);
    setRecordingId(null);
    setPendingCombo('');
    setConflictBinding(null);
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

  const toggleExcludePattern = (pattern: string) => {
    const current = settings.excludePatterns ?? [];
    const exists = current.some((p) => p.toLowerCase() === pattern.toLowerCase());
    const next = exists
      ? current.filter((p) => p.toLowerCase() !== pattern.toLowerCase())
      : [...current, pattern];
    onUpdateSettings({ excludePatterns: next });
  };

  const addCustomExcludePattern = () => {
    const cleaned = customExcludeDraft.trim();
    if (!cleaned) return;
    const current = settings.excludePatterns ?? [];
    if (!current.some((p) => p.toLowerCase() === cleaned.toLowerCase())) {
      onUpdateSettings({ excludePatterns: [...current, cleaned] });
    }
    setCustomExcludeDraft('');
  };

  const packActive =
    settings.installedPlugins.includes('folke.tokyonight-pack') &&
    !settings.disabledPlugins.includes('folke.tokyonight-pack');

  const availableThemes = useMemo(
    () => (packActive ? [...CORE_THEME_KINDS, ...PACK_THEME_KINDS] : CORE_THEME_KINDS),
    [packActive]
  );

  const tabs: Array<{ id: StudioTab; label: string; icon: React.ReactNode }> = [
    { id: 'look', label: 'Look', icon: <Palette className="h-3.5 w-3.5" /> },
    { id: 'editor', label: 'Editor', icon: <Sliders className="h-3.5 w-3.5" /> },
    { id: 'keys', label: 'Keys', icon: <Keyboard className="h-3.5 w-3.5" /> },
    { id: 'exclusions', label: 'Hide', icon: <EyeOff className="h-3.5 w-3.5" /> },
    { id: 'sync', label: 'Sync', icon: <FileCode2 className="h-3.5 w-3.5" /> },
  ];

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

  const quickSearchMatches = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return [];
    type QuickItem = {
      id: string;
      label: string;
      section: StudioTab;
      sectionLabel: string;
      keywords: string;
      toggleValue?: boolean;
      onAction: () => void;
      actionText?: string;
    };
    const items: QuickItem[] = [
      {
        id: 'theme',
        label: `Color Theme (${settings.themeKind})`,
        section: 'look',
        sectionLabel: 'Look',
        keywords: 'theme color palette dark light accent tokyonight dracula ayu nord gruvbox',
        onAction: () => { setTab('look'); setQuickSearch(''); },
        actionText: 'Open Look',
      },
      {
        id: 'caret',
        label: `Caret Style (${settings.caretKind})`,
        section: 'look',
        sectionLabel: 'Look',
        keywords: 'caret cursor block beam neon blink rainbow trail animation',
        onAction: () => { setTab('look'); setQuickSearch(''); },
        actionText: 'Customize',
      },
      {
        id: 'font',
        label: `Editor Font (${settings.fontFamily} · ${settings.fontSize}px)`,
        section: 'editor',
        sectionLabel: 'Editor',
        keywords: 'font family size ligatures jetbrains fira victor typography zoom',
        onAction: () => { setTab('editor'); setQuickSearch(''); },
        actionText: 'Configure',
      },
      {
        id: 'vim',
        label: 'Neovim Modal Editing',
        section: 'editor',
        sectionLabel: 'Editor',
        keywords: 'vim neovim modal normal insert visual keymaps',
        toggleValue: settings.editorInputMode === 'vim',
        onAction: () =>
          onUpdateSettings({
            editorInputMode: settings.editorInputMode === 'vim' ? 'hybrid' : 'vim',
          }),
      },
      {
        id: 'tabs',
        label: 'Show Open File Tabs',
        section: 'editor',
        sectionLabel: 'Editor',
        keywords: 'tabs strip bar top header',
        toggleValue: settings.showTabs,
        onAction: () => onUpdateSettings({ showTabs: !settings.showTabs }),
      },
      {
        id: 'wrap',
        label: 'Word Wrap',
        section: 'editor',
        sectionLabel: 'Editor',
        keywords: 'word wrap line wrap soft wrap',
        toggleValue: settings.wordWrap,
        onAction: () => onUpdateSettings({ wordWrap: !settings.wordWrap }),
      },
      {
        id: 'lineNumbers',
        label: 'Show Line Numbers',
        section: 'editor',
        sectionLabel: 'Editor',
        keywords: 'line numbers gutter',
        toggleValue: settings.showLineNumbers,
        onAction: () => onUpdateSettings({ showLineNumbers: !settings.showLineNumbers }),
      },
      {
        id: 'relativeNumbers',
        label: 'Relative Line Numbers',
        section: 'editor',
        sectionLabel: 'Editor',
        keywords: 'relative line numbers vim jump gutter',
        toggleValue: settings.relativeLineNumbers,
        onAction: () => onUpdateSettings({ relativeLineNumbers: !settings.relativeLineNumbers }),
      },
      {
        id: 'sounds',
        label: `Mechanical Keystroke Audio (${settings.soundProfile})`,
        section: 'look',
        sectionLabel: 'Look',
        keywords: 'sound audio mechanical typewriter keyboard click volume',
        toggleValue: settings.soundProfile !== 'off',
        onAction: () =>
          onUpdateSettings({
            soundProfile: settings.soundProfile === 'off' ? 'thocky' : 'off',
          }),
      },
      {
        id: 'exclusions',
        label: `Hidden Files & Exclude Patterns (${(settings.excludePatterns ?? []).length})`,
        section: 'exclusions',
        sectionLabel: 'Hide',
        keywords: 'hide exclude ignore node_modules git gitignore dist build agent search',
        onAction: () => { setTab('exclusions'); setQuickSearch(''); },
        actionText: 'Manage',
      },
      {
        id: 'keybindings',
        label: 'Keyboard Shortcuts & Keybindings',
        section: 'keys',
        sectionLabel: 'Keys',
        keywords: 'keys keybindings shortcuts hotkey remap ctrl cmd',
        onAction: () => { setTab('keys'); setKbFilter(quickSearch); setQuickSearch(''); },
        actionText: 'Edit Keys',
      },
      {
        id: 'settings-json',
        label: 'Edit .mindforge/settings.json',
        section: 'sync',
        sectionLabel: 'Sync',
        keywords: 'settings.json vscode json config raw',
        onAction: () => { setQuickSearch(''); onOpenSettingsJson(); },
        actionText: 'Open Tab',
      },
      {
        id: 'init-lua',
        label: 'Edit .mindforge/init.lua (Neovim Config)',
        section: 'sync',
        sectionLabel: 'Sync',
        keywords: 'init.lua lua neovim config vim.opt keymap',
        onAction: () => { setQuickSearch(''); onOpenInitLua(); },
        actionText: 'Open Tab',
      },
      {
        id: 'updates',
        label: 'App Updates & Releases',
        section: 'sync',
        sectionLabel: 'Sync',
        keywords: 'update release version install upgrade mac',
        onAction: () => { setQuickSearch(''); onOpenUpdateWizard(); },
        actionText: 'Check',
      },
    ];
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.keywords.includes(q) ||
        it.sectionLabel.toLowerCase().includes(q)
    );
  }, [quickSearch, settings, onUpdateSettings, onOpenSettingsJson, onOpenInitLua, onOpenUpdateWizard]);

  const effectivePreviewSize = Math.max(11, Math.min(18, Math.round(settings.fontSize * settings.zoomLevel)));

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Hidden File Inputs */}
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

      {/* Sculpted Minimal Top Control Deck */}
      <header
        className="flex h-12 shrink-0 items-center justify-between gap-4 px-5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}` }}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.75),
              color: palette.text,
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Editor
          </button>
        </div>

        {/* Minimal Centered Studio Mode Switcher */}
        <nav className="flex items-center gap-1">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.15) : 'transparent',
                  color: active ? palette.accent : palette.muted,
                }}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5">
          <div
            className="hidden items-center gap-1.5 rounded-lg px-2.5 py-1 md:flex"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.72),
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
            <input
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (quickSearch) setQuickSearch('');
                  else onClose();
                }
              }}
              placeholder="Find setting..."
              className="w-32 bg-transparent text-xs outline-none transition-all focus:w-44"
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
          <button
            type="button"
            onClick={onOpenSettingsDocs}
            data-tooltip="Full settings & Neovim reference"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.65),
              color: palette.muted,
            }}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Docs</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettingsJson}
            data-tooltip="Open .mindforge/settings.json in Editor tab"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.65),
              color: palette.text,
            }}
          >
            <Braces className="h-3.5 w-3.5" style={{ color: palette.accent }} />
            <span className="hidden sm:inline">settings.json</span>
          </button>
          <button
            type="button"
            onClick={onOpenInitLua}
            data-tooltip="Open .mindforge/init.lua in Editor tab"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
            style={{ backgroundColor: palette.accent, color: palette.bg }}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">init.lua</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            data-tooltip="Close Settings"
            data-shortcut="Esc"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:opacity-100"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.72),
              color: palette.muted,
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div className="invisible-scroll flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-3xl space-y-6 pb-12">
          {/* Instant Cross-Tab Settings Quick Results */}
          {quickSearch.trim() && (
            <div
              className="overflow-hidden rounded-xl"
              style={{
                backgroundColor: palette.sidebarBg,
                border: `1px solid ${hexWithAlpha(palette.accent, 0.38)}`,
              }}
            >
              <div
                className="flex items-center justify-between px-4 py-2 text-[11px] font-medium"
                style={{
                  borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                  color: palette.muted,
                }}
              >
                <span>
                  {quickSearchMatches.length} matching setting{quickSearchMatches.length === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  onClick={() => setQuickSearch('')}
                  className="cursor-pointer opacity-70 hover:opacity-100"
                  style={{ color: palette.text }}
                >
                  Clear
                </button>
              </div>
              {quickSearchMatches.length === 0 ? (
                <div className="px-4 py-5 text-center text-xs" style={{ color: palette.muted }}>
                  No settings match &ldquo;{quickSearch}&rdquo;
                </div>
              ) : (
                <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.25) }}>
                  {quickSearchMatches.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            backgroundColor: hexWithAlpha(palette.surface, 0.85),
                            color: palette.muted,
                          }}
                        >
                          {item.sectionLabel}
                        </span>
                        <span className="truncate font-medium" style={{ color: palette.text }}>
                          {item.label}
                        </span>
                      </div>
                      {item.toggleValue !== undefined ? (
                        <Switch
                          checked={item.toggleValue}
                          accent={palette.accent}
                          surface={palette.surface}
                          border={palette.border}
                          onChange={() => item.onAction()}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={item.onAction}
                          className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: hexWithAlpha(palette.accent, 0.14),
                            color: palette.accent,
                          }}
                        >
                          {item.actionText ?? 'Open'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* TAB 1: LOOK (Visual Theme Gallery + Accent + Carets + Audio + Bar) */}
          {tab === 'look' && (
            <>
              {/* Live 2-Line Tactile Preview */}
              <div
                className="overflow-hidden rounded-xl"
                style={{
                  backgroundColor: palette.sidebarBg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                }}
              >
                <div
                  className="px-4 py-3 font-mono leading-relaxed"
                  style={{
                    backgroundColor: palette.bg,
                    fontFamily: `"${settings.fontFamily}", monospace`,
                    fontSize: `${effectivePreviewSize}px`,
                  }}
                >
                  {[
                    {
                      num: 1,
                      content: (
                        <>
                          <span style={{ color: palette.muted }}># </span>
                          <span style={{ color: palette.accent, textDecoration: 'underline' }}>
                            [[.mindforge/settings.json]]
                          </span>
                        </>
                      ),
                    },
                    {
                      num: 2,
                      active: true,
                      content: (
                        <>
                          <span style={{ color: '#C084FC' }}>def</span>{' '}
                          <span style={{ color: '#60A5FA' }}>forge</span>(items:{' '}
                          <span style={{ color: '#2DD4BF' }}>list</span>):{' '}
                          <span style={{ color: '#C084FC' }}>return</span>{' '}
                          <span style={{ color: '#38BDF8' }}>len</span>(items)
                          <span
                            className="ml-0.5 inline-block align-middle"
                            style={{
                              width: settings.caretKind === 'block' ? '0.6em' : '2px',
                              height: '1.15em',
                              backgroundColor: palette.accent,
                              opacity: settings.caretKind === 'block' ? 0.5 : 1,
                            }}
                          />
                        </>
                      ),
                    },
                  ].map((ln) => (
                    <div
                      key={ln.num}
                      className="flex items-center rounded-sm px-1.5"
                      style={{
                        backgroundColor:
                          ln.active && settings.highlightActiveLine
                            ? hexWithAlpha(palette.surface, 0.55)
                            : 'transparent',
                      }}
                    >
                      {settings.showLineNumbers && (
                        <span
                          className="mr-3.5 w-4 shrink-0 text-right text-[11px] tabular-nums select-none"
                          style={{ color: ln.active ? palette.accent : hexWithAlpha(palette.muted, 0.45) }}
                        >
                          {ln.num}
                        </span>
                      )}
                      <span className="whitespace-pre">{ln.content}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Theme Visual Grid */}
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold" style={{ color: palette.text }}>
                    Theme
                  </span>
                  {!packActive && (
                    <button
                      type="button"
                      onClick={onOpenMarketplace}
                      className="flex cursor-pointer items-center gap-1 text-[11px] font-medium hover:underline"
                      style={{ color: palette.accent }}
                    >
                      <Package className="h-3 w-3" />
                      +4 Packs
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {availableThemes.map((kind) => {
                    const p = getThemePalette(kind);
                    const active = settings.themeKind === kind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            themeKind: kind,
                            accentOverrides: { accent: null, text: null },
                          })
                        }
                        className="group flex cursor-pointer flex-col overflow-hidden rounded-xl text-left transition-transform duration-150 hover:-translate-y-0.5"
                        style={{
                          backgroundColor: p.bg,
                          border: `1.5px solid ${active ? p.accent : hexWithAlpha(p.border, 0.65)}`,
                        }}
                      >
                        <div className="flex h-10 w-full" style={{ borderBottom: `1px solid ${hexWithAlpha(p.border, 0.45)}` }}>
                          <div className="w-5 shrink-0 space-y-1 p-1.5" style={{ backgroundColor: p.sidebarBg }}>
                            <div className="h-1 w-2.5 rounded-xs" style={{ backgroundColor: p.accent }} />
                            <div className="h-1 w-2 rounded-xs opacity-40" style={{ backgroundColor: p.muted }} />
                          </div>
                          <div className="flex-1 space-y-1.5 p-2">
                            <div className="flex gap-1">
                              <span className="h-1.5 w-4 rounded-xs" style={{ backgroundColor: p.accent }} />
                              <span className="h-1.5 w-7 rounded-xs opacity-65" style={{ backgroundColor: p.text }} />
                            </div>
                            <div className="flex gap-1 pl-1.5">
                              <span className="h-1.5 w-6 rounded-xs" style={{ backgroundColor: p.highlight }} />
                              <span className="h-1.5 w-4 rounded-xs opacity-40" style={{ backgroundColor: p.muted }} />
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between px-2.5 py-1.5">
                          <span className="truncate text-[11px] font-medium" style={{ color: p.text }}>
                            {p.displayName}
                          </span>
                          {active && <Check className="h-3 w-3 shrink-0" style={{ color: p.accent }} />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accent Swatches */}
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-semibold" style={{ color: palette.text }}>
                  Accent
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {PALETTE_SWATCHES.map((s) => {
                    const selected = settings.accentOverrides.accent === s.hex;
                    return (
                      <button
                        key={s.hex}
                        type="button"
                        data-tooltip={s.name}
                        onClick={() =>
                          onUpdateSettings({
                            accentOverrides: { ...settings.accentOverrides, accent: s.hex },
                          })
                        }
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110"
                        style={{
                          backgroundColor: s.hex,
                          boxShadow: selected ? `0 0 0 2px ${palette.bg}, 0 0 0 3.5px ${s.hex}` : 'none',
                        }}
                      >
                        {selected && <Check className="h-3 w-3 text-white" />}
                      </button>
                    );
                  })}
                  {settings.accentOverrides.accent && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ accentOverrides: { accent: null, text: null } })}
                      data-tooltip="Reset accent"
                      className="cursor-pointer rounded-full p-1 opacity-70 hover:opacity-100"
                      style={{ color: palette.muted }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Caret Visual Grid */}
              <div>
                <span className="mb-2.5 block text-xs font-semibold" style={{ color: palette.text }}>
                  Caret
                </span>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                  {CARET_PRESETS.map((c) => {
                    const active = settings.caretKind === c.id;
                    const swatch = c.color ?? palette.accent;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onUpdateSettings({ caretKind: c.id })}
                        className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl py-2.5 text-[11px] font-medium transition-colors"
                        style={{
                          backgroundColor: active
                            ? hexWithAlpha(palette.accent, 0.14)
                            : hexWithAlpha(palette.surface, 0.55),
                          border: `1px solid ${active ? palette.accent : 'transparent'}`,
                          color: active ? palette.accent : palette.text,
                        }}
                      >
                        <div className="flex h-4 items-center justify-center">
                          {c.id === 'block' ? (
                            <span
                              className="h-3.5 w-2 rounded-[1px]"
                              style={{ backgroundColor: hexWithAlpha(swatch, 0.4), border: `1.5px solid ${swatch}` }}
                            />
                          ) : c.id === 'underline' ? (
                            <span className="mt-3 h-[2.5px] w-3 rounded-full" style={{ backgroundColor: swatch }} />
                          ) : (
                            <span
                              className="h-3.5 w-[2px] rounded-full"
                              style={{ backgroundColor: swatch, boxShadow: `0 0 6px ${swatch}` }}
                            />
                          )}
                        </div>
                        <span>{c.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Audio + Status Bar Customization Strip */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div
                  className="rounded-xl p-3.5"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold" style={{ color: palette.text }}>
                    <Volume2 className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                    <span>Key Sound</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SOUND_PROFILES.map((sp) => {
                      const active = settings.soundProfile === sp.id;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() => {
                            onUpdateSettings({ soundProfile: sp.id });
                            if (sp.id !== 'off') soundEngine.play(sp.id);
                          }}
                          className="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition-colors"
                          style={{
                            backgroundColor: active ? palette.accent : hexWithAlpha(palette.bg, 0.7),
                            color: active ? palette.bg : palette.muted,
                          }}
                        >
                          {sp.id}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="space-y-3 rounded-xl p-3.5"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold" style={{ color: palette.text }}>
                      Status Bar
                    </span>
                    <Switch
                      checked={settings.lunaline.enabled}
                      accent={palette.accent}
                      surface={palette.bg}
                      border={palette.border}
                      onChange={(next) =>
                        onUpdateSettings({ lunaline: { ...settings.lunaline, enabled: next } })
                      }
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['pill', 'powerline', 'floating', 'minimal'] as LunaStyle[]).map((st) => {
                      const active = settings.lunaline.style === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ lunaline: { ...settings.lunaline, style: st } })
                          }
                          className="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition-colors"
                          style={{
                            backgroundColor: active ? palette.accent : hexWithAlpha(palette.bg, 0.7),
                            color: active ? palette.bg : palette.muted,
                          }}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([
                      { id: 'dynamic', label: 'Dynamic' },
                      { id: 'theme_accent', label: 'Accent' },
                      { id: 'monochrome', label: 'Mono' },
                    ] as Array<{ id: LunaColorMode; label: string }>).map((cm) => {
                      const active = settings.lunaline.colorMode === cm.id;
                      return (
                        <button
                          key={cm.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ lunaline: { ...settings.lunaline, colorMode: cm.id } })
                          }
                          className="cursor-pointer rounded-lg px-2 py-0.5 text-[10.5px] font-medium transition-colors"
                          style={{
                            backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : hexWithAlpha(palette.bg, 0.55),
                            color: active ? palette.accent : palette.muted,
                          }}
                        >
                          {cm.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Status Bar Segments */}
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'showCursorPos', label: 'Ln : Col' },
                    { key: 'showProgress', label: 'Scroll %' },
                    { key: 'showWordCount', label: 'Word Count' },
                  ] as const
                ).map((seg) => (
                  <div
                    key={seg.key}
                    className="flex items-center justify-between rounded-xl px-3.5 py-2.5"
                    style={{ backgroundColor: hexWithAlpha(palette.surface, 0.35) }}
                  >
                    <span className="text-xs font-medium">{seg.label}</span>
                    <Switch
                      checked={settings.lunaline[seg.key]}
                      accent={palette.accent}
                      surface={palette.bg}
                      border={palette.border}
                      onChange={(next) =>
                        onUpdateSettings({
                          lunaline: { ...settings.lunaline, [seg.key]: next },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {/* TAB 2: EDITOR (Zero-prose instrument deck — every part customizable) */}
          {tab === 'editor' && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Input Mode */}
                <div
                  className="flex items-center justify-between rounded-xl px-4 py-3"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-medium">Mode</span>
                  <div className="flex gap-1">
                    {(['vim', 'hybrid'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onUpdateSettings({ editorInputMode: m })}
                        className="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize"
                        style={{
                          backgroundColor: settings.editorInputMode === m ? palette.accent : hexWithAlpha(palette.bg, 0.65),
                          color: settings.editorInputMode === m ? palette.bg : palette.muted,
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Neovim Leader Key */}
                <div
                  className="flex items-center justify-between rounded-xl px-4 py-3"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-medium">Leader Key</span>
                  <div className="flex gap-1">
                    {[
                      { val: ' ', label: 'Space' },
                      { val: ',', label: ',' },
                      { val: '\\', label: '\\' },
                    ].map((lk) => (
                      <button
                        key={lk.val}
                        type="button"
                        onClick={() => onUpdateSettings({ leaderKey: lk.val })}
                        className="cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium"
                        style={{
                          backgroundColor: settings.leaderKey === lk.val ? palette.accent : hexWithAlpha(palette.bg, 0.65),
                          color: settings.leaderKey === lk.val ? palette.bg : palette.muted,
                        }}
                      >
                        {lk.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* SQL Dialect */}
                <div
                  className="flex items-center justify-between rounded-xl px-4 py-3"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-medium">SQL</span>
                  <div className="flex gap-1">
                    {(['postgresql', 'mysql', 'sqlite'] as SqlDialect[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => onUpdateSettings({ sqlDialect: d })}
                        className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium"
                        style={{
                          backgroundColor: settings.sqlDialect === d ? palette.accent : hexWithAlpha(palette.bg, 0.65),
                          color: settings.sqlDialect === d ? palette.bg : palette.muted,
                        }}
                      >
                        {d === 'postgresql' ? 'PG' : d === 'mysql' ? 'MySQL' : 'SQLite'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Font Family */}
                <div
                  className="flex items-center justify-between rounded-xl px-4 py-3"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-medium">Font</span>
                  <div className="flex gap-1">
                    {(['JetBrains Mono', 'Fira Code', 'Victor Mono'] as EditorFont[]).map((font) => (
                      <button
                        key={font}
                        type="button"
                        onClick={() => onUpdateSettings({ fontFamily: font })}
                        className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium"
                        style={{
                          fontFamily: `"${font}", monospace`,
                          backgroundColor: settings.fontFamily === font ? palette.accent : hexWithAlpha(palette.bg, 0.65),
                          color: settings.fontFamily === font ? palette.bg : palette.muted,
                        }}
                      >
                        {font.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tab Size */}
                <div
                  className="flex items-center justify-between rounded-xl px-4 py-3"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-medium">Spaces</span>
                  <div className="flex gap-1">
                    {[2, 4, 8].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => onUpdateSettings({ tabSize: sp })}
                        className="cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums"
                        style={{
                          backgroundColor: settings.tabSize === sp ? palette.accent : hexWithAlpha(palette.bg, 0.65),
                          color: settings.tabSize === sp ? palette.bg : palette.muted,
                        }}
                      >
                        {sp}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sidebar Width */}
                <div
                  className="flex items-center justify-between rounded-xl px-4 py-3"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-medium">Sidebar Width</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ sidebarWidth: Math.max(180, settings.sidebarWidth - 20) })}
                      className="cursor-pointer rounded-lg p-1"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-11 text-center font-mono text-xs font-semibold tabular-nums" style={{ color: palette.accent }}>
                      {settings.sidebarWidth}px
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ sidebarWidth: Math.min(420, settings.sidebarWidth + 20) })}
                      className="cursor-pointer rounded-lg p-1"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Font Size */}
                <div
                  className="flex items-center justify-between rounded-xl px-4 py-3"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-medium">Size</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ fontSize: Math.max(11, settings.fontSize - 1) })}
                      className="cursor-pointer rounded-lg p-1"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-10 text-center font-mono text-xs font-semibold tabular-nums" style={{ color: palette.accent }}>
                      {settings.fontSize}px
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ fontSize: Math.min(22, settings.fontSize + 1) })}
                      className="cursor-pointer rounded-lg p-1"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Zoom */}
                <div
                  className="flex items-center justify-between rounded-xl px-4 py-3"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-medium">Zoom</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          zoomLevel: Math.max(0.7, Math.round((settings.zoomLevel - 0.1) * 10) / 10),
                        })
                      }
                      className="cursor-pointer rounded-lg p-1"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ zoomLevel: 1 })}
                      className="w-11 cursor-pointer text-center font-mono text-xs font-semibold tabular-nums"
                      style={{ color: palette.accent }}
                    >
                      {Math.round(settings.zoomLevel * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          zoomLevel: Math.min(2.0, Math.round((settings.zoomLevel + 0.1) * 10) / 10),
                        })
                      }
                      className="cursor-pointer rounded-lg p-1"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Clean 2-Column Toggle Matrix */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    { key: 'showLineNumbers', label: 'Line Numbers' },
                    { key: 'relativeLineNumbers', label: 'Relative Numbers' },
                    { key: 'highlightActiveLine', label: 'Active Line' },
                    { key: 'wordWrap', label: 'Word Wrap' },
                    { key: 'wikilinksInComments', label: 'Comment Wikilinks' },
                    { key: 'inlineMode', label: 'Inline Markdown' },
                    { key: 'caretBlink', label: 'Caret Blink' },
                    { key: 'caretAnimations', label: 'Caret Effects' },
                    { key: 'showCmdHud', label: 'Vim Key HUD' },
                    { key: 'sidebarOpen', label: 'Explorer Sidebar' },
                  ] as Array<{ key: keyof AppSettings; label: string }>
                ).map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between rounded-xl px-4 py-2.5"
                    style={{ backgroundColor: hexWithAlpha(palette.surface, 0.35) }}
                  >
                    <span className="text-xs font-medium" style={{ color: palette.text }}>
                      {item.label}
                    </span>
                    <Switch
                      checked={Boolean(settings[item.key])}
                      accent={palette.accent}
                      surface={palette.bg}
                      border={palette.border}
                      onChange={(next) => onUpdateSettings({ [item.key]: next } as Partial<AppSettings>)}
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {/* TAB 3: KEYS (Clean Compact Shortcut Recorder) */}
          {tab === 'keys' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div
                  className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.55) }}
                >
                  <Search className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                  <input
                    value={kbFilter}
                    onChange={(e) => setKbFilter(e.target.value)}
                    placeholder="Filter shortcuts..."
                    className="w-full bg-transparent text-xs outline-none"
                    style={{ color: palette.text }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings({ keybindings: DEFAULT_KEYBINDINGS });
                    onStatusToast?.('Shortcuts reset');
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.55), color: palette.muted }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              </div>

              <div className="space-y-1">
                {filteredKeybindings.map((kb) => {
                  const isRecording = recordingId === kb.id;
                  return (
                    <div
                      key={kb.id}
                      className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
                      style={{
                        backgroundColor: isRecording
                          ? hexWithAlpha(palette.accent, 0.1)
                          : hexWithAlpha(palette.surface, 0.35),
                      }}
                    >
                      <span className="text-xs font-medium" style={{ color: palette.text }}>
                        {kb.label}
                      </span>

                      {isRecording ? (
                        <div className="flex items-center gap-2">
                          <span
                            className="font-mono text-[11px] font-semibold"
                            style={{ color: conflictBinding ? '#F59E0B' : palette.accent }}
                          >
                            {pendingCombo ? formatKeyComboDisplay(pendingCombo) : 'Press keys...'}
                          </span>
                          {conflictBinding && (
                            <span className="flex items-center gap-1 text-[11px] text-amber-400">
                              <AlertTriangle className="h-3 w-3" />
                              Used by {conflictBinding.label}
                            </span>
                          )}
                          {pendingCombo && (
                            <button
                              type="button"
                              onClick={() => commitRecordedKeybinding(Boolean(conflictBinding))}
                              className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-semibold"
                              style={{ backgroundColor: palette.accent, color: palette.bg }}
                            >
                              {conflictBinding ? 'Swap' : 'Save'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRecordingId(null);
                              setPendingCombo('');
                              setConflictBinding(null);
                            }}
                            className="cursor-pointer p-0.5"
                            style={{ color: palette.muted }}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setRecordingId(kb.id);
                            setPendingCombo('');
                            setConflictBinding(null);
                          }}
                          className="cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium transition-colors"
                          style={{
                            backgroundColor: hexWithAlpha(palette.bg, 0.75),
                            color: kb.keys ? palette.accent : palette.muted,
                          }}
                        >
                          {kb.keys ? formatKeyComboDisplay(kb.keys) : 'Unbound'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: HIDE / EXCLUSIONS (Hide from Explorer, Search, Graph & Agent) */}
          {tab === 'exclusions' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  Hidden from Explorer, Search, Graph & Agent
                </span>
                <span className="font-mono text-xs tabular-nums" style={{ color: palette.accent }}>
                  {excludedStats.hiddenFiles + excludedStats.hiddenFolders} hidden
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {PRESET_EXCLUDE_PATTERNS.map((preset) => {
                  const active = (settings.excludePatterns ?? []).some(
                    (p) => p.toLowerCase() === preset.pattern.toLowerCase()
                  );
                  return (
                    <button
                      key={preset.pattern}
                      type="button"
                      onClick={() => toggleExcludePattern(preset.pattern)}
                      className="flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-xs transition-colors"
                      style={{
                        backgroundColor: active
                          ? hexWithAlpha(palette.accent, 0.16)
                          : hexWithAlpha(palette.surface, 0.45),
                        color: active ? palette.accent : palette.muted,
                        border: `1px solid ${active ? palette.accent : 'transparent'}`,
                      }}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{preset.pattern}</span>
                    </button>
                  );
                })}
              </div>

              {/* Custom Patterns */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addCustomExcludePattern();
                }}
                className="flex items-center gap-2"
              >
                <input
                  value={customExcludeDraft}
                  onChange={(e) => setCustomExcludeDraft(e.target.value)}
                  placeholder="Add pattern (e.g. *.log, .cache, coverage)"
                  className="flex-1 rounded-xl px-3.5 py-2 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.55),
                    color: palette.text,
                  }}
                />
                <button
                  type="submit"
                  className="cursor-pointer rounded-xl px-3.5 py-2 text-xs font-semibold"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ excludePatterns: DEFAULT_EXCLUDE_PATTERNS })}
                  className="cursor-pointer rounded-xl px-3 py-2 text-xs"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.55), color: palette.muted }}
                >
                  Defaults
                </button>
              </form>

              {(settings.excludePatterns ?? []).some(
                (p) => !PRESET_EXCLUDE_PATTERNS.some((pr) => pr.pattern.toLowerCase() === p.toLowerCase())
              ) && (
                <div className="flex flex-wrap gap-1.5">
                  {(settings.excludePatterns ?? [])
                    .filter((p) => !PRESET_EXCLUDE_PATTERNS.some((pr) => pr.pattern.toLowerCase() === p.toLowerCase()))
                    .map((custom) => (
                      <button
                        key={custom}
                        type="button"
                        onClick={() => toggleExcludePattern(custom)}
                        className="flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs"
                        style={{
                          backgroundColor: hexWithAlpha(palette.accent, 0.14),
                          color: palette.accent,
                        }}
                      >
                        <span>{custom}</span>
                        <X className="h-3 w-3" />
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: SYNC (settings.json · init.lua · VS Code Import · Releases) */}
          {tab === 'sync' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {/* settings.json in Editor */}
                <div
                  className="flex flex-col justify-between gap-3 rounded-xl p-4"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="font-mono text-xs font-semibold">settings.json</span>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={onOpenSettingsJson}
                      className="cursor-pointer rounded-lg px-3 py-1.5 text-left text-xs font-semibold"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      Open in Editor
                    </button>
                    <button
                      type="button"
                      onClick={onSyncSettingsToJson}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-left text-xs font-medium"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                    >
                      <RefreshCw className="h-3 w-3" />
                      Sync from UI
                    </button>
                  </div>
                </div>

                {/* Neovim init.lua */}
                <div
                  className="flex flex-col justify-between gap-3 rounded-xl p-4"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="font-mono text-xs font-semibold">init.lua</span>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={onOpenInitLua}
                      className="cursor-pointer rounded-lg px-3 py-1.5 text-left text-xs font-medium"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                    >
                      Open in Editor
                    </button>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => nvimLuaFileRef.current?.click()}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium"
                        style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                      >
                        <Upload className="h-3 w-3" />
                        Import
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasteMode(pasteMode === 'lua' ? 'none' : 'lua');
                          setPasteDraft('');
                        }}
                        className="cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px]"
                        style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.muted }}
                      >
                        Paste
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={onSyncSettingsToLua}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-left text-[11px] font-medium"
                      style={{ backgroundColor: hexWithAlpha(palette.bg, 0.55), color: palette.muted }}
                    >
                      <RefreshCw className="h-3 w-3" />
                      Write UI → Lua
                    </button>
                  </div>
                </div>

                {/* VS Code Import */}
                <div
                  className="flex flex-col justify-between gap-3 rounded-xl p-4"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <span className="text-xs font-semibold">VS Code Import</span>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => vscodeSettingsFileRef.current?.click()}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium"
                        style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                      >
                        <Upload className="h-3 w-3" />
                        settings
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasteMode(pasteMode === 'settings' ? 'none' : 'settings');
                          setPasteDraft('');
                        }}
                        className="cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px]"
                        style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.muted }}
                      >
                        Paste
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => vscodeKeysFileRef.current?.click()}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium"
                        style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                      >
                        <Upload className="h-3 w-3" />
                        keys
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasteMode(pasteMode === 'keys' ? 'none' : 'keys');
                          setPasteDraft('');
                        }}
                        className="cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px]"
                        style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.muted }}
                      >
                        Paste
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Workspace & Desktop Updates Action Strip */}
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3"
                style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenUpdateWizard}
                    className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Updates & macOS Installer
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSettingsDocs}
                    className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
                    style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    All Keys Docs
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onExportVault}
                    className="flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
                    style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                  >
                    <Download className="h-3 w-3" />
                    Backup
                  </button>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
                    style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7), color: palette.text }}
                  >
                    <Upload className="h-3 w-3" />
                    Files
                  </button>
                  <button
                    type="button"
                    onClick={onResetVault}
                    className="cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-rose-400"
                    style={{ backgroundColor: hexWithAlpha('#F43F5E', 0.12) }}
                  >
                    Reset
                  </button>
                </div>
              </div>

              {importNote && (
                <div
                  className="flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: importNote.ok ? hexWithAlpha('#10B981', 0.12) : hexWithAlpha('#F43F5E', 0.12),
                    color: importNote.ok ? '#34D399' : '#FB7185',
                  }}
                >
                  <span>{importNote.msg}</span>
                  <button type="button" onClick={() => setImportNote(null)} className="cursor-pointer">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {pasteMode !== 'none' && (
                <div
                  className="space-y-2 rounded-xl p-3.5"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.45) }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-medium">
                      {pasteMode === 'settings'
                        ? 'VS Code settings.json'
                        : pasteMode === 'keys'
                        ? 'VS Code keybindings.json'
                        : 'Neovim init.lua'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPasteMode('none')}
                      className="cursor-pointer"
                      style={{ color: palette.muted }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <textarea
                    value={pasteDraft}
                    onChange={(e) => setPasteDraft(e.target.value)}
                    rows={6}
                    spellCheck={false}
                    placeholder={
                      pasteMode === 'settings'
                        ? '{ "editor.fontSize": 15, "workbench.colorTheme": "Dracula" }'
                        : pasteMode === 'keys'
                        ? '[ { "key": "ctrl+shift+p", "command": "workbench.action.showCommands" } ]'
                        : 'vim.cmd.colorscheme("tokyonight")\nvim.opt.relativenumber = true\nvim.opt.tabstop = 2'
                    }
                    className="w-full resize-none rounded-lg p-3 font-mono text-xs outline-none"
                    style={{ backgroundColor: palette.bg, color: palette.text }}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (pasteMode === 'settings') applyVsCodeSettingsText(pasteDraft);
                        else if (pasteMode === 'keys') applyVsCodeKeybindingsText(pasteDraft);
                        else if (pasteDraft.trim()) {
                          onImportInitLuaSource(pasteDraft);
                          setImportNote({ ok: true, msg: 'Applied Neovim init.lua configuration' });
                        }
                        setPasteMode('none');
                      }}
                      className="cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      Import & Apply
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
