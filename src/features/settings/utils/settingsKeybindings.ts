/**
 * @file src/features/settings/utils/settingsKeybindings.ts
 * @description Cross-platform (Windows, macOS, Linux) IDE keybindings registry,
 * combo normalization (supporting both `ctrl+shift+p` and Neovim `<C-S-p>` notation),
 * OS-aware display formatting, and duplicate detection.
 * @structure feature: settings / utils / css
 * @calledBy src/features/settings/utils/settingsJsonSync.ts, src/utils/vscodeImport.ts, src/utils/luaEngine.ts
 */
import { IdeKeybinding, KeybindingActionId } from '../../../types';

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const plat = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    || navigator.platform
    || navigator.userAgent
    || '';
  return /mac|darwin|iphone|ipad/i.test(plat);
}

/**
 * Organized, conflict-free cross-platform defaults (85 actions across 6 categories).
 * Canonical modifier `ctrl+` automatically binds to Ctrl on Windows/Linux and Cmd on macOS.
 */
export const DEFAULT_KEYBINDINGS: IdeKeybinding[] = [
  // ── Navigation ─────────────────────────────────────────────────────────────
  { id: 'quickOpen', label: 'Quick Open File', category: 'Navigation', keys: 'ctrl+p', vscodeCommand: 'workbench.action.quickOpen' },
  { id: 'commandPalette', label: 'Command Palette', category: 'Navigation', keys: 'ctrl+shift+p', vscodeCommand: 'workbench.action.showCommands' },
  { id: 'goToLine', label: 'Go to Line', category: 'Navigation', keys: 'ctrl+g', vscodeCommand: 'workbench.action.gotoLine' },
  { id: 'goToSymbol', label: 'Go to Symbol in File', category: 'Navigation', keys: 'ctrl+shift+o', vscodeCommand: 'workbench.action.gotoSymbol' },
  { id: 'globalSearch', label: 'Search Across Workspace', category: 'Navigation', keys: 'ctrl+shift+f', vscodeCommand: 'workbench.action.findInFiles' },
  { id: 'goToDefinition', label: 'Go to Definition', category: 'Navigation', keys: 'f12', vscodeCommand: 'editor.action.revealDefinition' },
  { id: 'findReferences', label: 'Find All References', category: 'Navigation', keys: 'shift+f12', vscodeCommand: 'editor.action.goToReferences' },
  { id: 'navigateBack', label: 'Navigate Back', category: 'Navigation', keys: 'alt+arrowleft', vscodeCommand: 'workbench.action.navigateBack' },
  { id: 'nextTab', label: 'Switch to Next Tab', category: 'Navigation', keys: 'ctrl+tab', vscodeCommand: 'workbench.action.nextEditor' },
  { id: 'prevTab', label: 'Switch to Previous Tab', category: 'Navigation', keys: 'ctrl+shift+tab', vscodeCommand: 'workbench.action.previousEditor' },
  { id: 'focusPrimaryPane', label: 'Focus Primary Editor Pane', category: 'Navigation', keys: 'ctrl+alt+arrowleft', vscodeCommand: 'workbench.action.focusFirstEditorGroup' },
  { id: 'focusSplitPane', label: 'Focus Split Editor Pane', category: 'Navigation', keys: 'ctrl+alt+arrowright', vscodeCommand: 'workbench.action.focusSecondEditorGroup' },
  { id: 'switchPane', label: 'Cycle Editor Split Panes', category: 'Navigation', keys: 'alt+w', vscodeCommand: 'workbench.action.focusNextGroup' },
  { id: 'openExplorer', label: 'Focus Explorer Sidebar', category: 'Navigation', keys: 'ctrl+shift+e', vscodeCommand: 'workbench.view.explorer' },
  { id: 'openSearchView', label: 'Focus Search Sidebar', category: 'Navigation', keys: 'ctrl+alt+f', vscodeCommand: 'workbench.view.search' },
  { id: 'tab1', label: 'Switch to Tab 1', category: 'Navigation', keys: 'ctrl+1', vscodeCommand: 'workbench.action.openEditorAtIndex1' },
  { id: 'tab2', label: 'Switch to Tab 2', category: 'Navigation', keys: 'ctrl+2', vscodeCommand: 'workbench.action.openEditorAtIndex2' },
  { id: 'tab3', label: 'Switch to Tab 3', category: 'Navigation', keys: 'ctrl+3', vscodeCommand: 'workbench.action.openEditorAtIndex3' },

  // ── Files ──────────────────────────────────────────────────────────────────
  { id: 'saveFile', label: 'Save Active File', category: 'Files', keys: 'ctrl+s', vscodeCommand: 'workbench.action.files.save' },
  { id: 'saveAll', label: 'Save All Open Files', category: 'Files', keys: 'ctrl+shift+s', vscodeCommand: 'workbench.action.files.saveAll' },
  { id: 'newFile', label: 'New File (in Selected Folder / Root)', category: 'Files', keys: 'ctrl+n', vscodeCommand: 'workbench.action.files.newUntitledFile' },
  { id: 'newFolder', label: 'New Folder (in Selected Folder / Root)', category: 'Files', keys: 'ctrl+shift+n', vscodeCommand: 'explorer.newFolder' },
  { id: 'closeTab', label: 'Close Active Tab', category: 'Files', keys: 'ctrl+w', vscodeCommand: 'workbench.action.closeActiveEditor' },
  { id: 'closeOtherTabs', label: 'Close Other Tabs', category: 'Files', keys: 'ctrl+alt+w', vscodeCommand: 'workbench.action.closeOtherEditors' },
  { id: 'reopenTab', label: 'Reopen Closed Tab', category: 'Files', keys: 'ctrl+shift+t', vscodeCommand: 'workbench.action.reopenClosedEditor' },
  { id: 'renameFile', label: 'Rename Active File', category: 'Files', keys: 'ctrl+alt+r', vscodeCommand: 'workbench.action.files.rename' },

  // ── View ───────────────────────────────────────────────────────────────────
  { id: 'openSettings', label: 'Open Settings', category: 'View', keys: 'ctrl+,', vscodeCommand: 'workbench.action.openSettings' },
  { id: 'openShortcuts', label: 'Open Keyboard Shortcuts', category: 'View', keys: 'ctrl+?', vscodeCommand: 'workbench.action.openGlobalKeybindings' },
  { id: 'openDocs', label: 'Open Documentation Hub', category: 'View', keys: 'ctrl+alt+d', vscodeCommand: 'mindforge.openDocs' },
  { id: 'openGraph', label: 'Open Project Graph', category: 'View', keys: 'ctrl+alt+g', vscodeCommand: 'mindforge.openGraph' },
  { id: 'openThemePicker', label: 'Open Color Theme Picker', category: 'View', keys: 'ctrl+k', vscodeCommand: 'workbench.action.selectTheme' },
  { id: 'openIconThemePicker', label: 'Open File Icon Theme Picker', category: 'View', keys: 'ctrl+shift+k', vscodeCommand: 'workbench.action.selectIconTheme' },
  { id: 'toggleSidebar', label: 'Toggle Sidebar', category: 'View', keys: 'ctrl+b', vscodeCommand: 'workbench.action.toggleSidebarVisibility' },
  { id: 'toggleInspector', label: 'Toggle Right Inspector', category: 'View', keys: 'ctrl+\\', vscodeCommand: 'workbench.action.toggleAuxiliaryBar' },
  { id: 'toggleZen', label: 'Toggle Zen Focus Mode', category: 'View', keys: 'ctrl+shift+z', vscodeCommand: 'workbench.action.toggleZenMode' },
  { id: 'toggleTwilight', label: 'Toggle Twilight (Dim Inactive Lines)', category: 'View', keys: 'alt+t', vscodeCommand: 'mindforge.toggleTwilight' },
  { id: 'toggleMinimap', label: 'Toggle Editor Minimap', category: 'View', keys: 'ctrl+shift+m', vscodeCommand: 'editor.action.toggleMinimap' },
  { id: 'toggleLineNumbers', label: 'Toggle Line Numbers', category: 'View', keys: 'ctrl+alt+u', vscodeCommand: 'mindforge.toggleLineNumbers' },
  { id: 'toggleRelativeNumbers', label: 'Toggle Relative Line Numbers', category: 'View', keys: 'ctrl+alt+y', vscodeCommand: 'mindforge.toggleRelativeLineNumbers' },
  { id: 'toggleWordWrap', label: 'Toggle Word Wrap', category: 'View', keys: 'alt+z', vscodeCommand: 'editor.action.toggleWordWrap' },
  { id: 'zoomIn', label: 'Zoom In Editor', category: 'View', keys: 'ctrl+=', vscodeCommand: 'workbench.action.zoomIn' },
  { id: 'zoomOut', label: 'Zoom Out Editor', category: 'View', keys: 'ctrl+-', vscodeCommand: 'workbench.action.zoomOut' },
  { id: 'zoomReset', label: 'Reset Editor Zoom', category: 'View', keys: 'ctrl+0', vscodeCommand: 'workbench.action.zoomReset' },
  { id: 'splitEditor', label: 'Split Editor Right', category: 'View', keys: 'ctrl+alt+\\', vscodeCommand: 'workbench.action.splitEditor' },
  { id: 'newWindow', label: 'Open New Window', category: 'View', keys: 'ctrl+alt+n', vscodeCommand: 'workbench.action.newWindow' },

  // ── Editor ─────────────────────────────────────────────────────────────────
  { id: 'findInFile', label: 'Find in File', category: 'Editor', keys: 'ctrl+f', vscodeCommand: 'actions.find' },
  { id: 'replaceInFile', label: 'Find & Replace in File', category: 'Editor', keys: 'ctrl+h', vscodeCommand: 'editor.action.startFindReplaceAction' },
  { id: 'findNext', label: 'Find Next Match', category: 'Editor', keys: 'f3', vscodeCommand: 'editor.action.nextMatchFindAction' },
  { id: 'findPrev', label: 'Find Previous Match', category: 'Editor', keys: 'shift+f3', vscodeCommand: 'editor.action.previousMatchFindAction' },
  { id: 'closeFindBar', label: 'Close Find / Replace Bar', category: 'Editor', keys: 'escape', vscodeCommand: 'closeFindWidget' },
  { id: 'quickFix', label: 'Quick Fix / Code Actions', category: 'Editor', keys: 'ctrl+.', vscodeCommand: 'editor.action.quickFix' },
  { id: 'renameSymbol', label: 'Rename Symbol (LSP)', category: 'Editor', keys: 'f2', vscodeCommand: 'editor.action.rename' },
  { id: 'formatCode', label: 'Format Document', category: 'Editor', keys: 'shift+alt+f', vscodeCommand: 'editor.action.formatDocument' },
  { id: 'toggleInlineMd', label: 'Toggle Live Markdown', category: 'Editor', keys: 'ctrl+e', vscodeCommand: 'markdown.showPreview' },
  { id: 'openEditorMenu', label: 'Open Editor Context Menu', category: 'Editor', keys: 'shift+f10', vscodeCommand: 'editor.action.showContextMenu' },
  { id: 'foldBlock', label: 'Fold Code Block', category: 'Editor', keys: 'ctrl+shift+[', vscodeCommand: 'editor.fold' },
  { id: 'unfoldBlock', label: 'Unfold Code Block', category: 'Editor', keys: 'ctrl+shift+]', vscodeCommand: 'editor.unfold' },
  { id: 'foldAll', label: 'Fold All Blocks', category: 'Editor', keys: 'ctrl+alt+[', vscodeCommand: 'editor.foldAll' },
  { id: 'unfoldAll', label: 'Unfold All Blocks', category: 'Editor', keys: 'ctrl+alt+]', vscodeCommand: 'editor.unfoldAll' },

  // ── Git ────────────────────────────────────────────────────────────────────
  { id: 'openGitProfile', label: 'Open Git & Profile', category: 'Git', keys: 'ctrl+shift+g', vscodeCommand: 'workbench.view.scm' },
  { id: 'openGitView', label: 'Focus Source Control Sidebar', category: 'Git', keys: 'ctrl+alt+v', vscodeCommand: 'mindforge.focusGit' },
  { id: 'gitRefresh', label: 'Refresh Git Status', category: 'Git', keys: 'ctrl+alt+e', vscodeCommand: 'git.refresh' },

  // ── Tools ──────────────────────────────────────────────────────────────────
  { id: 'toggleTerminal', label: 'Toggle Embedded Terminal', category: 'Tools', keys: 'ctrl+j', vscodeCommand: 'workbench.action.terminal.toggleTerminal' },
  { id: 'focusTerminal', label: 'Focus Terminal', category: 'Tools', keys: 'ctrl+`', vscodeCommand: 'workbench.action.terminal.focus' },
  { id: 'cycleTerminalSession', label: 'Next Terminal Session', category: 'Tools', keys: 'alt+m', vscodeCommand: 'workbench.action.terminal.focusNext' },
  { id: 'prevTerminalSession', label: 'Previous Terminal Session', category: 'Tools', keys: '', vscodeCommand: 'workbench.action.terminal.focusPrevious' },
  { id: 'newTerminalSession', label: 'New Terminal Session', category: 'Tools', keys: 'ctrl+shift+`', vscodeCommand: 'workbench.action.terminal.new' },
  { id: 'splitTerminal', label: 'Split Terminal Pane', category: 'Tools', keys: 'ctrl+shift+5', vscodeCommand: 'workbench.action.terminal.split' },
  { id: 'clearTerminal', label: 'Clear Terminal Output', category: 'Tools', keys: 'ctrl+shift+l', vscodeCommand: 'workbench.action.terminal.clear' },
  { id: 'closeTerminalSession', label: 'Kill Active Terminal Session', category: 'Tools', keys: 'ctrl+alt+x', vscodeCommand: 'workbench.action.terminal.kill' },
  { id: 'toggleTerminalSessions', label: 'Toggle Terminal Sessions Sidebar', category: 'Tools', keys: 'ctrl+alt+b', vscodeCommand: 'mindforge.toggleTerminalSessions' },
  { id: 'openDbView', label: 'Focus Database Sidebar', category: 'Tools', keys: 'ctrl+alt+q', vscodeCommand: 'workbench.view.extension.sqltools' },
  { id: 'openTestsView', label: 'Focus Tests Sidebar', category: 'Tools', keys: 'ctrl+alt+t', vscodeCommand: 'workbench.view.testing.focus' },
  { id: 'runCode', label: 'Run Active Python / JS / SQL', category: 'Tools', keys: 'ctrl+enter', vscodeCommand: 'python.execInTerminal' },
  { id: 'openMarketplace', label: 'Open Extensions Marketplace', category: 'Tools', keys: 'ctrl+shift+x', vscodeCommand: 'workbench.view.extensions' },
  { id: 'openAi', label: 'Toggle AI Mentor', category: 'Tools', keys: 'ctrl+shift+b', vscodeCommand: 'workbench.panel.chat.view.copilot.focus' },
  { id: 'openInitLua', label: 'Open init.lua Config', category: 'Tools', keys: 'ctrl+alt+,', vscodeCommand: 'mindforge.openInitLua' },
  { id: 'reloadConfig', label: 'Reload / Source init.lua', category: 'Tools', keys: 'ctrl+alt+s', vscodeCommand: 'mindforge.reloadConfig' },
  { id: 'openCommandDock', label: 'Open Vim Command Line (:)', category: 'Tools', keys: 'ctrl+shift+;', vscodeCommand: 'mindforge.openCommandDock' },
  { id: 'toggleRecorder', label: 'Toggle IDE Screen Recorder', category: 'Tools', keys: 'ctrl+shift+r', vscodeCommand: 'mindforge.toggleRecorder' },
  { id: 'openHelp', label: 'Open Help & Shortcuts Guide', category: 'Tools', keys: 'f1', vscodeCommand: 'workbench.action.showCommandsHelp' },
  { id: 'debugStart', label: 'Run / Debug Continue', category: 'Tools', keys: 'f5', vscodeCommand: 'workbench.action.debug.start' },
  { id: 'debugPython', label: 'Start Python Debugger', category: 'Tools', keys: 'shift+f5', vscodeCommand: 'python.debugInTerminal' },
  { id: 'debugStepOver', label: 'Debug Step Over', category: 'Tools', keys: 'f10', vscodeCommand: 'workbench.action.debug.stepOver' },
  { id: 'debugStepInto', label: 'Debug Step Into', category: 'Tools', keys: 'f11', vscodeCommand: 'workbench.action.debug.stepInto' },
  { id: 'debugStepOut', label: 'Debug Step Out', category: 'Tools', keys: 'shift+f11', vscodeCommand: 'workbench.action.debug.stepOut' },
];

