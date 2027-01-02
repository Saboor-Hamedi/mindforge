/**
 * @file src/features/commandPalette/paletteItems.ts
 * @description Pure item-building, fuzzy-matching, and Command Docs lookup helpers for
 * the unified CommandPalette across Files, Commands (>), Neovim Colon (:), Symbols (@),
 * and Go-to-Line modes.
 * @calledBy src/features/commandPalette/CommandPalette.tsx
 * @collaborators
 *  - src/utils/commands.ts (COMMAND_CATALOG, findCommandDoc, getCommandSuggestions)
 *  - src/utils/wikilinks.ts (fuzzyScore)
 *  - src/utils/workspace.ts (extractFileSymbols, getLanguageBadge)
 *  - src/utils/vscodeImport.ts (formatKeyComboDisplay)
 */
import { FileWithPath, IdeKeybinding, ThemePalette } from '../../types';
import { COMMAND_CATALOG, findCommandDoc, getCommandSuggestions } from '../../utils/commands';
import { fuzzyScore } from '../../utils/wikilinks';
import { extractFileSymbols, getLanguageBadge } from '../../utils/workspace';
import { formatKeyComboDisplay } from '../../utils/vscodeImport';
import { detectProjectTasks } from '../config/projectTasks';
import { dispatchToLivePty } from '../terminal/ptyCommandBus';
import { emitAppEvent } from '../../utils/appEventBus';

export type PaletteMode =
  | 'files'
  | 'commands'
  | 'colon'
  | 'symbols'
  | 'workspace-symbols'
  | 'tasks'
  | 'line'
  | 'themes'
  | 'icon-themes';

export interface PaletteDocInfo {
  usage: string;
  category: string;
  description: string;
  details: string;
  aliases?: string[];
  examples: string[];
}

export interface PaletteRow {
  id: string;
  badge: string;
  badgeColor: string;
  title: string;
  subtitle: string;
  shortcut?: string;
  fromHistory?: boolean;
  fillValue?: string;
  needsArg?: boolean;
  keepOpen?: boolean;
  doc?: PaletteDocInfo;
  action: () => void;
}

const SHORTCUT_LOOKUP: Record<string, string> = {
  w: 'saveFile',
  settings: 'openSettings',
  keys: 'openShortcuts',
  plugins: 'openMarketplace',
  term: 'toggleTerminal',
  zen: 'toggleZen',
  twilight: 'toggleTwilight',
  sidebar: 'toggleSidebar',
  run: 'runCode',
  format: 'formatCode',
  inline: 'toggleInlineMd',
  ai: 'openAi',
  'zoom+': 'zoomIn',
  'zoom-': 'zoomOut',
  'color-theme': 'openThemePicker',
  find: 'globalSearch',
  graph: 'toggleGraph',
  rn: 'renameSymbol',
  record: 'toggleRecorder',
};

