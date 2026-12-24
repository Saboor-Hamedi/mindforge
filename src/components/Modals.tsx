import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  FileCode2,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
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
  FileWithPath,
  LunaColorMode,
  LunaStyle,
  ThemePalette,
  WorkspaceNode,
} from '../types';
import { CORE_THEME_KINDS, getThemePalette, hexWithAlpha, PACK_THEME_KINDS, PALETTE_SWATCHES } from '../data/themes';
import { SOUND_PROFILES, soundEngine } from '../utils/soundEngine';
import { COMMAND_CATALOG } from '../utils/commands';
import { fuzzyScore } from '../utils/wikilinks';
import { getLanguageBadge } from '../utils/workspace';

/* ─── QUICK FILE / COMMAND PALETTE (Ctrl+P / Ctrl+Shift+P) ────────────────── */

export const QuickPaletteModal: React.FC<{
  open: boolean;
  initialMode: 'files' | 'commands';
  files: FileWithPath[];
  palette: ThemePalette;
  fontFamily: string;
  onSelectFile: (id: string) => void;
  onCreateFileByPath: (path: string) => void;
  onRunCommand: (cmd: string) => void;
  onClose: () => void;
}> = ({
  open,
  initialMode,
  files,
  palette,
  fontFamily,
  onSelectFile,
  onCreateFileByPath,
  onRunCommand,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery(initialMode === 'commands' ? '>' : '');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open, initialMode]);

  const isCommandMode = query.startsWith('>');
  const cleanQuery = isCommandMode ? query.slice(1).trim() : query.trim();

  const items = useMemo(() => {
    if (isCommandMode) {
      return COMMAND_CATALOG.map((c) => ({
        id: c.cmd,
        badge: 'CMD',
        badgeColor: palette.accent,
        title: c.usage,
        subtitle: c.description,
        score: cleanQuery ? fuzzyScore(cleanQuery, `${c.cmd} ${c.description}`) : 1,
        action: () => onRunCommand(`:${c.cmd}`),
      }))
        .filter((x) => x.score !== null)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, 12);
    }

    const fileMatches = files
      .map((f) => {
        const b = getLanguageBadge(f.language);
        return {
          id: f.id,
          badge: b.short,
          badgeColor: b.color,
          title: f.path,
          subtitle: f.content.replace(/\s+/g, ' ').slice(0, 76),
          score: cleanQuery ? fuzzyScore(cleanQuery, `${f.path} ${f.name}`) : 1,
          action: () => onSelectFile(f.id),
        };
      })
      .filter((x) => x.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 12);

    if (cleanQuery && !files.some((f) => f.path.toLowerCase() === cleanQuery.toLowerCase())) {
      fileMatches.push({
        id: '__create__',
        badge: 'NEW',
        badgeColor: palette.accent,
        title: `Create file "${cleanQuery}"`,
        subtitle: 'Creates nested directories automatically if path contains "/"',
        score: 0,
        action: () => onCreateFileByPath(cleanQuery),
      });
    }
    return fileMatches;
  }, [isCommandMode, cleanQuery, files, palette.accent, onRunCommand, onSelectFile, onCreateFileByPath]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-20 backdrop-blur-[2px]"
      onClick={onClose}
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      <div
        className="w-[92%] max-w-xl overflow-hidden rounded-xl shadow-2xl"
        style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.accent}` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3" style={{ borderBottom: `1px solid ${palette.border}` }}>
          {isCommandMode ? (
            <Terminal className="h-4 w-4" style={{ color: palette.accent }} />
          ) : (
            <Search className="h-4 w-4" style={{ color: palette.accent }} />
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onClose(); }
              else if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) setSelectedIdx((i) => (i + 1) % items.length); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) setSelectedIdx((i) => (i - 1 + items.length) % items.length); }
              else if (e.key === 'Enter') { e.preventDefault(); items[selectedIdx]?.action(); onClose(); }
            }}
            placeholder={isCommandMode ? 'Search IDE commands...' : 'Fuzzy find files across directories... (">" for commands)'}
            className="flex-1 bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {items.map((item, idx) => {
            const active = idx === selectedIdx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { item.action(); onClose(); }}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2 text-left text-xs"
                style={{ backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent' }}
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold" style={{ color: active ? palette.accent : palette.text }}>
                    {item.title}
                  </div>
                  <div className="truncate text-[11px]" style={{ color: palette.muted }}>
                    {item.subtitle}
                  </div>
                </div>
                <span className="shrink-0 text-[10px] font-bold" style={{ color: item.badgeColor }}>
                  {item.badge}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ─── SETTINGS & LUA SYNC MODAL (Ctrl+,) ───────────────────────────────────── */

type SettingsTab = 'theme' | 'editor' | 'lua' | 'carets' | 'sounds' | 'lunaline' | 'backup';

const ALL_CARETS: Array<{ id: CaretKind; label: string; desc: string }> = [
  { id: 'neon', label: 'Neon', desc: 'Multi-layer atmospheric glow' },
  { id: 'fire', label: 'Fire', desc: 'Glowing flame with rising sparks' },
  { id: 'water', label: 'Water', desc: 'Liquid droplets with gravity' },
  { id: 'electric', label: 'Electric', desc: 'Crackling high-voltage arcs' },
  { id: 'matrix', label: 'Matrix', desc: 'Green phosphor rain glyphs' },
  { id: 'ice', label: 'Ice', desc: 'Crystalline cyan frost shards' },
  { id: 'snow', label: 'Snow', desc: 'Drifting soft winter flakes' },
  { id: 'candle', label: 'Candle', desc: 'Warm flickering flame ember' },
  { id: 'glitch', label: 'Glitch', desc: 'Cyberpunk RGB split jitter' },
  { id: 'heartbeat', label: 'Heartbeat', desc: 'Organic pulsing aura' },
  { id: 'comet', label: 'Comet', desc: 'Motion-blur fading trail' },
  { id: 'rainbow', label: 'Rainbow', desc: 'Continuous HSV spectrum' },
  { id: 'block', label: 'Block', desc: 'Solid classic terminal block' },
  { id: 'beam', label: 'Beam', desc: 'Precision vertical bar' },
  { id: 'underline', label: 'Underline', desc: 'Classic underscore cursor' },
];

export const SettingsModal: React.FC<{
  open: boolean;
  settings: AppSettings;
  palette: ThemePalette;
  initLuaSource: string;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSyncSettingsToLua: () => void;
  onOpenInitLua: () => void;
  onExportVault: () => void;
  onImportFiles: (files: FileList) => void;
  onResetVault: () => void;
  onClose: () => void;
}> = ({
  open,
  settings,
  palette,
  initLuaSource,
  onUpdateSettings,
  onSyncSettingsToLua,
  onOpenInitLua,
  onExportVault,
  onImportFiles,
  onResetVault,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('theme');
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'theme', label: 'Themes', icon: <Palette className="h-3.5 w-3.5" /> },
    { id: 'editor', label: 'Editor & Vim', icon: <Sliders className="h-3.5 w-3.5" /> },
    { id: 'lua', label: 'Neovim Lua', icon: <FileCode2 className="h-3.5 w-3.5" /> },
    { id: 'carets', label: 'Carets', icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: 'sounds', label: 'Sounds', icon: <Volume2 className="h-3.5 w-3.5" /> },
    { id: 'lunaline', label: 'LunaLine', icon: <Terminal className="h-3.5 w-3.5" /> },
    { id: 'backup', label: 'Backup', icon: <Database className="h-3.5 w-3.5" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      style={{ fontFamily: `"${settings.fontFamily}", monospace` }}
    >
      <div
        className="flex h-[580px] w-full max-w-3xl overflow-hidden rounded-xl shadow-2xl"
        style={{ backgroundColor: palette.bg, border: `1px solid ${palette.border}` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex w-44 shrink-0 flex-col p-3"
          style={{ backgroundColor: palette.sidebarBg, borderRight: `1px solid ${palette.border}` }}
        >
          <div className="mb-3 px-2 text-xs font-bold" style={{ color: palette.accent }}>
            IDE Settings
          </div>
          <div className="space-y-1">
            {tabs.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                    color: active ? palette.accent : palette.text,
                  }}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div
            className="flex items-center justify-between px-5 py-3"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}
          >
            <span className="text-xs font-semibold" style={{ color: palette.text }}>
              {tabs.find((t) => t.id === tab)?.label}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onSyncSettingsToLua}
                className="flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-[11px]"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.16),
                  color: palette.accent,
                }}
              >
                <RefreshCw className="h-3 w-3" />
                Write to init.lua
              </button>
              <button type="button" onClick={onClose} className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100" style={{ color: palette.muted }}>
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
            {tab === 'theme' && (() => {
              const packActive =
                settings.installedPlugins.includes('tokyo-midnight-pack') &&
                !settings.disabledPlugins.includes('tokyo-midnight-pack');
              const availableThemes = packActive
                ? [...CORE_THEME_KINDS, ...PACK_THEME_KINDS]
                : CORE_THEME_KINDS;
              return (
              <>
                <div>
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="font-semibold" style={{ color: palette.text }}>
                      {availableThemes.length} Calibrated IDE Themes
                    </span>
                    <span className="text-[11px]" style={{ color: palette.muted }}>
                      {packActive ? 'Midnight & Synth Pack active' : 'Install Theme Pack in Marketplace for +4'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {availableThemes.map((kind) => {
                      const p = getThemePalette(kind);
                      const active = settings.themeKind === kind;
                      return (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => onUpdateSettings({ themeKind: kind, accentOverrides: { accent: null, text: null } })}
                          className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left"
                          style={{
                            backgroundColor: p.bg,
                            border: `1.5px solid ${active ? p.accent : p.border}`,
                            color: p.text,
                          }}
                        >
                          <span className="truncate text-[11px] font-medium">{p.displayName}</span>
                          <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: p.accent }} />
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-semibold" style={{ color: palette.text }}>Custom Accent Override</span>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ accentOverrides: { accent: null, text: null } })}
                      className="cursor-pointer text-[11px] underline"
                      style={{ color: palette.muted }}
                    >
                      Reset
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PALETTE_SWATCHES.map((s) => (
                      <button
                        key={s.hex}
                        type="button"
                        title={s.name}
                        onClick={() => onUpdateSettings({ accentOverrides: { ...settings.accentOverrides, accent: s.hex } })}
                        className="h-6 w-6 cursor-pointer rounded-full border-2"
                        style={{
                          backgroundColor: s.hex,
                          borderColor: settings.accentOverrides.accent === s.hex ? '#FFFFFF' : 'transparent',
                        }}
                      />
                    ))}
                  </div>
                </div>
              </>
              );
            })()}

            {tab === 'editor' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {(['vim', 'hybrid'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onUpdateSettings({ editorInputMode: m })}
                      className="cursor-pointer rounded-lg p-3 text-left"
                      style={{
                        backgroundColor: palette.surface,
                        border: `1.5px solid ${settings.editorInputMode === m ? palette.accent : palette.border}`,
                      }}
                    >
                      <div className="font-semibold uppercase" style={{ color: palette.accent }}>{m} Mode</div>
                      <div className="mt-1 text-[11px]" style={{ color: palette.muted }}>
                        {m === 'vim' ? 'Neovim modal motions, gd/K wikilinks & <leader> keymaps' : 'Modeless editing with full shortcuts'}
                      </div>
                    </button>
                  ))}
                </div>

                <div>
                  <div className="mb-2 font-semibold" style={{ color: palette.text }}>Monospace Font</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['JetBrains Mono', 'Fira Code', 'Victor Mono'] as EditorFont[]).map((font) => (
                      <button
                        key={font}
                        type="button"
                        onClick={() => onUpdateSettings({ fontFamily: font })}
                        className="cursor-pointer rounded-lg px-3 py-2 text-center"
                        style={{
                          fontFamily: `"${font}", monospace`,
                          backgroundColor: palette.surface,
                          border: `1.5px solid ${settings.fontFamily === font ? palette.accent : palette.border}`,
                          color: palette.text,
                        }}
                      >
                        {font}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <div className="mb-1 flex justify-between">
                      <span className="font-semibold" style={{ color: palette.text }}>Font Size</span>
                      <span className="tabular-nums" style={{ color: palette.accent }}>{settings.fontSize}px</span>
                    </div>
                    <input type="range" min={12} max={22} value={settings.fontSize} onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })} className="w-full" />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between">
                      <span className="font-semibold" style={{ color: palette.text }}>Zoom</span>
                      <span className="tabular-nums" style={{ color: palette.accent }}>{Math.round(settings.zoomLevel * 100)}%</span>
                    </div>
                    <input type="range" min={70} max={200} step={10} value={Math.round(settings.zoomLevel * 100)} onChange={(e) => onUpdateSettings({ zoomLevel: Number(e.target.value) / 100 })} className="w-full" />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between">
                      <span className="font-semibold" style={{ color: palette.text }}>Tab Width</span>
                      <span className="tabular-nums" style={{ color: palette.accent }}>{settings.tabSize} sp</span>
                    </div>
                    <input type="range" min={2} max={8} step={2} value={settings.tabSize} onChange={(e) => onUpdateSettings({ tabSize: Number(e.target.value) })} className="w-full" />
                  </div>
                </div>

                <div className="space-y-2">
                  {[
                    { key: 'wikilinksInComments', label: 'Enable [[Wikilinks]] & Hover Previews in Code Comments' },
                    { key: 'inlineMode', label: 'Live Inline Markdown Rendering for .md Files' },
                    { key: 'showLineNumbers', label: 'Show Line Numbers (vim.opt.number)' },
                    { key: 'relativeLineNumbers', label: 'Relative Line Numbers (vim.opt.relativenumber)' },
                    { key: 'highlightActiveLine', label: 'Highlight Active Line (vim.opt.cursorline)' },
                    { key: 'wordWrap', label: 'Soft Word Wrap (vim.opt.wrap)' },
                    { key: 'showCmdHud', label: 'Show Neovim Floating Keystroke HUD' },
                  ].map((item) => (
                    <label key={item.key} className="flex cursor-pointer items-center justify-between rounded px-3 py-2" style={{ backgroundColor: palette.surface }}>
                      <span style={{ color: palette.text }}>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(settings[item.key as keyof AppSettings])}
                        onChange={(e) => onUpdateSettings({ [item.key]: e.target.checked })}
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {tab === 'lua' && (
              <div className="space-y-4">
                <p className="leading-relaxed" style={{ color: palette.muted }}>
                  Your workspace includes a live Neovim-compatible <strong style={{ color: palette.text }}>.mindforge/init.lua</strong>.
                  Edit it directly in the editor and press <code>Ctrl+S</code> or run <code>:source</code> to hot-reload options, themes, carets, and custom <code>&lt;leader&gt;</code> keymaps.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenInitLua();
                      onClose();
                    }}
                    className="cursor-pointer rounded px-3.5 py-2 font-semibold"
                    style={{ backgroundColor: palette.accent, color: palette.bg }}
                  >
                    Open .mindforge/init.lua in Editor
                  </button>
                  <button
                    type="button"
                    onClick={onSyncSettingsToLua}
                    className="cursor-pointer rounded px-3.5 py-2"
                    style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                  >
                    Overwrite init.lua from UI Settings
                  </button>
                </div>
                <pre
                  className="max-h-64 overflow-auto rounded-lg p-3.5 text-[11px] leading-relaxed"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                >
                  {initLuaSource}
                </pre>
              </div>
            )}

            {tab === 'carets' && (
              <div className="space-y-4">
                <div className="flex items-center gap-5">
                  <label className="flex cursor-pointer items-center gap-2" style={{ color: palette.text }}>
                    <input type="checkbox" checked={settings.caretAnimations} onChange={(e) => onUpdateSettings({ caretAnimations: e.target.checked })} />
                    Particle Animations
                  </label>
                  <label className="flex cursor-pointer items-center gap-2" style={{ color: palette.text }}>
                    <input type="checkbox" checked={settings.caretBlink} onChange={(e) => onUpdateSettings({ caretBlink: e.target.checked })} />
                    Cursor Blink
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {ALL_CARETS.map((c) => {
                    const active = settings.caretKind === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onUpdateSettings({ caretKind: c.id })}
                        className="cursor-pointer rounded-lg p-2.5 text-left"
                        style={{ backgroundColor: palette.surface, border: `1.5px solid ${active ? palette.accent : palette.border}` }}
                      >
                        <div className="font-semibold" style={{ color: active ? palette.accent : palette.text }}>{c.label}</div>
                        <div className="mt-0.5 text-[10px]" style={{ color: palette.muted }}>{c.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'sounds' && (
              <div className="space-y-2">
                {SOUND_PROFILES.map((sp) => {
                  const active = settings.soundProfile === sp.id;
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => { onUpdateSettings({ soundProfile: sp.id }); soundEngine.play(sp.id); }}
                      className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3.5 py-2.5 text-left"
                      style={{ backgroundColor: palette.surface, border: `1.5px solid ${active ? palette.accent : palette.border}` }}
                    >
                      <div>
                        <div className="font-semibold" style={{ color: active ? palette.accent : palette.text }}>{sp.name}</div>
                        <div className="text-[11px]" style={{ color: palette.muted }}>{sp.description}</div>
                      </div>
                      <Volume2 className="h-4 w-4" style={{ color: active ? palette.accent : palette.muted }} />
                    </button>
                  );
                })}
              </div>
            )}

            {tab === 'lunaline' && (
              <div className="space-y-4">
                <label className="flex cursor-pointer items-center justify-between rounded px-3 py-2" style={{ backgroundColor: palette.surface }}>
                  <span style={{ color: palette.text }}>Enable LunaLine Status Bar</span>
                  <input type="checkbox" checked={settings.lunaline.enabled} onChange={(e) => onUpdateSettings({ lunaline: { ...settings.lunaline, enabled: e.target.checked } })} />
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(['pill', 'powerline', 'floating', 'minimal'] as LunaStyle[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => onUpdateSettings({ lunaline: { ...settings.lunaline, style: st } })}
                      className="cursor-pointer rounded px-2 py-2 text-center capitalize"
                      style={{
                        backgroundColor: palette.surface,
                        border: `1.5px solid ${settings.lunaline.style === st ? palette.accent : palette.border}`,
                        color: settings.lunaline.style === st ? palette.accent : palette.text,
                      }}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['dynamic', 'theme_accent', 'monochrome'] as LunaColorMode[]).map((cm) => (
                    <button
                      key={cm}
                      type="button"
                      onClick={() => onUpdateSettings({ lunaline: { ...settings.lunaline, colorMode: cm } })}
                      className="cursor-pointer rounded px-2 py-2 text-center capitalize"
                      style={{
                        backgroundColor: palette.surface,
                        border: `1.5px solid ${settings.lunaline.colorMode === cm ? palette.accent : palette.border}`,
                        color: settings.lunaline.colorMode === cm ? palette.accent : palette.text,
                      }}
                    >
                      {cm.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === 'backup' && (
              <div className="space-y-3">
                <button type="button" onClick={onExportVault} className="flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-3" style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}>
                  <div className="text-left">
                    <div className="font-semibold">Export Workspace Snapshot (JSON)</div>
                    <div className="text-[11px]" style={{ color: palette.muted }}>All directories, code files, init.lua, and settings</div>
                  </div>
                  <Download className="h-4 w-4" style={{ color: palette.accent }} />
                </button>

                <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-3" style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}>
                  <div className="text-left">
                    <div className="font-semibold">Import Source or Markdown Files</div>
                    <div className="text-[11px]" style={{ color: palette.muted }}>Supports .ts, .tsx, .js, .py, .css, .lua, .md, .json</div>
                  </div>
                  <Upload className="h-4 w-4" style={{ color: palette.highlight }} />
                </button>
                <input ref={fileRef} type="file" accept=".ts,.tsx,.js,.jsx,.py,.css,.lua,.md,.json,.html,.sql,.rs,.sh,.txt" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) { onImportFiles(e.target.files); e.target.value = ''; } }} />

                <button type="button" onClick={onResetVault} className="flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-3" style={{ backgroundColor: hexWithAlpha('#EF4444', 0.1), border: '1px solid rgba(239,68,68,0.35)', color: '#FCA5A5' }}>
                  <div className="text-left">
                    <div className="font-semibold">Reset Starter IDE Project</div>
                    <div className="text-[11px] opacity-80">Restore default TypeScript, Python, CSS, Lua &amp; Docs workspace</div>
                  </div>
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ─── CREATE FILE / FOLDER MODAL ───────────────────────────────────────────── */

export const CreateNodeModal: React.FC<{
  request: { kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null;
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (kind: 'file' | 'folder', parentId: string | null, name: string) => void;
  onClose: () => void;
}> = ({ request, palette, fontFamily, onConfirm, onClose }) => {
  const [name, setName] = useState('');

  useEffect(() => {
    if (request) setName('');
  }, [request]);

  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            onConfirm(request.kind, request.parentId, name.trim());
            onClose();
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl p-5 shadow-2xl"
        style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.accent}` }}
      >
        <div>
          <div className="text-xs font-bold" style={{ color: palette.accent }}>
            {request.kind === 'folder' ? 'New Directory' : 'New Source File'}
          </div>
          <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
            Location: {request.parentPath || '/ (workspace root)'}
          </div>
        </div>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={request.kind === 'folder' ? 'e.g. components or services' : 'e.g. parser.ts, script.py, theme.css, notes.md'}
          className="w-full rounded px-3 py-2 text-xs outline-none"
          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
        />
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" onClick={onClose} className="cursor-pointer rounded px-3 py-1.5" style={{ backgroundColor: palette.surface, color: palette.muted }}>
            Cancel
          </button>
          <button type="submit" className="cursor-pointer rounded px-4 py-1.5 font-semibold" style={{ backgroundColor: palette.accent, color: palette.bg }}>
            Create
          </button>
        </div>
      </form>
    </div>
  );
};

