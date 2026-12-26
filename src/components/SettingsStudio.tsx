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
  KeyRound,
  Keyboard,
  Minus,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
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
import { WorkbenchSplitView } from './WorkbenchSplitView';
import { AgentProviderSettings } from '../features/agent/AgentProviderSettings';
import { hexWithAlpha } from '../data/themes';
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
  | 'agent'
  | 'exclusions'
  | 'keybindings'
  | 'vscode'
  | 'lua'
  | 'carets'
  | 'sounds'
  | 'lunaline'
  | 'workspace';

type StudioTab = 'look' | 'editor' | 'databases' | 'agent' | 'keys' | 'exclusions' | 'sync';

function mapSectionToTab(s?: SettingsSection): StudioTab {
  if (!s) return 'look';
  if (s === 'appearance' || s === 'carets' || s === 'sounds' || s === 'lunaline') return 'look';
  if (s === 'editor') return 'editor';
  if (s === 'databases') return 'databases';
  if (s === 'agent') return 'agent';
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
  sidebarWidth?: number;
  onResizeSidebarWidth?: (nextWidth: number) => void;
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
  border?: string;
  onChange: (next: boolean) => void;
}> = ({ checked, accent, surface, border, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="relative inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-full transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
    style={{
      backgroundColor: checked ? accent : hexWithAlpha(surface, 1),
      boxShadow: checked
        ? `0 0 10px ${hexWithAlpha(accent, 0.42)}, inset 0 1px 0 rgba(255,255,255,0.22)`
        : `inset 0 0 0 1.5px ${hexWithAlpha(border ?? '#94a3b8', 0.72)}`,
      outlineColor: accent,
    }}
  >
    <span
      className="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150"
      style={{ transform: checked ? 'translateX(21px)' : 'translateX(3px)' }}
    />
  </button>
);

const PrefRow: React.FC<{
  label: string;
  hint?: string;
  border?: string;
  text: string;
  muted: string;
  children: React.ReactNode;
}> = ({ label, hint, border, text, muted, children }) => (
  <div
    className="flex items-center justify-between gap-6 rounded-[6px] px-3 py-3.5 transition-colors hover:bg-white/[0.04]"
    style={{
      borderBottom: border ? `1px solid ${hexWithAlpha(border, 0.36)}` : undefined,
    }}
  >
    <div className="min-w-0">
      <div className="text-[13.5px] font-semibold leading-snug" style={{ color: text }}>
        {label}
      </div>
      {hint && (
        <div className="mt-1 text-[12px] leading-relaxed" style={{ color: muted }}>
          {hint}
        </div>
      )}
    </div>
    <div className="flex shrink-0 items-center gap-2.5">{children}</div>
  </div>
);

const GroupHeading: React.FC<{ label: string; muted: string }> = ({ label, muted }) => (
  <div className="flex items-center gap-2 pt-7 pb-2.5">
    <span
      aria-hidden="true"
      className="h-3.5 w-[3px] rounded-full"
      style={{ backgroundColor: muted }}
    />
    <span
      className="text-[11.5px] font-bold tracking-wider uppercase"
      style={{ color: muted }}
    >
      {label}
    </span>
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
      className="inline-flex items-center rounded-[6px] p-0.5"
      style={{
        backgroundColor: palette.sidebarBg,
        boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.56)}`,
      }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer rounded-[4px] px-3 py-1.5 text-[11.5px] font-semibold transition-all ${
              mono ? 'font-mono tabular-nums' : ''
            }`}
            style={{
              fontFamily: opt.fontFamily,
              backgroundColor: active ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
              color: active ? palette.text : palette.muted,
              boxShadow: active
                ? `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.6)}, 0 1px 3px rgba(0,0,0,0.28)`
                : 'none',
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
    className="inline-flex items-center rounded-[5px]"
    style={{
      backgroundColor: hexWithAlpha(palette.surface, 0.7),
      boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.28)}`,
    }}
  >
    <button
      type="button"
      onClick={onDec}
      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-l-[5px] opacity-70 transition-opacity hover:bg-white/6 hover:opacity-100"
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
      style={{ color: palette.text }}
    >
      {display}
    </button>
    <button
      type="button"
      onClick={onInc}
      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-r-[5px] opacity-70 transition-opacity hover:bg-white/6 hover:opacity-100"
      style={{ color: palette.text }}
    >
      <Plus className="h-3 w-3" />
    </button>
  </div>
);

export const SettingsStudio: React.FC<SettingsStudioProps> = ({
  settings,
  palette,
  sidebarWidth = 228,
  onResizeSidebarWidth,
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

  const navItems: Array<{ id: StudioTab; label: string; subtitle: string; icon: React.ReactNode }> = [
    {
      id: 'look',
      label: 'Appearance',
      subtitle: 'Caret physics, keystroke audio, and status bar (install themes from Extensions)',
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
      id: 'agent',
      label: 'AI Agent',
      subtitle: 'Gemini, AI Studio, OpenAI, DeepSeek & OpenCode keys saved in app.json',
      icon: <KeyRound className="h-3.5 w-3.5" />,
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
        id: 'agent-key',
        label: 'AI Agent Providers & API Keys',
        sectionLabel: 'AI Agent',
        keywords: 'agent ai key api gemini ai studio openai deepseek opencode secret token mentor app.json',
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
    ];
    void onOpenUpdateWizard;
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.keywords.includes(q) ||
        it.sectionLabel.toLowerCase().includes(q)
    );
  }, [quickSearch, settings, onUpdateSettings, onOpenSettingsJson, onOpenInitLua, onOpenUpdateWizard]);

  const subtleBtnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.surface, 0.62),
    color: palette.text,
  };

  return (
    <>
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

      <WorkbenchSplitView
        sidebarWidth={sidebarWidth}
        onResizeSidebarWidth={onResizeSidebarWidth}
        sidebarTitle="Settings"
        activeBreadcrumb={quickSearch.trim() ? `Search "${quickSearch.trim()}"` : activeNav.label}
        palette={palette}
        onClose={onClose}
        topBarActions={
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenSettingsJson}
              className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 font-mono text-[10.5px] opacity-75 transition-opacity hover:bg-white/5 hover:opacity-100"
              style={{ color: palette.text }}
            >
              <Braces className="h-3 w-3" style={{ color: palette.accent }} />
              <span>settings.json</span>
            </button>
            <button
              type="button"
              onClick={onOpenInitLua}
              className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 font-mono text-[10.5px] opacity-75 transition-opacity hover:bg-white/5 hover:opacity-100"
              style={{ color: palette.text }}
            >
              <FileCode2 className="h-3 w-3" style={{ color: palette.highlight }} />
              <span>init.lua</span>
            </button>
          </div>
        }
        sidebarSubHeader={
          <div className="flex w-full items-center gap-1.5 px-1">
            <Search className="h-3 w-3 shrink-0 opacity-50" style={{ color: palette.muted }} />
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
          <div className="mf-no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto">
            {(
              [
                {
                  heading: 'Preferences',
                  ids: ['look', 'editor', 'keys', 'exclusions'] as StudioTab[],
                },
                {
                  heading: 'Integrations & System',
                  ids: ['databases', 'agent', 'sync'] as StudioTab[],
                },
              ] as const
            ).map((group, gIdx) => (
              <div key={group.heading}>
                <div
                  className="px-3 py-2 text-[10.5px] font-bold tracking-wider uppercase"
                  style={{
                    color: palette.text,
                    opacity: 0.78,
                    borderTop: gIdx > 0 ? `1px solid ${hexWithAlpha(palette.border, 0.4)}` : undefined,
                  }}
                >
                  {group.heading}
                </div>
                <div className="pb-1">
                  {group.ids.map((id) => {
                    const item = navItems.find((n) => n.id === id);
                    if (!item) return null;
                    const active = !quickSearch.trim() && tab === item.id;
                    const summary =
                      item.id === 'look'
                        ? `${settings.caretKind} caret · ${settings.soundProfile}`
                        : item.id === 'editor'
                          ? `${settings.fontFamily.split(' ')[0]} · ${settings.fontSize}px · ${settings.editorInputMode}`
                          : item.id === 'keys'
                            ? `${settings.keybindings.length} shortcuts`
                            : item.id === 'exclusions'
                              ? `${(settings.excludePatterns ?? []).length} patterns`
                              : item.id === 'databases'
                                ? `${(settings.databaseConnections ?? []).length} profiles · ${settings.sqlDialect}`
                                : item.id === 'agent'
                                  ? 'API keys & models'
                                  : 'JSON, Lua & backups';

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setQuickSearch('');
                          setTab(item.id);
                        }}
                        className="relative flex w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left transition-all hover:bg-white/[0.06]"
                        style={{
                          backgroundColor: active ? hexWithAlpha(palette.accent, 0.17) : 'transparent',
                          borderLeft: active ? `3px solid ${palette.accent}` : '3px solid transparent',
                          boxShadow: active
                            ? `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.22)}`
                            : undefined,
                        }}
                      >
                        {active && (
                          <span
                            className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r-full"
                            style={{ backgroundColor: palette.accent }}
                          />
                        )}
                        <div
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px]"
                          style={{
                            backgroundColor: active
                              ? hexWithAlpha(palette.accent, 0.18)
                              : hexWithAlpha(palette.surface, 0.7),
                            color: active ? palette.accent : palette.muted,
                          }}
                        >
                          {item.icon}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className="truncate text-[12px] font-medium"
                            style={{ color: palette.text }}
                          >
                            {item.label}
                          </div>
                          <div className="truncate text-[10.5px]" style={{ color: palette.muted }}>
                            {summary}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        }
        sidebarFooter={
          <div
            className="flex items-center gap-1 px-2 py-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
          >
            <button
              type="button"
              onClick={onOpenSettingsDocs}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11px] opacity-70 transition-opacity hover:bg-white/5 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <BookOpen className="h-3 w-3" />
              <span>Reference Docs</span>
            </button>
          </div>
        }
        contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-8 py-7 sm:px-11"
      >
          <div className="mx-auto max-w-2xl pb-16">
            {/* LIVE SEARCH RESULTS STAGE */}
            {quickSearch.trim() ? (
              <div>
                <div
                  className="pb-5"
                  style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
                >
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    Search results
                  </h2>
                  <p className="mt-1 text-xs" style={{ color: palette.muted }}>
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
                {/* Structured Section Header matching MarketplaceView detail header */}
                <header
                  className="flex items-start gap-3.5 pb-5"
                  style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
                >
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: hexWithAlpha(palette.accent, 0.14),
                      color: palette.accent,
                    }}
                  >
                    {activeNav.icon}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                      {activeNav.label}
                    </h2>
                    <p className="mt-0.5 text-xs leading-relaxed" style={{ color: palette.muted }}>
                      {activeNav.subtitle}
                    </p>
                  </div>
                </header>

                {/* ── SECTION 1: APPEARANCE ── */}
                {tab === 'look' && (
                  <div>
                    {/* Caret Presets */}
                    <div
                      className="py-4"
                      style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.18)}` }}
                    >
                      <div className="mb-2 flex items-center justify-between">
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
                              className="flex cursor-pointer flex-col items-center gap-1 rounded-[5px] py-2 text-[10.5px] font-medium transition-colors hover:bg-white/6"
                              style={{
                                backgroundColor: active
                                  ? hexWithAlpha(palette.accent, 0.16)
                                  : hexWithAlpha(palette.surface, 0.45),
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
                              className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium capitalize transition-colors hover:bg-white/6"
                              style={{
                                backgroundColor: active
                                  ? hexWithAlpha(palette.accent, 0.16)
                                  : hexWithAlpha(palette.surface, 0.45),
                                color: active ? palette.accent : palette.muted,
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
                                  className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-white/6"
                                  style={{
                                    backgroundColor: on
                                      ? hexWithAlpha(palette.accent, 0.16)
                                      : hexWithAlpha(palette.surface, 0.45),
                                    color: on ? palette.accent : palette.muted,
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
                      label="Dim inactive lines"
                      hint="Focus mode (settings.json: editor.dimInactiveLines · init.lua: vim.opt.twilight)"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <Switch
                        checked={Boolean(settings.dimInactiveLines)}
                        accent={palette.accent}
                        surface={palette.surface}
                        border={palette.border}
                        onChange={(next) => onUpdateSettings({ dimInactiveLines: next })}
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
                  <div className="mt-2">
                    <div className="mb-2.5 flex items-center justify-between gap-2 px-2.5">
                      <div
                        className="flex flex-1 items-center gap-2 rounded-[5px] px-2.5 py-1.5"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.58),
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

                    <div className="space-y-0.5">
                      {filteredKeybindings.map((kb) => {
                        const isRecording = recordingId === kb.id;
                        return (
                          <div
                            key={kb.id}
                            className="flex items-center justify-between gap-3 rounded-[5px] px-2.5 py-2 transition-colors hover:bg-white/[0.035]"
                            style={{
                              backgroundColor: isRecording
                                ? hexWithAlpha(palette.accent, 0.1)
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
                                className="cursor-pointer rounded-[5px] px-2.5 py-0.5 font-mono text-[11px] font-medium transition-colors hover:bg-white/8"
                                style={{
                                  backgroundColor: hexWithAlpha(palette.surface, 0.62),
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
                  <div className="mt-2">
                    <div className="flex items-center justify-between px-2.5 pb-2 text-[11.5px]">
                      <span style={{ color: palette.muted }}>
                        Active patterns hide matching items from Explorer, Search, and Graph.
                      </span>
                      <span className="font-mono font-medium tabular-nums" style={{ color: palette.accent }}>
                        {excludedStats.hiddenFiles + excludedStats.hiddenFolders} hidden
                      </span>
                    </div>

                    <GroupHeading label="Common Presets" muted={palette.muted} />
                    <div className="flex flex-wrap gap-1.5 px-2.5 pb-3">
                      {PRESET_EXCLUDE_PATTERNS.map((preset) => {
                        const active = (settings.excludePatterns ?? []).some(
                          (p) => p.toLowerCase() === preset.pattern.toLowerCase()
                        );
                        return (
                          <button
                            key={preset.pattern}
                            type="button"
                            onClick={() => toggleExcludePattern(preset.pattern)}
                            className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 font-mono text-[11.5px] transition-colors hover:bg-white/6"
                            style={{
                              backgroundColor: active
                                ? hexWithAlpha(palette.accent, 0.16)
                                : hexWithAlpha(palette.surface, 0.48),
                              color: active ? palette.accent : palette.muted,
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
                      className="flex items-center gap-2 px-2.5 pt-1"
                    >
                      <input
                        value={customExcludeDraft}
                        onChange={(e) => setCustomExcludeDraft(e.target.value)}
                        placeholder="e.g. *.log, .cache, coverage"
                        className="flex-1 rounded-[5px] px-3 py-1.5 font-mono text-[12px] outline-none"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.58),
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
                              className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-0.5 font-mono text-[11px]"
                              style={{
                                backgroundColor: hexWithAlpha(palette.accent, 0.14),
                                color: palette.accent,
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

                {/* ── SECTION: AI AGENT ── */}
                {tab === 'agent' && (
                  <AgentProviderSettings palette={palette} onStatusToast={onStatusToast} />
                )}

                {/* ── SECTION 5: CONFIG & SYNC ── */}
                {tab === 'sync' && (
                  <div>
                    <GroupHeading label="AppData & AI Documentation Index" muted={palette.muted} />
                    <div
                      className="mx-2.5 mb-2 rounded-[5px] p-3.5"
                      style={{
                        backgroundColor: hexWithAlpha(palette.surface, 0.42),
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
                                className="rounded-[5px] px-2.5 py-2"
                                style={{
                                  backgroundColor: hexWithAlpha(palette.bg, 0.65),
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
                        className="mx-2.5 my-3 rounded-[5px] p-3.5"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.45),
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
                          className="w-full resize-none rounded-[5px] p-2.5 font-mono text-[11.5px] outline-none"
                          style={{
                            backgroundColor: hexWithAlpha(palette.bg, 0.78),
                            color: palette.text,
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
                        className="mx-2.5 my-3 flex items-center justify-between rounded-[5px] px-3 py-2 text-[11.5px] font-medium"
                        style={{
                          backgroundColor: importNote.ok
                            ? hexWithAlpha('#10B981', 0.12)
                            : hexWithAlpha('#F43F5E', 0.12),
                          color: importNote.ok ? '#34D399' : '#FB7185',
                        }}
                      >
                        <span>{importNote.msg}</span>
                        <button type="button" onClick={() => setImportNote(null)} className="cursor-pointer">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <GroupHeading label="Workspace Data" muted={palette.muted} />
                    <PrefRow
                      label="Reference documentation"
                      hint="Browse MindForge Neovim, Python, SQL, and settings guides"
                      border={palette.border}
                      text={palette.text}
                      muted={palette.muted}
                    >
                      <button
                        type="button"
                        onClick={onOpenSettingsDocs}
                        className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        <BookOpen className="h-3 w-3" />
                        <span>Open Docs</span>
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
                        className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        <Download className="h-3 w-3" />
                        <span>Backup</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px]"
                        style={subtleBtnStyle}
                      >
                        <Upload className="h-3 w-3" />
                        <span>Import</span>
                      </button>
                      <button
                        type="button"
                        onClick={onResetVault}
                        className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium text-rose-400"
                        style={{
                          backgroundColor: hexWithAlpha('#F43F5E', 0.12),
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
      </WorkbenchSplitView>
    </>
  );
};
