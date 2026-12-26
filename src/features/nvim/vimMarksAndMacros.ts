/**
 * @file src/features/nvim/vimMarksAndMacros.ts
 * @description Pure helpers for Neovim buffer marks (`m<a-z>`, `'<a-z>`, `` `<a-z> ``, `''`)
 * and macro recording/playback (`q<a-z>`, `@<a-z>`, `@@`).
 * @calledBy src/utils/vimEngine.ts
 */

export interface VimMarkAndMacroState {
  marks: Record<string, number>;
  lastJumpCursor: number | null;
  recordingMacro: string | null;
  macros: Record<string, string[]>;
  lastMacroReg: string | null;
}

export function createInitialMarkMacroState(): VimMarkAndMacroState {
  return {
    marks: {},
    lastJumpCursor: null,
    recordingMacro: null,
    macros: {},
    lastMacroReg: null,
  };
}

/** Check if a single character is a valid lowercase Neovim register/mark name (`a`-`z`). */
export function isLowerAlphaRegister(ch: string): boolean {
  return ch.length === 1 && ch >= 'a' && ch <= 'z';
}

/** Find the first non-whitespace offset on the line containing `offset` (used by `'<mark>`). */
export function firstNonBlankOnLine(text: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const lineStart = clamped === 0 ? 0 : text.lastIndexOf('\n', clamped - 1) + 1;
  const lineEndIdx = text.indexOf('\n', clamped);
  const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
  let i = lineStart;
  while (i < lineEnd && (text[i] === ' ' || text[i] === '\t')) i++;
  return i;
}
