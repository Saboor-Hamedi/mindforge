import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  FileCode2,
  FolderTree,
  GitFork,
  Keyboard,
  Package,
  Play,
  Search,
  Terminal,
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { COMMAND_CATALOG } from '../utils/commands';

interface DocCodeExample {
  title: string;
  language: 'python' | 'lua' | 'shell';
  code: string;
  actionLabel?: string;
  actionKind?: 'create_python' | 'open_lua' | 'open_marketplace' | 'open_graph' | 'run_command';
  actionPayload?: string;
}

interface DocSection {
  id: string;
  heading: string;
  body: string;
  bullets?: string[];
  example?: DocCodeExample;
}

interface DocPage {
  id: string;
  group: 'Start' | 'Python' | 'Workspace' | 'Neovim' | 'Reference';
  title: string;
  subtitle: string;
  readMinutes: number;
  icon: React.ReactNode;
  sections: DocSection[];
}

const DOC_PAGES: DocPage[] = [
  {
    id: 'quickstart',
    group: 'Start',
    title: 'Getting Started',
    subtitle: 'A high-speed Python and Neovim workspace with live Lua config, comment wikilinks, and Microsoft-compatible extensions.',
    readMinutes: 2,
    icon: <BookOpen className="h-3.5 w-3.5" />,
    sections: [
      {
        id: 'architecture',
        heading: 'How the Workspace Fits Together',
        body: 'MINDFORGE combines a responsive virtual file system, a pixel-aligned syntax editor, real-time Python analysis, and a live Neovim-compatible Lua runtime. Every file, preference, and extension stays synchronized locally.',
        bullets: [
          'Use the Explorer on the left to create nested folders, rename inline (F2), multi-select for bulk deletion, or drag files directly into directories.',
          'Write [[file]] links right inside Python, TypeScript, CSS, or Lua comments to preview linked architecture docs on hover.',
          'Customize themes, fonts, zoom, carets, and active plugins visually in Preferences (Ctrl+,) or directly inside .mindforge/init.lua.',
        ],
      },
      {
        id: 'first-script',
        heading: 'Run Your First Python Script',
        body: 'Open any .py file and click Run Python in the editor header (or run :run in the command dock). Syntax is checked live via Pylance and Ruff before execution in the integrated terminal.',
        example: {
          title: 'hello_pipeline.py',
          language: 'python',
          code: `# Linked architecture spec: [[docs/Architecture]]
from dataclasses import dataclass

@dataclass
class TaskMetric:
    name: str
    latency_ms: float

tasks = [TaskMetric("tokenize", 1.4), TaskMetric("index", 2.8)]
avg = round(sum(t.latency_ms for t in tasks) / len(tasks), 2)
print(f"Processed {len(tasks)} stages · avg {avg}ms")`,
          actionLabel: 'Create & Open in Editor',
          actionKind: 'create_python',
          actionPayload: 'python/hello_pipeline.py',
        },
      },
    ],
  },
  {
    id: 'python-ide',
    group: 'Python',
    title: 'Python IntelliSense, Ruff & Black',
    subtitle: 'Everything needed for day-to-day Python authoring: completions, linting, PEP 8 formatting, and zoom-safe popups.',
    readMinutes: 3,
    icon: <Code2 className="h-3.5 w-3.5" />,
    sections: [
      {
        id: 'autocomplete-zoom',
        heading: 'Zoom-Invariant Autocompletion',
        body: 'Press Ctrl+Space (or type any symbol or dot member such as Path. or self.) to trigger Python completions. Zooming in or out with Ctrl+=, Ctrl+-, Ctrl+0, or Ctrl+Scroll keeps your open completion popup, selected item, and scroll position intact.',
        bullets: [
          'Standard library awareness: pathlib, json, re, asyncio, dataclasses, typing, collections, os, and sys.',
          'Live buffer extraction: functions, classes, local variables, and self attributes appear automatically.',
          'Enable Python Snippets Pack in Marketplace for @dataclass, FastAPI route, pytest fixture, and ifmain templates.',
        ],
      },
      {
        id: 'ruff-black',
        heading: 'Ruff Linting & Black Formatting',
        body: 'With Astral Ruff and Microsoft Black Formatter enabled, unused imports, bare except blocks, and mutable default arguments surface directly in the line-number gutter. Click Format or run :format to normalize indentation and spacing to PEP 8.',
        example: {
          title: 'Try Ruff & Black diagnostics',
          language: 'python',
          code: `import math  # Ruff flags unused import
from pathlib import Path

def collect_names(items=[]):  # Ruff warns on mutable default
    return [Path(x).stem for x in items]`,
          actionLabel: 'Open Extensions Marketplace',
          actionKind: 'open_marketplace',
        },
      },
    ],
  },
  {
    id: 'explorer-fs',
    group: 'Workspace',
    title: 'Folder Structure & Bulk File Ops',
    subtitle: 'Fast inline file creation, nested directory paths, drag-and-drop reorganization, and safe bulk delete.',
    readMinutes: 2,
    icon: <FolderTree className="h-3.5 w-3.5" />,
    sections: [
      {
        id: 'inline-create',
        heading: 'Inline Creation & Nested Paths',
        body: 'Click any folder in the Explorer to target it, then click New File or New Folder in the header (or hover any folder row). Type a single name like models.py or a nested path like services/auth/tokens.py to create intermediate directories automatically.',
        bullets: [
          'Press F2 (or Right-Click -> Rename) to rename any file or directory inline with automatic extension-preserving selection.',
          'Use the Filter icon in the Explorer header to narrow deep directory trees without losing folder hierarchy.',
          'Drag the right edge of the Explorer panel to resize its width cleanly.',
        ],
      },
      {
        id: 'drag-bulk',
        heading: 'Drag-and-Drop & Multi-Select Bulk Actions',
        body: 'Hold Ctrl/Cmd while clicking items—or Shift+Click to select a contiguous range—to activate the Bulk Action Bar. You can drag an entire selection into any folder (collapsed folders auto-expand on hover), duplicate items, move them to root, or bulk delete them with confirmation.',
      },
    ],
  },
  {
    id: 'neovim-lua',
    group: 'Neovim',
    title: 'Neovim Motions & init.lua',
    subtitle: 'Full modal workflow paired with a live Lua configuration file that reloads themes, options, keymaps, and plugins.',
    readMinutes: 3,
    icon: <FileCode2 className="h-3.5 w-3.5" />,
    sections: [
      {
        id: 'lua-runtime',
        heading: 'Live .mindforge/init.lua Configuration',
        body: 'Edit .mindforge/init.lua directly inside the IDE and press Ctrl+S (or run :source) to hot-reload your setup without restarting. Preferences changed in the UI can also be written back into init.lua in one click.',
        example: {
          title: '.mindforge/init.lua',
          language: 'lua',
          code: `vim.g.theme = "tokyonight"
vim.opt.number = true
vim.opt.relativenumber = true
vim.opt.tabstop = 4
vim.opt.zoom = 110

-- Microsoft Python & Neovim plugins
mindforge.plugin("ms-python.python")
mindforge.plugin("charliermarsh.ruff")
mindforge.plugin("ms-python.black-formatter")
mindforge.plugin("lewis6991.gitsigns")

-- Custom Normal-mode <leader> shortcuts
vim.keymap.set("n", "<leader>r", ":run", { desc = "Run Python / JS" })
vim.keymap.set("n", "<leader>f", ":format", { desc = "Format with Black" })`,
          actionLabel: 'Open .mindforge/init.lua',
          actionKind: 'open_lua',
        },
      },
      {
        id: 'modal-motions',
        heading: 'Essential Modal Motions',
        body: 'In Vim mode (toggleable anytime from the bottom LunaLine or :mode hybrid), you have standard Normal, Insert, Visual, and Visual-Line modes plus IDE-aware wikilink jumps.',
        bullets: [
          'Navigation: h j k l, w / b / e, 0 / $, gg / G, and /pattern search with n / N.',
          'Editing: i / a / o / O, dd, yy, p, u (undo), x, and operator motions like dw / cw.',
          'Code-to-Docs: Press K on a comment [[wikilink]] to open a hover preview, or gd / gf to jump straight to the target file.',
        ],
      },
    ],
  },
  {
    id: 'comment-wikilinks',
    group: 'Workspace',
    title: 'Comment Wikilinks & Graph',
    subtitle: 'Connect Python modules, TypeScript components, and architecture docs using interactive [[wikilinks]] inside comments.',
    readMinutes: 2,
    icon: <GitFork className="h-3.5 w-3.5" />,
    sections: [
      {
        id: 'how-it-works',
        heading: 'Linking Code to Documentation',
        body: 'Write [[docs/Architecture]] or [[src/utils/lexer.js]] inside any # Python comment, // TypeScript comment, /* CSS */ block, or -- Lua comment. Hovering displays a rich floating preview card, and Ctrl+Click opens the target file or creates it if it does not yet exist.',
        example: {
          title: 'Comment Wikilinks in Action',
          language: 'python',
          code: `# Pipeline specification: [[docs/Architecture]]
# Styling tokens: [[styles/ide.css]]
# Editor configuration: [[.mindforge/init.lua]]`,
          actionLabel: 'Open Knowledge Graph',
          actionKind: 'open_graph',
        },
      },
    ],
  },
  {
    id: 'shortcuts-commands',
    group: 'Reference',
    title: 'Shortcuts & Command Reference',
    subtitle: 'Complete filterable index of keyboard shortcuts and floating colon commands.',
    readMinutes: 1,
    icon: <Keyboard className="h-3.5 w-3.5" />,
    sections: [],
  },
];

