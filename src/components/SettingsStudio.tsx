import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Braces,
  Check,
  Database,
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
  ShieldCheck,
  Sliders,
  Sparkles,
  Terminal,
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
  serializeSettingsToVsCodeJson,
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

const ALL_CARETS: Array<{ id: CaretKind; label: string; desc: string }> = [
  { id: 'neon', label: 'Neon', desc: 'Crisp high-contrast luminous bar' },
  { id: 'beam', label: 'Beam', desc: 'Minimal 2px precision bar' },
  { id: 'block', label: 'Block', desc: 'Classic solid terminal block' },
  { id: 'underline', label: 'Underline', desc: 'Low-profile bottom bar' },
  { id: 'fire', label: 'Fire', desc: 'Warm rising ember trail' },
  { id: 'candle', label: 'Candle', desc: 'Soft ambient flame glow' },
  { id: 'water', label: 'Water', desc: 'Cool cyan ripple droplets' },
  { id: 'snow', label: 'Snow', desc: 'Gentle drifting snowfall' },
  { id: 'ice', label: 'Ice', desc: 'Crystalline frost sparks' },
  { id: 'electric', label: 'Electric', desc: 'Micro-arc static pulses' },
  { id: 'comet', label: 'Comet', desc: 'Kinetic motion afterimage' },
  { id: 'matrix', label: 'Matrix', desc: 'Cascading glyph micro-rain' },
  { id: 'rainbow', label: 'Rainbow', desc: 'Smooth spectrum cycle' },
  { id: 'glitch', label: 'Glitch', desc: 'Subtle RGB chromatic offset' },
  { id: 'heartbeat', label: 'Heartbeat', desc: 'Calm rhythmic pulse' },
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
  onOpenMarketplace: () => void;
  onExportVault: () => void;
  onImportFiles: (files: FileList) => void;
  onResetVault: () => void;
  onStatusToast?: (msg: string) => void;
  onClose: () => void;
}

const ToggleSwitch: React.FC<{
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
    className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150"
    style={{
      backgroundColor: checked ? accent : surface,
      border: `1px solid ${checked ? accent : border}`,
    }}
  >
    <span
      className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-150"
      style={{
        transform: checked ? 'translateX(17px)' : 'translateX(2px)',
      }}
    />
  </button>
);

