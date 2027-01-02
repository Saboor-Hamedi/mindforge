/**
 * @file src/features/settings/utils/settingsJsonSync.ts
 * @description JSONC comment stripper, VS Code settings/keybindings importer, analyzer, and serializer.
 * @structure feature: settings / utils / css
 * @calledBy src/utils/vscodeImport.ts (barrel re-export)
 */
import {
  AppSettings,
  CaretKind,
  CodeDiagnostic,
  EditorFont,
  IdeKeybinding,
  KeybindingActionId,
  LunaColorMode,
  LunaStyle,
  SoundProfile,
  SqlDialect,
  ThemeKind,
} from '../../../types';
import {
  SCHEMA_KEY_MAP,
  SettingSchemaDoc,
  VALID_CARETS,
  VALID_FONTS,
  VALID_LUNA_COLORS,
  VALID_LUNA_STYLES,
  VALID_SOUNDS,
  VALID_SQL_DIALECTS,
} from './settingsSchema';
import {
  DEFAULT_KEYBINDINGS,
  findDuplicateKeybinding,
  formatKeyComboDisplay,
  normalizeKeyCombo,
} from './settingsKeybindings';
import { parseThemeKind } from '../../../data/themes';
import { parseSoundProfile } from '../../../utils/soundEngine';

export function stripJsonComments(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        if (input[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function mapVsCodeThemeName(raw: string): ThemeKind | null {
  const direct = parseThemeKind(raw);
  if (direct) return direct;
  const low = raw.toLowerCase();
  if (low.includes('tokyo')) return 'tokyonight';
  if (low.includes('dracula')) return 'dracula';
  if (low.includes('catppuccin') && low.includes('latte')) return 'latte';
  if (low.includes('catppuccin')) return 'catppuccin';
  if (low.includes('nord')) return 'nord';
  if (low.includes('rose') || low.includes('rosé')) return 'rosepine';
  if (low.includes('gruvbox')) return 'gruvbox';
  if (low.includes('everforest')) return 'everforest';
  if (low.includes('monokai')) return 'monokai';
  if (low.includes('one dark') || low.includes('onedark')) return 'onedark';
  if (low.includes('kanagawa')) return 'kanagawa';
  if (low.includes('ayu')) return 'ayu';
  if (low.includes('github')) return 'github_dark';
  if (low.includes('synthwave')) return 'synthwave';
  if (low.includes('palenight')) return 'palenight';
  if (low.includes('dark+') || low.includes('default dark')) return 'midnight';
  if (low.includes('light+') || low.includes('default light')) return 'white';
  return null;
}

function mapVsCodeFont(raw: string): EditorFont | null {
  const low = raw.toLowerCase();
  if (low.includes('fira')) return 'Fira Code';
  if (low.includes('victor')) return 'Victor Mono';
  if (low.includes('jetbrains')) return 'JetBrains Mono';
  return null;
}

function findKeyLineNumber(rawJson: string, key: string): number {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`"${escaped}"\\s*:`);
  const lines = rawJson.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) return i + 1;
  }
  return 1;
}

export interface VsCodeSettingsImportResult {
  ok: boolean;
  error?: string;
  appliedKeys: string[];
  unsupportedKeys: string[];
  warnings: string[];
  patch: Partial<AppSettings>;
  pluginAdditions: string[];
  pluginDisables: string[];
}

