/**
 * @file src/features/editor/cm6/largeFileGuard.ts
 * @description Classifies editor files into `normal`, `large`, or `huge` performance profiles
 * so 10k+ line files stay fluid with instant typing and scrolling (no main-thread jank).
 */

export type EditorPerfTier = 'normal' | 'large' | 'huge';

export interface EditorPerfProfile {
  tier: EditorPerfTier;
  enableInlineMarkup: boolean;
  enableIndentGuides: boolean;
  enableDimInactive: boolean;
  enableLiveDiagnostics: boolean;
  enableMergeConflictLens: boolean;
}

export const LARGE_FILE_LINES = 5000;
export const LARGE_FILE_BYTES = 300_000;
export const HUGE_FILE_LINES = 25000;
export const HUGE_FILE_BYTES = 2_000_000;

export function getEditorPerfProfile(content: string): EditorPerfProfile {
  const bytes = content.length;
  let lines = 1;
  // Fast newline count without allocating a giant split() array
  for (let i = 0; i < bytes; i++) {
    if (content.charCodeAt(i) === 10) {
      lines++;
      if (lines > HUGE_FILE_LINES) break;
    }
  }

  if (bytes > HUGE_FILE_BYTES || lines > HUGE_FILE_LINES) {
    return {
      tier: 'huge',
      enableInlineMarkup: false,
      enableIndentGuides: false,
      enableDimInactive: false,
      enableLiveDiagnostics: false,
      enableMergeConflictLens: false,
    };
  }

  if (bytes > LARGE_FILE_BYTES || lines > LARGE_FILE_LINES) {
    return {
      tier: 'large',
      enableInlineMarkup: false,
      enableIndentGuides: false,
      enableDimInactive: false,
      enableLiveDiagnostics: true,
      enableMergeConflictLens: true,
    };
  }

  return {
    tier: 'normal',
    enableInlineMarkup: true,
    enableIndentGuides: true,
    enableDimInactive: true,
    enableLiveDiagnostics: true,
    enableMergeConflictLens: true,
  };
}