/** Converts Neovim notation like `<C-S-p>`, `<M-t>`, `<D-s>`, `<CR>` into canonical `ctrl+shift+p` form. */
function expandVimNotation(raw: string): string {
  const trimmed = raw.trim();
  const angleMatch = trimmed.match(/^<([^>]+)>$/);
  if (!angleMatch) return trimmed;
  const inner = angleMatch[1];
  const segments = inner.split('-').filter(Boolean);
  if (segments.length === 0) return trimmed;

  const mapSpecial = (s: string): string => {
    const low = s.toLowerCase();
    if (low === 'cr' || low === 'return') return 'enter';
    if (low === 'esc') return 'escape';
    if (low === 'bs') return 'backspace';
    if (low === 'del') return 'delete';
    if (low === 'space') return 'space';
    if (low === 'tab') return 'tab';
    if (low === 'left') return 'arrowleft';
    if (low === 'right') return 'arrowright';
    if (low === 'up') return 'arrowup';
    if (low === 'down') return 'arrowdown';
    if (low === 'bar') return '|';
    if (low === 'bslash') return '\\';
    if (low === 'comma') return ',';
    if (low === 'dot') return '.';
    return low;
  };

  const parts: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const isLast = i === segments.length - 1;
    if (!isLast) {
      const up = seg.toUpperCase();
      if (up === 'C' || up === 'CTRL' || up === 'D' || up === 'CMD' || up === 'META') parts.push('ctrl');
      else if (up === 'M' || up === 'A' || up === 'ALT' || up === 'OPT') parts.push('alt');
      else if (up === 'S' || up === 'SHIFT') parts.push('shift');
      else parts.push(mapSpecial(seg));
    } else {
      parts.push(mapSpecial(seg));
    }
  }
  return parts.join('+');
}