export function importVsCodeSettingsJson(
  rawJson: string,
  current: AppSettings
): VsCodeSettingsImportResult {
  let parsed: Record<string, unknown>;
  try {
    const cleaned = stripJsonComments(rawJson);
    const val = JSON.parse(cleaned);
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      return {
        ok: false,
        error: 'settings.json must be a JSON object { ... }.',
        appliedKeys: [],
        unsupportedKeys: [],
        warnings: [],
        patch: {},
        pluginAdditions: [],
        pluginDisables: [],
      };
    }
    parsed = val as Record<string, unknown>;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.',
      appliedKeys: [],
      unsupportedKeys: [],
      warnings: [],
      patch: {},
      pluginAdditions: [],
      pluginDisables: [],
    };
  }

  const patch: Partial<AppSettings> = {};
  const appliedKeys: string[] = [];
  const unsupportedKeys: string[] = [];
  const warnings: string[] = [];
  const pluginAdditions: string[] = [];
  const pluginDisables: string[] = [];
  const lunalineNext = { ...current.lunaline };
  let lunalineChanged = false;

  const handledKeys = new Set<string>();
  const mark = (k: string) => {
    handledKeys.add(k);
    appliedKeys.push(k);
  };

  if (typeof parsed['workbench.colorTheme'] === 'string') {
    handledKeys.add('workbench.colorTheme');
    const rawTheme = parsed['workbench.colorTheme'].trim();
    if (rawTheme.startsWith('openvsx:')) {
      patch.customThemeId = rawTheme;
      appliedKeys.push('workbench.colorTheme');
    } else if (!current.customThemeId) {
      const mapped = mapVsCodeThemeName(rawTheme);
      if (mapped && mapped !== current.themeKind) {
        patch.themeKind = mapped;
        appliedKeys.push('workbench.colorTheme');
      }
    }
  }

  if (typeof parsed['editor.selectionBackground'] === 'string') {
    const rawSel = parsed['editor.selectionBackground'].trim();
    patch.selectionBackground = rawSel && rawSel !== 'default' && rawSel !== 'none' ? rawSel : null;
    mark('editor.selectionBackground');
  }

  if (typeof parsed['editor.fontFamily'] === 'string') {
    handledKeys.add('editor.fontFamily');
    const mapped = mapVsCodeFont(parsed['editor.fontFamily']);
    if (mapped) {
      patch.fontFamily = mapped;
      appliedKeys.push('editor.fontFamily');
    } else {
      warnings.push(`Font "${parsed['editor.fontFamily']}" unavailable in web runtime — kept ${current.fontFamily}.`);
    }
  }

  if (typeof parsed['editor.fontSize'] === 'number') {
    patch.fontSize = Math.max(11, Math.min(22, Math.round(parsed['editor.fontSize'])));
    mark('editor.fontSize');
  }

  if (typeof parsed['editor.tabSize'] === 'number') {
    patch.tabSize = Math.max(2, Math.min(8, Math.round(parsed['editor.tabSize'])));
    mark('editor.tabSize');
  }

  if (typeof parsed['editor.wordWrap'] === 'string' || typeof parsed['editor.wordWrap'] === 'boolean') {
    patch.wordWrap = parsed['editor.wordWrap'] === true || (parsed['editor.wordWrap'] !== 'off' && parsed['editor.wordWrap'] !== false);
    mark('editor.wordWrap');
  }

  if (typeof parsed['editor.lineNumbers'] === 'string') {
    const ln = parsed['editor.lineNumbers'].toLowerCase();
    if (ln === 'off') {
      patch.showLineNumbers = false;
      patch.relativeLineNumbers = false;
    } else if (ln === 'relative') {
      patch.showLineNumbers = true;
      patch.relativeLineNumbers = true;
    } else {
      patch.showLineNumbers = true;
      patch.relativeLineNumbers = false;
    }
    mark('editor.lineNumbers');
  }

  if (typeof parsed['editor.dimInactiveLines'] === 'boolean') {
    patch.dimInactiveLines = parsed['editor.dimInactiveLines'];
    mark('editor.dimInactiveLines');
  }

  if (typeof parsed['breadcrumbs.enabled'] === 'boolean') {
    patch.showBreadcrumbs = parsed['breadcrumbs.enabled'];
    mark('breadcrumbs.enabled');
  }
  if (typeof parsed['breadcrumbs.filePath'] === 'string') {
    const fp = parsed['breadcrumbs.filePath'].toLowerCase();
    if (fp === 'on' || fp === 'last' || fp === 'off') {
      patch.breadcrumbsFilePath = fp;
      mark('breadcrumbs.filePath');
    }
  }
  if (typeof parsed['breadcrumbs.symbols'] === 'boolean') {
    patch.breadcrumbsShowSymbols = parsed['breadcrumbs.symbols'];
    mark('breadcrumbs.symbols');
  }
  if (typeof parsed['breadcrumbs.icons'] === 'boolean') {
    patch.breadcrumbsShowIcons = parsed['breadcrumbs.icons'];
    mark('breadcrumbs.icons');
  }
  if (typeof parsed['breadcrumbs.closeOnSelect'] === 'boolean') {
    patch.breadcrumbsCloseOnSelect = parsed['breadcrumbs.closeOnSelect'];
    mark('breadcrumbs.closeOnSelect');
  }
  if (typeof parsed['mindforge.recording.saveDir'] === 'string') {
    patch.recordingSaveDir = parsed['mindforge.recording.saveDir'];
    mark('mindforge.recording.saveDir');
  }
  if (typeof parsed['mindforge.tabs.closePosition'] === 'string') {
    const pos = parsed['mindforge.tabs.closePosition'];
    if (pos === 'left' || pos === 'right') {
      patch.tabClosePosition = pos;
      mark('mindforge.tabs.closePosition');
    }
  }
  if (typeof parsed['mindforge.tabs.mode'] === 'string') {
    const m = parsed['mindforge.tabs.mode'];
    if (m === 'multiple' || m === 'single') {
      patch.tabMode = m;
      mark('mindforge.tabs.mode');
    }
  }
  if (typeof parsed['mindforge.tabs.style'] === 'string') {
    const st = parsed['mindforge.tabs.style'];
    if (st === 'minimal' || st === 'elevated') {
      patch.tabStyle = st;
      mark('mindforge.tabs.style');
    }
  }
  if (typeof parsed['mindforge.tabs.showHover'] === 'boolean') {
    patch.tabShowHover = parsed['mindforge.tabs.showHover'];
    mark('mindforge.tabs.showHover');
  }
  if (typeof parsed['mindforge.tabs.selectableTitle'] === 'boolean') {
    patch.tabSelectableTitle = parsed['mindforge.tabs.selectableTitle'];
    mark('mindforge.tabs.selectableTitle');
  }

  if (typeof parsed['editor.renderLineHighlight'] === 'string') {
    const v = parsed['editor.renderLineHighlight'].trim().toLowerCase();
    patch.highlightActiveLine = v !== 'none' && v !== 'off' && v !== 'false';
    mark('editor.renderLineHighlight');
  } else if (typeof parsed['editor.renderLineHighlight'] === 'boolean') {
    patch.highlightActiveLine = parsed['editor.renderLineHighlight'];
    mark('editor.renderLineHighlight');
  }

  if (typeof parsed['editor.cursorBlinking'] === 'string') {
    patch.caretBlink = parsed['editor.cursorBlinking'] !== 'solid';
    mark('editor.cursorBlinking');
  }

  if (typeof parsed['editor.cursorStyle'] === 'string') {
    const cs = parsed['editor.cursorStyle'].toLowerCase();
    if (cs === 'block') patch.caretKind = 'block';
    else if (cs === 'underline') patch.caretKind = 'underline';
    else if (cs === 'line') patch.caretKind = 'beam';
    mark('editor.cursorStyle');
  }

  if (typeof parsed['window.zoomLevel'] === 'number') {
    const nextZoom = Math.max(0.7, Math.min(2.0, Math.round((1 + parsed['window.zoomLevel'] * 0.1) * 10) / 10));
    patch.zoomLevel = nextZoom;
    mark('window.zoomLevel');
  }

  if (typeof parsed['mindforge.accent'] === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed['mindforge.accent'])) {
    patch.accentOverrides = { ...current.accentOverrides, accent: parsed['mindforge.accent'] };
    mark('mindforge.accent');
  } else if (parsed['mindforge.accent'] === null) {
    patch.accentOverrides = { accent: null, text: null };
    mark('mindforge.accent');
  }

  if (parsed['workbench.colorCustomizations'] && typeof parsed['workbench.colorCustomizations'] === 'object') {
    const cc = parsed['workbench.colorCustomizations'] as Record<string, unknown>;
    const accentHex =
      (typeof cc['focusBorder'] === 'string' && cc['focusBorder']) ||
      (typeof cc['statusBar.background'] === 'string' && cc['statusBar.background']) ||
      (typeof cc['activityBarBadge.background'] === 'string' && cc['activityBarBadge.background']);
    if (accentHex && /^#[0-9a-fA-F]{6}$/.test(accentHex)) {
      patch.accentOverrides = { ...current.accentOverrides, accent: accentHex };
      mark('workbench.colorCustomizations');
    } else {
      handledKeys.add('workbench.colorCustomizations');
    }
  }

  // MINDFORGE native customizable settings
  if (typeof parsed['vim.leader'] === 'string' && parsed['vim.leader'].length > 0) {
    patch.leaderKey = parsed['vim.leader'];
    mark('vim.leader');
  }

  if (typeof parsed['mindforge.caret'] === 'string') {
    handledKeys.add('mindforge.caret');
    const c = parsed['mindforge.caret'].toLowerCase() as CaretKind;
    if (VALID_CARETS.includes(c)) {
      patch.caretKind = c;
      appliedKeys.push('mindforge.caret');
    } else {
      warnings.push(`Unknown caret "${parsed['mindforge.caret']}". Valid: ${VALID_CARETS.slice(0, 6).join(', ')}...`);
    }
  }

  if (typeof parsed['mindforge.caretAnimations'] === 'boolean') {
    patch.caretAnimations = parsed['mindforge.caretAnimations'];
    mark('mindforge.caretAnimations');
  }

  if (typeof parsed['mindforge.sound'] === 'string') {
    handledKeys.add('mindforge.sound');
    const sp = parseSoundProfile(parsed['mindforge.sound']);
    if (sp) {
      patch.soundProfile = sp;
      appliedKeys.push('mindforge.sound');
    } else {
      warnings.push(`Unknown sound "${parsed['mindforge.sound']}".`);
    }
  }

  if (typeof parsed['mindforge.showCmdHud'] === 'boolean') {
    patch.showCmdHud = parsed['mindforge.showCmdHud'];
    mark('mindforge.showCmdHud');
  }

  if (typeof parsed['mindforge.wikilinksInComments'] === 'boolean') {
    patch.wikilinksInComments = parsed['mindforge.wikilinksInComments'];
    mark('mindforge.wikilinksInComments');
  }

  if (typeof parsed['mindforge.inlineMarkdown'] === 'boolean') {
    patch.inlineMode = parsed['mindforge.inlineMarkdown'];
    mark('mindforge.inlineMarkdown');
  }

  if (typeof parsed['workbench.sideBar.visible'] === 'boolean') {
    patch.sidebarOpen = parsed['workbench.sideBar.visible'];
    mark('workbench.sideBar.visible');
  }

  if (typeof parsed['mindforge.sidebarWidth'] === 'number') {
    patch.sidebarWidth = Math.max(180, Math.min(420, Math.round(parsed['mindforge.sidebarWidth'])));
    mark('mindforge.sidebarWidth');
  }

  if (typeof parsed['mindforge.sidebarFontSize'] === 'number') {
    patch.sidebarFontSize = Math.max(10, Math.min(20, Math.round(parsed['mindforge.sidebarFontSize'])));
    mark('mindforge.sidebarFontSize');
  }

  if (typeof parsed['mindforge.zenMode'] === 'boolean') {
    patch.zenMode = parsed['mindforge.zenMode'];
    mark('mindforge.zenMode');
  }

  // Integrated Terminal settings (VS Code-compatible keys)
  if (typeof parsed['terminal.integrated.cursorStyle'] === 'string') {
    const cs = parsed['terminal.integrated.cursorStyle'].trim().toLowerCase();
    if (cs === 'block') patch.terminalCursorStyle = 'block';
    else if (cs === 'bar' || cs === 'line') patch.terminalCursorStyle = 'bar';
    else if (cs === 'underline') patch.terminalCursorStyle = 'underline';
    mark('terminal.integrated.cursorStyle');
  }

  if (typeof parsed['terminal.integrated.cursorBlinking'] === 'boolean') {
    patch.terminalCursorBlink = parsed['terminal.integrated.cursorBlinking'];
    mark('terminal.integrated.cursorBlinking');
  }

  if (typeof parsed['terminal.integrated.fontSize'] === 'number') {
    patch.terminalFontSize = Math.max(10, Math.min(22, Math.round(parsed['terminal.integrated.fontSize'])));
    mark('terminal.integrated.fontSize');
  }

  if (typeof parsed['terminal.integrated.scrollback'] === 'number') {
    patch.terminalScrollback = Math.max(1000, Math.min(50000, Math.round(parsed['terminal.integrated.scrollback'])));
    mark('terminal.integrated.scrollback');
  }

  const rawTermProfile =
    parsed['terminal.integrated.defaultProfile'] ??
    parsed['terminal.integrated.defaultProfile.windows'] ??
    parsed['terminal.integrated.defaultProfile.osx'] ??
    parsed['terminal.integrated.defaultProfile.linux'];
  if (typeof rawTermProfile === 'string') {
    const cleanProf = rawTermProfile.trim();
    patch.terminalDefaultProfile = cleanProf && cleanProf !== 'auto' ? cleanProf : null;
    if ('terminal.integrated.defaultProfile' in parsed) mark('terminal.integrated.defaultProfile');
    if ('terminal.integrated.defaultProfile.windows' in parsed) mark('terminal.integrated.defaultProfile.windows');
    if ('terminal.integrated.defaultProfile.osx' in parsed) mark('terminal.integrated.defaultProfile.osx');
    if ('terminal.integrated.defaultProfile.linux' in parsed) mark('terminal.integrated.defaultProfile.linux');
  } else if (rawTermProfile === null && 'terminal.integrated.defaultProfile' in parsed) {
    patch.terminalDefaultProfile = null;
    mark('terminal.integrated.defaultProfile');
  }

  if (typeof parsed['mindforge.terminal.confirmKillAll'] === 'boolean') {
    patch.terminalConfirmKillAll = parsed['mindforge.terminal.confirmKillAll'];
    mark('mindforge.terminal.confirmKillAll');
  }

  if (typeof parsed['workbench.statusBar.visible'] === 'boolean') {
    lunalineNext.enabled = parsed['workbench.statusBar.visible'];
    lunalineChanged = true;
    mark('workbench.statusBar.visible');
  }

  if (typeof parsed['mindforge.lunaline.style'] === 'string') {
    const st = parsed['mindforge.lunaline.style'].toLowerCase() as LunaStyle;
    if (VALID_LUNA_STYLES.includes(st)) {
      lunalineNext.style = st;
      lunalineChanged = true;
      mark('mindforge.lunaline.style');
    }
  }

  if (typeof parsed['mindforge.lunaline.colorMode'] === 'string') {
    const cm = parsed['mindforge.lunaline.colorMode'].toLowerCase() as LunaColorMode;
    if (VALID_LUNA_COLORS.includes(cm)) {
      lunalineNext.colorMode = cm;
      lunalineChanged = true;
      mark('mindforge.lunaline.colorMode');
    }
  }

  if (typeof parsed['mindforge.lunaline.showCursorPos'] === 'boolean') {
    lunalineNext.showCursorPos = parsed['mindforge.lunaline.showCursorPos'];
    lunalineChanged = true;
    mark('mindforge.lunaline.showCursorPos');
  }

  if (typeof parsed['mindforge.lunaline.showProgress'] === 'boolean') {
    lunalineNext.showProgress = parsed['mindforge.lunaline.showProgress'];
    lunalineChanged = true;
    mark('mindforge.lunaline.showProgress');
  }

  if (typeof parsed['mindforge.lunaline.showWordCount'] === 'boolean') {
    lunalineNext.showWordCount = parsed['mindforge.lunaline.showWordCount'];
    lunalineChanged = true;
    mark('mindforge.lunaline.showWordCount');
  }

  if (lunalineChanged) {
    patch.lunaline = lunalineNext;
  }

  if (typeof parsed['editor.minimap.enabled'] === 'boolean') {
    if (parsed['editor.minimap.enabled']) pluginAdditions.push('wfxr.minimap');
    else pluginDisables.push('wfxr.minimap');
    mark('editor.minimap.enabled');
  }

  if (typeof parsed['editor.guides.indentation'] === 'boolean') {
    if (parsed['editor.guides.indentation']) pluginAdditions.push('lukas-reineke.indent-blankline');
    else pluginDisables.push('lukas-reineke.indent-blankline');
    mark('editor.guides.indentation');
  }

  if (typeof parsed['editor.bracketPairColorization.enabled'] === 'boolean') {
    if (parsed['editor.bracketPairColorization.enabled']) pluginAdditions.push('hiphish.rainbow-delimiters');
    else pluginDisables.push('hiphish.rainbow-delimiters');
    mark('editor.bracketPairColorization.enabled');
  }

  if (typeof parsed['python.formatting.provider'] === 'string') {
    if (parsed['python.formatting.provider'].toLowerCase().includes('black')) {
      pluginAdditions.push('ms-python.black-formatter');
    } else if (parsed['python.formatting.provider'].toLowerCase().includes('ruff')) {
      pluginAdditions.push('charliermarsh.ruff');
    }
    mark('python.formatting.provider');
  }

  if (typeof parsed['sqltools.defaultDialect'] === 'string') {
    const low = parsed['sqltools.defaultDialect'].toLowerCase();
    if (low.includes('maria')) patch.sqlDialect = 'mariadb';
    else if (low.includes('mysql')) patch.sqlDialect = 'mysql';
    else if (low.includes('sqlite')) patch.sqlDialect = 'sqlite';
    else patch.sqlDialect = 'postgresql';
    mark('sqltools.defaultDialect');
  }

  const excludeObj = parsed['files.exclude'];
  const searchExcludeObj = parsed['search.exclude'];
  if (
    (excludeObj && typeof excludeObj === 'object' && !Array.isArray(excludeObj)) ||
    (searchExcludeObj && typeof searchExcludeObj === 'object' && !Array.isArray(searchExcludeObj))
  ) {
    const merged = new Set<string>(current.excludePatterns ?? []);
    const ingest = (obj: unknown) => {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
      for (const [pattern, enabled] of Object.entries(obj as Record<string, unknown>)) {
        const clean = pattern.replace(/^\*\*\//, '').replace(/\/\*\*$/, '').trim();
        if (!clean) continue;
        if (enabled === true) merged.add(clean);
        else if (enabled === false) {
          for (const existing of Array.from(merged)) {
            if (existing.toLowerCase() === clean.toLowerCase()) merged.delete(existing);
          }
        }
      }
    };
    ingest(excludeObj);
    ingest(searchExcludeObj);
    patch.excludePatterns = Array.from(merged);
    if (excludeObj) mark('files.exclude');
    if (searchExcludeObj) mark('search.exclude');
  }

  // Graceful handling for ANY VS Code / extension keys not natively mapped
  for (const key of Object.keys(parsed)) {
    if (!handledKeys.has(key)) {
      unsupportedKeys.push(key);
    }
  }

  return {
    ok: true,
    appliedKeys,
    unsupportedKeys,
    warnings,
    patch,
    pluginAdditions,
    pluginDisables,
  };
}

