import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  FileText,
  Palette,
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
  LunaColorMode,
  LunaStyle,
  Note,
  ThemePalette,
} from '../types';
import { ALL_THEME_KINDS, getThemePalette, hexWithAlpha, PALETTE_SWATCHES } from '../data/themes';
import { SOUND_PROFILES, soundEngine } from '../utils/soundEngine';
import { COMMAND_CATALOG } from '../utils/commands';
import { fuzzyScore } from '../utils/wikilinks';

/* ─── QUICK FINDER / COMMAND PALETTE (Ctrl+P / Ctrl+Shift+P) ──────────────── */

export const QuickPaletteModal: React.FC<{
  open: boolean;
  initialMode: 'notes' | 'commands';
  notes: Note[];
  palette: ThemePalette;
  fontFamily: string;
  onSelectNote: (id: number) => void;
  onCreateNoteWithTitle: (title: string) => void;
  onRunCommand: (cmd: string) => void;
  onClose: () => void;
}> = ({
  open,
  initialMode,
  notes,
  palette,
  fontFamily,
  onSelectNote,
  onCreateNoteWithTitle,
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
        title: c.usage,
        subtitle: c.description,
        score: cleanQuery ? fuzzyScore(cleanQuery, `${c.cmd} ${c.description}`) : 1,
        action: () => onRunCommand(`:${c.cmd}`),
      }))
        .filter((x) => x.score !== null)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, 12);
    }

    const noteMatches = notes
      .map((n) => ({
        id: String(n.id),
        title: n.topic,
        subtitle: n.body.replace(/\s+/g, ' ').slice(0, 80),
        score: cleanQuery ? fuzzyScore(cleanQuery, `${n.topic} ${n.body.slice(0, 150)}`) : 1,
        action: () => onSelectNote(n.id),
      }))
      .filter((x) => x.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 12);

    if (cleanQuery && !notes.some((n) => n.topic.toLowerCase() === cleanQuery.toLowerCase())) {
      noteMatches.push({
        id: '__create__',
        title: `Create new note "${cleanQuery}"`,
        subtitle: 'Press Enter to create and open immediately',
        score: 0,
        action: () => onCreateNoteWithTitle(cleanQuery),
      });
    }
    return noteMatches;
  }, [isCommandMode, cleanQuery, notes, onRunCommand, onSelectNote, onCreateNoteWithTitle]);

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
        style={{
          backgroundColor: palette.sidebarBg,
          border: `1px solid ${palette.accent}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-2.5 px-4 py-3"
          style={{ borderBottom: `1px solid ${palette.border}` }}
        >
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
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (items.length) setSelectedIdx((i) => (i + 1) % items.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (items.length) setSelectedIdx((i) => (i - 1 + items.length) % items.length);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                items[selectedIdx]?.action();
                onClose();
              }
            }}
            placeholder={
              isCommandMode
                ? 'Search commands...'
                : 'Fuzzy search notes... (prefix with ">" for commands)'
            }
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
                onClick={() => {
                  item.action();
                  onClose();
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2 text-left text-xs"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                }}
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold" style={{ color: active ? palette.accent : palette.text }}>
                    {item.title}
                  </div>
                  <div className="truncate text-[11px]" style={{ color: palette.muted }}>
                    {item.subtitle}
                  </div>
                </div>
                <FileText className="h-3.5 w-3.5 shrink-0 opacity-45" style={{ color: palette.muted }} />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ─── SETTINGS & PREFERENCES MODAL (Ctrl+,) ────────────────────────────────── */

type SettingsTab = 'theme' | 'editor' | 'carets' | 'sounds' | 'lunaline' | 'backup';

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
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onExportVault: () => void;
  onImportFiles: (files: FileList) => void;
  onResetVault: () => void;
  onClose: () => void;
}> = ({
  open,
  settings,
  palette,
  onUpdateSettings,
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
    { id: 'editor', label: 'Editor & Font', icon: <Sliders className="h-3.5 w-3.5" /> },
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
        className="flex h-[560px] w-full max-w-3xl overflow-hidden rounded-xl shadow-2xl"
        style={{
          backgroundColor: palette.bg,
          border: `1px solid ${palette.border}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Settings Tabs */}
        <div
          className="flex w-44 shrink-0 flex-col p-3"
          style={{
            backgroundColor: palette.sidebarBg,
            borderRight: `1px solid ${palette.border}`,
          }}
        >
          <div className="mb-3 px-2 text-xs font-bold tracking-wider" style={{ color: palette.accent }}>
            SETTINGS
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

        {/* Right Content Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            className="flex items-center justify-between px-5 py-3"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}
          >
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: palette.text }}>
              {tabs.find((t) => t.id === tab)?.label}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
            {tab === 'theme' && (
              <>
                <div>
                  <div className="mb-2.5 font-semibold" style={{ color: palette.text }}>
                    19 Calibrated Themes
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {ALL_THEME_KINDS.map((kind) => {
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
                          className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left transition-all"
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
                    <span className="font-semibold" style={{ color: palette.text }}>
                      Custom Accent Color
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          accentOverrides: { ...settings.accentOverrides, accent: null, text: null },
                        })
                      }
                      className="cursor-pointer text-[11px] underline"
                      style={{ color: palette.muted }}
                    >
                      Reset overrides
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PALETTE_SWATCHES.map((s) => (
                      <button
                        key={s.hex}
                        type="button"
                        title={s.name}
                        onClick={() =>
                          onUpdateSettings({
                            accentOverrides: { ...settings.accentOverrides, accent: s.hex },
                          })
                        }
                        className="h-6 w-6 cursor-pointer rounded-full border-2 transition-transform hover:scale-110"
                        style={{
                          backgroundColor: s.hex,
                          borderColor:
                            settings.accentOverrides.accent === s.hex ? '#FFFFFF' : 'transparent',
                        }}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === 'editor' && (
              <div className="space-y-4">
                <div>
                  <div className="mb-2 font-semibold" style={{ color: palette.text }}>
                    Editor Input Engine
                  </div>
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
                        <div className="font-semibold uppercase" style={{ color: palette.accent }}>
                          {m} Mode
                        </div>
                        <div className="mt-1 text-[11px]" style={{ color: palette.muted }}>
                          {m === 'vim'
                            ? 'Modal NORMAL / INSERT / VISUAL motions & text objects'
                            : 'Modeless standard typing with Ctrl shortcuts & : dock'}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-2 font-semibold" style={{ color: palette.text }}>
                    Monospace Font Family
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['JetBrains Mono', 'Fira Code', 'Victor Mono'] as EditorFont[]).map((font) => (
                      <button
                        key={font}
                        type="button"
                        onClick={() => onUpdateSettings({ fontFamily: font })}
                        className="cursor-pointer rounded-lg px-3 py-2.5 text-center"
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

                <div>
                  <div className="mb-1.5 flex justify-between">
                    <span className="font-semibold" style={{ color: palette.text }}>
                      Font Size
                    </span>
                    <span style={{ color: palette.accent }}>{settings.fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={22}
                    value={settings.fontSize}
                    onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div className="space-y-2 pt-1">
                  {[
                    { key: 'inlineMode', label: 'Live Inline Markdown Rendering (Ctrl+E)' },
                    { key: 'showLineNumbers', label: 'Show Line Numbers (:set nu)' },
                    { key: 'showCmdHud', label: 'Show Floating Keystroke HUD (:set showcmd)' },
                    { key: 'showTabs', label: 'Show Document Tabs Strip (:tabs)' },
                    { key: 'showTitlebar', label: 'Show Top Titlebar (:titlebar)' },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-center justify-between rounded px-3 py-2"
                      style={{ backgroundColor: palette.surface }}
                    >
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

            {tab === 'carets' && (
              <div className="space-y-4">
                <div className="flex items-center gap-5">
                  <label className="flex cursor-pointer items-center gap-2" style={{ color: palette.text }}>
                    <input
                      type="checkbox"
                      checked={settings.caretAnimations}
                      onChange={(e) => onUpdateSettings({ caretAnimations: e.target.checked })}
                    />
                    Particle Animations
                  </label>
                  <label className="flex cursor-pointer items-center gap-2" style={{ color: palette.text }}>
                    <input
                      type="checkbox"
                      checked={settings.caretBlink}
                      onChange={(e) => onUpdateSettings({ caretBlink: e.target.checked })}
                    />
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
                        style={{
                          backgroundColor: palette.surface,
                          border: `1.5px solid ${active ? palette.accent : palette.border}`,
                        }}
                      >
                        <div className="font-semibold" style={{ color: active ? palette.accent : palette.text }}>
                          {c.label}
                        </div>
                        <div className="mt-0.5 text-[10px]" style={{ color: palette.muted }}>
                          {c.desc}
                        </div>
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
                      onClick={() => {
                        onUpdateSettings({ soundProfile: sp.id });
                        soundEngine.play(sp.id);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3.5 py-2.5 text-left"
                      style={{
                        backgroundColor: palette.surface,
                        border: `1.5px solid ${active ? palette.accent : palette.border}`,
                      }}
                    >
                      <div>
                        <div className="font-semibold" style={{ color: active ? palette.accent : palette.text }}>
                          {sp.name}
                        </div>
                        <div className="text-[11px]" style={{ color: palette.muted }}>
                          {sp.description}
                        </div>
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
                  <input
                    type="checkbox"
                    checked={settings.lunaline.enabled}
                    onChange={(e) =>
                      onUpdateSettings({ lunaline: { ...settings.lunaline, enabled: e.target.checked } })
                    }
                  />
                </label>

                <div>
                  <div className="mb-2 font-semibold" style={{ color: palette.text }}>
                    Bar Style
                  </div>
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
                </div>

                <div>
                  <div className="mb-2 font-semibold" style={{ color: palette.text }}>
                    Mode Badge Coloring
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
              </div>
            )}

            {tab === 'backup' && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={onExportVault}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-3"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                >
                  <div className="text-left">
                    <div className="font-semibold">Export Vault Backup (JSON)</div>
                    <div className="text-[11px]" style={{ color: palette.muted }}>
                      Download all notes, scan history, and settings locally
                    </div>
                  </div>
                  <Download className="h-4 w-4" style={{ color: palette.accent }} />
                </button>

                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-3"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                >
                  <div className="text-left">
                    <div className="font-semibold">Import Markdown (.md / .txt) Files</div>
                    <div className="text-[11px]" style={{ color: palette.muted }}>
                      Add external Markdown notes directly into your vault
                    </div>
                  </div>
                  <Upload className="h-4 w-4" style={{ color: palette.highlight }} />
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".md,.markdown,.txt"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      onImportFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />

                <button
                  type="button"
                  onClick={onResetVault}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-3"
                  style={{
                    backgroundColor: hexWithAlpha('#EF4444', 0.1),
                    border: '1px solid rgba(239,68,68,0.35)',
                    color: '#FCA5A5',
                  }}
                >
                  <div className="text-left">
                    <div className="font-semibold">Reset Starter Vault</div>
                    <div className="text-[11px] opacity-80">
                      Restore the default SQLite &amp; Vim starter notes
                    </div>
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

/* ─── RENAME & DELETE MODALS ───────────────────────────────────────────────── */

export const RenameModal: React.FC<{
  note: Note | null;
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (id: number, newTitle: string) => void;
  onClose: () => void;
}> = ({ note, palette, fontFamily, onConfirm, onClose }) => {
  const [title, setTitle] = useState('');

  useEffect(() => {
    if (note) setTitle(note.topic);
  }, [note]);

  if (!note) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) {
            onConfirm(note.id, title.trim());
            onClose();
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl p-5 shadow-2xl"
        style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.accent}` }}
      >
        <div className="text-xs font-bold uppercase tracking-wider" style={{ color: palette.accent }}>
          Rename Note
        </div>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full rounded px-3 py-2 text-xs outline-none"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${palette.border}`,
            color: palette.text,
          }}
        />
        <div className="flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded px-3 py-1.5"
            style={{ backgroundColor: palette.surface, color: palette.muted }}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="cursor-pointer rounded px-4 py-1.5 font-semibold"
            style={{ backgroundColor: palette.accent, color: palette.bg }}
          >
            Rename
          </button>
        </div>
      </form>
    </div>
  );
};

export const DeleteConfirmModal: React.FC<{
  note: Note | null;
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (id: number) => void;
  onClose: () => void;
}> = ({ note, palette, fontFamily, onConfirm, onClose }) => {
  if (!note) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl p-5 shadow-2xl"
        style={{ backgroundColor: palette.sidebarBg, border: '1px solid rgba(244,63,94,0.65)' }}
      >
        <div className="text-xs font-bold uppercase tracking-wider text-rose-400">Delete Note</div>
        <p className="text-xs leading-relaxed" style={{ color: palette.text }}>
          Permanently delete <strong style={{ color: palette.accent }}>{note.topic}</strong> from your local vault?
        </p>
        <div className="flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded px-3 py-1.5"
            style={{ backgroundColor: palette.surface, color: palette.muted }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm(note.id);
              onClose();
            }}
            className="cursor-pointer rounded bg-rose-500 px-4 py-1.5 font-semibold text-white"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
};
