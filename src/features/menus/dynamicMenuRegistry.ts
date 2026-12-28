/**
 * @file src/features/menus/dynamicMenuRegistry.ts
 * @description Declarative plugin-driven menu resolver. Computes contextual editor
 * actions and workspace menu items dynamically based on installed/enabled plugins
 * and the active file language (e.g., Live Server "Go Live" appears automatically
 * for HTML files when installed, or offers a one-click install entry when missing).
 */
import { CodeLanguage } from '../../types';

export const LIVE_SERVER_PLUGIN_ID = 'ritwickdey.liveserver';
export const BLACK_FORMATTER_PLUGIN_ID = 'ms-python.black-formatter';
export const SQL_FORMATTER_PLUGIN_ID = 'adpyke.sql-formatter';
export const GITIGNORE_PLUGIN_ID = 'mindforge.gitignore';

export type DynamicMenuActionKind = 'run-live' | 'install-plugin' | 'open-marketplace' | 'command';

export interface DynamicMenuAction {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  pluginId: string;
  installed: boolean;
  kind: DynamicMenuActionKind;
  command?: string;
}

export interface DynamicMenuContext {
  activePlugins: Set<string>;
  language?: CodeLanguage;
  fileName?: string;
  isHtmlFile?: boolean;
  isPythonFile?: boolean;
  isSqlFile?: boolean;
  livePreviewOpen?: boolean;
}

export function isLiveServerInstalled(activePlugins: Set<string>): boolean {
  return activePlugins.has(LIVE_SERVER_PLUGIN_ID);
}

/**
 * Resolves contextual action bar items for the active editor buffer.
 * Items dynamically appear or upgrade once their backing extension is installed.
 */
export function resolveDynamicEditorActions(ctx: DynamicMenuContext): DynamicMenuAction[] {
  const actions: DynamicMenuAction[] = [];
  const isHtml = Boolean(ctx.isHtmlFile || ctx.language === 'html' || (ctx.fileName && /\.html?$/i.test(ctx.fileName)));

  if (isHtml) {
    if (isLiveServerInstalled(ctx.activePlugins)) {
      actions.push({
        id: 'dynamic-live-server-toggle',
        label: ctx.livePreviewOpen ? 'Stop Live Server' : 'Go Live',
        shortLabel: ctx.livePreviewOpen ? 'Stop Live' : 'Go Live',
        description: ctx.livePreviewOpen
          ? 'Close live auto-reloading HTML preview'
          : 'Start live auto-reloading HTML/CSS/JS preview (Live Server)',
        pluginId: LIVE_SERVER_PLUGIN_ID,
        installed: true,
        kind: 'run-live',
      });
    } else {
      actions.push({
        id: 'dynamic-live-server-install',
        label: 'Install Live Server',
        shortLabel: 'Live Server',
        description: 'Install Live Server extension to enable Go Live auto-reloading preview',
        pluginId: LIVE_SERVER_PLUGIN_ID,
        installed: false,
        kind: 'install-plugin',
      });
    }
  }

  return actions;
}

/**
 * Resolves dynamic plugin-backed entries for the top-right Studio menu dropdown.
 * Shows active plugin commands immediately after installation, plus contextual
 * one-click install entries when a relevant extension is not installed yet.
 */
export function resolveDynamicTitleMenuItems(ctx: DynamicMenuContext): DynamicMenuAction[] {
  const items: DynamicMenuAction[] = [];
  const isHtml = Boolean(ctx.isHtmlFile || ctx.language === 'html' || (ctx.fileName && /\.html?$/i.test(ctx.fileName)));
  const isPython = Boolean(ctx.isPythonFile || ctx.language === 'python' || (ctx.fileName && /\.py$/i.test(ctx.fileName)));
  const isSql = Boolean(ctx.isSqlFile || ctx.language === 'sql' || (ctx.fileName && /\.sql$/i.test(ctx.fileName)));

  if (isLiveServerInstalled(ctx.activePlugins)) {
    items.push({
      id: 'menu-live-server',
      label: ctx.livePreviewOpen ? 'Stop Live Preview' : 'Live Server: Go Live',
      shortLabel: 'Go Live',
      description: isHtml ? 'Live reload active HTML file' : 'Open HTML file with Live Server',
      pluginId: LIVE_SERVER_PLUGIN_ID,
      installed: true,
      kind: 'run-live',
    });
  } else {
    items.push({
      id: 'menu-install-live-server',
      label: 'Install Live Server…',
      shortLabel: 'Install',
      description: 'Adds Go Live auto-reloading HTML preview to your menus',
      pluginId: LIVE_SERVER_PLUGIN_ID,
      installed: false,
      kind: 'install-plugin',
    });
  }

  if (isPython && !ctx.activePlugins.has(BLACK_FORMATTER_PLUGIN_ID)) {
    items.push({
      id: 'menu-install-black',
      label: 'Install Black Formatter…',
      shortLabel: 'Install',
      description: 'Adds one-click PEP 8 formatting to Python files',
      pluginId: BLACK_FORMATTER_PLUGIN_ID,
      installed: false,
      kind: 'install-plugin',
    });
  }

  if (isSql && !ctx.activePlugins.has(SQL_FORMATTER_PLUGIN_ID)) {
    items.push({
      id: 'menu-install-sql-fmt',
      label: 'Install SQL Formatter…',
      shortLabel: 'Install',
      description: 'Adds one-click SQL formatting to .sql files',
      pluginId: SQL_FORMATTER_PLUGIN_ID,
      installed: false,
      kind: 'install-plugin',
    });
  }

  if (ctx.activePlugins.has(GITIGNORE_PLUGIN_ID)) {
    items.push({
      id: 'menu-gitignore-gen',
      label: 'Generate .gitignore',
      shortLabel: ':gitignore',
      description: 'Create curated .gitignore rules for this project',
      pluginId: GITIGNORE_PLUGIN_ID,
      installed: true,
      kind: 'command',
      command: ':gitignore',
    });
  }

  return items;
}