/**
 * Live JSONC diagnostics for `.mindforge/settings.json` inside CodeEditor.
 * Reports JSON syntax errors with line numbers, invalid enum warnings, and
 * non-blocking `info` compatibility notices for VS Code-only keys.
 */
export function analyzeSettingsJson(rawJson: string, current: AppSettings): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const res = importVsCodeSettingsJson(rawJson, current);

  if (!res.ok) {
    let line = 1;
    const posMatch = res.error?.match(/position\s+(\d+)/i);
    if (posMatch) {
      const pos = Number(posMatch[1]);
      if (!Number.isNaN(pos)) {
        line = rawJson.slice(0, pos).split('\n').length;
      }
    }
    diags.push({
      line,
      severity: 'error',
      source: 'json',
      message: res.error ?? 'Invalid JSON syntax',
    });
    return diags;
  }

  for (const w of res.warnings) {
    diags.push({
      line: 1,
      severity: 'warning',
      source: 'json',
      message: w,
    });
  }

  for (const key of res.unsupportedKeys) {
    const line = findKeyLineNumber(rawJson, key);
    diags.push({
      line,
      severity: 'info',
      source: 'json',
      message: `Compatibility notice: "${key}" is preserved in settings.json (no direct MINDFORGE web equivalent).`,
    });
  }

  return diags;
}

