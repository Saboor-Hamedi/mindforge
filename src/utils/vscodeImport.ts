import { AppSettings, CaretKind, EditorFont, IdeKeybinding, KeybindingActionId } from '../types';
import { parseThemeKind } from '../data/themes';

export const DEFAULT_KEYBINDINGS: IdeKeybinding[] = [
  { id: 'quickOpen', label: 'Go to File (Quick Open)', category: 'Navigation', keys: 'ctrl+p', vscodeCommand: 'workbench.action.quickOpen' },
  { id: 'commandPalette', label: 'Show All Commands', category: 'Navigation', keys: 'ctrl+shift+p', vscodeCommand: 'workbench.action.showCommands' },
  { id: 'globalSearch', label: 'Search Across Workspace', category: 'Navigation', keys: 'ctrl+shift+f', vscodeCommand: 'workbench.action.findInFiles' },
  { id: 'saveFile', label: 'Save Active File', category: 'Files', keys: 'ctrl+s', vscodeCommand: 'workbench.action.files.save' },
  { id: 'newFile', label: 'New File', category: 'Files', keys: 'ctrl+n', vscodeCommand: 'workbench.action.files.newUntitledFile' },
  { id: 'closeTab', label: 'Close Active Tab', category: 'Files', keys: 'ctrl+w', vscodeCommand: 'workbench.action.closeActiveEditor' },
  { id: 'openSettings', label: 'Open Preferences / Settings', category: 'View', keys: 'ctrl+,', vscodeCommand: 'workbench.action.openSettings' },
  { id: 'toggleSidebar', label: 'Toggle Explorer Sidebar', category: 'View', keys: 'ctrl+b', vscodeCommand: 'workbench.action.toggleSidebarVisibility' },
  { id: 'toggleInspector', label: 'Toggle Right Inspector', category: 'View', keys: 'ctrl+\\', vscodeCommand: 'workbench.action.toggleAuxiliaryBar' },
  { id: 'toggleTerminal', label: 'Toggle Integrated Terminal', category: 'View', keys: 'ctrl+j', vscodeCommand: 'workbench.action.terminal.toggleTerminal' },
  { id: 'toggleZen', label: 'Toggle Zen Focus Mode', category: 'View', keys: 'ctrl+.', vscodeCommand: 'workbench.action.toggleZenMode' },
  { id: 'openMarketplace', label: 'Open Extensions Marketplace', category: 'View', keys: 'ctrl+shift+x', vscodeCommand: 'workbench.view.extensions' },
  { id: 'toggleInlineMd', label: 'Toggle Inline Markdown Preview', category: 'Editor', keys: 'ctrl+e', vscodeCommand: 'markdown.showPreview' },
  { id: 'formatCode', label: 'Format Document (Python / SQL)', category: 'Editor', keys: 'alt+shift+f', vscodeCommand: 'editor.action.formatDocument' },
  { id: 'runCode', label: 'Run Active Python / SQL / JS File', category: 'Tools', keys: 'ctrl+enter', vscodeCommand: 'python.execInTerminal' },
  { id: 'zoomIn', label: 'Editor Zoom In', category: 'Editor', keys: 'ctrl+=', vscodeCommand: 'workbench.action.zoomIn' },
  { id: 'zoomOut', label: 'Editor Zoom Out', category: 'Editor', keys: 'ctrl+-', vscodeCommand: 'workbench.action.zoomOut' },
  { id: 'zoomReset', label: 'Editor Reset Zoom', category: 'Editor', keys: 'ctrl+0', vscodeCommand: 'workbench.action.zoomReset' },
  { id: 'openAi', label: 'Toggle AI Code Companion', category: 'Tools', keys: 'ctrl+shift+i', vscodeCommand: 'workbench.action.chat.open' },
];

export function normalizeKeyCombo(raw: string): string {
  const parts = raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .split('+')
    .filter(Boolean);
  const mods: string[] = [];
  let mainKey = '';
  for (const p of parts) {
    if (p === 'ctrl' || p === 'control' || p === 'cmd' || p === 'meta') {
      if (!mods.includes('ctrl')) mods.push('ctrl');
    } else if (p === 'shift') {
      if (!mods.includes('shift')) mods.push('shift');
    } else if (p === 'alt' || p === 'option') {
      if (!mods.includes('alt')) mods.push('alt');
    } else {
      mainKey = p === 'plus' ? '=' : p === 'minus' ? '-' : p === 'space' ? 'space' : p;
    }
  }
  const order = ['ctrl', 'alt', 'shift'];
  const sortedMods = order.filter((m) => mods.includes(m));
  return mainKey ? [...sortedMods, mainKey].join('+') : sortedMods.join('+');
}