const SettingRow: React.FC<{
  title: string;
  description: string;
  luaKey?: string;
  palette: ThemePalette;
  control: React.ReactNode;
}> = ({ title, description, luaKey, palette, control }) => (
  <div
    className="flex items-center justify-between gap-6 py-4"
    style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.55)}` }}
  >
    <div className="min-w-0 space-y-0.5">
      <div className="flex items-center gap-2.5">
        <span className="text-[13px] font-medium" style={{ color: palette.text }}>
          {title}
        </span>
        {luaKey && (
          <code className="font-mono text-[11px] opacity-60" style={{ color: palette.muted }}>
            {luaKey}
          </code>
        )}
      </div>
      <p className="text-xs leading-relaxed" style={{ color: palette.muted }}>
        {description}
      </p>
    </div>
    <div className="shrink-0">{control}</div>
  </div>
);

export const SettingsStudio: React.FC<SettingsStudioProps> = ({
  settings,
  palette,
  initLuaSource,
  allNodes = [],
  initialSection,
  onUpdateSettings,
  onSyncSettingsToLua,
  onOpenInitLua,
  onOpenMarketplace,
  onExportVault,
  onImportFiles,
  onResetVault,
  onStatusToast,
  onClose,
}) => {
  const [section, setSection] = useState<SettingsSection>(initialSection ?? 'appearance');
  const [jsonViewMode, setJsonViewMode] = useState(false);
  const [jsonDraft, setJsonDraft] = useState(() => serializeSettingsToVsCodeJson(settings));
  const [jsonFeedback, setJsonFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [search, setSearch] = useState('');
  const [customExcludeDraft, setCustomExcludeDraft] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const vscodeSettingsFileRef = useRef<HTMLInputElement | null>(null);
  const vscodeKeysFileRef = useRef<HTMLInputElement | null>(null);

  // Keyboard shortcuts recorder + duplicate conflict detector
  const [kbFilter, setKbFilter] = useState('');
  const [recordingId, setRecordingId] = useState<KeybindingActionId | null>(null);
  const [pendingCombo, setPendingCombo] = useState<string>('');
  const [conflictBinding, setConflictBinding] = useState<IdeKeybinding | null>(null);

  // VS Code Import drafts
  const [vscodeSettingsDraft, setVscodeSettingsDraft] = useState('');
  const [vscodeKeysDraft, setVscodeKeysDraft] = useState('');
  const [importReport, setImportReport] = useState<{
    ok: boolean;
    title: string;
    details: string[];
    warnings?: string[];
  } | null>(null);

  const excludedStats = useMemo(
    () => countExcludedNodes(allNodes, settings.excludePatterns ?? []),
    [allNodes, settings.excludePatterns]
  );

  const toggleExcludePattern = (pattern: string) => {
    const current = settings.excludePatterns ?? [];
    const exists = current.some((p) => p.toLowerCase() === pattern.toLowerCase());
    const next = exists
      ? current.filter((p) => p.toLowerCase() !== pattern.toLowerCase())
      : [...current, pattern];
    onUpdateSettings({ excludePatterns: next });
    onStatusToast?.(exists ? `Showing "${pattern}" again` : `Excluded "${pattern}" from IDE & Agent`);
  };

  const addCustomExcludePattern = () => {
    const cleaned = customExcludeDraft.trim();
    if (!cleaned) return;
    const current = settings.excludePatterns ?? [];
    if (current.some((p) => p.toLowerCase() === cleaned.toLowerCase())) {
      setCustomExcludeDraft('');
      return;
    }
    onUpdateSettings({ excludePatterns: [...current, cleaned] });
    setCustomExcludeDraft('');
    onStatusToast?.(`Added exclusion rule: ${cleaned}`);
  };

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection);
      setJsonViewMode(false);
    }
  }, [initialSection]);

  useEffect(() => {
    if (jsonViewMode) {
      setJsonDraft(serializeSettingsToVsCodeJson(settings));
      setJsonFeedback(null);
    }
  }, [jsonViewMode, settings]);

  // Global key capture when recording a custom keybinding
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
      const dup = findDuplicateKeybinding(settings.keybindings, recordingId, norm);
      setConflictBinding(dup);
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
    const targetLabel = settings.keybindings.find((k) => k.id === recordingId)?.label ?? recordingId;
    onStatusToast?.(
      dup && forceReplace
        ? `Reassigned ${formatKeyComboDisplay(pendingCombo)} to ${targetLabel} (cleared "${dup.label}")`
        : `Updated shortcut for ${targetLabel} → ${formatKeyComboDisplay(pendingCombo)}`
    );
    setRecordingId(null);
    setPendingCombo('');
    setConflictBinding(null);
  };

  const applyVsCodeSettingsText = (raw: string, fromJsonView = false) => {
    const res = importVsCodeSettingsJson(raw, settings);
    if (!res.ok) {
      if (fromJsonView) setJsonFeedback({ ok: false, msg: res.error ?? 'Invalid settings.json' });
      else setImportReport({ ok: false, title: 'Could not parse VS Code settings.json', details: [res.error ?? 'Invalid JSON'] });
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

    const summary = res.appliedKeys.length > 0 ? res.appliedKeys : ['No recognized VS Code keys found'];
    if (fromJsonView) {
      setJsonFeedback({ ok: true, msg: `Applied ${res.appliedKeys.length} setting(s) from settings.json` });
    } else {
      setImportReport({
        ok: true,
        title: `Imported ${res.appliedKeys.length} VS Code setting${res.appliedKeys.length === 1 ? '' : 's'}`,
        details: summary,
      });
    }
    onStatusToast?.(`Applied ${res.appliedKeys.length} VS Code settings`);
  };

  const applyVsCodeKeybindingsText = (raw: string) => {
    const res = importVsCodeKeybindingsJson(raw, settings.keybindings);
    if (!res.ok) {
      setImportReport({ ok: false, title: 'Could not parse VS Code keybindings.json', details: [res.error ?? 'Invalid JSON array'] });
      return;
    }
    onUpdateSettings({ keybindings: res.nextKeybindings });
    setImportReport({
      ok: true,
      title: `Imported ${res.importedCount} VS Code keybinding${res.importedCount === 1 ? '' : 's'}`,
      details:
        res.importedCount > 0
          ? ['Shortcuts are live immediately across the IDE and Command Palette.']
          : ['No matching VS Code command IDs found in array.'],
      warnings: res.conflicts,
    });
    onStatusToast?.(`Imported ${res.importedCount} VS Code keybindings`);
  };

  const packActive =
    settings.installedPlugins.includes('folke.tokyonight-pack') &&
    !settings.disabledPlugins.includes('folke.tokyonight-pack');

  const availableThemes = useMemo(
    () => (packActive ? [...CORE_THEME_KINDS, ...PACK_THEME_KINDS] : CORE_THEME_KINDS),
    [packActive]
  );

  const navItems: Array<{ id: SettingsSection; label: string; desc: string; icon: React.ReactNode }> = [
    { id: 'appearance', label: 'Appearance', desc: 'Themes, accents & contrast', icon: <Palette className="h-4 w-4" /> },
    { id: 'editor', label: 'Editor, SQL & Vim', desc: 'Typography, SQL dialect & zoom', icon: <Sliders className="h-4 w-4" /> },
    { id: 'exclusions', label: 'Files & Exclusions', desc: 'Hide folders from Search & Agent', icon: <EyeOff className="h-4 w-4" /> },
    { id: 'keybindings', label: 'Keyboard Shortcuts', desc: 'Custom keys & conflict check', icon: <Keyboard className="h-4 w-4" /> },
    { id: 'vscode', label: 'VS Code Import', desc: 'settings.json & keybindings', icon: <Braces className="h-4 w-4" /> },
    { id: 'lua', label: 'Neovim Lua', desc: 'init.lua live bridge', icon: <FileCode2 className="h-4 w-4" /> },
    { id: 'carets', label: 'Caret & Motion', desc: 'Cursor styles & glide', icon: <Sparkles className="h-4 w-4" /> },
    { id: 'lunaline', label: 'Status Bar', desc: 'LunaLine layout & fields', icon: <Terminal className="h-4 w-4" /> },
    { id: 'sounds', label: 'Keystroke Audio', desc: 'Mechanical switch profiles', icon: <Volume2 className="h-4 w-4" /> },
    { id: 'workspace', label: 'Workspace & Backup', desc: 'Import, export & reset', icon: <Database className="h-4 w-4" /> },
  ];

  const q = search.trim().toLowerCase();
  const matchesQuery = (...terms: string[]) => !q || terms.some((t) => t.toLowerCase().includes(q));

  const effectivePreviewSize = Math.max(11, Math.min(20, Math.round(settings.fontSize * settings.zoomLevel)));

  const renderLiveCodePreview = () => (
    <div
      className="mb-8 overflow-hidden rounded-lg"
      style={{
        backgroundColor: palette.sidebarBg,
        border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
      }}
    >
      <div
        className="flex items-center justify-between px-4 py-2 text-[11px]"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.65)}`, color: palette.muted }}
      >
        <div className="flex items-center gap-2 font-mono">
          <span style={{ color: palette.accent }}>PY</span>
          <span style={{ color: palette.text }}>preview/pipeline.py</span>
        </div>
        <div className="flex items-center gap-3 font-mono tabular-nums">
          <span>{palette.displayName}</span>
          <span aria-hidden="true">·</span>
          <span>{settings.fontFamily}</span>
          <span aria-hidden="true">·</span>
          <span style={{ color: palette.accent }}>
            {settings.fontSize}px ({Math.round(settings.zoomLevel * 100)}%)
          </span>
        </div>
      </div>
      <div
        className="px-4 py-3.5 font-mono leading-relaxed"
        style={{
          backgroundColor: palette.bg,
          fontFamily: `"${settings.fontFamily}", monospace`,
          fontSize: `${effectivePreviewSize}px`,
        }}
      >
        {[
          { num: 1, content: <><span style={{ color: palette.muted, fontStyle: 'italic' }}># Live settings preview — linked to </span><span style={{ color: palette.accent, textDecoration: 'underline' }}>[[.mindforge/init.lua]]</span></> },
          { num: 2, content: <><span style={{ color: '#C084FC' }}>def</span> <span style={{ color: '#60A5FA' }}>compute_score</span>(items: <span style={{ color: '#2DD4BF' }}>list</span>[<span style={{ color: '#2DD4BF' }}>float</span>]) -&gt; <span style={{ color: '#2DD4BF' }}>float</span>:</> },
          { num: 3, active: true, content: <>{' '.repeat(settings.tabSize)}<span style={{ color: '#C084FC' }}>return</span> <span style={{ color: '#38BDF8' }}>round</span>(<span style={{ color: '#38BDF8' }}>sum</span>(items) / <span style={{ color: '#38BDF8' }}>max</span>(<span style={{ color: '#F59E0B' }}>1</span>, <span style={{ color: '#38BDF8' }}>len</span>(items)), <span style={{ color: '#F59E0B' }}>3</span>)<span className="ml-0.5 inline-block h-[1em] w-[2px] align-middle" style={{ backgroundColor: palette.accent }} /></> },
        ].map((line) => (
          <div
            key={line.num}
            className="flex items-center rounded-xs px-1.5"
            style={{
              backgroundColor:
                line.active && settings.highlightActiveLine ? hexWithAlpha(palette.surface, 0.72) : 'transparent',
            }}
          >
            {settings.showLineNumbers && (
              <span
                className="mr-4 w-5 shrink-0 text-right text-[11px] tabular-nums select-none"
                style={{ color: line.active ? palette.accent : hexWithAlpha(palette.muted, 0.5) }}
              >
                {settings.relativeLineNumbers && !line.active ? Math.abs(line.num - 3) : line.num}
              </span>
            )}
            <span className="whitespace-pre" style={{ color: palette.text }}>
              {line.content}
            </span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top Preferences Header Bar */}
      <div
        className="flex shrink-0 items-center justify-between gap-6 px-6 py-3.5"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
        }}
      >
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-opacity hover:opacity-100"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
              color: palette.text,
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Editor
          </button>
          <div>
            <h1 className="text-sm font-semibold tracking-tight" style={{ color: palette.text }}>
              Preferences
            </h1>
          </div>
        </div>

        {/* Instant Global Settings Search */}
        <div
          className="flex w-full max-w-md items-center gap-2 rounded-md px-3 py-1.5"
          style={{
            backgroundColor: palette.bg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.9)}`,
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search settings (theme, zoom, vim, font, caret, lua)..."
            className="w-full bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="cursor-pointer opacity-70 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setJsonViewMode((v) => !v)}
            data-tooltip={jsonViewMode ? 'Return to Visual Settings UI' : 'Edit live VS Code settings.json'}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: jsonViewMode ? hexWithAlpha(palette.accent, 0.16) : palette.surface,
              border: `1px solid ${jsonViewMode ? palette.accent : hexWithAlpha(palette.border, 0.9)}`,
              color: jsonViewMode ? palette.accent : palette.text,
            }}
          >
            <Braces className="h-3.5 w-3.5" />
            {jsonViewMode ? 'UI View' : 'settings.json'}
          </button>
          <button
            type="button"
            onClick={onSyncSettingsToLua}
            data-tooltip="Write current settings back into .mindforge/init.lua"
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-opacity hover:opacity-90"
            style={{
              backgroundColor: palette.accent,
              color: palette.bg,
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync to init.lua
          </button>
        </div>
      </div>

      {/* Live VS Code settings.json Editor Mode */}
      {jsonViewMode ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-8 py-6">
          <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold" style={{ color: palette.text }}>
                  User Settings (VS Code <code className="font-mono text-xs">settings.json</code>)
                </h2>
                <p className="mt-0.5 text-xs" style={{ color: palette.muted }}>
                  Edit directly using standard VS Code keys (<code className="font-mono">editor.fontSize</code>,{' '}
                  <code className="font-mono">workbench.colorTheme</code>, <code className="font-mono">editor.wordWrap</code>,{' '}
                  <code className="font-mono">mindforge.sqlDialect</code>). JSONC comments are supported.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setJsonDraft(serializeSettingsToVsCodeJson(settings));
                    setJsonFeedback(null);
                  }}
                  className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.muted }}
                >
                  Revert
                </button>
                <button
                  type="button"
                  onClick={() => applyVsCodeSettingsText(jsonDraft, true)}
                  className="cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  Apply settings.json
                </button>
              </div>
            </div>

            {jsonFeedback && (
              <div
                className="flex items-center gap-2 rounded-md px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: jsonFeedback.ok ? hexWithAlpha('#10B981', 0.14) : hexWithAlpha('#F43F5E', 0.14),
                  border: `1px solid ${jsonFeedback.ok ? hexWithAlpha('#10B981', 0.4) : hexWithAlpha('#F43F5E', 0.45)}`,
                  color: jsonFeedback.ok ? '#34D399' : '#FB7185',
                }}
              >
                {jsonFeedback.ok ? <Check className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                <span>{jsonFeedback.msg}</span>
              </div>
            )}

            <textarea
              value={jsonDraft}
              onChange={(e) => setJsonDraft(e.target.value)}
              spellCheck={false}
              className="min-h-0 flex-1 resize-none rounded-lg p-4 font-mono text-xs leading-relaxed outline-none"
              style={{
                backgroundColor: palette.sidebarBg,
                border: `1px solid ${palette.border}`,
                color: palette.text,
                fontFamily: `"${settings.fontFamily}", monospace`,
              }}
            />
          </div>
        </div>
      ) : (
      /* Main Split Workspace: Left Category Rail + Spacious Settings Canvas */
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Navigation Sidebar */}
        <nav
          className="w-60 shrink-0 overflow-y-auto px-3 py-5"
          style={{
            backgroundColor: palette.sidebarBg,
            borderRight: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
          }}
        >
          <div className="space-y-1">
            {navItems.map((item) => {
              const active = !q && section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSection(item.id);
                  }}
                  className="flex w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    color: active ? palette.accent : palette.text,
                  }}
                >
                  <span className="mt-0.5 shrink-0" style={{ color: active ? palette.accent : palette.muted }}>
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{item.label}</div>
                    <div className="truncate text-[11px]" style={{ color: palette.muted }}>
                      {item.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Right Spacious Content Panel */}
        <div className="flex-1 overflow-y-auto px-8 py-7 lg:px-12">
          <div className="mx-auto max-w-3xl pb-16">
            {/* APPEARANCE SECTION */}
            {(section === 'appearance' || q) &&
              matchesQuery('theme', 'appearance', 'color', 'accent', 'palette', 'dark', 'light', 'tokyonight', 'ayu') && (
                <section className="mb-10">
                  <div className="mb-5">
                    <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                      Appearance & Color Themes
                    </h2>
                    <p className="mt-1 text-xs" style={{ color: palette.muted }}>
                      Calibrated palettes engineered for long Python and Neovim coding sessions.
                    </p>
                  </div>

                  {!q && renderLiveCodePreview()}

                  {/* Visual Theme Gallery with Mini IDE Previews */}
                  <div className="mb-8">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold" style={{ color: palette.text }}>
                        Color Theme ({availableThemes.length})
                      </span>
                      {!packActive && (
                        <button
                          type="button"
                          onClick={onOpenMarketplace}
                          className="flex cursor-pointer items-center gap-1.5 text-xs font-medium hover:underline"
                          style={{ color: palette.accent }}
                        >
                          <Package className="h-3.5 w-3.5" />
                          Unlock +4 themes in Marketplace
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
                            className="group flex cursor-pointer flex-col overflow-hidden rounded-lg text-left transition-transform duration-150 hover:-translate-y-0.5"
                            style={{
                              backgroundColor: p.bg,
                              border: `1.5px solid ${active ? p.accent : p.border}`,
                            }}
                          >
                            {/* Miniature IDE window preview */}
                            <div className="flex h-14 w-full" style={{ borderBottom: `1px solid ${hexWithAlpha(p.border, 0.7)}` }}>
                              <div
                                className="w-7 shrink-0 p-1.5 space-y-1"
                                style={{ backgroundColor: p.sidebarBg, borderRight: `1px solid ${hexWithAlpha(p.border, 0.6)}` }}
                              >
                                <div className="h-1 w-3 rounded-xs" style={{ backgroundColor: p.accent }} />
                                <div className="h-1 w-4 rounded-xs opacity-40" style={{ backgroundColor: p.muted }} />
                                <div className="h-1 w-2.5 rounded-xs opacity-40" style={{ backgroundColor: p.muted }} />
                              </div>
                              <div className="flex-1 p-2 space-y-1.5">
                                <div className="flex gap-1">
                                  <span className="h-1.5 w-5 rounded-xs" style={{ backgroundColor: p.accent }} />
                                  <span className="h-1.5 w-10 rounded-xs opacity-70" style={{ backgroundColor: p.text }} />
                                </div>
                                <div className="flex gap-1 pl-2">
                                  <span className="h-1.5 w-8 rounded-xs" style={{ backgroundColor: p.highlight }} />
                                  <span className="h-1.5 w-6 rounded-xs opacity-45" style={{ backgroundColor: p.muted }} />
                                </div>
                                <div className="flex gap-1 pl-2">
                                  <span className="h-1.5 w-12 rounded-xs opacity-50" style={{ backgroundColor: p.text }} />
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between px-3 py-2">
                              <span className="truncate text-xs font-medium" style={{ color: p.text }}>
                                {p.displayName}
                              </span>
                              {active ? (
                                <Check className="h-3.5 w-3.5 shrink-0" style={{ color: p.accent }} />
                              ) : (
                                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: p.accent }} />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Accent Swatches */}
                  <div
                    className="py-4"
                    style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.55)}` }}
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: palette.text }}>
                          Accent Color Override
                        </div>
                        <div className="text-xs" style={{ color: palette.muted }}>
                          Customize active tabs, focus outlines, and comment wikilink highlights.
                        </div>
                      </div>
                      {settings.accentOverrides.accent && (
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ accentOverrides: { accent: null, text: null } })}
                          className="cursor-pointer text-xs hover:underline"
                          style={{ color: palette.muted }}
                        >
                          Use Theme Default
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2.5">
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
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110"
                            style={{
                              backgroundColor: s.hex,
                              boxShadow: selected ? `0 0 0 2px ${palette.bg}, 0 0 0 4px ${s.hex}` : 'none',
                            }}
                          >
                            {selected && <Check className="h-3.5 w-3.5 text-white" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>
              )}

            {/* EDITOR & VIM SECTION */}
            {(section === 'editor' || q) &&
              matchesQuery('editor', 'vim', 'hybrid', 'font', 'size', 'zoom', 'tab', 'line', 'number', 'wrap', 'wikilink', 'markdown') && (
                <section className="mb-10">
                  <div className="mb-5">
                    <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                      Editor & Neovim Behavior
                    </h2>
                    <p className="mt-1 text-xs" style={{ color: palette.muted }}>
                      Configure modal editing, typography, zoom scaling, and code gutter ergonomics.
                    </p>
                  </div>

                  {!q && renderLiveCodePreview()}

                  <SettingRow
                    title="Input Mode"
                    description="Switch between Neovim modal motions (Normal/Insert/Visual) and modeless Hybrid editing."
                    luaKey="vim.g.mode"
                    palette={palette}
                    control={
                      <div
                        className="inline-flex rounded-md p-0.5"
                        style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                      >
                        {(['vim', 'hybrid'] as const).map((m) => {
                          const active = settings.editorInputMode === m;
                          return (
                            <button
                              key={m}
                              type="button"
                              onClick={() => onUpdateSettings({ editorInputMode: m })}
                              className="cursor-pointer rounded px-3 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap"
                              style={{
                                backgroundColor: active ? palette.accent : 'transparent',
                                color: active ? palette.bg : palette.muted,
                              }}
                            >
                              {m === 'vim' ? 'Neovim Modal' : 'Hybrid'}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  <SettingRow
                    title="Default SQL Dialect"
                    description="Choose the default SQL engine, syntax diagnostics, and IntelliSense dialect for .sql files."
                    luaKey="mindforge.sqlDialect"
                    palette={palette}
                    control={
                      <div
                        className="inline-flex rounded-md p-0.5"
                        style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                      >
                        {(['postgresql', 'mysql', 'sqlite'] as SqlDialect[]).map((dialect) => {
                          const active = settings.sqlDialect === dialect;
                          const label = dialect === 'postgresql' ? 'PostgreSQL' : dialect === 'mysql' ? 'MySQL' : 'SQLite';
                          return (
                            <button
                              key={dialect}
                              type="button"
                              onClick={() => onUpdateSettings({ sqlDialect: dialect })}
                              className="cursor-pointer rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors"
                              style={{
                                backgroundColor: active ? palette.accent : 'transparent',
                                color: active ? palette.bg : palette.muted,
                              }}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  <SettingRow
                    title="Editor Font Family"
                    description="Ligature-enabled monospace font for code buffers and integrated terminal."
                    luaKey="vim.opt.font"
                    palette={palette}
                    control={
                      <div
                        className="inline-flex rounded-md p-0.5"
                        style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                      >
                        {(['JetBrains Mono', 'Fira Code', 'Victor Mono'] as EditorFont[]).map((font) => {
                          const active = settings.fontFamily === font;
                          return (
                            <button
                              key={font}
                              type="button"
                              onClick={() => onUpdateSettings({ fontFamily: font })}
                              className="cursor-pointer rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors"
                              style={{
                                fontFamily: `"${font}", monospace`,
                                backgroundColor: active ? palette.accent : 'transparent',
                                color: active ? palette.bg : palette.muted,
                              }}
                            >
                              {font.split(' ')[0]}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  <SettingRow
                    title="Base Font Size"
                    description="Default code font size before zoom multiplier is applied."
                    luaKey="vim.opt.fontsize"
                    palette={palette}
                    control={
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ fontSize: Math.max(11, settings.fontSize - 1) })}
                          className="cursor-pointer rounded-md p-1.5"
                          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-12 text-center font-mono text-xs font-semibold tabular-nums" style={{ color: palette.accent }}>
                          {settings.fontSize}px
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ fontSize: Math.min(22, settings.fontSize + 1) })}
                          className="cursor-pointer rounded-md p-1.5"
                          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    }
                  />

                  <SettingRow
                    title="Editor Zoom"
                    description="Scale code cleanly from 70% to 200% (Ctrl+= / Ctrl+- / Ctrl+0) while preserving autocomplete."
                    luaKey="vim.opt.zoom"
                    palette={palette}
                    control={
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              zoomLevel: Math.max(0.7, Math.round((settings.zoomLevel - 0.1) * 10) / 10),
                            })
                          }
                          className="cursor-pointer rounded-md p-1.5"
                          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ zoomLevel: 1 })}
                          data-tooltip="Reset zoom to 100%"
                          className="w-14 cursor-pointer rounded-md py-1 text-center font-mono text-xs font-semibold tabular-nums"
                          style={{ backgroundColor: palette.surface, color: palette.accent }}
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
                          className="cursor-pointer rounded-md p-1.5"
                          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    }
                  />

                  <SettingRow
                    title="Indentation Width"
                    description="Spaces inserted per Tab press (PEP 8 Python standard is 4 spaces)."
                    luaKey="vim.opt.tabstop"
                    palette={palette}
                    control={
                      <div
                        className="inline-flex rounded-md p-0.5"
                        style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                      >
                        {[2, 4, 8].map((sp) => {
                          const active = settings.tabSize === sp;
                          return (
                            <button
                              key={sp}
                              type="button"
                              onClick={() => onUpdateSettings({ tabSize: sp })}
                              className="cursor-pointer rounded px-3 py-1 font-mono text-xs font-medium tabular-nums"
                              style={{
                                backgroundColor: active ? palette.accent : 'transparent',
                                color: active ? palette.bg : palette.muted,
                              }}
                            >
                              {sp}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  {[
                    {
                      key: 'wikilinksInComments',
                      title: 'Comment Wikilinks & Hover Preview',
                      desc: 'Detect [[links]] inside Python, TS, JS, CSS, and Lua comments with rich floating previews.',
                      luaKey: 'vim.g.wikilinks_in_comments',
                    },
                    {
                      key: 'showLineNumbers',
                      title: 'Line Numbers',
                      desc: 'Display aligned tabular line numbers in the editor gutter.',
                      luaKey: 'vim.opt.number',
                    },
                    {
                      key: 'relativeLineNumbers',
                      title: 'Relative Line Numbers',
                      desc: 'Show distance from cursor line for faster vertical Vim jumps (5j, 12k).',
                      luaKey: 'vim.opt.relativenumber',
                    },
                    {
                      key: 'highlightActiveLine',
                      title: 'Highlight Active Line',
                      desc: 'Subtly tint the line currently holding the editor cursor.',
                      luaKey: 'vim.opt.cursorline',
                    },
                    {
                      key: 'wordWrap',
                      title: 'Soft Word Wrap',
                      desc: 'Wrap long code lines inside the viewport instead of horizontal scrolling.',
                      luaKey: 'vim.opt.wrap',
                    },
                    {
                      key: 'inlineMode',
                      title: 'Live Inline Markdown',
                      desc: 'Render headings, tasks, and links inline while editing .md documentation files.',
                      luaKey: 'inline_markdown',
                    },
                    {
                      key: 'showCmdHud',
                      title: 'Neovim Keystroke HUD',
                      desc: 'Show pending modal motions and operator sequences in the corner.',
                      luaKey: 'show_cmd_hud',
                    },
                  ].map((item) => (
                    <SettingRow
                      key={item.key}
                      title={item.title}
                      description={item.desc}
                      luaKey={item.luaKey}
                      palette={palette}
                      control={
                        <ToggleSwitch
                          checked={Boolean(settings[item.key as keyof AppSettings])}
                          accent={palette.accent}
                          surface={palette.surface}
                          border={palette.border}
                          onChange={(next) => onUpdateSettings({ [item.key]: next })}
                        />
                      }
                    />
                  ))}
                </section>
              )}

            {/* KEYBOARD SHORTCUTS SECTION (Custom Keys + Duplicate Conflict Detection) */}
            {(section === 'keybindings' || q) &&
              matchesQuery('key', 'shortcut', 'keybinding', 'hotkey', 'duplicate', 'bind', 'vscode') && (
                <section className="mb-10">
                  <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                        Keyboard Shortcuts
                      </h2>
                      <p className="mt-1 text-xs" style={{ color: palette.muted }}>
                        Click any shortcut to record a new key combination. Duplicate bindings are automatically flagged.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSection('vscode')}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
                        style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                      >
                        <Upload className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
                        Import VS Code Keys
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ keybindings: DEFAULT_KEYBINDINGS });
                          onStatusToast?.('Restored default keyboard shortcuts');
                        }}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
                        style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.muted }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset Defaults
                      </button>
                    </div>
                  </div>

                  {/* Keybinding Filter */}
                  <div
                    className="mb-4 flex items-center gap-2 rounded-md px-3 py-2"
                    style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.border}` }}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
                    <input
                      value={kbFilter}
                      onChange={(e) => setKbFilter(e.target.value)}
                      placeholder="Filter commands, shortcuts, or VS Code command IDs..."
                      className="w-full bg-transparent text-xs outline-none"
                      style={{ color: palette.text }}
                    />
                  </div>

                  {/* Interactive Key Recorder Banner + Duplicate Conflict Warning */}
                  {recordingId && (
                    <div
                      className="mb-4 rounded-lg p-4"
                      style={{
                        backgroundColor: conflictBinding
                          ? hexWithAlpha('#F43F5E', 0.1)
                          : hexWithAlpha(palette.accent, 0.1),
                        border: `1px solid ${conflictBinding ? '#F43F5E' : palette.accent}`,
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold" style={{ color: palette.text }}>
                            Recording shortcut for:{' '}
                            <span style={{ color: palette.accent }}>
                              {settings.keybindings.find((k) => k.id === recordingId)?.label}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px]" style={{ color: palette.muted }}>
                            Press your desired key combination (e.g. Ctrl+Shift+K) or press Esc to cancel.
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <kbd
                            className="min-w-[96px] rounded px-3 py-1.5 text-center font-mono text-xs font-bold"
                            style={{
                              backgroundColor: palette.bg,
                              border: `1px solid ${conflictBinding ? '#F43F5E' : palette.accent}`,
                              color: conflictBinding ? '#FB7185' : palette.accent,
                            }}
                          >
                            {pendingCombo ? formatKeyComboDisplay(pendingCombo) : 'Listening...'}
                          </kbd>
                          {!conflictBinding && pendingCombo && (
                            <button
                              type="button"
                              onClick={() => commitRecordedKeybinding(false)}
                              className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold"
                              style={{ backgroundColor: palette.accent, color: palette.bg }}
                            >
                              Save Key
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRecordingId(null);
                              setPendingCombo('');
                              setConflictBinding(null);
                            }}
                            className="cursor-pointer rounded-md px-2.5 py-1.5 text-xs"
                            style={{ backgroundColor: palette.surface, color: palette.muted }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>

                      {conflictBinding && (
                        <div
                          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md px-3 py-2.5 text-xs"
                          style={{
                            backgroundColor: hexWithAlpha('#F43F5E', 0.14),
                            border: `1px solid ${hexWithAlpha('#F43F5E', 0.45)}`,
                            color: '#FDA4AF',
                          }}
                        >
                          <div className="flex items-center gap-2 font-medium">
                            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                            <span>
                              Key <strong className="font-mono text-white">{formatKeyComboDisplay(pendingCombo)}</strong> is
                              already taken by <strong className="text-white">&ldquo;{conflictBinding.label}&rdquo;</strong>.
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => commitRecordedKeybinding(true)}
                            className="cursor-pointer rounded bg-rose-500 px-3 py-1 text-[11px] font-semibold text-white hover:bg-rose-400"
                          >
                            Replace Anyway
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Shortcuts Table */}
                  <div
                    className="overflow-hidden rounded-lg"
                    style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.8)}` }}
                  >
                    <div
                      className="grid grid-cols-[1fr_140px_72px] items-center gap-3 px-4 py-2 text-[11px] font-semibold"
                      style={{
                        backgroundColor: palette.sidebarBg,
                        borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                        color: palette.muted,
                      }}
                    >
                      <span>Command</span>
                      <span>Keybinding</span>
                      <span className="text-right">Action</span>
                    </div>
                    <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.5) }}>
                      {settings.keybindings
                        .filter((kb) => {
                          const f = kbFilter.trim().toLowerCase();
                          if (!f) return true;
                          return (
                            kb.label.toLowerCase().includes(f) ||
                            kb.keys.toLowerCase().includes(f) ||
                            kb.vscodeCommand.toLowerCase().includes(f) ||
                            kb.category.toLowerCase().includes(f)
                          );
                        })
                        .map((kb) => {
                          const isRec = recordingId === kb.id;
                          const defKeys = DEFAULT_KEYBINDINGS.find((d) => d.id === kb.id)?.keys ?? '';
                          const isModified = normalizeKeyCombo(kb.keys) !== normalizeKeyCombo(defKeys);
                          return (
                            <div
                              key={kb.id}
                              className="grid grid-cols-[1fr_140px_72px] items-center gap-3 px-4 py-2.5 text-xs transition-colors"
                              style={{
                                backgroundColor: isRec ? hexWithAlpha(palette.accent, 0.1) : 'transparent',
                                borderColor: hexWithAlpha(palette.border, 0.45),
                              }}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="truncate font-medium" style={{ color: palette.text }}>
                                    {kb.label}
                                  </span>
                                  <span className="text-[10px]" style={{ color: palette.muted }}>
                                    {kb.category}
                                  </span>
                                </div>
                                <div className="truncate font-mono text-[10.5px] opacity-55" style={{ color: palette.muted }}>
                                  {kb.vscodeCommand}
                                </div>
                              </div>

                              <div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRecordingId(kb.id);
                                    setPendingCombo('');
                                    setConflictBinding(null);
                                  }}
                                  data-tooltip="Click to record a new keybinding"
                                  className="cursor-pointer rounded px-2 py-1 font-mono text-[11px] font-semibold transition-colors"
                                  style={{
                                    backgroundColor: palette.surface,
                                    border: `1px solid ${isRec ? palette.accent : hexWithAlpha(palette.border, 0.9)}`,
                                    color: kb.keys ? (isModified ? palette.accent : palette.text) : palette.muted,
                                  }}
                                >
                                  {kb.keys ? formatKeyComboDisplay(kb.keys) : 'Unassigned'}
                                </button>
                              </div>

                              <div className="flex justify-end">
                                {isModified ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const dup = findDuplicateKeybinding(settings.keybindings, kb.id, defKeys);
                                      if (dup) {
                                        onStatusToast?.(
                                          `Cannot reset: ${formatKeyComboDisplay(defKeys)} is taken by "${dup.label}"`
                                        );
                                        return;
                                      }
                                      onUpdateSettings({
                                        keybindings: settings.keybindings.map((item) =>
                                          item.id === kb.id ? { ...item, keys: defKeys } : item
                                        ),
                                      });
                                    }}
                                    data-tooltip={`Reset to ${formatKeyComboDisplay(defKeys)}`}
                                    className="cursor-pointer text-[11px] hover:underline"
                                    style={{ color: palette.muted }}
                                  >
                                    Reset
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRecordingId(kb.id);
                                      setPendingCombo('');
                                      setConflictBinding(null);
                                    }}
                                    className="cursor-pointer text-[11px] opacity-70 hover:opacity-100"
                                    style={{ color: palette.accent }}
                                  >
                                    Edit
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                </section>
              )}

            {/* VS CODE IMPORT SECTION */}
            {(section === 'vscode' || q) &&
              matchesQuery('vscode', 'vs code', 'import', 'settings.json', 'keybindings.json', 'migrate') && (
                <section className="mb-10 space-y-6">
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                      Import from VS Code
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: palette.muted }}>
                      Bring your existing VS Code <code className="font-mono">settings.json</code> and{' '}
                      <code className="font-mono">keybindings.json</code> straight into MINDFORGE. Comments and trailing commas (JSONC) are supported automatically.
                    </p>
                  </div>

                  {importReport && (
                    <div
                      className="rounded-lg p-4 text-xs"
                      style={{
                        backgroundColor: importReport.ok
                          ? hexWithAlpha('#10B981', 0.1)
                          : hexWithAlpha('#F43F5E', 0.12),
                        border: `1px solid ${importReport.ok ? hexWithAlpha('#10B981', 0.45) : hexWithAlpha('#F43F5E', 0.5)}`,
                      }}
                    >
                      <div className="font-semibold" style={{ color: importReport.ok ? '#34D399' : '#FB7185' }}>
                        {importReport.title}
                      </div>
                      <ul className="mt-2 space-y-1 font-mono text-[11px]" style={{ color: palette.text }}>
                        {importReport.details.map((d, i) => (
                          <li key={i}>• {d}</li>
                        ))}
                      </ul>
                      {importReport.warnings && importReport.warnings.length > 0 && (
                        <div className="mt-2.5 space-y-1 text-[11px] text-amber-400">
                          {importReport.warnings.map((w, i) => (
                            <div key={i} className="flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>{w}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Import settings.json Card */}
                  <div
                    className="rounded-lg p-5"
                    style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.border}` }}
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold" style={{ color: palette.text }}>
                          VS Code <code className="font-mono">settings.json</code>
                        </div>
                        <div className="text-[11px]" style={{ color: palette.muted }}>
                          Maps colorTheme, fontFamily, fontSize, tabSize, wordWrap, lineNumbers, minimap, autoSave & zoomLevel.
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          ref={vscodeSettingsFileRef}
                          type="file"
                          accept=".json,.jsonc"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              const txt = String(reader.result ?? '');
                              setVscodeSettingsDraft(txt);
                              applyVsCodeSettingsText(txt);
                            };
                            reader.readAsText(f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setVscodeSettingsDraft(
                              `{\n  // Paste your real VS Code settings.json here\n  "workbench.colorTheme": "Tokyo Night",\n  "editor.fontFamily": "Fira Code",\n  "editor.fontSize": 15,\n  "editor.tabSize": 4,\n  "editor.wordWrap": "on",\n  "editor.lineNumbers": "relative",\n  "editor.minimap.enabled": true,\n  "files.autoSave": "afterDelay",\n  "mindforge.sqlDialect": "postgresql"\n}`
                            )
                          }
                          className="cursor-pointer rounded px-2.5 py-1 text-[11px]"
                          style={{ backgroundColor: palette.surface, color: palette.muted }}
                        >
                          Load Sample
                        </button>
                        <button
                          type="button"
                          onClick={() => vscodeSettingsFileRef.current?.click()}
                          className="flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium"
                          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                        >
                          <Upload className="h-3 w-3" style={{ color: palette.accent }} />
                          Upload File
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={7}
                      value={vscodeSettingsDraft}
                      onChange={(e) => setVscodeSettingsDraft(e.target.value)}
                      placeholder='{ "workbench.colorTheme": "Catppuccin", "editor.fontSize": 15, "editor.tabSize": 4 }'
                      spellCheck={false}
                      className="w-full rounded-md p-3 font-mono text-xs outline-none"
                      style={{ backgroundColor: palette.bg, border: `1px solid ${palette.border}`, color: palette.text }}
                    />
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        disabled={!vscodeSettingsDraft.trim()}
                        onClick={() => applyVsCodeSettingsText(vscodeSettingsDraft)}
                        className="cursor-pointer rounded-md px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
                        style={{ backgroundColor: palette.accent, color: palette.bg }}
                      >
                        Import settings.json
                      </button>
                    </div>
                  </div>

                  {/* Import keybindings.json Card */}
                  <div
                    className="rounded-lg p-5"
                    style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.border}` }}
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold" style={{ color: palette.text }}>
                          VS Code <code className="font-mono">keybindings.json</code>
                        </div>
                        <div className="text-[11px]" style={{ color: palette.muted }}>
                          Imports matching VS Code command bindings and automatically flags duplicate key collisions.
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          ref={vscodeKeysFileRef}
                          type="file"
                          accept=".json,.jsonc"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              const txt = String(reader.result ?? '');
                              setVscodeKeysDraft(txt);
                              applyVsCodeKeybindingsText(txt);
                            };
                            reader.readAsText(f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setVscodeKeysDraft(
                              `[\n  { "key": "ctrl+k", "command": "workbench.action.quickOpen" },\n  { "key": "ctrl+\`", "command": "workbench.action.terminal.toggleTerminal" },\n  { "key": "alt+f", "command": "editor.action.formatDocument" }\n]`
                            )
                          }
                          className="cursor-pointer rounded px-2.5 py-1 text-[11px]"
                          style={{ backgroundColor: palette.surface, color: palette.muted }}
                        >
                          Load Sample
                        </button>
                        <button
                          type="button"
                          onClick={() => vscodeKeysFileRef.current?.click()}
                          className="flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium"
                          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                        >
                          <Upload className="h-3 w-3" style={{ color: palette.highlight }} />
                          Upload File
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={5}
                      value={vscodeKeysDraft}
                      onChange={(e) => setVscodeKeysDraft(e.target.value)}
                      placeholder='[{ "key": "ctrl+`", "command": "workbench.action.terminal.toggleTerminal" }]'
                      spellCheck={false}
                      className="w-full rounded-md p-3 font-mono text-xs outline-none"
                      style={{ backgroundColor: palette.bg, border: `1px solid ${palette.border}`, color: palette.text }}
                    />
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        disabled={!vscodeKeysDraft.trim()}
                        onClick={() => applyVsCodeKeybindingsText(vscodeKeysDraft)}
                        className="cursor-pointer rounded-md px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
                        style={{ backgroundColor: palette.accent, color: palette.bg }}
                      >
                        Import keybindings.json
                      </button>
                    </div>
                  </div>
                </section>
              )}

            {/* NEOVIM LUA SECTION */}
            {(section === 'lua' || q) && matchesQuery('lua', 'init.lua', 'neovim', 'keymap', 'leader', 'config') && (
              <section className="mb-10">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    Live Neovim Configuration (.mindforge/init.lua)
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: palette.muted }}>
                    Every IDE preference, plugin declaration, and custom &lt;leader&gt; keymap stays synchronized with your live Lua file. Save init.lua with Ctrl+S or run :source to hot-reload immediately.
                  </p>
                </div>

                <div className="mb-5 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenInitLua();
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold"
                    style={{ backgroundColor: palette.accent, color: palette.bg }}
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    Edit .mindforge/init.lua
                  </button>
                  <button
                    type="button"
                    onClick={onSyncSettingsToLua}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-4 py-2 text-xs font-medium"
                    style={{
                      backgroundColor: palette.surface,
                      border: `1px solid ${palette.border}`,
                      color: palette.text,
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Overwrite init.lua from Preferences
                  </button>
                </div>

                <pre
                  className="max-h-96 overflow-auto rounded-lg p-4 font-mono text-xs leading-relaxed"
                  style={{
                    backgroundColor: palette.sidebarBg,
                    border: `1px solid ${palette.border}`,
                    color: palette.text,
                  }}
                >
                  {initLuaSource}
                </pre>
              </section>
            )}

            {/* CARET SECTION */}
            {(section === 'carets' || q) && matchesQuery('caret', 'cursor', 'blink', 'particle', 'neon', 'beam', 'block') && (
              <section className="mb-10">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    Caret Style & Animations
                  </h2>
                  <p className="mt-1 text-xs" style={{ color: palette.muted }}>
                    Pixel-aligned 60fps canvas caret rendered cleanly on your active line.
                  </p>
                </div>

                <SettingRow
                  title="Caret Blink"
                  description="Smoothly fade cursor when idle; stays solid while actively typing."
                  palette={palette}
                  control={
                    <ToggleSwitch
                      checked={settings.caretBlink}
                      accent={palette.accent}
                      surface={palette.surface}
                      border={palette.border}
                      onChange={(next) => onUpdateSettings({ caretBlink: next })}
                    />
                  }
                />

                <SettingRow
                  title="Kinetic Particle Effects"
                  description="Enable subtle micro-particles for Fire, Water, Snow, Electric, Comet, and Matrix styles."
                  palette={palette}
                  control={
                    <ToggleSwitch
                      checked={settings.caretAnimations}
                      accent={palette.accent}
                      surface={palette.surface}
                      border={palette.border}
                      onChange={(next) => onUpdateSettings({ caretAnimations: next })}
                    />
                  }
                />

                <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {ALL_CARETS.map((c) => {
                    const active = settings.caretKind === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onUpdateSettings({ caretKind: c.id })}
                        className="cursor-pointer rounded-lg p-3 text-left transition-colors"
                        style={{
                          backgroundColor: active ? hexWithAlpha(palette.accent, 0.12) : palette.surface,
                          border: `1px solid ${active ? palette.accent : hexWithAlpha(palette.border, 0.8)}`,
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold" style={{ color: active ? palette.accent : palette.text }}>
                            {c.label}
                          </span>
                          {active && <Check className="h-3.5 w-3.5" style={{ color: palette.accent }} />}
                        </div>
                        <div className="mt-1 text-[11px]" style={{ color: palette.muted }}>
                          {c.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* LUNALINE STATUS BAR SECTION */}
            {(section === 'lunaline' || q) && matchesQuery('lunaline', 'status', 'bar', 'pill', 'powerline', 'minimal') && (
              <section className="mb-10">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    LunaLine Status Bar
                  </h2>
                  <p className="mt-1 text-xs" style={{ color: palette.muted }}>
                    Customize the bottom status line style and color mode.
                  </p>
                </div>

                <SettingRow
                  title="Show Status Bar"
                  description="Display mode, active file path, line/column cursor, zoom level, and quick terminal actions."
                  palette={palette}
                  control={
                    <ToggleSwitch
                      checked={settings.lunaline.enabled}
                      accent={palette.accent}
                      surface={palette.surface}
                      border={palette.border}
                      onChange={(next) => onUpdateSettings({ lunaline: { ...settings.lunaline, enabled: next } })}
                    />
                  }
                />

                <SettingRow
                  title="Segment Geometry"
                  description="Choose how status segments are framed along the bottom rail."
                  luaKey="vim.g.lunaline_style"
                  palette={palette}
                  control={
                    <div
                      className="inline-flex rounded-md p-0.5"
                      style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                    >
                      {(['pill', 'powerline', 'floating', 'minimal'] as LunaStyle[]).map((st) => {
                        const active = settings.lunaline.style === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => onUpdateSettings({ lunaline: { ...settings.lunaline, style: st } })}
                            className="cursor-pointer rounded px-2.5 py-1 text-xs font-medium capitalize"
                            style={{
                              backgroundColor: active ? palette.accent : 'transparent',
                              color: active ? palette.bg : palette.muted,
                            }}
                          >
                            {st}
                          </button>
                        );
                      })}
                    </div>
                  }
                />

                <SettingRow
                  title="Mode Indicator Palette"
                  description="Dynamic colors Normal/Insert/Visual distinctly; Theme Accent matches your active palette."
                  palette={palette}
                  control={
                    <div
                      className="inline-flex rounded-md p-0.5"
                      style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                    >
                      {(['dynamic', 'theme_accent', 'monochrome'] as LunaColorMode[]).map((cm) => {
                        const active = settings.lunaline.colorMode === cm;
                        return (
                          <button
                            key={cm}
                            type="button"
                            onClick={() => onUpdateSettings({ lunaline: { ...settings.lunaline, colorMode: cm } })}
                            className="cursor-pointer rounded px-2.5 py-1 text-xs font-medium capitalize whitespace-nowrap"
                            style={{
                              backgroundColor: active ? palette.accent : 'transparent',
                              color: active ? palette.bg : palette.muted,
                            }}
                          >
                            {cm.replace('_', ' ')}
                          </button>
                        );
                      })}
                    </div>
                  }
                />
              </section>
            )}

            {/* SOUNDS SECTION */}
            {(section === 'sounds' || q) && matchesQuery('sound', 'audio', 'keyboard', 'thocky', 'clacky', 'mechanical') && (
              <section className="mb-10">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    Mechanical Keystroke Audio
                  </h2>
                  <p className="mt-1 text-xs" style={{ color: palette.muted }}>
                    Synthesized tactile switch acoustics — click any profile to preview immediately.
                  </p>
                </div>

                <div className="space-y-2">
                  {SOUND_PROFILES.map((sp) => {
                    const active = settings.soundProfile === sp.id;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ soundProfile: sp.id });
                          soundEngine.play(sp.id);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-3 text-left transition-colors"
                        style={{
                          backgroundColor: active ? hexWithAlpha(palette.accent, 0.12) : palette.surface,
                          border: `1px solid ${active ? palette.accent : hexWithAlpha(palette.border, 0.8)}`,
                        }}
                      >
                        <div>
                          <div className="text-xs font-semibold" style={{ color: active ? palette.accent : palette.text }}>
                            {sp.name}
                          </div>
                          <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
                            {sp.description}
                          </div>
                        </div>
                        <Volume2 className="h-4 w-4 shrink-0" style={{ color: active ? palette.accent : palette.muted }} />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* FILES, SEARCH & AGENT EXCLUSIONS SECTION */}
            {(section === 'exclusions' || q) &&
              matchesQuery(
                'exclude',
                'ignore',
                'node_modules',
                '.git',
                '.gitignore',
                'agent',
                'search',
                'hidden',
                'env',
                'files.exclude'
              ) && (
                <section className="mb-10">
                  <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                        Files, Search &amp; Agent Exclusions
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed" style={{ color: palette.muted }}>
                        Matching files and folders are hidden from Explorer, Quick Open, Workspace Search, Project Graph,
                        and strictly blocked from the AI Agent context (VS Code <code className="font-mono">files.exclude</code>).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings({ excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS] });
                        onStatusToast?.('Restored default exclusion patterns');
                      }}
                      className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap"
                      style={{
                        backgroundColor: palette.surface,
                        border: `1px solid ${hexWithAlpha(palette.border, 0.9)}`,
                        color: palette.text,
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                      Reset Defaults
                    </button>
                  </div>

                  {/* Live Enforcement Summary Strip */}
                  <div
                    className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-xs"
                    style={{
                      backgroundColor: palette.sidebarBg,
                      border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
                    }}
                  >
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
                      <div>
                        <div className="font-medium" style={{ color: palette.text }}>
                          Agent &amp; Search Privacy Shield Active
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: palette.muted }}>
                          {(settings.excludePatterns ?? []).length} active rules ·{' '}
                          {excludedStats.hiddenFiles + excludedStats.hiddenFolders} workspace item
                          {excludedStats.hiddenFiles + excludedStats.hiddenFolders === 1 ? '' : 's'} currently excluded
                        </div>
                      </div>
                    </div>
                    {excludedStats.hiddenPaths.length > 0 && (
                      <div className="font-mono text-[11px]" style={{ color: palette.accent }}>
                        Hidden: {excludedStats.hiddenPaths.slice(0, 4).join(', ')}
                        {excludedStats.hiddenPaths.length > 4 ? ` +${excludedStats.hiddenPaths.length - 4}` : ''}
                      </div>
                    )}
                  </div>

                  {/* Preset Quick Toggles */}
                  <div className="mb-6">
                    <div className="mb-2 text-xs font-semibold" style={{ color: palette.text }}>
                      Common Exclusions
                    </div>
                    <div>
                      {PRESET_EXCLUDE_PATTERNS.map((preset) => {
                        const enabled = (settings.excludePatterns ?? []).some(
                          (p) => p.toLowerCase() === preset.pattern.toLowerCase()
                        );
                        return (
                          <SettingRow
                            key={preset.pattern}
                            title={preset.label}
                            luaKey={`**/${preset.pattern}`}
                            description={preset.description}
                            palette={palette}
                            control={
                              <ToggleSwitch
                                checked={enabled}
                                accent={palette.accent}
                                surface={palette.surface}
                                border={palette.border}
                                onChange={() => toggleExcludePattern(preset.pattern)}
                              />
                            }
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Glob Pattern Input + Active Rules List */}
                  <div className="space-y-3 pt-2">
                    <div>
                      <div className="text-xs font-semibold" style={{ color: palette.text }}>
                        Custom Glob Patterns
                      </div>
                      <p className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
                        Add folder names, exact filenames, or wildcard globs like <code className="font-mono">*.log</code>,{' '}
                        <code className="font-mono">coverage</code>, or <code className="font-mono">tmp/*</code>.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        value={customExcludeDraft}
                        onChange={(e) => setCustomExcludeDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomExcludePattern();
                          }
                        }}
                        placeholder="e.g. *.log, coverage, .DS_Store, secrets/*"
                        className="min-w-0 flex-1 rounded-md px-3 py-2 font-mono text-xs outline-none"
                        style={{
                          backgroundColor: palette.sidebarBg,
                          border: `1px solid ${hexWithAlpha(palette.border, 0.9)}`,
                          color: palette.text,
                        }}
                      />
                      <button
                        type="button"
                        onClick={addCustomExcludePattern}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                        style={{ backgroundColor: palette.accent, color: palette.bg }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Pattern
                      </button>
                    </div>

                    {(settings.excludePatterns ?? []).length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {(settings.excludePatterns ?? []).map((pat) => (
                          <div
                            key={pat}
                            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px]"
                            style={{
                              backgroundColor: palette.surface,
                              border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
                              color: palette.text,
                            }}
                          >
                            <span>{pat}</span>
                            <button
                              type="button"
                              onClick={() => toggleExcludePattern(pat)}
                              data-tooltip={`Remove ${pat}`}
                              className="cursor-pointer opacity-60 transition-opacity hover:opacity-100"
                              style={{ color: palette.muted }}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}

            {/* WORKSPACE & BACKUP SECTION */}
            {(section === 'workspace' || q) && matchesQuery('backup', 'export', 'import', 'reset', 'workspace', 'json') && (
              <section className="mb-10">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    Workspace & Backups
                  </h2>
                  <p className="mt-1 text-xs" style={{ color: palette.muted }}>
                    Import local source files, export a complete JSON workspace snapshot, or restore starter templates.
                  </p>
                </div>

                <SettingRow
                  title="Export Workspace Snapshot"
                  description="Download all directories, Python/TS/Lua files, scans, and preferences as JSON."
                  palette={palette}
                  control={
                    <button
                      type="button"
                      onClick={onExportVault}
                      className="flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium"
                      style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                    >
                      <Download className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                      Export JSON
                    </button>
                  }
                />

                <SettingRow
                  title="Import Local Files"
                  description="Load .py, .ts, .js, .css, .lua, or .md files directly into the workspace."
                  palette={palette}
                  control={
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
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium"
                        style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                      >
                        <Upload className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
                        Choose Files
                      </button>
                    </>
                  }
                />

                <SettingRow
                  title="Restore Starter Workspace"
                  description="Reset workspace files to the default Python, TypeScript, CSS, Docs, and init.lua template."
                  palette={palette}
                  control={
                    <button
                      type="button"
                      onClick={onResetVault}
                      className="flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium text-rose-400"
                      style={{
                        backgroundColor: hexWithAlpha('#F43F5E', 0.1),
                        border: `1px solid ${hexWithAlpha('#F43F5E', 0.35)}`,
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset Workspace
                    </button>
                  }
                />
              </section>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
