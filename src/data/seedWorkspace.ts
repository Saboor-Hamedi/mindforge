import { WorkspaceNode } from '../types';

const now = new Date().toISOString();

export const SEED_WORKSPACE: WorkspaceNode[] = [
  // Root directories
  { id: 'dir_mindforge', name: '.mindforge', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
  { id: 'dir_src', name: 'src', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
  { id: 'dir_src_components', name: 'components', kind: 'folder', parentId: 'dir_src', createdAt: now, updatedAt: now },
  { id: 'dir_src_utils', name: 'utils', kind: 'folder', parentId: 'dir_src', createdAt: now, updatedAt: now },
  { id: 'dir_python', name: 'python', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
  { id: 'dir_sql', name: 'sql', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
  { id: 'dir_styles', name: 'styles', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
  { id: 'dir_docs', name: 'docs', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },

  // Live Neovim-style Lua configuration
  {
    id: 'file_init_lua',
    name: 'init.lua',
    kind: 'file',
    parentId: 'dir_mindforge',
    language: 'lua',
    createdAt: now,
    updatedAt: now,
    content: `-- MINDFORGE IDE — Live Neovim Lua Configuration
-- Edit any option below and press Ctrl+S (or run :source) to apply live!
-- Reference docs: [[docs/Architecture]] | [[docs/Neovim Guide]]

vim.g.mapleader = " "
vim.g.theme = "ayu"                 -- Try: tokyonight, catppuccin, dracula, nord, gruvbox, kanagawa
vim.g.accent = "#F43F5E"            -- Custom highlight accent hex (or nil for theme default)
vim.g.caret = "neon"                -- fire, water, electric, matrix, ice, glitch, neon, block, beam
vim.g.mode = "vim"                  -- "vim" (modal) or "hybrid" (modeless)
vim.g.sound = "off"                 -- off, thocky, clacky, creamy, marbly, poppy, clicky
vim.g.lunaline_style = "pill"       -- pill, powerline, floating, minimal
vim.g.wikilinks_in_comments = true  -- Preview & jump [[wikilinks]] directly inside code comments

-- Editor options (Neovim vim.opt syntax)
vim.opt.number = true
vim.opt.relativenumber = false
vim.opt.tabstop = 4
vim.opt.fontsize = 14
vim.opt.zoom = 100                    -- Editor zoom % (70-200) — preserves autocomplete menu
vim.opt.font = "JetBrains Mono"     -- "JetBrains Mono", "Fira Code", "Victor Mono"
vim.opt.wrap = false
vim.opt.cursorline = true

-- Active IDE Extensions (Microsoft Python + Neovim ecosystem)
mindforge.plugin("ms-python.python")
mindforge.plugin("ms-python.vscode-pylance")
mindforge.plugin("charliermarsh.ruff")
mindforge.plugin("ms-python.black-formatter")
mindforge.plugin("windwp.nvim-autopairs")
mindforge.plugin("lukas-reineke.indent-blankline")
mindforge.plugin("hiphish.rainbow-delimiters")
mindforge.plugin("lewis6991.gitsigns")
mindforge.plugin("mindforge.comment-wikilinks")

-- Custom Normal-mode keymaps (active immediately when saved!)
-- Press <Space> + key in Normal mode to trigger any command below
vim.keymap.set("n", "<leader>w", ":w", { desc = "Save active buffer" })
vim.keymap.set("n", "<leader>r", ":run", { desc = "Run active Python / JS file" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Code-to-Docs Knowledge Graph" })
vim.keymap.set("n", "<leader>m", ":plugins", { desc = "Open Plugin Marketplace" })
vim.keymap.set("n", "<leader>t", ":term", { desc = "Toggle Embedded Terminal" })
vim.keymap.set("n", "<leader>p", ":preview", { desc = "Toggle Live Preview Pane" })
vim.keymap.set("n", "<leader>e", ":sidebar", { desc = "Toggle Directory Explorer" })

-- Optional table-style setup (also supported by MINDFORGE Lua engine)
mindforge.setup({
  show_cmd_hud = true,
  inline_markdown = true,
})
`,
  },

  // VS Code-compatible JSON settings (editable directly in the unified CodeEditor tab!)
  {
    id: 'file_settings_json',
    name: 'settings.json',
    kind: 'file',
    parentId: 'dir_mindforge',
    language: 'json',
    createdAt: now,
    updatedAt: now,
    content: `{
  // MINDFORGE IDE — VS Code-Compatible Settings (Press Ctrl+S or click Apply to hot-reload)
  "workbench.colorTheme": "ayu",
  "editor.fontFamily": "JetBrains Mono",
  "editor.fontSize": 14,
  "window.zoomLevel": 0,
  "editor.tabSize": 4,
  "editor.wordWrap": "off",
  "editor.lineNumbers": "on",
  "editor.renderLineHighlight": "all",
  "editor.cursorBlinking": "blink",
  "mindforge.inputMode": "vim",
  "vim.leader": " ",
  "mindforge.caret": "neon",
  "mindforge.caretAnimations": true,
  "mindforge.sound": "off",
  "mindforge.showCmdHud": true,
  "mindforge.wikilinksInComments": true,
  "mindforge.inlineMarkdown": true,
  "workbench.sideBar.visible": true,
  "mindforge.sidebarWidth": 250,
  "workbench.statusBar.visible": true,
  "mindforge.lunaline.style": "pill",
  "mindforge.lunaline.colorMode": "dynamic",
  "sqltools.defaultDialect": "postgresql",
  "files.exclude": {
    "**/node_modules": true,
    "**/.git": true,
    ".gitignore": true,
    "**/dist": true,
    "**/__pycache__": true,
    "**/.venv": true,
    "**/.env": true
  }
}
`,
  },

  // TypeScript + React + Tailwind component with comment wikilinks
  {
    id: 'file_workspace_tsx',
    name: 'WorkspaceCanvas.tsx',
    kind: 'file',
    parentId: 'dir_src_components',
    language: 'typescript',
    createdAt: now,
    updatedAt: now,
    content: `import React, { useMemo, useState } from 'react';

// Architecture overview: [[docs/Architecture]]
// Design tokens & Tailwind layers: [[styles/ide.css]]
// Backend Python indexer bridge: [[python/graph_indexer.py]]
// Live editor preferences: [[.mindforge/init.lua]]

export interface KnowledgeNode {
  id: string;
  label: string;
  language: 'typescript' | 'python' | 'javascript' | 'css' | 'lua' | 'markdown';
  commentLinks: string[];
}

interface WorkspaceCanvasProps {
  nodes: KnowledgeNode[];
  onSelectNode: (id: string) => void;
}

/**
 * Renders an interactive summary card for code-to-docs edges.
 * Hover over [[docs/Syntax Engine]] right here inside this JSDoc comment!
 */
export const WorkspaceCanvas: React.FC<WorkspaceCanvasProps> = ({ nodes, onSelectNode }) => {
  const [filter, setFilter] = useState<string>('');

  const visibleNodes = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? nodes.filter((n) => n.label.toLowerCase().includes(q)) : nodes;
  }, [nodes, filter]);

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-950 p-6 text-slate-100">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-base font-semibold tracking-tight">Linked Code Modules</h2>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter modules..."
          className="rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs outline-none focus:border-rose-500"
        />
      </div>

      {/* Uses tokenizer helpers from [[src/utils/lexer.js]] */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {visibleNodes.map((node) => (
          <button
            key={node.id}
            type="button"
            onClick={() => onSelectNode(node.id)}
            className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/60 px-4 py-3 text-left transition-colors hover:border-rose-500/60"
          >
            <span className="font-mono text-sm font-medium">{node.label}</span>
            <span className="text-xs text-slate-400">{node.commentLinks.length} links</span>
          </button>
        ))}
      </div>
    </section>
  );
};
`,
  },

  // JavaScript module with comment wikilinks
  {
    id: 'file_lexer_js',
    name: 'lexer.js',
    kind: 'file',
    parentId: 'dir_src_utils',
    language: 'javascript',
    createdAt: now,
    updatedAt: now,
    content: `// Lightweight JavaScript Comment & Wikilink Scanner
// Specification: [[docs/Syntax Engine]]
// Consumed by: [[src/components/WorkspaceCanvas.tsx]]

const WIKILINK_RE = /\\[\\[([^\\[\\]\\n]+?)\\]\\]/g;

/**
 * Extracts [[target|alias]] references embedded inside source comments.
 * See Python parity implementation in [[python/graph_indexer.py]].
 */
export function scanCommentLinks(source) {
  const results = [];
  const lines = source.split('\\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const commentStart = line.indexOf('//');
    if (commentStart === -1) continue;

    const commentSlice = line.slice(commentStart);
    let match;
    while ((match = WIKILINK_RE.exec(commentSlice)) !== null) {
      const [target, alias = null] = match[1].split('|').map((s) => s.trim());
      results.push({
        line: i + 1,
        target,
        alias,
        raw: match[0],
      });
    }
  }
  return results;
}

// Quick runnable test — type "run" in the Embedded Terminal (Ctrl+J)!
const demo = scanCommentLinks('// Linked to [[docs/Architecture]] and [[styles/ide.css]]');
console.log('Detected comment wikilinks:', demo);
`,
  },

  // Python script with comment wikilinks & docstrings
  {
    id: 'file_python_indexer',
    name: 'graph_indexer.py',
    kind: 'file',
    parentId: 'dir_python',
    language: 'python',
    createdAt: now,
    updatedAt: now,
    content: `"""
MINDFORGE Knowledge Graph Indexer (Python)
Maintains bi-directional links between code comments and Markdown docs.
Architecture spec: [[docs/Architecture]]
Frontend JS twin: [[src/utils/lexer.js]]
"""

from dataclasses import dataclass, field
from pathlib import Path
import re

WIKILINK_PATTERN = re.compile(r"\\[\\[([^\\[\\]\\n]+?)\\]\\]")


@dataclass
class LinkEdge:
    source_file: str
    target_ref: str
    line_number: int
    in_comment: bool = True


@dataclass
class GraphIndex:
    edges: list[LinkEdge] = field(default_factory=list)

    def index_python_file(self, path: Path) -> list[LinkEdge]:
        # Parse inline # comments and extract [[wikilinks]]
        # Compare with UI renderer in [[src/components/WorkspaceCanvas.tsx]]
        found: list[LinkEdge] = []
        for idx, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            if "#" not in line:
                continue
            comment = line.split("#", 1)[1]
            for match in WIKILINK_PATTERN.finditer(comment):
                target = match.group(1).split("|")[0].strip()
                edge = LinkEdge(str(path), target, idx, in_comment=True)
                found.append(edge)
                self.edges.append(edge)
        return found

    def backlinks_for(self, target_stem: str) -> list[LinkEdge]:
        # Resolves both [[Architecture]] and [[docs/Architecture.md]]
        needle = target_stem.lower()
        return [e for e in self.edges if needle in e.target_ref.lower()]


if __name__ == "__main__":
    # Configured via [[.mindforge/init.lua]]
    indexer = GraphIndex()
    print(f"MINDFORGE Python Indexer ready ({len(indexer.edges)} edges)")
`,
  },

  // Runnable SQL workspace (PostgreSQL / MySQL / SQLite)
  {
    id: 'file_sql_analytics',
    name: 'analytics_queries.sql',
    kind: 'file',
    parentId: 'dir_sql',
    language: 'sql',
    createdAt: now,
    updatedAt: now,
    content: `-- MINDFORGE SQL Lab — Supports PostgreSQL, MySQL, and SQLite
-- Switch dialects in the toolbar above and press Ctrl+Enter (or click Run SQL)
-- Architecture reference: [[docs/Architecture]] | Python bridge: [[python/graph_indexer.py]]

-- 1. Inspect available relational tables
SHOW TABLES;

-- 2. Join active engineers with their top starred repositories
SELECT
  u.username,
  u.role,
  p.name AS project_name,
  p.language,
  p.stars
FROM users u
INNER JOIN projects p ON p.owner_id = u.id
WHERE u.active = true
ORDER BY p.stars DESC
LIMIT 5;

-- 3. Aggregate repository stars by language
SELECT
  language,
  COUNT(id) AS repo_count,
  SUM(stars) AS total_stars,
  AVG(stars) AS avg_stars
FROM projects
GROUP BY language
ORDER BY total_stars DESC;
`,
  },

  // CSS & Tailwind file with comment wikilinks
  {
    id: 'file_ide_css',
    name: 'ide.css',
    kind: 'file',
    parentId: 'dir_styles',
    language: 'css',
    createdAt: now,
    updatedAt: now,
    content: `@import "tailwindcss";

/*
 * MINDFORGE IDE Surface & Token Layer
 * Theme defaults configured in [[.mindforge/init.lua]]
 * Used by React components in [[src/components/WorkspaceCanvas.tsx]]
 */

:root {
  --mf-surface: #0d131d;
  --mf-border: #1e293b;
  --mf-accent: #f43f5e;
  --mf-comment-link: #38bdf8;
}

/* Interactive wikilink highlight inside code comments — see [[docs/Syntax Engine]] */
.mf-comment-wikilink {
  @apply inline-flex items-center rounded px-1 font-medium underline underline-offset-4 transition-opacity;
  color: var(--mf-accent);
  background-color: rgba(244, 63, 94, 0.12);
}

.mf-editor-gutter {
  @apply select-none text-right font-mono text-xs tabular-nums;
  border-right: 1px solid var(--mf-border);
  background: linear-gradient(180deg, rgba(13, 19, 29, 0.9), rgba(8, 12, 18, 0.95));
}

.mf-popover-card {
  @apply rounded-xl shadow-2xl backdrop-blur-md;
  border: 1px solid var(--mf-border);
  background-color: var(--mf-surface);
}
`,
  },

  // Markdown Architecture doc
  {
    id: 'file_doc_arch',
    name: 'Architecture.md',
    kind: 'file',
    parentId: 'dir_docs',
    language: 'markdown',
    createdAt: now,
    updatedAt: now,
    content: `# MINDFORGE IDE Architecture

MINDFORGE bridges **code engineering** and **second-brain knowledge graphs** inside one keyboard-first IDE.

> Hover or click any link below — or open [[src/components/WorkspaceCanvas.tsx]] and hover over \`[[docs/Architecture]]\` inside its TypeScript comments!

## Core Pillars

1. **Multi-Language Syntax Engine** — Full token highlighting for **TypeScript**, **JavaScript**, **Python**, **CSS & Tailwind**, **Lua**, **Markdown**, **SQL**, **Rust**, and **JSON**.
2. **Comment Wikilinks & Live Previews** — Write \`[[target]]\` inside \`//\`, \`/* */\`, \`#\`, or \`--\` comments. Hover to preview rendered Markdown or syntax-highlighted code inline; press \`gd\` (or Ctrl+Click) to jump immediately.
3. **Live Neovim \`init.lua\` Configuration** — Edit [[.mindforge/init.lua]] and save (\`Ctrl+S\` or \`:source\`) to dynamically update themes, fonts, carets, Vim options, and custom \`<leader>\` keymaps.
4. **Full Directory Tree Explorer** — Create nested folders and source files across any directory.

## Connected Code Modules

- Frontend UI: [[src/components/WorkspaceCanvas.tsx]]
- JavaScript Lexer: [[src/utils/lexer.js]]
- Python Indexer: [[python/graph_indexer.py]]
- Tailwind & CSS Tokens: [[styles/ide.css]]
- Live Lua Config: [[.mindforge/init.lua]]
- Syntax Spec: [[docs/Syntax Engine]]

## Verification Checklist

- [x] Hover over \`[[wikilinks]]\` inside TypeScript, Python, CSS, and Lua comments
- [x] Type \`[[\` inside any code comment to summon fuzzy file autocomplete
- [x] Edit [[.mindforge/init.lua]] to change \`vim.g.theme\` or add a \`vim.keymap.set\`
- [ ] Press \`:\` and run \`:graph\` to inspect the live Code ↔ Docs Knowledge Graph
`,
  },

  // Markdown Syntax Engine doc
  {
    id: 'file_doc_syntax',
    name: 'Syntax Engine.md',
    kind: 'file',
    parentId: 'dir_docs',
    language: 'markdown',
    createdAt: now,
    updatedAt: now,
    content: `# Syntax Engine & Comment Wikilinks

Every source file in MINDFORGE passes through a single-pass deterministic tokenizer that preserves exact monospace column alignment.

## Comment Wikilink Syntax

You can embed links directly inside comments in every supported language:

\`\`\`typescript
// See [[docs/Architecture]] for the full state flow
/* Styling tokens live in [[styles/ide.css|IDE Theme]] */
\`\`\`

\`\`\`python
# Indexer implementation mirrored in [[src/utils/lexer.js]]
\`\`\`

\`\`\`lua
-- Custom Neovim setup lives in [[.mindforge/init.lua]]
\`\`\`

## Interactive Controls

| Action | Trigger |
|---|---|
| Hover Preview | Hover mouse over any \`[[wikilink]]\` in a comment, or press \`K\` in Normal mode |
| Jump to File | \`Ctrl+Click\` / \`Cmd+Click\` the link, click the end-of-line lens, or press \`gd\` |
| Autocomplete | Type \`[[\` inside any comment to fuzzy-match every file in the workspace |
`,
  },

  // Markdown Neovim Guide doc
  {
    id: 'file_doc_neovim',
    name: 'Neovim Guide.md',
    kind: 'file',
    parentId: 'dir_docs',
    language: 'markdown',
    createdAt: now,
    updatedAt: now,
    content: `# Neovim Mode & Live \`init.lua\`

MINDFORGE runs a native modal Vim engine paired with a live Lua configuration interpreter in [[.mindforge/init.lua]].

## Supported Lua Directives

- \`vim.g.theme = "tokyonight"\` — Switch between all 19 themes live
- \`vim.g.accent = "#38BDF8"\` — Override the IDE accent color
- \`vim.g.caret = "fire"\` — Select any of 15 animated physics carets
- \`vim.g.mapleader = " "\` — Configure your Neovim leader key
- \`vim.opt.number = true\` / \`vim.opt.relativenumber = true\` — Toggle absolute or relative line numbers
- \`vim.opt.tabstop = 2\` / \`vim.opt.fontsize = 15\` — Adjust indentation and typography
- \`vim.keymap.set("n", "<leader>g", ":graph")\` — Register live custom keybindings

## Essential Motions

- \`h j k l\`, \`w b e\`, \`0 ^ $\`, \`gg G\` — Precision cursor movement
- \`i a I A o O\` — Enter Insert mode; \`Esc\` returns to Normal mode
- \`v\` / \`V\` — Character & linewise Visual selection
- \`ci"\`, \`di(\`, \`vi{\`, \`daw\`, \`dd\`, \`yy\`, \`p\`, \`u\` — Text objects & operators
- \`gd\` / \`gf\` — Jump to the \`[[wikilink]]\` under cursor (works inside code comments!)
- \`K\` — Open floating hover preview for the \`[[wikilink]]\` under cursor
`,
  },

  // Root .gitignore (hidden by default via Files & Agent Exclusions — toggleable in Preferences)
  {
    id: 'file_gitignore',
    name: '.gitignore',
    kind: 'file',
    parentId: null,
    language: 'text',
    createdAt: now,
    updatedAt: now,
    content: `# Dependencies & build artifacts
node_modules/
dist/
build/

# Python virtual environments & caches
__pycache__/
*.pyc
.venv/

# Local secrets & environment variables
.env
.env.local
.env.*.local
`,
  },
];