export function normalizeKeyCombo(raw: string): string {
  const expanded = expandVimNotation(raw);
  const parts = expanded
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/(?:cmd|meta|command|super|cmdorctrl)\+/g, 'ctrl+')
    .replace(/(?:option|opt)\+/g, 'alt+')
    .split('+')
    .filter(Boolean);

  if (parts.length === 0) return '';
  const mods: string[] = [];
  let key = '';
  for (const p of parts) {
    if (p === 'ctrl' || p === 'control') {
      if (!mods.includes('ctrl')) mods.push('ctrl');
    } else if (p === 'alt') {
      if (!mods.includes('alt')) mods.push('alt');
    } else if (p === 'shift') {
      if (!mods.includes('shift')) mods.push('shift');
    } else {
      key =
        p === 'plus' || p === 'oem_plus'
          ? '='
          : p === 'minus' || p === 'oem_minus'
            ? '-'
            : p === 'backquote' || p === 'oem_3'
              ? '`'
              : p === 'esc'
                ? 'escape'
                : p === 'del'
                  ? 'delete'
                  : p === 'space'
                    ? 'space'
                    : p;
    }
  }
  // Canonicalize shifted slash (`ctrl+shift+/`, `ctrl+shift+?`) to `ctrl+?`
  let finalKey = key;
  let finalMods = ['ctrl', 'alt', 'shift'].filter((m) => mods.includes(m));
  if (finalKey === '?' && finalMods.includes('shift')) {
    finalMods = finalMods.filter((m) => m !== 'shift');
  } else if (finalKey === '/' && finalMods.includes('shift')) {
    finalKey = '?';
    finalMods = finalMods.filter((m) => m !== 'shift');
  }
  return finalKey ? [...finalMods, finalKey].join('+') : '';
}

