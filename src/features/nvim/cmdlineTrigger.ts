/**
 * @file src/features/nvim/cmdlineTrigger.ts
 * @description Pure predicate determining when pressing `:` (`Shift+;`) should open
 * the Neovim bottom command-line popup (`NvimCmdlinePopup`).
 *
 * Allows opening `:` from non-editable surfaces across the IDE—including the Agent panel
 * transcript/header and the Explorer/Git/Search sidebar—while never hijacking `:` inside
 * text inputs, the Agent composer textarea, terminal sessions, or CodeMirror buffers
 * (where Vim Normal mode handles `:` itself).
 */

export interface ColonTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
  getAttribute?: (name: string) => string | null;
}

export interface ColonKeyEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

const NON_CMDLINE_ANCESTOR_SELECTOR =
  '.cm-editor, .xterm, [data-command-dock="true"], [data-keybinding-recorder="true"]';

/**
 * Returns `true` when an unmodified `:` keydown should open the Neovim `:` command line.
 */
export function shouldOpenCmdlineOnColon(
  e: ColonKeyEventLike,
  target: ColonTargetLike | null
): boolean {
  if (e.key !== ':' || e.ctrlKey || e.metaKey || e.altKey) return false;
  if (!target) return true;
  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
  if (target.isContentEditable) return false;
  if (target.getAttribute?.('data-editor-input') === 'true') return false;
  if (target.closest?.(NON_CMDLINE_ANCESTOR_SELECTOR)) return false;
  return true;
}
