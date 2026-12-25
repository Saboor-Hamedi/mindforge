import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Braces,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  FileCode2,
  FolderTree,
  GitFork,
  Keyboard,
  Layers,
  Package,
  Play,
  Search,
  Settings2,
  Terminal,
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { COMMAND_CATALOG } from '../utils/commands';
import { SETTINGS_SCHEMA_DOCS } from '../utils/vscodeImport';
import {
  DocCodeExample,
  DocPageData,
  DocPageIconId,
  IDE_DOC_PAGES,
  KEYBOARD_SHORTCUTS,
} from '../data/ideDocs';

function renderDocIcon(iconId: DocPageIconId): React.ReactNode {
  switch (iconId) {
    case 'code':
      return <Code2 className="h-3.5 w-3.5" />;
    case 'database':
      return <Database className="h-3.5 w-3.5" />;
    case 'folder':
      return <FolderTree className="h-3.5 w-3.5" />;
    case 'file-code':
      return <FileCode2 className="h-3.5 w-3.5" />;
    case 'git-fork':
      return <GitFork className="h-3.5 w-3.5" />;
    case 'settings':
      return <Settings2 className="h-3.5 w-3.5" />;
    case 'download':
      return <Download className="h-3.5 w-3.5" />;
    case 'keyboard':
      return <Keyboard className="h-3.5 w-3.5" />;
    case 'layers':
      return <Layers className="h-3.5 w-3.5" />;
    default:
      return <BookOpen className="h-3.5 w-3.5" />;
  }
}

interface DocPage extends DocPageData {
  icon: React.ReactNode;
}

const DOC_PAGES: DocPage[] = IDE_DOC_PAGES.map((p) => ({
  ...p,
  icon: renderDocIcon(p.iconId),
}));

interface DocsHubViewProps {
  files: FileWithPath[];
  palette: ThemePalette;
  initialPageId?: string;
  onOpenFileById: (id: string) => void;
  onCreatePythonExample: (path: string, content: string) => void;
  onOpenInitLua: () => void;
  onOpenSettingsJson?: () => void;
  onOpenDatabaseSettings?: () => void;
  onOpenUpdateWizard?: () => void;
  onOpenMarketplace: () => void;
  onOpenGraph: () => void;
  onExecuteCommand: (cmd: string) => void;
  onClose: () => void;
}