const EXTRA_COMMANDS: Array<{
  cmd: string;
  usage: string;
  description: string;
  category: string;
  keywords: string;
  fallbackShortcut?: string;
}> = [
  {
    cmd: 'lua',
    usage: 'Settings: init.lua (Neovim Config)',
    description: 'Edit .mindforge/init.lua',
    category: 'Settings',
    keywords: 'init.lua lua neovim nvim config preferences settings dotmindforge',
  },
  {
    cmd: 'settings',
    usage: 'Preferences: Open Settings',
    description: 'Open visual Settings Studio',
    category: 'Settings',
    keywords: 'settings preferences options editor font theme config',
    fallbackShortcut: 'Ctrl+,',
  },
  {
    cmd: 'keys',
    usage: 'Preferences: Keyboard Shortcuts',
    description: 'Customize IDE keybindings',
    category: 'Settings',
    keywords: 'keys shortcuts keybindings keymap hotkeys',
    fallbackShortcut: 'Ctrl+?',
  },
  {
    cmd: 'color-theme',
    usage: 'Preferences: Color Theme',
    description: 'Search and preview installed color themes',
    category: 'Theme',
    keywords: 'color theme appearance dark light palette',
  },
  {
    cmd: 'live',
    usage: 'Live Server: Go Live / Stop Live',
    description: 'Toggle auto-reloading HTML/CSS/JS live preview',
    category: 'Plugins',
    keywords: 'live server html preview reload browser go live',
  },
  {
    cmd: 'icontheme',
    usage: 'Preferences: File Icon Theme',
    description: 'Switch folder & file icon theme',
    category: 'Theme',
    keywords: 'icon theme icons folders files material',
  },
  {
    cmd: 'db',
    usage: 'Databases: Manage Connections',
    description: 'Configure PostgreSQL, MariaDB & SQLite profiles',
    category: 'SQL',
    keywords: 'database sql postgres mysql mariadb sqlite connections',
  },
  {
    cmd: 'newwin',
    usage: 'Window: New Window',
    description: 'Open a fresh isolated window',
    category: 'Window',
    keywords: 'new window duplicate workspace',
  },
  {
    cmd: 'rn',
    usage: 'Editor: Rename Symbol (LSP)',
    description: 'Rename symbol under cursor across workspace',
    category: 'Editor',
    keywords: 'rename symbol refactor lsp f2 variable function class',
    fallbackShortcut: 'F2',
  },
  {
    cmd: 'tasks',
    usage: 'Tasks: Run Task',
    description: 'Run detected npm, Cargo, Python, Go, Make, or tasks.json tasks',
    category: 'Build',
    keywords: 'tasks run build test dev lint npm cargo make pytest go scripts',
  },
  {
    cmd: 'wsym',
    usage: 'Go to Symbol in Workspace',
    description: 'Fuzzy-search functions, classes, types, and tables across the project',
    category: 'Navigation',
    keywords: 'workspace symbol go to jump function class interface struct table',
  },
  {
    cmd: 'problems',
    usage: 'View: Problems',
    description: 'Toggle workspace-wide errors and warnings panel across all files',
    category: 'View',
    keywords: 'problems diagnostics errors warnings lint json lua python sql',
  },
  {
    cmd: 'brain',
    usage: 'Docs: Agent Brain & init.lua Examples',
    description: 'Open internal Agent Brain docs, init.lua config examples, and keymaps',
    category: 'Docs',
    keywords: 'brain doc docs agent init lua shortcuts keymaps reference',
  },
  {
    cmd: 'python.doc',
    usage: 'Official Docs: Python',
    description: 'Open isolated Python 3 official documentation',
    category: 'Docs',
    keywords: 'python doc docs official tutorial learn py',
  },
  {
    cmd: 'neovim.doc',
    usage: 'Official Docs: Neovim',
    description: 'Open isolated Neovim motions, operators & :Tutor docs',
    category: 'Docs',
    keywords: 'neovim nvim vim doc docs official tutorial learn',
  },
  {
    cmd: 'sql.doc',
    usage: 'Official Docs: SQL',
    description: 'Open isolated SQL mastery & indexing docs',
    category: 'Docs',
    keywords: 'sql doc docs official tutorial learn query',
  },
  {
    cmd: 'sqlite.doc',
    usage: 'Official Docs: SQLite',
    description: 'Open isolated SQLite, WAL & FTS5 docs',
    category: 'Docs',
    keywords: 'sqlite doc docs official tutorial learn',
  },
  {
    cmd: 'postgresql.doc',
    usage: 'Official Docs: PostgreSQL',
    description: 'Open isolated PostgreSQL & window functions docs',
    category: 'Docs',
    keywords: 'postgres postgresql pg doc docs official tutorial learn',
  },
  {
    cmd: 'reload',
    usage: 'Window: Reload Window',
    description: 'Refresh the IDE safely',
    category: 'Window',
    keywords: 'reload refresh restart window',
  },
  {
    cmd: 'record',
    usage: 'Tools: Toggle IDE Screen Recorder',
    description: 'Open lightweight MP4 screen recorder (0–300% mic, denoise)',
    category: 'Tools',
    keywords: 'record rec recorder screen video mp4 mic audio denoise capture',
    fallbackShortcut: 'Ctrl+Shift+R',
  },
];

function isInternalConfigFile(file: FileWithPath): boolean {
  const norm = file.path.replace(/\\/g, '/').toLowerCase();
  return (
    file.id === 'file_init_lua' ||
    norm === '.mindforge/init.lua' ||
    norm.endsWith('/.mindforge/init.lua') ||
    norm.startsWith('.mindforge/')
  );
}

