/**
 * @file src/features/settings/utils/settingsKeybindings.ts
 * @description Default IDE keybindings, combo normalization, display formatting, and duplicate detection.
 * @structure feature: settings / utils / css
 * @calledBy src/features/settings/utils/settingsJsonSync.ts, src/utils/vscodeImport.ts
 */
import { IdeKeybinding, KeybindingActionId } from '../../../types';

export const DEFAULT_KEYBINDINGS: IdeKeybinding[] = [
  { id: 'quickOpen', label: 'Quick Open File', category: 'Navigation', keys: 'ctrl+p', vscodeCommand: 'workbench.action.quickOpen' },
  { id: 'commandPalette', label: 'Command Palette', category: 'Navigation', keys: 'ctrl+shift+p', vscodeCommand: 'workbench.action.showCommands' },
  { id: 'goToLine', label: 'Go to Line', category: 'Navigation', keys: 'ctrl+g', vscodeCommand: 'workbench.action.gotoLine' },
  { id: 'globalSearch', label: 'Search Across Workspace', category: 'Navigation', keys: 'ctrl+shift+f', vscodeCommand: 'workbench.action.findInFiles' },
  { id: 'saveFile', label: 'Save Active File', category: 'Files', keys: 'ctrl+s', vscodeCommand: 'workbench.action.files.save' },
  { id: 'newFile', label: 'New File (in Selected Folder / Root)', category: 'Files', keys: 'ctrl+n', vscodeCommand: 'workbench.action.files.newUntitledFile' },
  { id: 'newFolder', label: 'New Folder (in Selected Folder / Root)', category: 'Files', keys: 'ctrl+shift+n', vscodeCommand: 'explorer.newFolder' },
  { id: 'closeTab', label: 'Close Active Tab', category: 'Files', keys: 'ctrl+w', vscodeCommand: 'workbench.action.closeActiveEditor' },
  { id: 'nextTab', label: 'Switch to Next Tab', category: 'Navigation', keys: 'ctrl+tab', vscodeCommand: 'workbench.action.nextEditor' },
  { id: 'prevTab', label: 'Switch to Previous Tab', category: 'Navigation', keys: 'ctrl+shift+tab', vscodeCommand: 'workbench.action.previousEditor' },
  { id: 'openSettings', label: 'Open Settings', category: 'View', keys: 'ctrl+,', vscodeCommand: 'workbench.action.openSettings' },
  { id: 'openShortcuts', label: 'Open Keyboard Shortcuts', category: 'View', keys: 'ctrl+?', vscodeCommand: 'workbench.action.openGlobalKeybindings' },
  { id: 'toggleSidebar', label: 'Toggle Sidebar', category: 'View', keys: 'ctrl+b', vscodeCommand: 'workbench.action.toggleSidebarVisibility' },
  { id: 'toggleInspector', label: 'Toggle Right Inspector', category: 'View', keys: 'ctrl+\\', vscodeCommand: 'workbench.action.toggleAuxiliaryBar' },
  { id: 'toggleTerminal', label: 'Toggle Embedded Terminal', category: 'Tools', keys: 'ctrl+j', vscodeCommand: 'workbench.action.terminal.toggleTerminal' },
  { id: 'toggleZen', label: 'Toggle Zen Focus Mode', category: 'View', keys: 'ctrl+shift+z', vscodeCommand: 'workbench.action.toggleZenMode' },
  { id: 'toggleTwilight', label: 'Toggle Twilight (Dim Inactive Lines)', category: 'View', keys: 'alt+t', vscodeCommand: 'mindforge.toggleTwilight' },
  { id: 'toggleMinimap', label: 'Toggle Editor Minimap', category: 'View', keys: 'ctrl+shift+m', vscodeCommand: 'editor.action.toggleMinimap' },
  { id: 'quickFix', label: 'Quick Fix / Code Actions', category: 'Editor', keys: 'ctrl+.', vscodeCommand: 'editor.action.quickFix' },
  { id: 'openMarketplace', label: 'Open Plugin Marketplace', category: 'Tools', keys: 'ctrl+shift+x', vscodeCommand: 'workbench.view.extensions' },
  { id: 'toggleInlineMd', label: 'Toggle Live Markdown', category: 'Editor', keys: 'ctrl+e', vscodeCommand: 'markdown.showPreview' },
  { id: 'findInFile', label: 'Find in File', category: 'Editor', keys: 'ctrl+f', vscodeCommand: 'actions.find' },
  { id: 'replaceInFile', label: 'Find & Replace in File', category: 'Editor', keys: 'ctrl+h', vscodeCommand: 'editor.action.startFindReplaceAction' },
  { id: 'findNext', label: 'Find Next Match', category: 'Editor', keys: 'f3', vscodeCommand: 'editor.action.nextMatchFindAction' },
  { id: 'findPrev', label: 'Find Previous Match', category: 'Editor', keys: 'shift+f3', vscodeCommand: 'editor.action.previousMatchFindAction' },
  { id: 'closeFindBar', label: 'Close Find / Replace Bar', category: 'Editor', keys: 'escape', vscodeCommand: 'closeFindWidget' },
  { id: 'formatCode', label: 'Format Document', category: 'Editor', keys: 'ctrl+alt+l', vscodeCommand: 'editor.action.formatDocument' },
  { id: 'runCode', label: 'Run Active Python / JS / SQL', category: 'Tools', keys: 'ctrl+enter', vscodeCommand: 'python.execInTerminal' },
  { id: 'zoomIn', label: 'Zoom In Editor', category: 'View', keys: 'ctrl+=', vscodeCommand: 'workbench.action.zoomIn' },
  { id: 'zoomOut', label: 'Zoom Out Editor', category: 'View', keys: 'ctrl+-', vscodeCommand: 'workbench.action.zoomOut' },
  { id: 'zoomReset', label: 'Reset Editor Zoom', category: 'View', keys: 'ctrl+0', vscodeCommand: 'workbench.action.zoomReset' },
  { id: 'openAi', label: 'Toggle AI Mentor', category: 'Tools', keys: 'ctrl+shift+b', vscodeCommand: 'workbench.panel.chat.view.copilot.focus' },
  { id: 'goToDefinition', label: 'Go to Definition', category: 'Navigation', keys: 'f12', vscodeCommand: 'editor.action.revealDefinition' },
  { id: 'findReferences', label: 'Find All References', category: 'Navigation', keys: 'shift+f12', vscodeCommand: 'editor.action.goToReferences' },
  { id: 'renameSymbol', label: 'Rename Symbol (LSP)', category: 'Editor', keys: 'f2', vscodeCommand: 'editor.action.rename' },
  { id: 'navigateBack', label: 'Navigate Back', category: 'Navigation', keys: 'alt+arrowleft', vscodeCommand: 'workbench.action.navigateBack' },
  { id: 'newWindow', label: 'Open New Window', category: 'View', keys: 'ctrl+alt+n', vscodeCommand: 'workbench.action.newWindow' },
  { id: 'openEditorMenu', label: 'Open Editor Context Menu', category: 'Editor', keys: 'shift+f10', vscodeCommand: 'editor.action.showContextMenu' },
  { id: 'foldBlock', label: 'Fold Code Block', category: 'Editor', keys: 'ctrl+shift+[', vscodeCommand: 'editor.fold' },
  { id: 'unfoldBlock', label: 'Unfold Code Block', category: 'Editor', keys: 'ctrl+shift+]', vscodeCommand: 'editor.unfold' },
  { id: 'foldAll', label: 'Fold All Blocks', category: 'Editor', keys: 'ctrl+alt+[', vscodeCommand: 'editor.foldAll' },
  { id: 'unfoldAll', label: 'Unfold All Blocks', category: 'Editor', keys: 'ctrl+alt+]', vscodeCommand: 'editor.unfoldAll' },
  { id: 'reopenTab', label: 'Reopen Closed Tab', category: 'Files', keys: 'ctrl+shift+t', vscodeCommand: 'workbench.action.reopenClosedEditor' },
  { id: 'splitEditor', label: 'Split Editor Right', category: 'View', keys: 'ctrl+alt+\\', vscodeCommand: 'workbench.action.splitEditor' },
  { id: 'openGitProfile', label: 'Open Git & Profile', category: 'Git', keys: 'ctrl+shift+g', vscodeCommand: 'workbench.view.scm' },
  { id: 'openDocs', label: 'Open Documentation Hub', category: 'View', keys: 'ctrl+alt+d', vscodeCommand: 'mindforge.openDocs' },
  { id: 'openGraph', label: 'Open Project Graph', category: 'View', keys: 'ctrl+alt+g', vscodeCommand: 'mindforge.openGraph' },
];