export function eventToKeyCombo(e: KeyboardEvent): string | null {
  const key = e.key;
  if (key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') return null;
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');
  const k =
    key === ' '
      ? 'space'
      : key === '+'
      ? '='
      : key.length === 1
      ? key.toLowerCase()
      : key.toLowerCase();
  return [...mods, k].join('+');
}

export function formatKeyComboDisplay(combo: string): string {
  return combo
    .split('+')
    .map((p) => {
      if (p === 'ctrl') return 'Ctrl';
      if (p === 'shift') return 'Shift';
      if (p === 'alt') return 'Alt';
      if (p === 'enter') return 'Enter';
      if (p === 'space') return 'Space';
      return p.length === 1 ? p.toUpperCase() : p;
    })
    .join('+');
}

export function findDuplicateKeybinding(
  keybindings: IdeKeybinding[],
  actionId: KeybindingActionId,
  candidateCombo: string
): IdeKeybinding | null {
  const norm = normalizeKeyCombo(candidateCombo);
  if (!norm) return null;
  return keybindings.find((kb) => kb.id !== actionId && normalizeKeyCombo(kb.keys) === norm) ?? null;
}

// Strip JSONC comments and trailing commas so real VS Code settings.json / keybindings.json parse cleanly
function parseJsonc(raw: string): unknown {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < raw.length && raw[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += ch;
  }
  const noTrailingCommas = out.replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(noTrailingCommas);
}

export interface VsCodeSettingsImportResult {
  ok: boolean;
  patch: Partial<AppSettings>;
  appliedKeys: string[];
  pluginAdditions: string[];
  pluginDisables: string[];
  error?: string;
}

export function importVsCodeSettingsJson(
  rawJsonc: string,
  current: AppSettings
): VsCodeSettingsImportResult {
  try {
    const parsed = parseJsonc(rawJsonc);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, patch: {}, appliedKeys: [], pluginAdditions: [], pluginDisables: [], error: 'Expected a JSON object (VS Code settings.json).' };
    }
    const obj = parsed as Record<string, unknown>;
    const patch: Partial<AppSettings> = {};
    const appliedKeys: string[] = [];
    const pluginAdditions: string[] = [];
    const pluginDisables: string[] = [];

    if (typeof obj['editor.fontSize'] === 'number') {
      patch.fontSize = Math.max(11, Math.min(22, Math.round(obj['editor.fontSize'])));
      appliedKeys.push(`editor.fontSize → ${patch.fontSize}px`);
    }
    if (typeof obj['editor.tabSize'] === 'number') {
      patch.tabSize = obj['editor.tabSize'] <= 2 ? 2 : obj['editor.tabSize'] >= 8 ? 8 : 4;
      appliedKeys.push(`editor.tabSize → ${patch.tabSize}`);
    }
    if (typeof obj['editor.fontFamily'] === 'string') {
      const f = obj['editor.fontFamily'].toLowerCase();
      const mapped: EditorFont = f.includes('fira')
        ? 'Fira Code'
        : f.includes('victor')
        ? 'Victor Mono'
        : 'JetBrains Mono';
      patch.fontFamily = mapped;
      appliedKeys.push(`editor.fontFamily → ${mapped}`);
    }
    if (typeof obj['editor.wordWrap'] === 'string') {
      patch.wordWrap = obj['editor.wordWrap'] !== 'off';
      appliedKeys.push(`editor.wordWrap → ${patch.wordWrap ? 'on' : 'off'}`);
    }
    if (typeof obj['editor.lineNumbers'] === 'string') {
      const ln = obj['editor.lineNumbers'].toLowerCase();
      patch.showLineNumbers = ln !== 'off';
      patch.relativeLineNumbers = ln === 'relative';
      appliedKeys.push(`editor.lineNumbers → ${ln}`);
    }
    if (typeof obj['editor.cursorStyle'] === 'string') {
      const cs = obj['editor.cursorStyle'].toLowerCase();
      const mapped: CaretKind = cs.includes('block') ? 'block' : cs.includes('underline') ? 'underline' : 'beam';
      patch.caretKind = mapped;
      appliedKeys.push(`editor.cursorStyle → ${mapped}`);
    }
    if (typeof obj['editor.cursorBlinking'] === 'string') {
      patch.caretBlink = obj['editor.cursorBlinking'] !== 'solid';
      appliedKeys.push(`editor.cursorBlinking → ${patch.caretBlink ? 'blink' : 'solid'}`);
    }
    if (typeof obj['editor.renderLineHighlight'] === 'string') {
      patch.highlightActiveLine = obj['editor.renderLineHighlight'] !== 'none';
      appliedKeys.push(`editor.renderLineHighlight → ${patch.highlightActiveLine}`);
    }
    if (typeof obj['window.zoomLevel'] === 'number') {
      const zoom = Math.min(2.0, Math.max(0.7, Math.round((1 + obj['window.zoomLevel'] * 0.1) * 10) / 10));
      patch.zoomLevel = zoom;
      appliedKeys.push(`window.zoomLevel → ${Math.round(zoom * 100)}%`);
    }
    if (typeof obj['workbench.colorTheme'] === 'string') {
      const parsedTheme = parseThemeKind(obj['workbench.colorTheme']);
      if (parsedTheme) {
        patch.themeKind = parsedTheme;
        appliedKeys.push(`workbench.colorTheme → ${parsedTheme}`);
      }
    }
    if (obj['workbench.colorCustomizations'] && typeof obj['workbench.colorCustomizations'] === 'object') {
      const cc = obj['workbench.colorCustomizations'] as Record<string, unknown>;
      const accent =
        (typeof cc['focusBorder'] === 'string' && cc['focusBorder']) ||
        (typeof cc['activityBarBadge.background'] === 'string' && cc['activityBarBadge.background']) ||
        null;
      if (accent && /^#[0-9a-fA-F]{6}$/.test(accent)) {
        patch.accentOverrides = { ...current.accentOverrides, accent };
        appliedKeys.push(`workbench.colorCustomizations → ${accent}`);
      }
    }
    if (typeof obj['editor.minimap.enabled'] === 'boolean') {
      if (obj['editor.minimap.enabled']) pluginAdditions.push('wfxr.minimap');
      else pluginDisables.push('wfxr.minimap');
      appliedKeys.push(`editor.minimap.enabled → ${obj['editor.minimap.enabled']}`);
    }
    if (typeof obj['files.autoSave'] === 'string') {
      const on = obj['files.autoSave'] !== 'off';
      if (on) pluginAdditions.push('vscode.auto-save');
      else pluginDisables.push('vscode.auto-save');
      appliedKeys.push(`files.autoSave → ${obj['files.autoSave']}`);
    }
    if (typeof obj['mindforge.sqlDialect'] === 'string') {
      const d = obj['mindforge.sqlDialect'].toLowerCase();
      if (d === 'postgresql' || d === 'mysql' || d === 'sqlite') {
        patch.sqlDialect = d;
        appliedKeys.push(`mindforge.sqlDialect → ${d}`);
      }
    }
    const excludeMap =
      (obj['files.exclude'] && typeof obj['files.exclude'] === 'object' ? (obj['files.exclude'] as Record<string, unknown>) : null) ||
      (obj['search.exclude'] && typeof obj['search.exclude'] === 'object' ? (obj['search.exclude'] as Record<string, unknown>) : null);
    if (excludeMap) {
      const nextSet = new Set(current.excludePatterns);
      const rawFilesExclude = (obj['files.exclude'] && typeof obj['files.exclude'] === 'object'
        ? (obj['files.exclude'] as Record<string, unknown>)
        : {}) as Record<string, unknown>;
      const rawSearchExclude = (obj['search.exclude'] && typeof obj['search.exclude'] === 'object'
        ? (obj['search.exclude'] as Record<string, unknown>)
        : {}) as Record<string, unknown>;
      const merged = { ...rawFilesExclude, ...rawSearchExclude };
      for (const [pat, enabled] of Object.entries(merged)) {
        const cleanPat = pat.replace(/^\*\*\//, '').trim();
        if (!cleanPat) continue;
        if (enabled === true) nextSet.add(cleanPat);
        else if (enabled === false) nextSet.delete(cleanPat);
      }
      patch.excludePatterns = Array.from(nextSet);
      appliedKeys.push(`files.exclude / search.exclude → ${patch.excludePatterns.length} patterns`);
    }

    return { ok: true, patch, appliedKeys, pluginAdditions, pluginDisables };
  } catch (err) {
    return {
      ok: false,
      patch: {},
      appliedKeys: [],
      pluginAdditions: [],
      pluginDisables: [],
      error: err instanceof Error ? err.message : 'Invalid JSON format',
    };
  }
}