const VSCODE_CMD_ALIASES: Record<string, KeybindingActionId> = {
  'workbench.action.terminal.focusnextpane': 'cycleTerminalSession',
  'workbench.action.terminal.focuspreviouspane': 'prevTerminalSession',
  'workbench.action.terminal.newinactiveworkspace': 'newTerminalSession',
  'workbench.action.terminal.splitactivetab': 'splitTerminal',
  'workbench.action.terminal.killactivetab': 'closeTerminalSession',
  'workbench.action.terminal.clearprevioussessionhistory': 'clearTerminal',
  'workbench.action.togglepanel': 'toggleTerminal',
  'workbench.action.files.newfile': 'newFile',
  'workbench.action.files.saveas': 'saveFile',
  'workbench.action.closewindow': 'closeTab',
  'workbench.action.nexteditoringroup': 'nextTab',
  'workbench.action.previouseditoringroup': 'prevTab',
  'workbench.action.quickopenview': 'quickOpen',
  'workbench.action.opensettingsjson': 'openSettings',
  'workbench.action.opensettings2': 'openSettings',
  'workbench.action.openglobalkeybindingsfile': 'openShortcuts',
  'workbench.action.terminal.toggle': 'toggleTerminal',
  'workbench.view.testing': 'openTestsView',
  'workbench.view.extension.db': 'openDbView',
  'workbench.view.scm.focus': 'openGitView',
  'editor.action.format': 'formatCode',
  'editor.action.revealdeclaration': 'goToDefinition',
  'editor.action.referencesearch.trigger': 'findReferences',
  'editor.action.findwithselection': 'findInFile',
  'workbench.action.splitEditorright': 'splitEditor',
  'workbench.action.spliteditorright': 'splitEditor',
  'workbench.action.focusleftgroup': 'focusPrimaryPane',
  'workbench.action.focusrightgroup': 'focusSplitPane',
  'workbench.action.terminal.focusnext': 'cycleTerminalSession',
  'workbench.action.terminal.focusprevious': 'prevTerminalSession',
  'workbench.action.chat.open': 'openAi',
  'github.copilot.interactiveEditor.explain': 'openAi',
  'mindforge.cycleterminalsession': 'cycleTerminalSession',
  'mindforge.prevterminalsession': 'prevTerminalSession',
  'mindforge.newterminalsession': 'newTerminalSession',
  'mindforge.splitterminal': 'splitTerminal',
  'mindforge.clearterminal': 'clearTerminal',
  'mindforge.closeterminalsession': 'closeTerminalSession',
  'mindforge.toggleterminalsessions': 'toggleTerminalSessions',
  'mindforge.focusterminal': 'focusTerminal',
};

