/**
 * @file src/features/inputSearch/utils/searchUtils.ts
 * @description Pure helpers for validating search regexes, counting matches,
 * and resolving customizable keybindings for the InputSearch bar.
 */
import type { IdeKeybinding, KeybindingActionId } from '../../../types';
import { formatKeyComboDisplay, normalizeKeyCombo } from '../../../utils/vscodeImport';

export interface SearchShortcuts {
  findInFileCombo: string;
  closeCombo: string;
  nextCombo: string;
  prevCombo: string;
  replaceCombo: string;
  closeLabel: string;
  nextLabel: string;
  prevLabel: string;
  replaceLabel: string;
}

export function resolveSearchShortcuts(keybindings?: IdeKeybinding[]): SearchShortcuts {
  const findCombo = (id: KeybindingActionId, fallback: string) => {
    const kb = keybindings?.find((k) => k.id === id);
    return normalizeKeyCombo(kb?.keys ?? fallback);
  };
  const findInFileCombo = findCombo('findInFile', 'ctrl+f');
  const closeCombo = findCombo('closeFindBar', 'escape');
  const nextCombo = findCombo('findNext', 'f3');
  const prevCombo = findCombo('findPrev', 'shift+f3');
  const replaceCombo = findCombo('replaceInFile', 'ctrl+h');
  return {
    findInFileCombo,
    closeCombo,
    nextCombo,
    prevCombo,
    replaceCombo,
    closeLabel: formatKeyComboDisplay(closeCombo || 'escape'),
    nextLabel: formatKeyComboDisplay(nextCombo || 'f3'),
    prevLabel: formatKeyComboDisplay(prevCombo || 'shift+f3'),
    replaceLabel: formatKeyComboDisplay(replaceCombo || 'ctrl+h'),
  };
}

export function validateSearchRegex(pattern: string, caseSensitive: boolean): string | null {
  if (!pattern) return null;
  try {
    new RegExp(pattern, caseSensitive ? 'g' : 'gi');
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Invalid regex';
  }
}

export function formatMatchCounter(
  hasNeedle: boolean,
  matchCount: number,
  activeMatchIdx: number,
  regexError: string | null
): string {
  if (!hasNeedle) return '';
  if (regexError) return 'err';
  if (matchCount <= 0) return '0/0';
  return `${Math.min(activeMatchIdx + 1, matchCount)}/${matchCount}`;
}