export function serializeSettingsToVsCodeJson(settings: AppSettings): string {
  const activeSet = new Set(settings.installedPlugins.filter((id) => !settings.disabledPlugins.includes(id)));
  const filesExcludeObj: Record<string, boolean> = {};
  for (const pat of settings.excludePatterns) {
    const key = pat.includes('/') || pat.startsWith('*') ? pat : `**/${pat}`;
    filesExcludeObj[key] = true;
  }
  const obj = {
    'workbench.colorTheme': settings.themeKind,
    'workbench.colorCustomizations': settings.accentOverrides.accent
      ? { focusBorder: settings.accentOverrides.accent }
      : {},
    'editor.fontFamily': settings.fontFamily,
    'editor.fontSize': settings.fontSize,
    'editor.tabSize': settings.tabSize,
    'editor.wordWrap': settings.wordWrap ? 'on' : 'off',
    'editor.lineNumbers': !settings.showLineNumbers
      ? 'off'
      : settings.relativeLineNumbers
      ? 'relative'
      : 'on',
    'editor.cursorStyle':
      settings.caretKind === 'block'
        ? 'block'
        : settings.caretKind === 'underline'
        ? 'underline'
        : 'line',
    'editor.cursorBlinking': settings.caretBlink ? 'smooth' : 'solid',
    'editor.renderLineHighlight': settings.highlightActiveLine ? 'line' : 'none',
    'editor.minimap.enabled': activeSet.has('wfxr.minimap'),
    'files.autoSave': activeSet.has('vscode.auto-save') ? 'afterDelay' : 'off',
    'files.exclude': filesExcludeObj,
    'search.exclude': filesExcludeObj,
    'window.zoomLevel': Math.round((settings.zoomLevel - 1) * 10),
    'mindforge.sqlDialect': settings.sqlDialect,
  };
  return JSON.stringify(obj, null, 2);
}

