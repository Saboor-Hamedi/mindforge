import { fuzzyScore } from './wikilinks';

export interface CommandCatalogItem {
  cmd: string;
  usage: string;
  category: 'Files' | 'Appearance' | 'Views' | 'Editor' | 'Tools';
  description: string;
}

export const COMMAND_CATALOG: CommandCatalogItem[] = [
  { cmd: 'w', usage: ':w', category: 'Files', description: 'Save active note' },
  { cmd: 'q', usage: ':q', category: 'Files', description: 'Close active tab or return to editor' },
  { cmd: 'wq', usage: ':wq', category: 'Files', description: 'Save active note and close tab' },
  { cmd: 'new', usage: ':new [title]', category: 'Files', description: 'Create a new note' },
  { cmd: 'r', usage: ':r [title]', category: 'Files', description: 'Rename the active note' },
  { cmd: 'd', usage: ':d', category: 'Files', description: 'Delete the active note' },
  { cmd: 'clear', usage: ':clear', category: 'Files', description: 'Clear active note buffer' },
  { cmd: 'export', usage: ':export', category: 'Files', description: 'Export active note as Markdown (.md)' },
  { cmd: 'backup', usage: ':backup', category: 'Files', description: 'Download full vault JSON snapshot' },

  { cmd: 'theme', usage: ':theme [name]', category: 'Appearance', description: 'Switch theme (ayu, tokyonight, dracula, catppuccin, nord, gruvbox...)' },
  { cmd: 'font', usage: ':font [name]', category: 'Appearance', description: 'Switch editor font (jetbrains, fira, victor)' },
  { cmd: 'caret', usage: ':caret [style]', category: 'Appearance', description: 'Switch animated caret (fire, water, neon, electric, matrix, block...)' },
  { cmd: 'luna', usage: ':luna [style]', category: 'Appearance', description: 'Switch LunaLine style (pill, powerline, floating, minimal)' },
  { cmd: 'sound', usage: ':sound [profile]', category: 'Appearance', description: 'Mechanical sound (off, thocky, clacky, creamy, marbly, poppy, clicky)' },
  { cmd: 'settings', usage: ':settings', category: 'Appearance', description: 'Open Settings & Preferences modal' },

  { cmd: 'preview', usage: ':preview', category: 'Views', description: 'Toggle real-time Markdown split preview' },
  { cmd: 'nopreview', usage: ':nopreview', category: 'Views', description: 'Close right pane preview' },
  { cmd: 'ai', usage: ':ai', category: 'Views', description: 'Toggle AI Knowledge Companion drawer' },
  { cmd: 'sidebar', usage: ':sidebar', category: 'Views', description: 'Toggle floating documents sidebar' },
  { cmd: 'outline', usage: ':outline', category: 'Views', description: 'Open document headings outline panel' },
  { cmd: 'backlinks', usage: ':backlinks', category: 'Views', description: 'Open bi-directional backlinks panel' },
  { cmd: 'term', usage: ':term', category: 'Views', description: 'Toggle embedded terminal drawer' },
  { cmd: 'doc', usage: ':doc', category: 'Views', description: 'Open built-in reference documentation reader' },
  { cmd: 'help', usage: ':help', category: 'Views', description: 'Open keyboard shortcuts & help view' },
  { cmd: 'zen', usage: ':zen', category: 'Views', description: 'Toggle distraction-free Zen focus mode' },
  { cmd: 'tabs', usage: ':tabs', category: 'Views', description: 'Toggle document tabs strip' },
  { cmd: 'titlebar', usage: ':titlebar', category: 'Views', description: 'Toggle custom top titlebar' },
  { cmd: 'stats', usage: ':stats', category: 'Views', description: 'View writing statistics and activity heatmap' },

  { cmd: 'scan', usage: ':scan <url> [--full]', category: 'Tools', description: 'Run live WebScan security audit on a URL' },
  { cmd: 'scans', usage: ':scans', category: 'Tools', description: 'View saved WebScan history' },

  { cmd: 'set nu', usage: ':set nu', category: 'Editor', description: 'Show editor line numbers' },
  { cmd: 'set nonu', usage: ':set nonu', category: 'Editor', description: 'Hide editor line numbers' },
  { cmd: 'set showcmd', usage: ':set showcmd', category: 'Editor', description: 'Show floating keystroke HUD' },
  { cmd: 'set noshowcmd', usage: ':set noshowcmd', category: 'Editor', description: 'Hide floating keystroke HUD' },
  { cmd: 'mode', usage: ':mode [vim|hybrid]', category: 'Editor', description: 'Switch between Vim modal and Hybrid editing' },
  { cmd: 'vim', usage: ':vim [on|off]', category: 'Editor', description: 'Quick toggle Vim modal mode' },
  { cmd: 'live', usage: ':live', category: 'Editor', description: 'Enable live inline Markdown rendering' },
  { cmd: 'raw', usage: ':raw', category: 'Editor', description: 'Switch to raw monospace Markdown editing' },
  { cmd: 'noh', usage: ':noh', category: 'Editor', description: 'Clear active search highlight' },
];

export interface CommandSuggestion {
  value: string;
  usage: string;
  description: string;
  fromHistory: boolean;
}

export function getCommandSuggestions(input: string, history: string[]): CommandSuggestion[] {
  const q = input.replace(/^:/, '').trim();
  const seen = new Set<string>();
  const scored: Array<{ score: number; item: CommandSuggestion }> = [];

  for (const h of history) {
    const clean = h.replace(/^:/, '').trim();
    if (!clean || seen.has(clean)) continue;
    const s = q ? fuzzyScore(q, clean) : 200;
    if (s !== null) {
      seen.add(clean);
      scored.push({
        score: s + 40,
        item: {
          value: clean,
          usage: `:${clean}`,
          description: 'Recent command',
          fromHistory: true,
        },
      });
    }
  }

  for (const c of COMMAND_CATALOG) {
    if (seen.has(c.cmd)) continue;
    const s = q ? fuzzyScore(q, `${c.cmd} ${c.description}`) : 100;
    if (s !== null) {
      seen.add(c.cmd);
      scored.push({
        score: s,
        item: {
          value: c.cmd,
          usage: c.usage,
          description: c.description,
          fromHistory: false,
        },
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 9)
    .map((x) => x.item);
}
