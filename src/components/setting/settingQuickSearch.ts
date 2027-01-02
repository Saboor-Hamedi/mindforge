/**
 * @file src/components/setting/settingQuickSearch.ts
 * @description Builds the searchable preference index for MindForge Settings with
 * friendly, plain-language labels and direct one-click toggles or section jumps.
 */
import type { AppSettings } from '../../types';
import type { SettingQuickMatch } from './SettingPanel';
import type { SettingTabId } from './SettingTypes';

interface BuildSettingQuickSearchArgs {
  query: string;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onJumpToTab: (tab: SettingTabId) => void;
  onJumpToKeybindings: (filter: string) => void;
  onClearSearch: () => void;
  onOpenMarketplace: () => void;
  onOpenInitLua: () => void;
}

/**
 * Returns quick-search matches ranked simply across label, keywords, and section name.
 */
export function buildSettingQuickSearchMatches({
  query,
  settings,
  onUpdateSettings,
  onJumpToTab,
  onJumpToKeybindings,
  onClearSearch,
  onOpenMarketplace,
  onOpenInitLua,
}: BuildSettingQuickSearchArgs): SettingQuickMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const jump = (tab: SettingTabId) => () => {
    onJumpToTab(tab);
    onClearSearch();
  };

  const items: SettingQuickMatch[] = [
    {
      id: 'agent-key',
      label: 'AI Mentor Providers & API Keys',
      sectionLabel: 'AI Agent',
      keywords: 'agent ai key api gemini openai deepseek opencode secret token mentor app.json',
      onAction: jump('agent'),
      actionText: 'Configure',
    },
    {
      id: 'themes-marketplace',
      label: 'Browse Color Themes',
      sectionLabel: 'Extensions',
      keywords: 'theme color palette dark light marketplace extensions appearance',
      onAction: () => {
        onClearSearch();
        onOpenMarketplace();
      },
      actionText: 'Browse',
    },
    {
      id: 'breadcrumbs-toggle',
      label: 'Show Breadcrumbs',
      sectionLabel: 'Editor',
      keywords: 'breadcrumb breadcrumbs path trail symbols bar hide show navigation',
      toggleValue: settings.showBreadcrumbs !== false,
      onAction: () => onUpdateSettings({ showBreadcrumbs: settings.showBreadcrumbs === false }),
    },
    {
      id: 'breadcrumbs-config',
      label: 'Breadcrumbs Behavior (Path, Symbols, Icons)',
      sectionLabel: 'Editor',
      keywords: 'breadcrumb breadcrumbs file path symbols icons dropdown close select',
      onAction: jump('editor'),
      actionText: 'Configure',
    },
    {
      id: 'recording-settings',
      label: 'Screen Recording Folder & Audio',
      sectionLabel: 'Recording',
      keywords: 'record recording screen video mp4 folder path mic microphone noise volume fps',
      onAction: jump('recording'),
      actionText: 'Configure',
    },
    {
      id: 'caret',
      label: `Cursor Style (${settings.caretKind})`,
      sectionLabel: 'Appearance',
      keywords: 'caret cursor block beam neon blink rainbow trail animation effects',
      onAction: jump('appearance'),
      actionText: 'Adjust',
    },
    {
      id: 'sounds',
      label: `Typing Sounds (${settings.soundProfile})`,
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
      label: 'Show Bottom Status Bar',
      sectionLabel: 'Appearance',
      keywords: 'status bar lunaline bottom powerline pill',
      toggleValue: settings.lunaline.enabled,
      onAction: () =>
        onUpdateSettings({
          lunaline: { ...settings.lunaline, enabled: !settings.lunaline.enabled },
        }),
    },
    {
      id: 'font',
      label: `Editor Font (${settings.fontFamily} · ${settings.fontSize}px)`,
      sectionLabel: 'Editor',
      keywords: 'font family size ligatures jetbrains fira victor typography zoom readable',
      onAction: jump('editor'),
      actionText: 'Adjust',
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
      label: 'Wrap Long Lines',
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
      label: 'Relative Line Numbers (Vim)',
      sectionLabel: 'Editor',
      keywords: 'relative line numbers vim jump gutter',
      toggleValue: settings.relativeLineNumbers,
      onAction: () => onUpdateSettings({ relativeLineNumbers: !settings.relativeLineNumbers }),
    },
    {
      id: 'activeLine',
      label: 'Highlight Current Line',
      sectionLabel: 'Editor',
      keywords: 'active line highlight cursor line',
      toggleValue: settings.highlightActiveLine,
      onAction: () => onUpdateSettings({ highlightActiveLine: !settings.highlightActiveLine }),
    },
    {
      id: 'caretEffects',
      label: 'Smooth Cursor Effects',
      sectionLabel: 'Appearance',
      keywords: 'caret animations trail particles glow smooth',
      toggleValue: settings.caretAnimations,
      onAction: () => onUpdateSettings({ caretAnimations: !settings.caretAnimations }),
    },
    {
      id: 'terminalProfile',
      label: 'Terminal Default Shell Profile',
      sectionLabel: 'Terminal',
      keywords: 'terminal shell profile powershell pwsh bash git-bash zsh fish cmd wsl default',
      onAction: jump('terminal'),
      actionText: 'Configure',
    },
    {
      id: 'terminalCursor',
      label: `Terminal Cursor (${settings.terminalCursorStyle ?? 'block'}) & Font (${settings.terminalFontSize ?? settings.fontSize}px)`,
      sectionLabel: 'Terminal',
      keywords: 'terminal cursor block bar underline blink font size scrollback buffer history',
      onAction: jump('terminal'),
      actionText: 'Adjust',
    },
    {
      id: 'terminalKillConfirm',
      label: 'Terminal Kill All Confirmation',
      sectionLabel: 'Terminal',
      keywords: 'terminal kill all confirm dialog never ask again prompt safety',
      onAction: jump('terminal'),
      actionText: 'Configure',
    },
    {
      id: 'keybindings',
      label: 'Keyboard Shortcuts',
      sectionLabel: 'Shortcuts',
      keywords: 'keys keybindings shortcuts hotkey remap ctrl cmd',
      onAction: () => {
        onJumpToKeybindings(query);
        onClearSearch();
      },
      actionText: 'Edit',
    },
    {
      id: 'exclusions',
      label: `Hidden & Excluded Folders (${(settings.excludePatterns ?? []).length})`,
      sectionLabel: 'Exclusions',
      keywords: 'hide exclude ignore dim node_modules git dist build',
      onAction: jump('exclusions'),
      actionText: 'Manage',
    },
    {
      id: 'minimap',
      label: 'Code Minimap Overview',
      sectionLabel: 'Editor',
      keywords: 'minimap map overview canvas right edge preview wfxr',
      toggleValue:
        settings.installedPlugins.includes('wfxr.minimap') &&
        !settings.disabledPlugins.includes('wfxr.minimap'),
      onAction: () => {
        const enabled =
          settings.installedPlugins.includes('wfxr.minimap') &&
          !settings.disabledPlugins.includes('wfxr.minimap');
        const installed = new Set(settings.installedPlugins);
        const disabled = new Set(settings.disabledPlugins);
        if (enabled) {
          disabled.add('wfxr.minimap');
        } else {
          installed.add('wfxr.minimap');
          disabled.delete('wfxr.minimap');
        }
        onUpdateSettings({
          installedPlugins: Array.from(installed),
          disabledPlugins: Array.from(disabled),
        });
      },
    },
    {
      id: 'twilight',
      label: 'Dim Inactive Lines (Focus Mode)',
      sectionLabel: 'Editor',
      keywords: 'twilight dim focus inactive lines alt+t zen',
      toggleValue: Boolean(settings.dimInactiveLines),
      onAction: () => onUpdateSettings({ dimInactiveLines: !settings.dimInactiveLines }),
    },
    {
      id: 'sidebar-font-size',
      label: `Sidebar Text Size (${settings.sidebarFontSize ?? 12}px)`,
      sectionLabel: 'Editor',
      keywords: 'sidebar explorer tree font size folder file',
      onAction: jump('editor'),
      actionText: 'Adjust',
    },
    {
      id: 'tab-size',
      label: `Indentation Width (${settings.tabSize} spaces)`,
      sectionLabel: 'Editor',
      keywords: 'tab size indent spaces width',
      onAction: jump('editor'),
      actionText: 'Adjust',
    },
    {
      id: 'sql-dialect',
      label: `Default SQL Dialect (${settings.sqlDialect})`,
      sectionLabel: 'Databases',
      keywords: 'sql dialect postgres postgresql mysql mariadb sqlite database',
      onAction: jump('databases'),
      actionText: 'Change',
    },
    {
      id: 'update',
      label: 'Check for Updates',
      sectionLabel: 'Update',
      keywords: 'update upgrade version release latest github installer',
      onAction: jump('update'),
      actionText: 'Check',
    },
    {
      id: 'lsp-mason',
      label: 'LSP & Mason Language Servers',
      sectionLabel: 'LSP & Mason',
      keywords: 'lsp mason pyright ruff typescript ts_ls rust-analyzer lua_ls emmet prettier checkhealth language server',
      onAction: jump('lsp'),
      actionText: 'Manage',
    },
    {
      id: 'init-lua-recipes',
      label: 'init.lua Studio & Recipes',
      sectionLabel: 'init.lua Studio',
      keywords: 'init.lua recipe preset template react rust python vim lua reference',
      onAction: jump('defaultLua'),
      actionText: 'Explore',
    },
    {
      id: 'init-lua',
      label: 'Open .mindforge/init.lua',
      sectionLabel: 'Config & Sync',
      keywords: 'init.lua lua neovim config vim.opt',
      onAction: () => {
        onClearSearch();
        onOpenInitLua();
      },
      actionText: 'Open',
    },
  ];

  return items.filter(
    (it) =>
      it.label.toLowerCase().includes(q) ||
      it.keywords.includes(q) ||
      it.sectionLabel.toLowerCase().includes(q)
  );
}
