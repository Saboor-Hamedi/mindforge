import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Braces,
  Check,
  Database,
  Download,
  EyeOff,
  FileCode2,
  HardDrive,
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
  AppDataIndexSnapshot,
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
import { DatabaseSettingsPanel } from './DatabaseSettingsPanel';
import {
  CORE_THEME_KINDS,
  getThemeMetadata,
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
  | 'databases'
  | 'exclusions'
  | 'keybindings'
  | 'vscode'
  | 'lua'
  | 'carets'
  | 'sounds'
  | 'lunaline'
  | 'workspace';

type StudioTab = 'look' | 'editor' | 'databases' | 'keys' | 'exclusions' | 'sync';

function mapSectionToTab(s?: SettingsSection): StudioTab {
  if (!s) return 'look';
  if (s === 'appearance' || s === 'carets' || s === 'sounds' || s === 'lunaline') return 'look';
  if (s === 'editor') return 'editor';
  if (s === 'databases') return 'databases';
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
  appDataIndex?: AppDataIndexSnapshot | null;
  initialSection?: SettingsSection;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSyncSettingsToLua: () => void;
  onOpenInitLua: () => void;
  onOpenSettingsJson: () => void;
  onSyncSettingsToJson: () => void;
  onImportInitLuaSource: (luaSource: string) => void;
  onOpenSettingsDocs: () => void;
  onReindexAppData?: () => void;
  onCreatePythonDbScript?: (path: string, content: string) => void;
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
    className="relative inline-flex h-[18px] w-[32px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150"
    style={{
      backgroundColor: checked ? accent : hexWithAlpha(surface, 0.9),
      border: `1px solid ${checked ? accent : hexWithAlpha(border, 0.65)}`,
    }}
  >
    <span
      className="inline-block h-3 w-3 rounded-full bg-white transition-transform duration-150"
      style={{ transform: checked ? 'translateX(15px)' : 'translateX(2px)' }}
    />
  </button>
);

const PrefRow: React.FC<{
  label: string;
  hint?: string;
  border: string;
  text: string;
  muted: string;
  children: React.ReactNode;
}> = ({ label, hint, border, text, muted, children }) => (
  <div
    className="flex items-center justify-between gap-6 py-3"
    style={{ borderBottom: `1px solid ${hexWithAlpha(border, 0.22)}` }}
  >
    <div className="min-w-0">
      <div className="text-[12.5px] font-medium leading-snug" style={{ color: text }}>
        {label}
      </div>
      {hint && (
        <div className="mt-0.5 text-[11px] leading-snug" style={{ color: hexWithAlpha(muted, 0.8) }}>
          {hint}
        </div>
      )}
    </div>
    <div className="flex shrink-0 items-center gap-2">{children}</div>
  </div>
);

const GroupHeading: React.FC<{ label: string; muted: string }> = ({ label, muted }) => (
  <div
    className="pt-6 pb-1.5 text-[10px] font-semibold tracking-[0.09em] uppercase"
    style={{ color: hexWithAlpha(muted, 0.72) }}
  >
    {label}
  </div>
);

function Segmented<T extends string | number>({
  value,
  options,
  palette,
  mono,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string; fontFamily?: string }>;
  palette: ThemePalette;
  mono?: boolean;
  onChange: (next: T) => void;
}) {
  return (
    <div
      className="inline-flex items-center rounded-md p-0.5"
      style={{
        backgroundColor: hexWithAlpha(palette.surface, 0.72),
        border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
      }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer rounded-[4px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
              mono ? 'font-mono tabular-nums' : ''
            }`}
            style={{
              fontFamily: opt.fontFamily,
              backgroundColor: active ? palette.bg : 'transparent',
              color: active ? palette.text : palette.muted,
              boxShadow: active ? `0 0 0 1px ${hexWithAlpha(palette.border, 0.45)}` : 'none',
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

const Stepper: React.FC<{
  display: string;
  onDec: () => void;
  onInc: () => void;
  onReset?: () => void;
  palette: ThemePalette;
}> = ({ display, onDec, onInc, onReset, palette }) => (
  <div
    className="inline-flex items-center rounded-md"
    style={{
      backgroundColor: hexWithAlpha(palette.surface, 0.72),
      border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
    }}
  >
    <button
      type="button"
      onClick={onDec}
      className="flex h-6 w-6 cursor-pointer items-center justify-center opacity-70 transition-opacity hover:opacity-100"
      style={{ color: palette.text }}
    >
      <Minus className="h-3 w-3" />
    </button>
    <button
      type="button"
      onClick={onReset}
      disabled={!onReset}
      className={`min-w-[46px] px-1 text-center font-mono text-[11px] font-medium tabular-nums ${
        onReset ? 'cursor-pointer hover:underline' : 'cursor-default'
      }`}
      style={{
        color: palette.text,
        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
        borderRight: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
      }}
    >
      {display}
    </button>
    <button
      type="button"
      onClick={onInc}
      className="flex h-6 w-6 cursor-pointer items-center justify-center opacity-70 transition-opacity hover:opacity-100"
      style={{ color: palette.text }}
    >
      <Plus className="h-3 w-3" />
    </button>
  </div>
);

export const SettingsStudio: React.FC<SettingsStudioProps> = ({
  settings,
  palette,
  allNodes = [],
  appDataIndex = null,
  initialSection,
  onUpdateSettings,
  onSyncSettingsToLua,
  onOpenInitLua,
  onOpenSettingsJson,
  onSyncSettingsToJson,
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
  const searchRef = useRef<HTMLInputElement | null>(null);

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
    const onGlobalEsc = (e: KeyboardEvent) => {
      if (recordingId) return;
      if (e.key === 'Escape') {
        if (quickSearch) {
          setQuickSearch('');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onGlobalEsc);
    return () => window.removeEventListener('keydown', onGlobalEsc);
  }, [recordingId, quickSearch, onClose]);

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

  const [themeToneFilter, setThemeToneFilter] = useState<'all' | 'dark' | 'light'>('all');

  const availableThemes = useMemo(
    () => (packActive ? [...CORE_THEME_KINDS, ...PACK_THEME_KINDS] : CORE_THEME_KINDS),
    [packActive]
  );

  const filteredThemes = useMemo(() => {
    if (themeToneFilter === 'all') return availableThemes;
    return availableThemes.filter((kind) => {
      const p = getThemePalette(kind);
      return themeToneFilter === 'dark' ? !p.isLight : p.isLight;
    });
  }, [availableThemes, themeToneFilter]);

  const navItems: Array<{ id: StudioTab; label: string; subtitle: string; icon: React.ReactNode }> = [
    {
      id: 'look',
      label: 'Appearance',
      subtitle: 'Color themes, accent, caret physics, audio, and status bar',
      icon: <Palette className="h-3.5 w-3.5" />,
    },
    {
      id: 'editor',
      label: 'Editor',
      subtitle: 'Typography, modal editing, indentation, and viewport chrome',
      icon: <Sliders className="h-3.5 w-3.5" />,
    },
    {
      id: 'databases',
      label: 'Databases',
      subtitle: 'PostgreSQL, MariaDB, MySQL, and SQLite connections, URIs, and schemas',
      icon: <Database className="h-3.5 w-3.5" />,
    },
    {
      id: 'keys',
      label: 'Shortcuts',
      subtitle: 'Record custom keybindings with live conflict detection',
      icon: <Keyboard className="h-3.5 w-3.5" />,
    },
    {
      id: 'exclusions',
      label: 'Exclusions',
      subtitle: 'Glob patterns hidden across Explorer, Search, and Graph',
      icon: <EyeOff className="h-3.5 w-3.5" />,
    },
    {
      id: 'sync',
      label: 'Config & Sync',
      subtitle: 'AppData docs index, settings.json, Neovim init.lua, VS Code import, and backups',
      icon: <FileCode2 className="h-3.5 w-3.5" />,
    },
  ];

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

  const quickSearchMatches = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return [];
    type QuickItem = {
      id: string;
      label: string;
      sectionLabel: string;
      keywords: string;
      toggleValue?: boolean;
      onAction: () => void;
      actionText?: string;
    };
    const items: QuickItem[] = [
      {
        id: 'theme',
        label: `Color Theme (${getThemePalette(settings.themeKind).displayName})`,
        sectionLabel: 'Appearance',
        keywords: 'theme color palette dark light accent tokyonight dracula ayu nord gruvbox',
        onAction: () => {
          setTab('look');
          setQuickSearch('');
        },
        actionText: 'Jump',
      },
      {
        id: 'caret',
        label: `Caret Style (${settings.caretKind})`,
        sectionLabel: 'Appearance',
        keywords: 'caret cursor block beam neon blink rainbow trail animation effects',
        onAction: () => {
          setTab('look');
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
        id: 'vim',
        label: 'Neovim Modal Editing',
        sectionLabel: 'Editor',
        keywords: 'vim neovim modal normal insert visual leader keymaps',
        toggleValue: settings.editorInputMode === 'vim',
        onAction: () =>
          onUpdateSettings({
            editorInputMode: settings.editorInputMode === 'vim' ? 'hybrid' : 'vim',
          }),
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
          setTab('keys');
          setKbFilter(quickSearch);
          setQuickSearch('');
        },
        actionText: 'Edit',
      },
      {
        id: 'exclusions',
        label: `Excluded Patterns (${(settings.excludePatterns ?? []).length})`,
        sectionLabel: 'Exclusions',
        keywords: 'hide exclude ignore node_modules git dist build',
        onAction: () => {
          setTab('exclusions');
          setQuickSearch('');
        },
        actionText: 'Manage',
      },
      {
        id: 'settings-json',
        label: 'Open .mindforge/settings.json',
        sectionLabel: 'Config',
        keywords: 'settings.json vscode json raw config',
        onAction: () => {
          setQuickSearch('');
          onOpenSettingsJson();
        },
        actionText: 'Open',
      },
      {
        id: 'init-lua',
        label: 'Open .mindforge/init.lua',
        sectionLabel: 'Config',
        keywords: 'init.lua lua neovim config vim.opt',
        onAction: () => {
          setQuickSearch('');
          onOpenInitLua();
        },
        actionText: 'Open',
      },
      {
        id: 'updates',
        label: 'Updates & macOS Installer',
        sectionLabel: 'Config',
        keywords: 'update release version install upgrade mac',
        onAction: () => {
          setQuickSearch('');
          onOpenUpdateWizard();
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
  }, [quickSearch, settings, onUpdateSettings, onOpenSettingsJson, onOpenInitLua, onOpenUpdateWizard]);

  const effectivePreviewSize = Math.max(11, Math.min(18, Math.round(settings.fontSize * settings.zoomLevel)));

  const subtleBtnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.surface, 0.7),
    border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
    color: palette.text,
  };

  return (
    <div
      className="flex min-h-0 flex-1 overflow-hidden rounded-xl"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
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

      {/* ── LEFT RECESSED NAVIGATION RAIL ── */}
      <aside
        className="flex w-52 shrink-0 flex-col justify-between select-none sm:w-56"
        style={{
          backgroundColor: palette.sidebarBg,
          borderRight: `1px solid ${hexWithAlpha(palette.border, 0.32)}`,
        }}
      >
        <div className="flex flex-col">
          {/* Embedded Quiet Search with top breathing room */}
          <div className="px-3 pt-5 pb-2.5">
            <div
              className="flex items-center gap-2 rounded-md px-2.5 py-1.5"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.72),
                border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0 opacity-50" style={{ color: palette.muted }} />
              <input
                ref={searchRef}
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search preferences..."
                className="w-full bg-transparent text-[11.5px] outline-none"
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
          </div>

          {/* Minimal Vertical Section Rail */}
          <nav className="mt-1 space-y-0.5 px-2">
            {navItems.map((item) => {
              const active = !quickSearch.trim() && tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setQuickSearch('');
                    setTab(item.id);
                  }}
                  className="relative flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.surface, 0.72) : 'transparent',
                    color: active ? palette.text : palette.muted,
                  }}
                >
                  {active && (
                    <span
                      className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r-full"
                      style={{ backgroundColor: palette.accent }}
                    />
                  )}
                  <span style={{ color: active ? palette.accent : palette.muted, opacity: active ? 1 : 0.7 }}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                  {item.id === 'exclusions' && (settings.excludePatterns ?? []).length > 0 && (
                    <span
                      className="ml-auto font-mono text-[10px] tabular-nums opacity-60"
                      style={{ color: palette.muted }}
                    >
                      {(settings.excludePatterns ?? []).length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Direct Config Links */}
        <div
          className="space-y-0.5 px-2 py-2.5"
          style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}
        >
          <button
            type="button"
            onClick={onOpenSettingsJson}
            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[11.5px] opacity-80 transition-opacity hover:opacity-100"
            style={{ color: palette.text }}
          >
            <Braces className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
            <span className="font-mono">settings.json</span>
          </button>
          <button
            type="button"
            onClick={onOpenInitLua}
            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[11.5px] opacity-80 transition-opacity hover:opacity-100"
            style={{ color: palette.text }}
          >
            <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: palette.highlight }} />
            <span className="font-mono">init.lua</span>
          </button>
          <div className="flex items-center gap-1 pt-1">
            <button
              type="button"
              onClick={onOpenSettingsDocs}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] opacity-70 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <BookOpen className="h-3 w-3" />
              <span>Docs</span>
            </button>
            <button
              type="button"
              onClick={onOpenUpdateWizard}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] opacity-70 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Sparkles className="h-3 w-3" />
              <span>Updates</span>
            </button>
          </div>
        </div>
      </aside>

      {/* ── RIGHT AIRY PREFERENCES STAGE ── */}
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Subtle Floating Close Control */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Settings"
          data-tooltip="Close Preferences"
          data-shortcut="Esc"
          className="absolute top-6 right-5 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md opacity-60 transition-opacity hover:opacity-100"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.5),
            color: palette.text,
          }}
        >
          <X className="h-3.5 w-3.5" />
        </button>

        <div className="mf-no-scrollbar flex-1 overflow-y-auto px-8 pt-10 pb-8 sm:px-11">
          <div className="mx-auto max-w-2xl pb-16">
            {/* LIVE SEARCH RESULTS STAGE */}
            {quickSearch.trim() ? (
              <div>
                <div
                  className="pb-4"
                  style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
                >
                  <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: palette.text }}>
                    Search results
                  </h2>
                  <p className="mt-0.5 text-[11.5px]" style={{ color: palette.muted }}>
                    {quickSearchMatches.length} matching preference
                    {quickSearchMatches.length === 1 ? '' : 's'} for &ldquo;{quickSearch}&rdquo;
                  </p>
                </div>

                {quickSearchMatches.length === 0 ? (
                  <div className="py-12 text-center text-xs" style={{ color: palette.muted }}>
                    No preferences match &ldquo;{quickSearch}&rdquo;.
                  </div>
                ) : (
                  <div>
                    {quickSearchMatches.map((item) => (
                      <PrefRow
                        key={item.id}
                        label={item.label}
                        hint={item.sectionLabel}
                        border={palette.border}
                        text={palette.text}
                        muted={palette.muted}
                      >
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
                            style={subtleBtnStyle}
                          >
                            {item.actionText ?? 'Open'}
                          </button>
                        )}
                      </PrefRow>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Crisp Section Header */}
                <header
                  className="pb-4"
                  style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
                >
                  <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: palette.text }}>
                    {activeNav.label}
                  </h2>
                  <p className="mt-0.5 text-[11.5px]" style={{ color: palette.muted }}>
                    {activeNav.subtitle}
                  </p>
                </header>

                {/* ── SECTION 1: APPEARANCE ── */}
                {tab === 'look' && (
                  <div>
                    {/* Sleek Integrated 2-Line Live Editor Preview */}
                    <div
                      className="mt-5 overflow-hidden rounded-lg"
                      style={{
                        backgroundColor: palette.sidebarBg,
                        border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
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
                            className="flex items-center rounded-xs px-1.5"
                            style={{
                              backgroundColor:
                                ln.active && settings.highlightActiveLine
                                  ? hexWithAlpha(palette.surface, 0.5)
                                  : 'transparent',
                            }}
                          >
                            {settings.showLineNumbers && (
                              <span
                                className="mr-3.5 w-4 shrink-0 text-right text-[11px] tabular-nums select-none"
                                style={{
                                  color: ln.active ? palette.accent : hexWithAlpha(palette.muted, 0.45),
                                }}
                              >
                                {ln.num}
                              </span>
                            )}
                            <span className="whitespace-pre">{ln.content}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Studio Theme Gallery */}
                    <div
                      className="py-5"
                      style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
                    >
                      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-semibold" style={{ color: palette.text }}>
                            Color theme
                          </div>
                          <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
                            Calibrated surfaces, hairline depth, and syntax harmony
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <div
                            className="flex items-center gap-0.5 rounded-lg p-0.5"
                            style={{
                              backgroundColor: palette.sidebarBg,
                              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                            }}
                          >
                            {(
                              [
                                { id: 'all' as const, label: 'All' },
                                { id: 'dark' as const, label: 'Dark' },
                                { id: 'light' as const, label: 'Light' },
                              ]
                            ).map((tab) => (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setThemeToneFilter(tab.id)}
                                className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
                                style={{
                                  backgroundColor: themeToneFilter === tab.id ? palette.surface : 'transparent',
                                  color: themeToneFilter === tab.id ? palette.text : palette.muted,
                                }}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>

                          {!packActive && (
                            <button
                              type="button"
                              onClick={onOpenMarketplace}
                              className="flex cursor-pointer items-center gap-1 text-[11px] font-medium opacity-80 transition-opacity hover:opacity-100"
                              style={{ color: palette.accent }}
                            >
                              <Package className="h-3 w-3" />
                              <span>More packs</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {filteredThemes.map((kind) => {
                          const p = getThemePalette(kind);
                          const meta = getThemeMetadata(kind);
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
                              className="group flex cursor-pointer flex-col overflow-hidden rounded-xl text-left transition-all duration-150 hover:-translate-y-0.5"
                              style={{
                                backgroundColor: p.surface,
                                border: `1px solid ${active ? p.accent : hexWithAlpha(p.border, 0.72)}`,
                                boxShadow: active
                                  ? `0 0 0 1px ${hexWithAlpha(p.accent, 0.4)}, 0 10px 24px -12px ${hexWithAlpha('#000000', 0.55)}`
                                  : `0 4px 14px -10px ${hexWithAlpha('#000000', 0.45)}`,
                              }}
                            >
                              {/* Miniature IDE Window Chrome + Live Syntax Preview */}
                              <div
                                className="w-full overflow-hidden"
                                style={{
                                  backgroundColor: p.bg,
                                  borderBottom: `1px solid ${hexWithAlpha(p.border, 0.55)}`,
                                }}
                              >
                                {/* Mini Titlebar */}
                                <div
                                  className="flex h-5 items-center justify-between px-2"
                                  style={{
                                    backgroundColor: p.sidebarBg,
                                    borderBottom: `1px solid ${hexWithAlpha(p.border, 0.4)}`,
                                  }}
                                >
                                  <div className="flex items-center gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full opacity-45" style={{ backgroundColor: p.muted }} />
                                    <span className="h-1.5 w-1.5 rounded-full opacity-45" style={{ backgroundColor: p.muted }} />
                                    <span className="h-1.5 w-1.5 rounded-full opacity-45" style={{ backgroundColor: p.muted }} />
                                  </div>
                                  <span
                                    className="font-mono text-[8.5px] opacity-75"
                                    style={{ color: p.muted }}
                                  >
                                    main.py
                                  </span>
                                  <span
                                    className="h-1 w-3 rounded-full"
                                    style={{ backgroundColor: p.accent }}
                                  />
                                </div>

                                {/* Mini Sidebar + Realistic Syntax Code Viewport */}
                                <div className="flex h-[68px] w-full">
                                  <div
                                    className="flex w-8 shrink-0 flex-col gap-1.5 px-1.5 py-2"
                                    style={{
                                      backgroundColor: p.sidebarBg,
                                      borderRight: `1px solid ${hexWithAlpha(p.border, 0.35)}`,
                                    }}
                                  >
                                    <div
                                      className="h-1 w-full rounded-full"
                                      style={{ backgroundColor: hexWithAlpha(p.accent, 0.85) }}
                                    />
                                    <div
                                      className="h-1 w-4/5 rounded-full opacity-45"
                                      style={{ backgroundColor: p.muted }}
                                    />
                                    <div
                                      className="h-1 w-3/5 rounded-full opacity-35"
                                      style={{ backgroundColor: p.muted }}
                                    />
                                    <div
                                      className="h-1 w-4/5 rounded-full opacity-30"
                                      style={{ backgroundColor: p.muted }}
                                    />
                                  </div>

                                  <div className="min-w-0 flex-1 overflow-hidden px-2.5 py-2 font-mono text-[9.5px] leading-[1.45]">
                                    <div className="truncate">
                                      <span style={{ color: p.highlight }}>def</span>{' '}
                                      <span style={{ color: p.accent }}>solve</span>
                                      <span style={{ color: p.muted }}>(</span>
                                      <span style={{ color: p.text }}>data</span>
                                      <span style={{ color: p.muted }}>):</span>
                                    </div>
                                    <div className="truncate pl-2">
                                      <span style={{ color: p.highlight }}>return</span>{' '}
                                      <span style={{ color: meta.syntaxString }}>&quot;ready&quot;</span>
                                    </div>
                                    <div className="truncate pl-2 opacity-65" style={{ color: p.muted }}>
                                      # {p.isLight ? 'light' : 'dark'} studio
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Clean Card Footer: Title, Subtitle & Palette Harmony Dots */}
                              <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className="truncate text-[12px] font-semibold"
                                      style={{ color: p.text }}
                                    >
                                      {p.displayName}
                                    </span>
                                    {active && (
                                      <Check
                                        className="h-3.5 w-3.5 shrink-0"
                                        style={{ color: p.accent }}
                                      />
                                    )}
                                  </div>
                                  <div
                                    className="mt-0.5 truncate text-[10.5px]"
                                    style={{ color: p.muted }}
                                  >
                                    {meta.tagline}
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  <span
                                    className="h-2.5 w-2.5 rounded-full"
                                    style={{
                                      backgroundColor: p.accent,
                                      boxShadow: `0 0 0 1px ${hexWithAlpha(p.border, 0.7)}`,
                                    }}
                                  />
                                  <span
                                    className="h-2.5 w-2.5 rounded-full"
                                    style={{
                                      backgroundColor: p.highlight,
                                      boxShadow: `0 0 0 1px ${hexWithAlpha(p.border, 0.7)}`,
                                    }}
                                  />
                                  <span
                                    className="h-2.5 w-2.5 rounded-full"
                                    style={{
                                      backgroundColor: meta.syntaxString,
                                      boxShadow: `0 0 0 1px ${hexWithAlpha(p.border, 0.7)}`,
                                    }}
                                  />
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Accent Swatches Row */}
                    <PrefRow
                      label="Accent color"
                      hint="Overrides highlight and active indicators"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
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
                              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110"
                              style={{
                                backgroundColor: s.hex,
                                boxShadow: selected
                                  ? `0 0 0 2px ${palette.bg}, 0 0 0 3.5px ${s.hex}`
                                  : 'none',
                              }}
                            >
                              {selected && <Check className="h-2.5 w-2.5 text-white" />}
                            </button>
                          );
                        })}
                        {settings.accentOverrides.accent && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSettings({ accentOverrides: { accent: null, text: null } })
                            }
                            data-tooltip="Reset accent"
                            className="ml-1 cursor-pointer p-1 opacity-65 hover:opacity-100"
                            style={{ color: palette.muted }}
                          >
                            <RotateCcw className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </PrefRow>

                    {/* Caret Presets */}
                    <div
                      className="py-4"
                      style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
                    >
                      <div className="mb-2.5 flex items-center justify-between">
                        <span className="text-[12.5px] font-medium" style={{ color: palette.text }}>
                          Caret style
                        </span>
                        <span className="font-mono text-[11px] capitalize" style={{ color: palette.muted }}>
                          {settings.caretKind}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                        {CARET_PRESETS.map((c) => {
                          const active = settings.caretKind === c.id;
                          const swatch = c.color ?? palette.accent;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => onUpdateSettings({ caretKind: c.id })}
                              className="flex cursor-pointer flex-col items-center gap-1 rounded-md py-2 text-[10.5px] font-medium transition-colors"
                              style={{
                                backgroundColor: active
                                  ? hexWithAlpha(palette.accent, 0.12)
                                  : hexWithAlpha(palette.surface, 0.35),
                                border: `1px solid ${
                                  active ? hexWithAlpha(palette.accent, 0.7) : hexWithAlpha(palette.border, 0.22)
                                }`,
                                color: active ? palette.text : palette.muted,
                              }}
                            >
                              <div className="flex h-3.5 items-center justify-center">
                                {c.id === 'block' ? (
                                  <span
                                    className="h-3 w-1.5 rounded-[1px]"
                                    style={{
                                      backgroundColor: hexWithAlpha(swatch, 0.4),
                                      border: `1.5px solid ${swatch}`,
                                    }}
                                  />
                                ) : c.id === 'underline' ? (
                                  <span
                                    className="mt-2.5 h-[2px] w-2.5 rounded-full"
                                    style={{ backgroundColor: swatch }}
                                  />
                                ) : (
                                  <span
                                    className="h-3 w-[2px] rounded-full"
                                    style={{ backgroundColor: swatch, boxShadow: `0 0 5px ${swatch}` }}
                                  />
                                )}
                              </div>
                              <span>{c.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <PrefRow
                      label="Caret blink"
                      hint="Subtle breathing cadence when idle"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.caretBlink}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ caretBlink: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Caret motion trail"
                      hint="GPU comet glide and tactile micro-sparks"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.caretAnimations}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ caretAnimations: next })}
                      />
                    </PrefRow>

                    {/* Keystroke Audio */}
                    <GroupHeading label="Feedback" muted={palette.muted} />
                    <PrefRow
                      label="Keystroke sound"
                      hint="Zero-latency acoustic switch profile"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <Volume2 className="mr-1 h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
                        {SOUND_PROFILES.map((sp) => {
                          const active = settings.soundProfile === sp.id;
                          return (
                            <button
                              key={sp.id}
                              type="button"
                              onClick={() => {
                                onUpdateSettings({ soundProfile: sp.id });
                                if (sp.id !== 'off') soundEngine.play(sp.id, { kind: 'type' });
                              }}
                              className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium capitalize transition-colors"
                              style={{
                                backgroundColor: active
                                  ? hexWithAlpha(palette.accent, 0.16)
                                  : 'transparent',
                                color: active ? palette.accent : palette.muted,
                                border: `1px solid ${
                                  active ? hexWithAlpha(palette.accent, 0.5) : hexWithAlpha(palette.border, 0.25)
                                }`,
                              }}
                            >
                              {sp.id}
                            </button>
                          );
                        })}
                      </div>
                    </PrefRow>

                    {/* Status Bar */}
                    <GroupHeading label="Status Bar" muted={palette.muted} />
                    <PrefRow
                      label="Show status bar"
                      hint="Bottom bar displaying mode, position, and language"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.lunaline.enabled}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) =>
                          onUpdateSettings({ lunaline: { ...settings.lunaline, enabled: next } })
                        }
                      />
                    </PrefRow>

                    {settings.lunaline.enabled && (
                      <>
                        <PrefRow
                          label="Bar geometry"
                          border={palette.border}
                          text={palette.text}
                          muted={palette.muted}
                        >
                          <Segmented<LunaStyle>
                            value={settings.lunaline.style}
                            palette={palette}
                            options={[
                              { value: 'minimal', label: 'Minimal' },
                              { value: 'floating', label: 'Floating' },
                              { value: 'pill', label: 'Pill' },
                              { value: 'powerline', label: 'Powerline' },
                            ]}
                            onChange={(st) =>
                              onUpdateSettings({ lunaline: { ...settings.lunaline, style: st } })
                            }
                          />
                        </PrefRow>

                        <PrefRow
                          label="Color tint"
                          border={palette.border}
                          text={palette.text}
                          muted={palette.muted}
                        >
                          <Segmented<LunaColorMode>
                            value={settings.lunaline.colorMode}
                            palette={palette}
                            options={[
                              { value: 'dynamic', label: 'Dynamic' },
                              { value: 'theme_accent', label: 'Accent' },
                              { value: 'monochrome', label: 'Mono' },
                            ]}
                            onChange={(cm) =>
                              onUpdateSettings({ lunaline: { ...settings.lunaline, colorMode: cm } })
                            }
                          />
                        </PrefRow>

                        <PrefRow
                          label="Visible segments"
                          border={palette.border}
                          text={palette.text}
                          muted={palette.muted}
                        >
                          <div className="flex items-center gap-1.5">
                            {(
                              [
                                { key: 'showCursorPos', label: 'Ln : Col' },
                                { key: 'showProgress', label: 'Scroll %' },
                                { key: 'showWordCount', label: 'Words' },
                              ] as const
                            ).map((seg) => {
                              const on = settings.lunaline[seg.key];
                              return (
                                <button
                                  key={seg.key}
                                  type="button"
                                  onClick={() =>
                                    onUpdateSettings({
                                      lunaline: { ...settings.lunaline, [seg.key]: !on },
                                    })
                                  }
                                  className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
                                  style={{
                                    backgroundColor: on
                                      ? hexWithAlpha(palette.accent, 0.14)
                                      : 'transparent',
                                    color: on ? palette.accent : palette.muted,
                                    border: `1px solid ${
                                      on
                                        ? hexWithAlpha(palette.accent, 0.45)
                                        : hexWithAlpha(palette.border, 0.28)
                                    }`,
                                  }}
                                >
                                  {on && <Check className="h-2.5 w-2.5" />}
                                  <span>{seg.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </PrefRow>
                      </>
                    )}
                  </div>
                )}

                {/* ── SECTION 2: EDITOR ── */}
                {tab === 'editor' && (
                  <div>
                    <GroupHeading label="Typography" muted={palette.muted} />
                    <PrefRow
                      label="Font family"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Segmented<EditorFont>
                        value={settings.fontFamily}
                        palette={palette}
                        options={[
                          { value: 'JetBrains Mono', label: 'JetBrains', fontFamily: '"JetBrains Mono", monospace' },
                          { value: 'Fira Code', label: 'Fira Code', fontFamily: '"Fira Code", monospace' },
                          { value: 'Victor Mono', label: 'Victor', fontFamily: '"Victor Mono", monospace' },
                        ]}
                        onChange={(font) => onUpdateSettings({ fontFamily: font })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Font size"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Stepper
                        display={`${settings.fontSize}px`}
                        palette={palette}
                        onDec={() => onUpdateSettings({ fontSize: Math.max(11, settings.fontSize - 1) })}
                        onInc={() => onUpdateSettings({ fontSize: Math.min(22, settings.fontSize + 1) })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Interface zoom"
                      hint="Click percentage to reset to 100%"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Stepper
                        display={`${Math.round(settings.zoomLevel * 100)}%`}
                        palette={palette}
                        onDec={() =>
                          onUpdateSettings({
                            zoomLevel: Math.max(0.7, Math.round((settings.zoomLevel - 0.1) * 10) / 10),
                          })
                        }
                        onInc={() =>
                          onUpdateSettings({
                            zoomLevel: Math.min(2.0, Math.round((settings.zoomLevel + 0.1) * 10) / 10),
                          })
                        }
                        onReset={() => onUpdateSettings({ zoomLevel: 1 })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Tab indentation"
                      hint="Spaces inserted per indent level"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Segmented<number>
                        value={settings.tabSize}
                        palette={palette}
                        mono
                        options={[
                          { value: 2, label: '2' },
                          { value: 4, label: '4' },
                          { value: 8, label: '8' },
                        ]}
                        onChange={(sp) => onUpdateSettings({ tabSize: sp })}
                      />
                    </PrefRow>

                    <GroupHeading label="Behavior" muted={palette.muted} />
                    <PrefRow
                      label="Editing mode"
                      hint="Neovim modal grammar or hybrid click-to-type"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Segmented<'vim' | 'hybrid'>
                        value={settings.editorInputMode}
                        palette={palette}
                        options={[
                          { value: 'vim', label: 'Vim' },
                          { value: 'hybrid', label: 'Hybrid' },
                        ]}
                        onChange={(m) => onUpdateSettings({ editorInputMode: m })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Leader key"
                      hint="Prefix trigger for Neovim custom mappings"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Segmented<string>
                        value={settings.leaderKey}
                        palette={palette}
                        mono
                        options={[
                          { value: ' ', label: 'Space' },
                          { value: ',', label: ',' },
                          { value: '\\', label: '\\' },
                        ]}
                        onChange={(lk) => onUpdateSettings({ leaderKey: lk })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="SQL dialect"
                      hint="Syntax completions and diagnostics engine"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Segmented<SqlDialect>
                        value={settings.sqlDialect}
                        palette={palette}
                        options={[
                          { value: 'postgresql', label: 'PostgreSQL' },
                          { value: 'mariadb', label: 'MariaDB' },
                          { value: 'mysql', label: 'MySQL' },
                          { value: 'sqlite', label: 'SQLite' },
                        ]}
                        onChange={(d) => onUpdateSettings({ sqlDialect: d })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Word wrap"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.wordWrap}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ wordWrap: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Comment wikilinks"
                      hint="Resolve [[links]] inside code comments"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.wikilinksInComments}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ wikilinksInComments: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Inline markdown"
                      hint="Render live formatted previews in markdown notes"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.inlineMode}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ inlineMode: next })}
                      />
                    </PrefRow>

                    <GroupHeading label="Interface" muted={palette.muted} />
                    <PrefRow
                      label="Line numbers"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.showLineNumbers}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ showLineNumbers: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Relative line numbers"
                      hint="Distance from active line for rapid Vim jumps"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.relativeLineNumbers}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ relativeLineNumbers: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Highlight active line"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.highlightActiveLine}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ highlightActiveLine: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Open file tabs"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.showTabs}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ showTabs: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Vim keystroke HUD"
                      hint="Display pending motion operators while typing"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.showCmdHud}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ showCmdHud: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Explorer sidebar"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={settings.sidebarOpen}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ sidebarOpen: next })}
                      />
                    </PrefRow>

                    <PrefRow
                      label="Sidebar width"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Stepper
                        display={`${settings.sidebarWidth}px`}
                        palette={palette}
                        onDec={() =>
                          onUpdateSettings({ sidebarWidth: Math.max(180, settings.sidebarWidth - 20) })
                        }
                        onInc={() =>
                          onUpdateSettings({ sidebarWidth: Math.min(420, settings.sidebarWidth + 20) })
                        }
                      />
                    </PrefRow>
                  </div>
                )}

                {/* ── SECTION 3: SHORTCUTS ── */}
                {tab === 'keys' && (
                  <div className="mt-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div
                        className="flex flex-1 items-center gap-2 rounded-md px-2.5 py-1.5"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.55),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                        }}
                      >
                        <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
                        <input
                          value={kbFilter}
                          onChange={(e) => setKbFilter(e.target.value)}
                          placeholder="Filter commands or keys..."
                          className="w-full bg-transparent text-[12px] outline-none"
                          style={{ color: palette.text }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ keybindings: DEFAULT_KEYBINDINGS });
                          onStatusToast?.('Shortcuts reset to defaults');
                        }}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11.5px] font-medium opacity-75 transition-opacity hover:opacity-100"
                        style={subtleBtnStyle}
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset</span>
                      </button>
                    </div>

                    <div>
                      {filteredKeybindings.map((kb) => {
                        const isRecording = recordingId === kb.id;
                        return (
                          <div
                            key={kb.id}
                            className="flex items-center justify-between gap-3 py-2.5"
                            style={{
                              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.2)}`,
                              backgroundColor: isRecording
                                ? hexWithAlpha(palette.accent, 0.06)
                                : 'transparent',
                            }}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate text-[12.5px] font-medium" style={{ color: palette.text }}>
                                {kb.label}
                              </span>
                              <span
                                className="text-[10.5px] opacity-55"
                                style={{ color: palette.muted }}
                              >
                                {kb.category}
                              </span>
                            </div>

                            {isRecording ? (
                              <div className="flex shrink-0 items-center gap-2">
                                <span
                                  className="font-mono text-[11px] font-semibold"
                                  style={{ color: conflictBinding ? '#F59E0B' : palette.accent }}
                                >
                                  {pendingCombo ? formatKeyComboDisplay(pendingCombo) : 'Press keys…'}
                                </span>
                                {conflictBinding && (
                                  <span className="flex items-center gap-1 text-[10.5px] text-amber-400">
                                    <AlertTriangle className="h-3 w-3" />
                                    {conflictBinding.label}
                                  </span>
                                )}
                                {pendingCombo && (
                                  <button
                                    type="button"
                                    onClick={() => commitRecordedKeybinding(Boolean(conflictBinding))}
                                    className="cursor-pointer rounded-sm px-2 py-0.5 text-[11px] font-semibold"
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
                                  className="cursor-pointer p-0.5 opacity-70 hover:opacity-100"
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
                                className="cursor-pointer rounded-md px-2 py-0.5 font-mono text-[11px] font-medium transition-colors"
                                style={{
                                  backgroundColor: hexWithAlpha(palette.surface, 0.7),
                                  border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                                  color: kb.keys ? palette.text : palette.muted,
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

                {/* ── SECTION 4: EXCLUSIONS ── */}
                {tab === 'exclusions' && (
                  <div className="mt-4">
                    <div
                      className="flex items-center justify-between pb-3 text-[11.5px]"
                      style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
                    >
                      <span style={{ color: palette.muted }}>
                        Active patterns hide matching items from Explorer, Search, and Graph.
                      </span>
                      <span className="font-mono font-medium tabular-nums" style={{ color: palette.accent }}>
                        {excludedStats.hiddenFiles + excludedStats.hiddenFolders} hidden
                      </span>
                    </div>

                    <GroupHeading label="Common Presets" muted={palette.muted} />
                    <div
                      className="flex flex-wrap gap-1.5 pb-5"
                      style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
                    >
                      {PRESET_EXCLUDE_PATTERNS.map((preset) => {
                        const active = (settings.excludePatterns ?? []).some(
                          (p) => p.toLowerCase() === preset.pattern.toLowerCase()
                        );
                        return (
                          <button
                            key={preset.pattern}
                            type="button"
                            onClick={() => toggleExcludePattern(preset.pattern)}
                            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11.5px] transition-colors"
                            style={{
                              backgroundColor: active
                                ? hexWithAlpha(palette.accent, 0.14)
                                : hexWithAlpha(palette.surface, 0.45),
                              color: active ? palette.accent : palette.muted,
                              border: `1px solid ${
                                active ? hexWithAlpha(palette.accent, 0.55) : hexWithAlpha(palette.border, 0.28)
                              }`,
                            }}
                          >
                            {active && <Check className="h-3 w-3" />}
                            <span>{preset.pattern}</span>
                          </button>
                        );
                      })}
                    </div>

                    <GroupHeading label="Custom Pattern" muted={palette.muted} />
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        addCustomExcludePattern();
                      }}
                      className="flex items-center gap-2 pt-1"
                    >
                      <input
                        value={customExcludeDraft}
                        onChange={(e) => setCustomExcludeDraft(e.target.value)}
                        placeholder="e.g. *.log, .cache, coverage"
                        className="flex-1 rounded-md px-3 py-1.5 font-mono text-[12px] outline-none"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.55),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                          color: palette.text,
                        }}
                      />
                      <button
                        type="submit"
                        className="cursor-pointer rounded-md px-3 py-1.5 text-[11.5px] font-semibold"
                        style={{ backgroundColor: palette.accent, color: palette.bg }}
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ excludePatterns: DEFAULT_EXCLUDE_PATTERNS })}
                        className="cursor-pointer rounded-md px-2.5 py-1.5 text-[11.5px] opacity-75 hover:opacity-100"
                        style={subtleBtnStyle}
                      >
                        Defaults
                      </button>
                    </form>

                    {(settings.excludePatterns ?? []).some(
                      (p) => !PRESET_EXCLUDE_PATTERNS.some((pr) => pr.pattern.toLowerCase() === p.toLowerCase())
                    ) && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {(settings.excludePatterns ?? [])
                          .filter(
                            (p) =>
                              !PRESET_EXCLUDE_PATTERNS.some(
                                (pr) => pr.pattern.toLowerCase() === p.toLowerCase()
                              )
                          )
                          .map((custom) => (
                            <button
                              key={custom}
                              type="button"
                              onClick={() => toggleExcludePattern(custom)}
                              className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px]"
                              style={{
                                backgroundColor: hexWithAlpha(palette.accent, 0.12),
                                color: palette.accent,
                                border: `1px solid ${hexWithAlpha(palette.accent, 0.35)}`,
                              }}
                            >
                              <span>{custom}</span>
                              <X className="h-2.5 w-2.5" />
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ── SECTION: DATABASES ── */}
                {tab === 'databases' && (
                  <DatabaseSettingsPanel
                    settings={settings}
                    palette={palette}
                    onUpdateSettings={onUpdateSettings}
                    onCreatePythonDbScript={onCreatePythonDbScript}
                    onStatusToast={onStatusToast}
                  />
                )}

                {/* ── SECTION 5: CONFIG & SYNC ── */}
                {tab === 'sync' && (
                  <div>
                    <GroupHeading label="AppData & AI Documentation Index" muted={palette.muted} />
                    <div
                      className="mb-3 rounded-lg p-3.5"
                      style={{
                        backgroundColor: palette.sidebarBg,
                        border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <HardDrive className="h-4 w-4" style={{ color: palette.accent }} />
                          <div>
                            <div className="text-[12.5px] font-semibold" style={{ color: palette.text }}>
                              IDE Documentation & Packages Index
                            </div>
                            <div className="font-mono text-[10.5px]" style={{ color: palette.muted }}>
                              {appDataIndex?.appDataDir ?? '~/.mindforge/appData'} · readable by AI Agent
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onReindexAppData?.();
                            onStatusToast?.('Re-indexed IDE docs, packages & databases in AppData.');
                          }}
                          className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                          style={subtleBtnStyle}
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Re-index</span>
                        </button>
                      </div>
                      {appDataIndex && (
                        <>
                          <div
                            className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4"
                          >
                            {[
                              { label: 'Doc Pages', val: appDataIndex.stats.docPages },
                              { label: 'Index Chunks', val: appDataIndex.stats.docChunks },
                              { label: 'Packages', val: appDataIndex.stats.installedPackages },
                              { label: 'Databases', val: appDataIndex.stats.databaseConnections },
                            ].map((stat) => (
                              <div
                                key={stat.label}
                                className="rounded-md px-2.5 py-2"
                                style={{
                                  backgroundColor: palette.bg,
                                  border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
                                }}
                              >
                                <div className="font-mono text-[14px] font-semibold tabular-nums" style={{ color: palette.text }}>
                                  {stat.val}
                                </div>
                                <div className="text-[10px]" style={{ color: palette.muted }}>
                                  {stat.label}
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="mt-2.5 space-y-1 font-mono text-[10px]" style={{ color: palette.muted }}>
                            <div>{appDataIndex.files.docsIndexPath}</div>
                            <div>{appDataIndex.files.packagesManifestPath}</div>
                            <div>{appDataIndex.files.databasesConfigPath}</div>
                          </div>
                        </>
                      )}
                    </div>

                    <GroupHeading label="Configuration Files" muted={palette.muted} />
                    <PrefRow
                      label=".mindforge/settings.json"
                      hint="Edit every preference directly in JSON format"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <button
                        type="button"
                        onClick={onSyncSettingsToJson}
                        className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                        style={subtleBtnStyle}
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Sync</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenSettingsJson}
                        className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold"
                        style={{ backgroundColor: palette.accent, color: palette.bg }}
                      >
                        Open
                      </button>
                    </PrefRow>

                    <PrefRow
                      label=".mindforge/init.lua"
                      hint="Live Neovim Lua options and custom keymaps"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <button
                        type="button"
                        onClick={() => nvimLuaFileRef.current?.click()}
                        className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        <Upload className="h-3 w-3" />
                        <span>Import</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasteMode(pasteMode === 'lua' ? 'none' : 'lua');
                          setPasteDraft('');
                        }}
                        className="cursor-pointer rounded-md px-2 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        Paste
                      </button>
                      <button
                        type="button"
                        onClick={onSyncSettingsToLua}
                        className="cursor-pointer rounded-md px-2 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        Write Lua
                      </button>
                      <button
                        type="button"
                        onClick={onOpenInitLua}
                        className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium"
                        style={subtleBtnStyle}
                      >
                        Open
                      </button>
                    </PrefRow>

                    <GroupHeading label="VS Code Migration" muted={palette.muted} />
                    <PrefRow
                      label="VS Code settings.json"
                      hint="Auto-maps theme, font, tabs, wrap, and editor preferences"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <button
                        type="button"
                        onClick={() => vscodeSettingsFileRef.current?.click()}
                        className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                        style={subtleBtnStyle}
                      >
                        <Upload className="h-3 w-3" />
                        <span>File</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasteMode(pasteMode === 'settings' ? 'none' : 'settings');
                          setPasteDraft('');
                        }}
                        className="cursor-pointer rounded-md px-2.5 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        Paste
                      </button>
                    </PrefRow>

                    <PrefRow
                      label="VS Code keybindings.json"
                      hint="Imports matching shortcuts safely without breaking IDE defaults"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <button
                        type="button"
                        onClick={() => vscodeKeysFileRef.current?.click()}
                        className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                        style={subtleBtnStyle}
                      >
                        <Upload className="h-3 w-3" />
                        <span>File</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasteMode(pasteMode === 'keys' ? 'none' : 'keys');
                          setPasteDraft('');
                        }}
                        className="cursor-pointer rounded-md px-2.5 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        Paste
                      </button>
                    </PrefRow>

                    {pasteMode !== 'none' && (
                      <div
                        className="my-4 rounded-lg p-3.5"
                        style={{
                          backgroundColor: palette.sidebarBg,
                          border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                        }}
                      >
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-mono text-[11.5px] font-medium">
                            {pasteMode === 'settings'
                              ? 'Paste VS Code settings.json'
                              : pasteMode === 'keys'
                                ? 'Paste VS Code keybindings.json'
                                : 'Paste Neovim init.lua'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPasteMode('none')}
                            className="cursor-pointer opacity-60 hover:opacity-100"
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
                          className="w-full resize-none rounded-md p-2.5 font-mono text-[11.5px] outline-none"
                          style={{
                            backgroundColor: palette.bg,
                            color: palette.text,
                            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                          }}
                        />
                        <div className="mt-2.5 flex justify-end">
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
                            className="cursor-pointer rounded-md px-3 py-1 text-[11.5px] font-semibold"
                            style={{ backgroundColor: palette.accent, color: palette.bg }}
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    )}

                    {importNote && (
                      <div
                        className="my-3 flex items-center justify-between rounded-md px-3 py-2 text-[11.5px] font-medium"
                        style={{
                          backgroundColor: importNote.ok
                            ? hexWithAlpha('#10B981', 0.1)
                            : hexWithAlpha('#F43F5E', 0.1),
                          border: `1px solid ${
                            importNote.ok
                              ? hexWithAlpha('#10B981', 0.3)
                              : hexWithAlpha('#F43F5E', 0.3)
                          }`,
                          color: importNote.ok ? '#34D399' : '#FB7185',
                        }}
                      >
                        <span>{importNote.msg}</span>
                        <button type="button" onClick={() => setImportNote(null)} className="cursor-pointer">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <GroupHeading label="Workspace & Releases" muted={palette.muted} />
                    <PrefRow
                      label="App updates & desktop builds"
                      hint="macOS universal installer and auto-release channel"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <button
                        type="button"
                        onClick={onOpenSettingsDocs}
                        className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        <BookOpen className="h-3 w-3" />
                        <span>Docs</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenUpdateWizard}
                        className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                        style={{
                          backgroundColor: hexWithAlpha(palette.accent, 0.14),
                          color: palette.accent,
                          border: `1px solid ${hexWithAlpha(palette.accent, 0.4)}`,
                        }}
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Updates</span>
                      </button>
                    </PrefRow>

                    <PrefRow
                      label="Workspace data"
                      hint="Export backup, import local files, or restore starter workspace"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <button
                        type="button"
                        onClick={onExportVault}
                        className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        <Download className="h-3 w-3" />
                        <span>Backup</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        <Upload className="h-3 w-3" />
                        <span>Import</span>
                      </button>
                      <button
                        type="button"
                        onClick={onResetVault}
                        className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium text-rose-400"
                        style={{
                          backgroundColor: hexWithAlpha('#F43F5E', 0.1),
                          border: `1px solid ${hexWithAlpha('#F43F5E', 0.25)}`,
                        }}
                      >
                        Reset
                      </button>
                    </PrefRow>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
