/**
 * @file src/components/DocsHubView.tsx
 * @description Lean, fast, keyboard-navigable Agent Brain Documentation hub.
 * Exclusively contains MindForge's internal Agent Brain (`/brain`), curated `init.lua`
 * configuration examples, Settings Schema, and Commands & Shortcuts reference.
 *
 * Official external language/tool docs (`python.doc`, `neovim.doc`, `sql.doc`, etc.)
 * are completely isolated inside `src/features/officialDocs/OfficialDocsView.tsx`.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Check,
  Copy,
  FileCode2,
  Keyboard,
  Play,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { WorkbenchSplitView } from './WorkbenchSplitView';
import { MarkdownRenderer } from '../utils/markdown';
import { BRAIN_DOCS } from '../data/brainDocs';
import { COMMAND_CATALOG } from '../utils/commands';
import { SETTINGS_SCHEMA_DOCS } from '../utils/vscodeImport';
import { KEYBOARD_SHORTCUTS } from '../data/ideDocs';
import {
  CommandsShortcutsReferenceView,
  SettingsSchemaReferenceView,
} from '../features/docs/DocsReferenceViews';
import { INIT_LUA_RECIPES } from './setting/tabs/initLuaRecipes';

interface DocsHubViewProps {
  files: FileWithPath[];
  palette: ThemePalette;
  initialPageId?: string;
  sidebarWidth?: number;
  onResizeSidebarWidth?: (nextWidth: number) => void;
  onOpenFileById: (id: string) => void;
  onOpenInitLua: () => void;
  onImportInitLuaSource?: (luaSource: string) => void;
  onExecuteCommand: (cmd: string) => void;
  onClose: () => void;
}

type Selection =
  | { kind: 'brain'; id: string }
  | { kind: 'init-examples' }
  | { kind: 'ref'; id: 'settings-reference' | 'commands-shortcuts' };

function resolveInitialSelection(initialPageId?: string): Selection {
  if (!initialPageId) return { kind: 'brain', id: BRAIN_DOCS[0].id };
  if (initialPageId === 'init-examples' || initialPageId === 'init.lua') return { kind: 'init-examples' };
  if (initialPageId === 'settings-reference') return { kind: 'ref', id: 'settings-reference' };
  if (initialPageId === 'commands-shortcuts' || initialPageId === 'shortcuts') {
    return { kind: 'ref', id: 'commands-shortcuts' };
  }
  const brainMatch = BRAIN_DOCS.find(
    (b) => b.id === initialPageId || b.filename.toLowerCase() === initialPageId.toLowerCase()
  );
  if (brainMatch) return { kind: 'brain', id: brainMatch.id };
  return { kind: 'brain', id: BRAIN_DOCS[0].id };
}

export const DocsHubView: React.FC<DocsHubViewProps> = ({
  files,
  palette,
  initialPageId,
  sidebarWidth = 228,
  onResizeSidebarWidth,
  onOpenFileById,
  onOpenInitLua,
  onImportInitLuaSource,
  onExecuteCommand,
  onClose,
}) => {
  const [selection, setSelection] = useState<Selection>(() => resolveInitialSelection(initialPageId));
  const [navSearch, setNavSearch] = useState('');
  const [refFilter, setRefFilter] = useState('');
  const [settingsCat, setSettingsCat] = useState<string>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const navInputRef = useRef<HTMLInputElement | null>(null);
  const lastGTimeRef = useRef<number>(0);

  // Neovim-style reading navigation inside Agent Brain docs (j/k, Ctrl+D/U, gg/G)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.altKey) return;
      const el = contentScrollRef.current;
      if (!el) return;

      const lower = e.key.toLowerCase();
      if (e.ctrlKey && (lower === 'd' || lower === 'u')) {
        e.preventDefault();
        const half = Math.max(180, Math.round(el.clientHeight * 0.5));
        el.scrollBy({ top: lower === 'd' ? half : -half, behavior: 'smooth' });
        return;
      }
      if (e.ctrlKey) return;
      if (e.key === 'j') {
        e.preventDefault();
        el.scrollBy({ top: 72, behavior: 'smooth' });
      } else if (e.key === 'k') {
        e.preventDefault();
        el.scrollBy({ top: -72, behavior: 'smooth' });
      } else if (e.key === 'G') {
        e.preventDefault();
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else if (e.key === 'g') {
        const now = performance.now();
        if (now - lastGTimeRef.current < 450) {
          e.preventDefault();
          el.scrollTo({ top: 0, behavior: 'smooth' });
          lastGTimeRef.current = 0;
        } else {
          lastGTimeRef.current = now;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (initialPageId) setSelection(resolveInitialSelection(initialPageId));
  }, [initialPageId]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => navInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onOpenDoc = (e: Event) => {
      const target = (e as CustomEvent<string>).detail;
      if (typeof target === 'string' && target.trim()) {
        setSelection(resolveInitialSelection(target));
      }
    };
    window.addEventListener('mf:open-doc', onOpenDoc);
    return () => window.removeEventListener('mf:open-doc', onOpenDoc);
  }, []);

  const q = navSearch.trim().toLowerCase();
  const filteredBrain = useMemo(
    () =>
      !q
        ? BRAIN_DOCS
        : BRAIN_DOCS.filter(
            (b) =>
              b.title.toLowerCase().includes(q) ||
              b.filename.toLowerCase().includes(q) ||
              b.content.toLowerCase().includes(q)
          ),
    [q]
  );

  const flatNavItems = useMemo<Selection[]>(
    () => [
      ...filteredBrain.map((b) => ({ kind: 'brain' as const, id: b.id })),
      { kind: 'init-examples' as const },
      { kind: 'ref' as const, id: 'settings-reference' as const },
      { kind: 'ref' as const, id: 'commands-shortcuts' as const },
    ],
    [filteredBrain]
  );

  const handleNavKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (flatNavItems.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const curIdx = flatNavItems.findIndex((item) => {
        if (item.kind !== selection.kind) return false;
        if (item.kind === 'init-examples') return true;
        return item.id === (selection as { id: string }).id;
      });
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(flatNavItems.length - 1, curIdx < 0 ? 0 : curIdx + 1)
          : Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
      setSelection(flatNavItems[nextIdx]);
    } else if (e.key === 'Escape' && navSearch) {
      e.preventDefault();
      setNavSearch('');
    }
  };

  const activeBrainDoc = useMemo(() => {
    if (selection.kind !== 'brain') return null;
    return BRAIN_DOCS.find((b) => b.id === selection.id) ?? BRAIN_DOCS[0];
  }, [selection]);

  const filteredSettingsDocs = useMemo(() => {
    const rq = refFilter.trim().toLowerCase();
    return SETTINGS_SCHEMA_DOCS.filter((doc) => {
      if (settingsCat !== 'All' && doc.category !== settingsCat) return false;
      if (!rq) return true;
      return (
        doc.key.toLowerCase().includes(rq) ||
        doc.luaKey.toLowerCase().includes(rq) ||
        doc.label.toLowerCase().includes(rq) ||
        doc.description.toLowerCase().includes(rq)
      );
    });
  }, [refFilter, settingsCat]);

  const filteredCommands = useMemo(() => {
    const rq = refFilter.trim().toLowerCase();
    if (!rq) return COMMAND_CATALOG;
    return COMMAND_CATALOG.filter(
      (c) =>
        c.usage.toLowerCase().includes(rq) ||
        c.description.toLowerCase().includes(rq) ||
        c.category.toLowerCase().includes(rq)
    );
  }, [refFilter]);

  const filteredShortcuts = useMemo(() => {
    const rq = refFilter.trim().toLowerCase();
    if (!rq) return KEYBOARD_SHORTCUTS;
    return KEYBOARD_SHORTCUTS.filter(
      (s) =>
        s.action.toLowerCase().includes(rq) ||
        s.keys.join(' ').toLowerCase().includes(rq) ||
        s.category.toLowerCase().includes(rq)
    );
  }, [refFilter]);

  const activeBreadcrumb =
    selection.kind === 'brain'
      ? `brain/${activeBrainDoc?.filename ?? 'scale.md'}`
      : selection.kind === 'init-examples'
        ? 'init.lua Examples'
        : selection.id === 'settings-reference'
          ? 'Settings Schema'
          : 'Commands & Shortcuts';

  const handleCopy = useCallback((id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  }, []);

  return (
    <WorkbenchSplitView
      sidebarWidth={sidebarWidth}
      onResizeSidebarWidth={onResizeSidebarWidth}
      sidebarTitle="Agent Brain"
      activeBreadcrumb={activeBreadcrumb}
      palette={palette}
      onClose={onClose}
      topBarActions={
        <button
          type="button"
          onClick={onOpenInitLua}
          className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.text }}
        >
          <FileCode2 className="h-3 w-3" style={{ color: palette.highlight }} />
          <span>init.lua</span>
        </button>
      }
      contentRef={contentScrollRef}
      contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-8 py-6 sm:px-10"
      sidebarSubHeader={
        <div className="flex w-full items-center gap-1.5 px-1">
          <Search className="h-3 w-3 shrink-0 opacity-50" style={{ color: palette.muted }} />
          <input
            ref={navInputRef}
            value={navSearch}
            onChange={(e) => setNavSearch(e.target.value)}
            onKeyDown={handleNavKeyDown}
            placeholder="Search brain docs (↑/↓)..."
            aria-label="Search Agent Brain documentation"
            className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: palette.text }}
          />
          {navSearch && (
            <button
              type="button"
              onClick={() => setNavSearch('')}
              className="cursor-pointer opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
              aria-label="Clear search"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      }
      sidebarBody={
        <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto py-1">
          <div className="pb-1">
            <div
              className="flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: palette.muted }}
            >
              <span className="flex items-center gap-1">
                <Brain className="h-3 w-3" style={{ color: palette.accent }} />
                <span>Brain</span>
              </span>
              <span className="font-mono opacity-65">{filteredBrain.length}</span>
            </div>
            {filteredBrain.map((doc) => {
              const active = selection.kind === 'brain' && selection.id === doc.id;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => setSelection({ kind: 'brain', id: doc.id })}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-[11.5px] transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    color: active ? palette.accent : palette.text,
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  <span className="truncate">{doc.title}</span>
                  <span
                    className="shrink-0 font-mono text-[9.5px] opacity-50"
                    style={{ color: palette.muted }}
                  >
                    {doc.filename.replace(/\.md$/, '')}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            className="pb-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.2)}` }}
          >
            <div
              className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: palette.muted }}
            >
              Config &amp; Reference
            </div>
            {(
              [
                {
                  sel: { kind: 'init-examples' } as Selection,
                  active: selection.kind === 'init-examples',
                  label: 'init.lua Examples',
                  icon: <FileCode2 className="h-3.5 w-3.5" />,
                },
                {
                  sel: { kind: 'ref', id: 'settings-reference' } as Selection,
                  active: selection.kind === 'ref' && selection.id === 'settings-reference',
                  label: 'Settings Schema',
                  icon: <Settings2 className="h-3.5 w-3.5" />,
                },
                {
                  sel: { kind: 'ref', id: 'commands-shortcuts' } as Selection,
                  active: selection.kind === 'ref' && selection.id === 'commands-shortcuts',
                  label: 'Commands & Shortcuts',
                  icon: <Keyboard className="h-3.5 w-3.5" />,
                },
              ]
            ).map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => setSelection(item.sel)}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[11.5px] transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: item.active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                  color: item.active ? palette.accent : palette.text,
                  fontWeight: item.active ? 600 : 400,
                }}
              >
                <span style={{ color: item.active ? palette.accent : palette.muted }}>{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      }
    >
      {selection.kind === 'brain' && activeBrainDoc && (
        <div className="mx-auto max-w-3xl space-y-5">
          <div
            className="flex flex-wrap items-center justify-between gap-2 pb-3.5"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
          >
            <div>
              <div className="flex items-center gap-2">
                <Brain className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                <span className="font-mono text-[11px]" style={{ color: palette.muted }}>
                  brain/{activeBrainDoc.filename}
                </span>
              </div>
              <h1 className="mt-1 text-[19px] font-bold tracking-tight" style={{ color: palette.text }}>
                {activeBrainDoc.title}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(activeBrainDoc.id, activeBrainDoc.content)}
              className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              {copiedId === activeBrainDoc.id ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy Markdown</span>
                </>
              )}
            </button>
          </div>

          <MarkdownRenderer
            content={activeBrainDoc.content}
            palette={palette}
            files={files}
            onOpenWikilink={(target) => {
              const found = files.find((f) => f.path.toLowerCase().includes(target.toLowerCase()));
              if (found) onOpenFileById(found.id);
            }}
            fontSize={13}
          />
        </div>
      )}

      {selection.kind === 'init-examples' && (
        <div className="mx-auto max-w-3xl space-y-5">
          <div
            className="flex flex-wrap items-center justify-between gap-2 pb-3.5"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
          >
            <div>
              <h1 className="text-[19px] font-bold tracking-tight" style={{ color: palette.text }}>
                init.lua Configuration Examples
              </h1>
              <p className="mt-0.5 text-[12px]" style={{ color: palette.muted }}>
                Ready-to-use <code className="font-mono">.mindforge/init.lua</code> presets. Copy or apply
                any preset live.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenInitLua}
              className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.72),
                border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                color: palette.text,
              }}
            >
              <FileCode2 className="h-3 w-3" style={{ color: palette.highlight }} />
              <span>Open init.lua</span>
            </button>
          </div>

          <div className="space-y-4">
            {INIT_LUA_RECIPES.map((recipe) => (
              <div
                key={recipe.id}
                className="overflow-hidden rounded-[6px]"
                style={{
                  backgroundColor: hexWithAlpha(palette.sidebarBg, 0.72),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
                }}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2"
                  style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.2)}` }}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[12.5px] font-semibold" style={{ color: palette.text }}>
                        {recipe.title}
                      </span>
                      <span
                        className="rounded px-1.5 py-0.5 font-mono text-[9.5px]"
                        style={{
                          backgroundColor: hexWithAlpha(palette.accent, 0.14),
                          color: palette.accent,
                        }}
                      >
                        {recipe.stack}
                      </span>
                    </div>
                    <p className="text-[11px]" style={{ color: palette.muted }}>
                      {recipe.summary}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopy(recipe.id, recipe.code)}
                      className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-1 text-[10.5px] font-medium hover:bg-[var(--mf-hover-strong)]"
                      style={{
                        border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                        color: palette.text,
                      }}
                    >
                      {copiedId === recipe.id ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3 opacity-75" />
                      )}
                      <span>{copiedId === recipe.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    {onImportInitLuaSource && (
                      <button
                        type="button"
                        onClick={() => onImportInitLuaSource(recipe.code)}
                        className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-1 text-[10.5px] font-semibold"
                        style={{ backgroundColor: palette.accent, color: '#FFFFFF' }}
                      >
                        <Play className="h-2.5 w-2.5" />
                        <span>Apply</span>
                      </button>
                    )}
                  </div>
                </div>
                <pre
                  className="mf-no-scrollbar m-0 max-h-[260px] overflow-auto px-3.5 py-2.5 font-mono text-[11px] leading-[1.55]"
                  style={{ color: palette.text }}
                >
                  {recipe.code.trimEnd()}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {selection.kind === 'ref' && selection.id === 'settings-reference' && (
        <SettingsSchemaReferenceView
          refFilter={refFilter}
          settingsCat={settingsCat}
          filteredDocs={filteredSettingsDocs}
          palette={palette}
          onChangeFilter={setRefFilter}
          onSelectCategory={setSettingsCat}
        />
      )}

      {selection.kind === 'ref' && selection.id === 'commands-shortcuts' && (
        <CommandsShortcutsReferenceView
          refFilter={refFilter}
          filteredCommands={filteredCommands}
          filteredShortcuts={filteredShortcuts}
          palette={palette}
          onChangeFilter={setRefFilter}
          onExecuteCommand={onExecuteCommand}
        />
      )}
    </WorkbenchSplitView>
  );
};