export function buildShortcutMap(keybindings: IdeKeybinding[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const [cmd, actionId] of Object.entries(SHORTCUT_LOOKUP)) {
    const found = keybindings.find((k) => k.id === actionId);
    if (found?.keys) map.set(cmd, formatKeyComboDisplay(found.keys));
  }
  // Ensure common built-in bindings always display crisp shortcut caps
  if (!map.has('settings')) map.set('settings', 'Ctrl+,');
  if (!map.has('keys')) map.set('keys', 'Ctrl+?');
  if (!map.has('twilight')) map.set('twilight', 'Alt+T');
  return map;
}

interface BuildItemsArgs {
  mode: PaletteMode;
  cleanQuery: string;
  files: FileWithPath[];
  activeFile: FileWithPath | null;
  history: string[];
  kbByCmd: Map<string, string>;
  palette: ThemePalette;
  onSelectFile: (id: string, jumpOffset?: number) => void;
  onCreateFileByPath: (path: string) => void;
  onRunCommand: (cmd: string) => void;
  onOpenThemePicker?: () => void;
  onOpenIconThemePicker?: () => void;
  onOpenTasksPicker?: () => void;
  onOpenWorkspaceSymbols?: () => void;
}

export function buildPaletteItems({
  mode,
  cleanQuery,
  files,
  activeFile,
  history,
  kbByCmd,
  palette,
  onSelectFile,
  onCreateFileByPath,
  onRunCommand,
  onOpenThemePicker,
  onOpenIconThemePicker,
  onOpenTasksPicker,
  onOpenWorkspaceSymbols,
}: BuildItemsArgs): PaletteRow[] {
  if (mode === 'line') {
    if (!activeFile) return [];
    const lines = activeFile.content.split('\n');
    const total = lines.length;
    const parts = cleanQuery.split(':');
    const parsedLine = parseInt(parts[0] ?? '', 10);
    const parsedCol = parts.length > 1 ? parseInt(parts[1] ?? '', 10) : NaN;
    const targetLine = Number.isFinite(parsedLine) ? Math.max(1, Math.min(total, parsedLine)) : 1;
    const lineIdx = targetLine - 1;
    const lineText = lines[lineIdx] ?? '';
    const targetCol = Number.isFinite(parsedCol)
      ? Math.max(1, Math.min(lineText.length + 1, parsedCol))
      : 1;
    let offset = 0;
    for (let i = 0; i < lineIdx; i++) offset += (lines[i]?.length ?? 0) + 1;
    offset += targetCol - 1;
    const preview = lineText.trim() || '(empty line)';
    const colLabel = Number.isFinite(parsedCol) ? `:${targetCol}` : '';
    return [
      {
        id: `goto_line_${targetLine}_${targetCol}`,
        badge: `L${targetLine}${colLabel}`,
        badgeColor: palette.accent,
        title: `Line ${targetLine}${colLabel} of ${total}`,
        subtitle: preview.slice(0, 92),
        shortcut: 'Enter',
        action: () => onSelectFile(activeFile.id, offset),
      },
    ];
  }

  if (mode === 'symbols') {
    if (!activeFile) return [];
    const colorMap: Record<string, string> = {
      class: '#F59E0B',
      function: '#60A5FA',
      interface: '#2DD4BF',
      heading: '#FB7185',
      selector: '#C084FC',
      config: '#4ADE80',
      variable: '#94A3B8',
    };
    const symbols = extractFileSymbols(activeFile.content, activeFile.language);
    return symbols
      .map((sym, idx) => ({
        row: {
          id: `sym_${sym.lineIndex}_${idx}`,
          badge: sym.kind.slice(0, 3).toUpperCase(),
          badgeColor: colorMap[sym.kind] ?? palette.accent,
          title: sym.text,
          subtitle: `${activeFile.name} · Line ${sym.lineIndex + 1}`,
          shortcut: `L${sym.lineIndex + 1}`,
          action: () => onSelectFile(activeFile.id, sym.charOffset),
        } as PaletteRow,
        score: cleanQuery ? fuzzyScore(cleanQuery, `${sym.text} ${sym.kind}`) : 1,
      }))
      .filter((x) => x.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 20)
      .map((x) => x.row);
  }

  if (mode === 'workspace-symbols') {
    const colorMap: Record<string, string> = {
      class: '#F59E0B',
      function: '#60A5FA',
      interface: '#2DD4BF',
      heading: '#FB7185',
      selector: '#C084FC',
      config: '#4ADE80',
      variable: '#94A3B8',
    };
    const candidates: Array<{ row: PaletteRow; score: number }> = [];
    const scannedFiles = files.filter(
      (f) => f.kind === 'file' && !isInternalConfigFile(f) && f.content.length < 300_000
    );
    for (const f of scannedFiles) {
      const syms = extractFileSymbols(f.content, f.language);
      for (let idx = 0; idx < syms.length && idx < 120; idx++) {
        const sym = syms[idx];
        const score = cleanQuery ? fuzzyScore(cleanQuery, `${sym.text} ${sym.kind} ${f.name}`) : 1;
        if (score === null) continue;
        candidates.push({
          score,
          row: {
            id: `wsym_${f.id}_${sym.lineIndex}_${idx}`,
            badge: sym.kind.slice(0, 3).toUpperCase(),
            badgeColor: colorMap[sym.kind] ?? palette.accent,
            title: sym.text,
            subtitle: `${f.path} · Line ${sym.lineIndex + 1}`,
            shortcut: `L${sym.lineIndex + 1}`,
            action: () => onSelectFile(f.id, sym.charOffset),
          },
        });
      }
      if (candidates.length >= 600) break;
    }
    return candidates
      .sort((a, b) => b.score - a.score)
      .slice(0, 30)
      .map((x) => x.row);
  }

  if (mode === 'tasks') {
    const groupColors: Record<string, string> = {
      build: '#60A5FA',
      test: '#34D399',
      dev: '#F59E0B',
      lint: '#C084FC',
      task: palette.accent,
    };
    const tasks = detectProjectTasks(files);
    if (tasks.length === 0) {
      return [
        {
          id: 'tasks_none',
          badge: 'TASK',
          badgeColor: palette.muted,
          title: 'No project tasks detected',
          subtitle: 'Add scripts to package.json, Makefile, Cargo.toml, or .mindforge/tasks.json',
          action: () => onRunCommand(':term-open'),
        },
      ];
    }
    return tasks
      .map((task) => ({
        score: cleanQuery ? fuzzyScore(cleanQuery, `${task.label} ${task.command} ${task.source} ${task.group ?? ''}`) : 1,
        row: {
          id: task.id,
          badge: (task.group ?? task.source).toUpperCase().slice(0, 5),
          badgeColor: groupColors[task.group ?? 'task'] ?? palette.accent,
          title: task.label,
          subtitle: task.detail ? `${task.command} — ${task.detail}` : task.command,
          shortcut: task.source,
          action: () => {
            onRunCommand(':term-open');
            dispatchToLivePty(() => task.command);
          },
        } as PaletteRow,
      }))
      .filter((x) => x.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 30)
      .map((x) => x.row);
  }

  if (mode === 'colon') {
    const suggestions = getCommandSuggestions(cleanQuery, history);
    return suggestions.map((s, idx) => ({
      id: `colon_${s.value}_${idx}`,
      badge: s.fromHistory ? 'HIST' : 'VIM',
      badgeColor: s.fromHistory ? palette.muted : palette.accent,
      title: s.usage,
      subtitle: s.description,
      shortcut: kbByCmd.get(s.value),
      fromHistory: s.fromHistory,
      fillValue: s.value,
      needsArg: /\[|<|\(/.test(s.usage) && !s.fromHistory,
      doc: {
        usage: s.usage,
        category: s.category,
        description: s.description,
        details: s.details,
        aliases: s.aliases,
        examples: s.examples,
      },
      action: () => onRunCommand(`:${s.value.replace(/^:/, '').trim()}`),
    }));
  }

  if (mode === 'commands') {
    const extraCmdIds = new Set(EXTRA_COMMANDS.map((e) => e.cmd));
    const base = COMMAND_CATALOG.filter((c) => !extraCmdIds.has(c.cmd)).map((c) => ({
      row: {
        id: `cmd_${c.cmd}`,
        badge: c.category.toUpperCase(),
        badgeColor: palette.accent,
        title: c.description,
        subtitle: c.category,
        shortcut: kbByCmd.get(c.cmd),
        fillValue: c.cmd,
        doc: {
          usage: c.usage,
          category: c.category,
          description: c.description,
          details: c.details,
          aliases: c.aliases,
          examples: c.examples,
        },
        action: () => onRunCommand(`:${c.cmd}`),
      } as PaletteRow,
      score: cleanQuery ? fuzzyScore(cleanQuery, `${c.cmd} ${c.usage} ${c.description} ${c.category}`) : 1,
    }));

    const extras = EXTRA_COMMANDS.map((e) => ({
      row: {
        id: `extra_${e.cmd}`,
        badge: e.category.toUpperCase(),
        badgeColor: e.category === 'SQL' ? '#2DD4BF' : e.category === 'Theme' ? palette.accent : palette.highlight,
        title: e.usage,
        subtitle: e.cmd === 'lua' ? '.mindforge/init.lua' : e.category,
        shortcut: kbByCmd.get(e.cmd) ?? e.fallbackShortcut,
        fillValue: e.cmd,
        keepOpen:
          e.cmd === 'color-theme' ||
          e.cmd === 'icontheme' ||
          e.cmd === 'tasks' ||
          e.cmd === 'wsym',
        action: () => {
          if (e.cmd === 'color-theme' && onOpenThemePicker) {
            onOpenThemePicker();
          } else if (e.cmd === 'icontheme' && onOpenIconThemePicker) {
            onOpenIconThemePicker();
          } else if (e.cmd === 'tasks' && onOpenTasksPicker) {
            onOpenTasksPicker();
          } else if (e.cmd === 'wsym' && onOpenWorkspaceSymbols) {
            onOpenWorkspaceSymbols();
          } else if (e.cmd === 'problems') {
            emitAppEvent('mindforge:toggle-problems');
          } else {
            onRunCommand(`:${e.cmd}`);
          }
        },
      } as PaletteRow,
      score: cleanQuery ? fuzzyScore(cleanQuery, `${e.cmd} ${e.usage} ${e.description} ${e.keywords}`) : 1.1,
    }));

    return [...extras, ...base]
      .filter((x) => x.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 24)
      .map((x) => x.row);
  }

  // Default: Fuzzy Files Mode (internal config files like .mindforge/init.lua live in Settings / Commands)
  const searchableFiles = files.filter((f) => !isInternalConfigFile(f));
  const fileMatches = searchableFiles
    .map((f) => {
      const b = getLanguageBadge(f.language);
      const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : 'root';
      const s = cleanQuery ? fuzzyScore(cleanQuery, `${f.name} ${f.path}`) : 1;
      return {
        row: {
          id: f.id,
          badge: b.short,
          badgeColor: b.color,
          title: f.name,
          subtitle: dir,
          shortcut: activeFile?.id === f.id ? 'Active' : undefined,
          action: () => onSelectFile(f.id),
        } as PaletteRow,
        score: s ?? -1,
      };
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 18)
    .map((x) => x.row);

  if (cleanQuery && !files.some((f) => f.path.toLowerCase() === cleanQuery.toLowerCase())) {
    fileMatches.push({
      id: '__create__',
      badge: 'NEW',
      badgeColor: palette.accent,
      title: `Create "${cleanQuery}"`,
      subtitle: 'Creates nested directories automatically when path contains "/"',
      shortcut: 'Enter',
      action: () => onCreateFileByPath(cleanQuery),
    });
  }
  return fileMatches;
}

export function resolveActiveCommandDoc(
  cleanQuery: string,
  highlightedRow: PaletteRow | undefined
): PaletteDocInfo | null {
  const typedDoc = findCommandDoc(cleanQuery);
  if (typedDoc) {
    return {
      usage: typedDoc.usage,
      category: typedDoc.category,
      description: typedDoc.description,
      details: typedDoc.details,
      aliases: typedDoc.aliases,
      examples: typedDoc.examples,
    };
  }
  return highlightedRow?.doc ?? null;
}