export const DocsHubView: React.FC<DocsHubViewProps> = ({
  files,
  palette,
  initialPageId,
  onOpenFileById,
  onCreatePythonExample,
  onOpenInitLua,
  onOpenSettingsJson,
  onOpenDatabaseSettings,
  onOpenUpdateWizard,
  onOpenMarketplace,
  onOpenGraph,
  onExecuteCommand,
  onClose,
}) => {
  const [activePageId, setActivePageId] = useState<string>(initialPageId ?? DOC_PAGES[0].id);
  const [navSearch, setNavSearch] = useState('');
  const [refFilter, setRefFilter] = useState('');
  const [settingsCat, setSettingsCat] = useState<string>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (initialPageId) setActivePageId(initialPageId);
  }, [initialPageId]);

  const settingsCategories = ['All', 'Appearance', 'Editor', 'Neovim & Caret', 'Layout & Status Bar', 'SQL & Privacy', 'Extensions'];

  const filteredSettingsDocs = useMemo(() => {
    const q = refFilter.trim().toLowerCase();
    return SETTINGS_SCHEMA_DOCS.filter((doc) => {
      if (settingsCat !== 'All' && doc.category !== settingsCat) return false;
      if (!q) return true;
      return (
        doc.key.toLowerCase().includes(q) ||
        doc.luaKey.toLowerCase().includes(q) ||
        doc.label.toLowerCase().includes(q) ||
        doc.description.toLowerCase().includes(q) ||
        doc.category.toLowerCase().includes(q)
      );
    });
  }, [refFilter, settingsCat]);

  const filteredPages = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    if (!q) return DOC_PAGES;
    return DOC_PAGES.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.sections.some((s) => s.heading.toLowerCase().includes(q) || s.body.toLowerCase().includes(q))
    );
  }, [navSearch]);

  const activePage = DOC_PAGES.find((p) => p.id === activePageId) ?? DOC_PAGES[0];

  const groupedPages = useMemo(() => {
    const groups: Array<{ group: string; items: DocPage[] }> = [];
    for (const p of filteredPages) {
      const existing = groups.find((g) => g.group === p.group);
      if (existing) existing.items.push(p);
      else groups.push({ group: p.group, items: [p] });
    }
    return groups;
  }, [filteredPages]);

  const filteredShortcuts = useMemo(() => {
    const q = refFilter.trim().toLowerCase();
    if (!q) return KEYBOARD_SHORTCUTS;
    return KEYBOARD_SHORTCUTS.filter(
      (s) => s.action.toLowerCase().includes(q) || s.keys.join(' ').toLowerCase().includes(q) || s.category.toLowerCase().includes(q)
    );
  }, [refFilter]);

  const filteredCommands = useMemo(() => {
    const q = refFilter.trim().toLowerCase();
    if (!q) return COMMAND_CATALOG;
    return COMMAND_CATALOG.filter(
      (c) => c.usage.toLowerCase().includes(q) || c.description.toLowerCase().includes(q) || c.category.toLowerCase().includes(q)
    );
  }, [refFilter]);

  const handleCopy = (id: string, code: string) => {
    void navigator.clipboard?.writeText(code);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  };

  const handleExampleAction = (ex: DocCodeExample) => {
    if (ex.actionKind === 'create_python') {
      onCreatePythonExample(ex.actionPayload ?? 'python/example.py', ex.code);
    } else if (ex.actionKind === 'open_lua') {
      onOpenInitLua();
    } else if (ex.actionKind === 'open_settings_json') {
      onOpenSettingsJson?.();
    } else if (ex.actionKind === 'open_databases') {
      onOpenDatabaseSettings?.();
    } else if (ex.actionKind === 'open_updater') {
      onOpenUpdateWizard?.();
    } else if (ex.actionKind === 'open_marketplace') {
      onOpenMarketplace();
    } else if (ex.actionKind === 'open_graph') {
      onOpenGraph();
    }
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top Documentation Bar */}
      <div
        className="flex shrink-0 items-center justify-between gap-4 px-5 py-2.5"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
        }}
      >
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
              color: palette.text,
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Editor
          </button>
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold" style={{ color: palette.text }}>
              Documentation
            </span>
            <span style={{ color: palette.muted }}>/</span>
            <span style={{ color: palette.accent }}>{activePage.title}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenSettingsJson && (
            <button
              type="button"
              onClick={onOpenSettingsJson}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
                color: palette.text,
              }}
            >
              <Braces className="h-3.5 w-3.5" style={{ color: palette.accent }} />
              settings.json
            </button>
          )}
          <button
            type="button"
            onClick={onOpenInitLua}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
              color: palette.text,
            }}
          >
            <FileCode2 className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
            init.lua
          </button>
        </div>
      </div>

      {/* 3-Column Documentation Layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Column 1: Left Docs Navigation */}
        <aside
          className="w-56 shrink-0 overflow-y-auto px-3 py-4"
          style={{
            backgroundColor: palette.sidebarBg,
            borderRight: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
          }}
        >
          <div
            className="mb-5 flex items-center gap-2 rounded-md px-2.5 py-1.5"
            style={{
              backgroundColor: palette.bg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.9)}`,
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
            <input
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder="Find a guide..."
              className="w-full bg-transparent text-xs outline-none"
              style={{ color: palette.text }}
            />
            {navSearch && (
              <button type="button" onClick={() => setNavSearch('')} className="cursor-pointer opacity-70">
                <X className="h-3 w-3" style={{ color: palette.muted }} />
              </button>
            )}
          </div>

          <div className="space-y-5">
            {groupedPages.map((grp) => (
              <div key={grp.group}>
                <div className="mb-1.5 px-2 text-[11px] font-semibold" style={{ color: palette.muted }}>
                  {grp.group}
                </div>
                <div className="space-y-0.5">
                  {grp.items.map((page) => {
                    const active = page.id === activePage.id;
                    return (
                      <button
                        key={page.id}
                        type="button"
                        onClick={() => setActivePageId(page.id)}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors"
                        style={{
                          backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                          color: active ? palette.accent : palette.text,
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        <span className="shrink-0" style={{ color: active ? palette.accent : palette.muted }}>
                          {page.icon}
                        </span>
                        <span className="truncate">{page.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Column 2: Main Editorial Reading Canvas */}
        <article className="flex-1 overflow-y-auto px-6 py-6 lg:px-10">
          <div className="mx-auto max-w-[66ch] pb-16">
            {/* Clean Unboxed Header Metadata */}
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px]" style={{ color: palette.muted }}>
              <span style={{ color: palette.accent }}>{activePage.group}</span>
              <span aria-hidden="true">·</span>
              <span>{activePage.readMinutes} min read</span>
            </div>

            <h1
              className="text-lg font-semibold tracking-tight sm:text-xl"
              style={{ color: palette.text, textWrap: 'balance' }}
            >
              {activePage.title}
            </h1>
            <p className="mt-2 text-[13px] leading-relaxed" style={{ color: palette.muted }}>
              {activePage.subtitle}
            </p>

            <div className="my-5 h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.5) }} />

            {/* Complete Settings Reference Interactive Table */}
            {activePage.id === 'settings-reference' ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="flex min-w-[220px] flex-1 items-center gap-2 rounded-md px-3 py-2"
                    style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
                    <input
                      value={refFilter}
                      onChange={(e) => setRefFilter(e.target.value)}
                      placeholder="Filter any setting key (e.g. theme, caret, lunaline, vim, sql, exclude)..."
                      className="w-full bg-transparent text-xs outline-none"
                      style={{ color: palette.text }}
                    />
                  </div>
                  {onOpenSettingsJson && (
                    <button
                      type="button"
                      onClick={onOpenSettingsJson}
                      className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      <Braces className="h-3.5 w-3.5" />
                      Edit settings.json
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {settingsCategories.map((cat) => {
                    const active = settingsCat === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSettingsCat(cat)}
                        className="cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
                        style={{
                          backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.surface, 0.6),
                          color: active ? palette.accent : palette.muted,
                        }}
                      >
                        {cat}
                      </button>
                    );
                  })}
                  <span className="ml-auto font-mono text-[11px] tabular-nums" style={{ color: palette.muted }}>
                    {filteredSettingsDocs.length} settings
                  </span>
                </div>

                <div
                  className="divide-y overflow-hidden rounded-lg"
                  style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.8)}` }}
                >
                  {filteredSettingsDocs.map((doc, idx) => (
                    <div
                      key={doc.key}
                      className="space-y-1.5 px-4 py-3 text-xs"
                      style={{
                        backgroundColor: idx % 2 === 0 ? palette.bg : hexWithAlpha(palette.surface, 0.35),
                        borderColor: hexWithAlpha(palette.border, 0.45),
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
                            {doc.key}
                          </code>
                          <span style={{ color: palette.muted }}>↔</span>
                          <code className="font-mono text-[11px]" style={{ color: '#4ADE80' }}>
                            {doc.luaKey}
                          </code>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums" style={{ color: palette.muted }}>
                          default: <strong style={{ color: palette.text }}>{doc.defaultValue}</strong>
                        </span>
                      </div>
                      <p className="leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.86) }}>
                        {doc.description}
                      </p>
                      {doc.enumValues && (
                        <div className="font-mono text-[10.5px]" style={{ color: palette.muted }}>
                          Allowed: {doc.enumValues.join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : activePage.id === 'shortcuts-commands' ? (
              <div className="space-y-8">
                <div
                  className="flex items-center gap-2 rounded-md px-3 py-2"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                >
                  <Search className="h-4 w-4 shrink-0" style={{ color: palette.muted }} />
                  <input
                    value={refFilter}
                    onChange={(e) => setRefFilter(e.target.value)}
                    placeholder="Filter shortcuts or :commands (e.g. zoom, format, python, lua)..."
                    className="w-full bg-transparent text-xs outline-none"
                    style={{ color: palette.text }}
                  />
                </div>

                <div>
                  <h2 className="mb-2.5 text-[13.5px] font-semibold" style={{ color: palette.text }}>
                    Keyboard Shortcuts
                  </h2>
                  <div
                    className="divide-y overflow-hidden rounded-lg"
                    style={{
                      border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
                      borderColor: hexWithAlpha(palette.border, 0.6),
                    }}
                  >
                    {filteredShortcuts.map((sc, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-4 px-4 py-2.5 text-xs"
                        style={{
                          backgroundColor: i % 2 === 0 ? palette.bg : hexWithAlpha(palette.surface, 0.4),
                          borderColor: hexWithAlpha(palette.border, 0.5),
                        }}
                      >
                        <div>
                          <span style={{ color: palette.text }}>{sc.action}</span>
                          <span className="ml-2 text-[11px]" style={{ color: palette.muted }}>
                            · {sc.category}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {sc.keys.map((k, ki) => (
                            <kbd
                              key={ki}
                              className="rounded px-1.5 py-0.5 font-mono text-[11px] font-medium"
                              style={{
                                backgroundColor: palette.surface,
                                border: `1px solid ${palette.border}`,
                                color: palette.accent,
                              }}
                            >
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h2 className="mb-2.5 text-[13.5px] font-semibold" style={{ color: palette.text }}>
                    Colon Commands (Click any command to run)
                  </h2>
                  <div
                    className="divide-y overflow-hidden rounded-lg"
                    style={{
                      border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
                    }}
                  >
                    {filteredCommands.map((cmd, i) => (
                      <div
                        key={cmd.cmd}
                        className="flex items-center justify-between gap-4 px-4 py-2.5 text-xs"
                        style={{
                          backgroundColor: i % 2 === 0 ? palette.bg : hexWithAlpha(palette.surface, 0.4),
                          borderColor: hexWithAlpha(palette.border, 0.5),
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <code className="shrink-0 font-mono font-semibold" style={{ color: palette.accent }}>
                            {cmd.usage}
                          </code>
                          <span className="truncate" style={{ color: palette.muted }}>
                            {cmd.description}
                          </span>
                        </div>
                        {!cmd.usage.includes('[') && !cmd.usage.includes('<') && (
                          <button
                            type="button"
                            onClick={() => onExecuteCommand(cmd.usage)}
                            className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap"
                            style={{
                              backgroundColor: hexWithAlpha(palette.accent, 0.14),
                              color: palette.accent,
                            }}
                          >
                            <Terminal className="h-3 w-3" />
                            Run
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              /* Structured Editorial Sections + Interactive Actionable Code Cards */
              <div className="space-y-7">
                {activePage.sections.map((sec) => (
                  <section key={sec.id} id={sec.id} className="space-y-2.5">
                    <h2 className="text-[14px] font-semibold tracking-tight" style={{ color: palette.text }}>
                      {sec.heading}
                    </h2>
                    <p className="text-[12.5px] leading-[1.65]" style={{ color: hexWithAlpha(palette.text, 0.86) }}>
                      {sec.body}
                    </p>

                    {sec.bullets && sec.bullets.length > 0 && (
                      <ul className="space-y-1.5 pl-4 text-[12.5px] leading-relaxed" style={{ color: palette.muted }}>
                        {sec.bullets.map((b, idx) => (
                          <li key={idx} className="list-disc pl-1">
                            <span style={{ color: hexWithAlpha(palette.text, 0.88) }}>{b}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {sec.example && (
                      <div
                        className="mt-4 overflow-hidden rounded-lg"
                        style={{
                          backgroundColor: palette.sidebarBg,
                          border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
                        }}
                      >
                        <div
                          className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                          style={{
                            backgroundColor: hexWithAlpha(palette.surface, 0.65),
                            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                          }}
                        >
                          <div className="flex items-center gap-2 font-mono">
                            <span className="text-[10.5px] font-semibold uppercase" style={{ color: palette.accent }}>
                              {sec.example.language}
                            </span>
                            <span aria-hidden="true" style={{ color: palette.muted }}>·</span>
                            <span style={{ color: palette.text }}>{sec.example.title}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleCopy(sec.id, sec.example!.code)}
                              className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap"
                              style={{ color: palette.muted }}
                            >
                              {copiedId === sec.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-400" />
                                  <span className="text-emerald-400">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                            {sec.example.actionLabel && (
                              <button
                                type="button"
                                onClick={() => handleExampleAction(sec.example!)}
                                className="flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap"
                                style={{ backgroundColor: palette.accent, color: palette.bg }}
                              >
                                <Play className="h-3 w-3" />
                                {sec.example.actionLabel}
                              </button>
                            )}
                          </div>
                        </div>
                        <pre
                          className="overflow-x-auto p-3.5 font-mono text-[11.5px] leading-relaxed"
                          style={{ color: palette.text }}
                        >
                          {sec.example.code}
                        </pre>
                      </div>
                    )}
                  </section>
                ))}
              </div>
            )}
          </div>
        </article>

        {/* Column 3: Right "On This Page" & Workspace Files */}
        <aside
          className="hidden w-56 shrink-0 overflow-y-auto px-4 py-6 xl:block"
          style={{ borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.65)}` }}
        >
          {activePage.sections.length > 0 && (
            <div className="mb-8">
              <div className="mb-2.5 text-[11px] font-semibold" style={{ color: palette.muted }}>
                On this page
              </div>
              <div className="space-y-1.5">
                {activePage.sections.map((sec) => (
                  <a
                    key={sec.id}
                    href={`#${sec.id}`}
                    className="block truncate text-xs transition-opacity hover:opacity-100"
                    style={{ color: hexWithAlpha(palette.text, 0.78) }}
                  >
                    {sec.heading}
                  </a>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="mb-2.5 text-[11px] font-semibold" style={{ color: palette.muted }}>
              Workspace files
            </div>
            <div className="space-y-1">
              {files.slice(0, 8).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenFileById(f.id)}
                  className="flex w-full cursor-pointer items-center justify-between gap-1 rounded py-1 text-left text-xs transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <span className="truncate">{f.path}</span>
                  <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60" />
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