export function normalizeKeyCombo(raw: string): string {
  const parts = raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/cmd\+|meta\+|command\+/g, 'ctrl+')
    .replace(/option\+/g, 'alt+')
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
      key = p === 'plus' ? '=' : p === 'minus' ? '-' : p === 'space' ? 'space' : p;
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

export function eventToKeyCombo(e: KeyboardEvent): string | null {
  const k = e.key;
  if (k === 'Control' || k === 'Shift' || k === 'Alt' || k === 'Meta') return null;
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');

  let normalizedKey = k.toLowerCase();
  if (e.altKey && /^Key[A-Z]$/.test(e.code)) {
    normalizedKey = e.code.slice(3).toLowerCase();
  } else if (e.altKey && /^Digit[0-9]$/.test(e.code)) {
    normalizedKey = e.code.slice(5);
  } else if (k === '?' || (e.shiftKey && e.code === 'Slash')) {
    normalizedKey = '?';
  } else if (e.code === 'Period' && !e.shiftKey && (e.ctrlKey || e.metaKey || e.altKey)) {
    normalizedKey = '.';
  } else if (e.code === 'Comma' && !e.shiftKey && (e.ctrlKey || e.metaKey || e.altKey)) {
    normalizedKey = ',';
  }
  if (normalizedKey === ' ') normalizedKey = 'space';
  else if (normalizedKey === '+') normalizedKey = '=';
  else if (normalizedKey === '_') normalizedKey = '-';

  if (mods.length === 0 && normalizedKey.length === 1) return null;
  return normalizeKeyCombo([...mods, normalizedKey].join('+'));
}

export function formatKeyComboDisplay(combo: string): string {
  if (!combo) return 'Unbound';
  return normalizeKeyCombo(combo)
    .split('+')
    .map((p) => {
      if (p === 'ctrl') return 'Ctrl';
      if (p === 'shift') return 'Shift';
      if (p === 'alt') return 'Alt';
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