const VSCODE_CMD_TO_ACTION: Record<string, KeybindingActionId> = DEFAULT_KEYBINDINGS.reduce(
  (acc, item) => {
    acc[item.vscodeCommand.toLowerCase()] = item.id;
    acc[item.id.toLowerCase()] = item.id;
    return acc;
  },
  { ...VSCODE_CMD_ALIASES } as Record<string, KeybindingActionId>
);

export interface VsCodeKeybindingsImportResult {
  ok: boolean;
  error?: string;
  importedCount: number;
  skippedCount: number;
  chordSkippedCount: number;
  conflicts: string[];
  nextKeybindings: IdeKeybinding[];
}

export function importVsCodeKeybindingsJson(
  rawJson: string,
  current: IdeKeybinding[]
): VsCodeKeybindingsImportResult {
  let arr: unknown[];
  try {
    const cleaned = stripJsonComments(rawJson);
    const val = JSON.parse(cleaned);
    if (!Array.isArray(val)) {
      return {
        ok: false,
        error: 'keybindings.json must be a JSON array [ { "key": "...", "command": "..." } ].',
        importedCount: 0,
        skippedCount: 0,
        chordSkippedCount: 0,
        conflicts: [],
        nextKeybindings: current,
      };
    }
    arr = val;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid keybindings.json syntax.',
      importedCount: 0,
      skippedCount: 0,
      chordSkippedCount: 0,
      conflicts: [],
      nextKeybindings: current,
    };
  }

  const next = current.map((k) => ({ ...k }));
  let importedCount = 0;
  let skippedCount = 0;
  let chordSkippedCount = 0;
  const conflicts: string[] = [];

  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawCmdStr = typeof rec.command === 'string' ? rec.command.trim() : '';
    const isRemoval = rawCmdStr.startsWith('-');
    const rawCmd = rawCmdStr.replace(/^-/, '').toLowerCase();
    const rawKey = typeof rec.key === 'string' ? rec.key.trim() : '';
    const actionId = VSCODE_CMD_TO_ACTION[rawCmd];
    if (!actionId) {
      skippedCount++;
      continue;
    }
    if (isRemoval) {
      const targetIdx = next.findIndex((k) => k.id === actionId);
      if (targetIdx !== -1 && (!rawKey || normalizeKeyCombo(next[targetIdx].keys) === normalizeKeyCombo(rawKey))) {
        next[targetIdx] = { ...next[targetIdx], keys: '' };
        importedCount++;
      }
      continue;
    }
    // Skip multi-key VS Code chords (e.g. "ctrl+k ctrl+s") safely instead of corrupting the binding
    if (/\s+/.test(rawKey)) {
      chordSkippedCount++;
      skippedCount++;
      continue;
    }
    const norm = normalizeKeyCombo(rawKey);
    if (!norm) {
      skippedCount++;
      continue;
    }

    const dup = findDuplicateKeybinding(next, actionId, norm);
    if (dup) {
      conflicts.push(`${formatKeyComboDisplay(norm)} conflicted with "${dup.label}" (reassigned).`);
      const dupIdx = next.findIndex((k) => k.id === dup.id);
      if (dupIdx !== -1) next[dupIdx] = { ...next[dupIdx], keys: '' };
    }

    const targetIdx = next.findIndex((k) => k.id === actionId);
    if (targetIdx !== -1) {
      next[targetIdx] = { ...next[targetIdx], keys: norm };
      importedCount++;
    }
  }

  return { ok: true, importedCount, skippedCount, chordSkippedCount, conflicts, nextKeybindings: next };
}