/* ─── RENAME & DELETE NODE MODALS ──────────────────────────────────────────── */

export const RenameModal: React.FC<{
  node: WorkspaceNode | null;
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (id: string, newName: string) => void;
  onClose: () => void;
}> = ({ node, palette, fontFamily, onConfirm, onClose }) => {
  const [name, setName] = useState('');

  useEffect(() => {
    if (node) setName(node.name);
  }, [node]);

  if (!node) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose} style={{ fontFamily: `"${fontFamily}", monospace` }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) { onConfirm(node.id, name.trim()); onClose(); }
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl p-5 shadow-2xl"
        style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.accent}` }}
      >
        <div className="text-xs font-bold" style={{ color: palette.accent }}>
          Rename {node.kind === 'folder' ? 'Directory' : 'File'}
        </div>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded px-3 py-2 text-xs outline-none"
          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
        />
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" onClick={onClose} className="cursor-pointer rounded px-3 py-1.5" style={{ backgroundColor: palette.surface, color: palette.muted }}>
            Cancel
          </button>
          <button type="submit" className="cursor-pointer rounded px-4 py-1.5 font-semibold" style={{ backgroundColor: palette.accent, color: palette.bg }}>
            Rename
          </button>
        </div>
      </form>
    </div>
  );
};

export const DeleteConfirmModal: React.FC<{
  nodes: WorkspaceNode[];
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (ids: string[]) => void;
  onClose: () => void;
}> = ({ nodes, palette, fontFamily, onConfirm, onClose }) => {
  if (nodes.length === 0) return null;

  const isBulk = nodes.length > 1;
  const single = nodes[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose} style={{ fontFamily: `"${fontFamily}", monospace` }}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md space-y-4 rounded-xl p-5 shadow-2xl" style={{ backgroundColor: palette.sidebarBg, border: '1px solid rgba(244,63,94,0.65)' }}>
        <div className="text-xs font-bold text-rose-400">
          {isBulk
            ? `Bulk Delete ${nodes.length} Items`
            : `Delete ${single.kind === 'folder' ? 'Directory' : 'File'}`}
        </div>
        {isBulk ? (
          <div className="space-y-2 text-xs">
            <p className="leading-relaxed" style={{ color: palette.text }}>
              Permanently remove <strong style={{ color: palette.accent }}>{nodes.length} selected items</strong> (including any nested folder contents)?
            </p>
            <div
              className="max-h-32 space-y-1 overflow-y-auto rounded p-2 text-[11px]"
              style={{ backgroundColor: palette.surface, color: palette.muted }}
            >
              {nodes.slice(0, 10).map((n) => (
                <div key={n.id} className="truncate">
                  {n.kind === 'folder' ? `${n.name}/` : n.name}
                </div>
              ))}
              {nodes.length > 10 && <div>…and {nodes.length - 10} more</div>}
            </div>
          </div>
        ) : (
          <p className="text-xs leading-relaxed" style={{ color: palette.text }}>
            Permanently remove <strong style={{ color: palette.accent }}>{single.name}</strong>
            {single.kind === 'folder' ? ' and all files inside it' : ''}?
          </p>
        )}
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" onClick={onClose} className="cursor-pointer rounded px-3 py-1.5" style={{ backgroundColor: palette.surface, color: palette.muted }}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm(nodes.map((n) => n.id));
              onClose();
            }}
            className="cursor-pointer rounded bg-rose-500 px-4 py-1.5 font-semibold text-white"
          >
            {isBulk ? `Delete ${nodes.length} Items` : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
};