export interface VsCodeKeybindingsImportResult {
  ok: boolean;
  nextKeybindings: IdeKeybinding[];
  importedCount: number;
  conflicts: string[];
  error?: string;
}

export function importVsCodeKeybindingsJson(
  rawJsonc: string,
  current: IdeKeybinding[]
): VsCodeKeybindingsImportResult {
  try {
    const parsed = parseJsonc(rawJsonc);
    if (!Array.isArray(parsed)) {
      return { ok: false, nextKeybindings: current, importedCount: 0, conflicts: [], error: 'Expected a JSON array (VS Code keybindings.json).' };
    }
    const next = current.map((k) => ({ ...k }));
    const conflicts: string[] = [];
    let importedCount = 0;

    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const keyStr = typeof (entry as Record<string, unknown>).key === 'string' ? (entry as Record<string, string>).key : '';
      const cmdStr = typeof (entry as Record<string, unknown>).command === 'string' ? (entry as Record<string, string>).command : '';
      if (!keyStr || !cmdStr) continue;

      const target = next.find(
        (kb) =>
          kb.vscodeCommand.toLowerCase() === cmdStr.toLowerCase() ||
          kb.id.toLowerCase() === cmdStr.toLowerCase()
      );
      if (!target) continue;

      const normalized = normalizeKeyCombo(keyStr);
      const dup = findDuplicateKeybinding(next, target.id, normalized);
      if (dup) {
        conflicts.push(`${formatKeyComboDisplay(normalized)} is already taken by "${dup.label}" (skipped "${target.label}")`);
        continue;
      }
      target.keys = normalized;
      importedCount++;
    }

    return { ok: true, nextKeybindings: next, importedCount, conflicts };
  } catch (err) {
    return {
      ok: false,
      nextKeybindings: current,
      importedCount: 0,
      conflicts: [],
      error: err instanceof Error ? err.message : 'Invalid keybindings.json',
    };
  }
}