export function serializeKeybindingsToVsCodeJson(keybindings: IdeKeybinding[]): string {
  const entries = keybindings
    .filter((kb) => Boolean(kb.keys))
    .map((kb) => ({
      key: kb.keys,
      command: kb.vscodeCommand,
    }));
  return JSON.stringify(entries, null, 2) + '\n';
}

export function serializeSettingsToVsCodeJson(settings: AppSettings): string {
  const excludeObj: Record<string, boolean> = {};
  for (const pat of settings.excludePatterns ?? []) {
    const key = pat.includes('/') || pat.startsWith('*') ? pat : `**/${pat}`;
    excludeObj[key] = true;
  }

  const out: Record<string, unknown> = {
    'workbench.colorTheme': settings.customThemeId || settings.themeKind,
    ...(settings.selectionBackground ? { 'editor.selectionBackground': settings.selectionBackground } : {}),
    ...(settings.accentOverrides.accent
      ? {
          'mindforge.accent': settings.accentOverrides.accent,
          'workbench.colorCustomizations': {
            focusBorder: settings.accentOverrides.accent,
          },
        }
      : {}),
    'editor.fontFamily': settings.fontFamily,
    'editor.fontSize': settings.fontSize,
    'window.zoomLevel': Math.round((settings.zoomLevel - 1) * 10),
    'editor.tabSize': settings.tabSize,
    'editor.wordWrap': settings.wordWrap ? 'on' : 'off',
    'editor.lineNumbers': !settings.showLineNumbers
      ? 'off'
      : settings.relativeLineNumbers
      ? 'relative'
      : 'on',
    'editor.renderLineHighlight': settings.highlightActiveLine ? 'all' : 'none',
    'editor.dimInactiveLines': Boolean(settings.dimInactiveLines),
    'breadcrumbs.enabled': settings.showBreadcrumbs !== false,
    'breadcrumbs.filePath': settings.breadcrumbsFilePath ?? 'on',
    'breadcrumbs.symbols': settings.breadcrumbsShowSymbols !== false,
    'breadcrumbs.icons': settings.breadcrumbsShowIcons !== false,
    'breadcrumbs.closeOnSelect': Boolean(settings.breadcrumbsCloseOnSelect),
    ...(settings.recordingSaveDir ? { 'mindforge.recording.saveDir': settings.recordingSaveDir } : {}),
    ...(settings.tabClosePosition ? { 'mindforge.tabs.closePosition': settings.tabClosePosition } : {}),
    ...(settings.tabMode ? { 'mindforge.tabs.mode': settings.tabMode } : {}),
    ...(settings.tabStyle ? { 'mindforge.tabs.style': settings.tabStyle } : {}),
    ...(settings.tabShowHover !== undefined ? { 'mindforge.tabs.showHover': settings.tabShowHover } : {}),
    ...(settings.tabSelectableTitle !== undefined ? { 'mindforge.tabs.selectableTitle': settings.tabSelectableTitle } : {}),
    'editor.cursorBlinking': settings.caretBlink ? 'blink' : 'solid',
    'vim.leader': settings.leaderKey,
    'mindforge.caret': settings.caretKind,
    'mindforge.caretAnimations': settings.caretAnimations,
    'mindforge.sound': settings.soundProfile,
    'mindforge.showCmdHud': settings.showCmdHud,
    'mindforge.wikilinksInComments': settings.wikilinksInComments,
    'mindforge.inlineMarkdown': settings.inlineMode,
    'workbench.sideBar.visible': settings.sidebarOpen,
    'mindforge.sidebarWidth': settings.sidebarWidth,
    'mindforge.sidebarFontSize': settings.sidebarFontSize ?? 12,
    'workbench.statusBar.visible': settings.lunaline.enabled,
    'mindforge.lunaline.style': settings.lunaline.style,
    'mindforge.lunaline.colorMode': settings.lunaline.colorMode,
    'mindforge.lunaline.showCursorPos': settings.lunaline.showCursorPos,
    'mindforge.lunaline.showProgress': settings.lunaline.showProgress,
    'mindforge.lunaline.showWordCount': settings.lunaline.showWordCount,
    'mindforge.zenMode': settings.zenMode,
    ...(settings.terminalDefaultProfile ? { 'terminal.integrated.defaultProfile': settings.terminalDefaultProfile } : {}),
    'terminal.integrated.cursorStyle': settings.terminalCursorStyle ?? 'block',
    'terminal.integrated.cursorBlinking': settings.terminalCursorBlink ?? true,
    'terminal.integrated.fontSize': settings.terminalFontSize ?? settings.fontSize ?? 13,
    'terminal.integrated.scrollback': settings.terminalScrollback ?? 10000,
    'mindforge.terminal.confirmKillAll': settings.terminalConfirmKillAll ?? true,
    'sqltools.defaultDialect': settings.sqlDialect,
    'editor.minimap.enabled':
      settings.installedPlugins.includes('wfxr.minimap') &&
      !settings.disabledPlugins.includes('wfxr.minimap'),
    'editor.guides.indentation':
      settings.installedPlugins.includes('lukas-reineke.indent-blankline') &&
      !settings.disabledPlugins.includes('lukas-reineke.indent-blankline'),
    'editor.bracketPairColorization.enabled':
      settings.installedPlugins.includes('hiphish.rainbow-delimiters') &&
      !settings.disabledPlugins.includes('hiphish.rainbow-delimiters'),
    'files.exclude': excludeObj,
  };
  return JSON.stringify(out, null, 2) + '\n';
}

export function getSettingSchemaByKey(key: string): SettingSchemaDoc | undefined {
  return SCHEMA_KEY_MAP.get(key);
}