const CODE_KEY_MAP: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
};

export function eventToKeyCombo(e: KeyboardEvent): string | null {
  const k = e.key;
  if (k === 'Control' || k === 'Shift' || k === 'Alt' || k === 'Meta') return null;
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');

  let normalizedKey = k.toLowerCase();
  if ((e.altKey || e.ctrlKey || e.metaKey) && /^Key[A-Z]$/.test(e.code)) {
    normalizedKey = e.code.slice(3).toLowerCase();
  } else if ((e.altKey || e.ctrlKey || e.metaKey) && /^Digit[0-9]$/.test(e.code)) {
    normalizedKey = e.code.slice(5);
  } else if (k === '?' || (e.shiftKey && e.code === 'Slash')) {
    normalizedKey = '?';
  } else if ((e.altKey || e.ctrlKey || e.metaKey) && CODE_KEY_MAP[e.code] && !(e.shiftKey && e.code === 'Semicolon')) {
    normalizedKey = CODE_KEY_MAP[e.code];
  } else if (e.shiftKey && (e.code === 'Semicolon' || k === ':' || k === ';') && (e.ctrlKey || e.metaKey || e.altKey)) {
    normalizedKey = ';';
  }
  if (normalizedKey === ' ') normalizedKey = 'space';
  else if (normalizedKey === '+') normalizedKey = '=';
  else if (normalizedKey === '_') normalizedKey = '-';

  if (mods.length === 0 && normalizedKey.length === 1) return null;
  return normalizeKeyCombo([...mods, normalizedKey].join('+'));
}

export function formatKeyComboDisplay(
  combo: string,
  options?: { platform?: 'mac' | 'other' }
): string {
  if (!combo) return 'Unbound';
  const isMac = options?.platform ? options.platform === 'mac' : isMacPlatform();
  return normalizeKeyCombo(combo)
    .split('+')
    .map((p) => {
      if (p === 'ctrl') return isMac ? 'Cmd' : 'Ctrl';
      if (p === 'shift') return 'Shift';
      if (p === 'alt') return isMac ? 'Opt' : 'Alt';
      if (p === 'enter') return 'Enter';
      if (p === 'space') return 'Space';
      if (p === 'arrowleft') return 'Left';
      if (p === 'arrowright') return 'Right';
      if (p === 'arrowup') return 'Up';
      if (p === 'arrowdown') return 'Down';
      return p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1);
    })
    .join('+');
}

export function findDuplicateKeybinding(
  keybindings: IdeKeybinding[],
  targetId: KeybindingActionId,
  candidateCombo: string
): IdeKeybinding | null {
  const norm = normalizeKeyCombo(candidateCombo);
  if (!norm) return null;
  return (
    keybindings.find(
      (kb) => kb.id !== targetId && normalizeKeyCombo(kb.keys) === norm
    ) ?? null
  );
}