const KEYBOARD_SHORTCUTS: Array<{ keys: string[]; action: string; category: string }> = [
  { keys: ['Ctrl', 'P'], action: 'Quick open file by fuzzy path', category: 'Navigation' },
  { keys: ['Ctrl', 'Shift', 'P'], action: 'Open Command Palette', category: 'Navigation' },
  { keys: ['Ctrl', 'Shift', 'F'], action: 'Search across all workspace files', category: 'Navigation' },
  { keys: ['Ctrl', 'Space'], action: 'Trigger Python / Code IntelliSense', category: 'Editor' },
  { keys: ['Ctrl', '='], action: 'Zoom editor in (preserves autocomplete)', category: 'Editor' },
  { keys: ['Ctrl', '-'], action: 'Zoom editor out (preserves autocomplete)', category: 'Editor' },
  { keys: ['Ctrl', '0'], action: 'Reset editor zoom to 100%', category: 'Editor' },
  { keys: ['Ctrl', 'S'], action: 'Save buffer & hot-reload init.lua', category: 'Files' },
  { keys: ['Ctrl', 'N'], action: 'Create new file', category: 'Files' },
  { keys: ['F2'], action: 'Rename selected file or folder inline', category: 'Files' },
  { keys: ['Ctrl', 'B'], action: 'Toggle Explorer sidebar', category: 'Layout' },
  { keys: ['Ctrl', 'J'], action: 'Toggle integrated terminal & Python runner', category: 'Layout' },
  { keys: ['Ctrl', ','], action: 'Open Preferences Studio', category: 'Layout' },
  { keys: ['Ctrl', '.'], action: 'Toggle distraction-free Zen mode', category: 'Layout' },
  { keys: [':'], action: 'Open floating Neovim command dock', category: 'Neovim' },
  { keys: ['g', 'd'], action: 'Jump to [[wikilink]] under cursor (Normal mode)', category: 'Neovim' },
  { keys: ['K'], action: 'Hover preview [[wikilink]] under cursor (Normal mode)', category: 'Neovim' },
];

interface DocsHubViewProps {
  files: FileWithPath[];
  palette: ThemePalette;
  onOpenFileById: (id: string) => void;
  onCreatePythonExample: (path: string, content: string) => void;
  onOpenInitLua: () => void;
  onOpenMarketplace: () => void;
  onOpenGraph: () => void;
  onExecuteCommand: (cmd: string) => void;
  onClose: () => void;
}

export const DocsHubView: React.FC<DocsHubViewProps> = ({
  files,
  palette,
  onOpenFileById,
  onCreatePythonExample,
  onOpenInitLua,
  onOpenMarketplace,
  onOpenGraph,
  onExecuteCommand,
  onClose,
}) => {
  const [activePageId, setActivePageId] = useState<string>(DOC_PAGES[0].id);
  const [navSearch, setNavSearch] = useState('');
  const [refFilter, setRefFilter] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
    } else if (ex.actionKind === 'open_marketplace') {
      onOpenMarketplace();
    } else if (ex.actionKind === 'open_graph') {
      onOpenGraph();
    } else if (ex.actionKind === 'run_command' && ex.actionPayload) {
      onExecuteCommand(ex.actionPayload);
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
        className="flex shrink-0 items-center justify-between gap-6 px-6 py-3"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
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
          <button
            type="button"
            onClick={onOpenMarketplace}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
              color: palette.text,
            }}
          >
            <Package className="h-3.5 w-3.5" style={{ color: palette.accent }} />
            Extensions
          </button>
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
          className="w-64 shrink-0 overflow-y-auto px-4 py-5"
          style={{
            backgroundColor: palette.sidebarBg,
            borderRight: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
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
                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors"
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
        <article className="flex-1 overflow-y-auto px-8 py-8 lg:px-14">
          <div className="mx-auto max-w-[68ch] pb-20">
            {/* Clean Unboxed Header Metadata */}
            <div className="mb-2 flex items-center gap-2 text-xs" style={{ color: palette.muted }}>
              <span style={{ color: palette.accent }}>{activePage.group}</span>
              <span aria-hidden="true">·</span>
              <span>{activePage.readMinutes} min read</span>
            </div>

            <h1
              className="text-2xl font-bold tracking-tight sm:text-3xl"
              style={{ color: palette.text, textWrap: 'balance' }}
            >
              {activePage.title}
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed" style={{ color: palette.muted }}>
              {activePage.subtitle}
            </p>

            <div className="my-7 h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.7) }} />

            {/* Interactive Reference Table Page */}
            {activePage.id === 'shortcuts-commands' ? (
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
                  <h2 className="mb-3 text-base font-semibold" style={{ color: palette.text }}>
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
                  <h2 className="mb-3 text-base font-semibold" style={{ color: palette.text }}>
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
              <div className="space-y-10">
                {activePage.sections.map((sec) => (
                  <section key={sec.id} id={sec.id} className="space-y-4">
                    <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                      {sec.heading}
                    </h2>
                    <p className="text-[14.5px] leading-[1.7]" style={{ color: hexWithAlpha(palette.text, 0.86) }}>
                      {sec.body}
                    </p>

                    {sec.bullets && sec.bullets.length > 0 && (
                      <ul className="space-y-2.5 pl-4 text-[14px] leading-relaxed" style={{ color: palette.muted }}>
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
                          className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed"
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
