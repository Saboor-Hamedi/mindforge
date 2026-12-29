/**
 * @file src/features/editorActions/FormatButton.tsx
 * @description Standalone icon action button for formatting Python or SQL files.
 * @structure feature: editorActions / utils / css
 * @calledBy src/features/editorActions/EditorActionBar.tsx
 * @collaborators
 *  - src/types.ts (ThemePalette)
 */
import React from 'react';
import { RefreshCw } from 'lucide-react';
import { ThemePalette } from '../../types';

export interface FormatButtonProps {
  palette: ThemePalette;
  onFormat: () => void;
}

export const FormatButton: React.FC<FormatButtonProps> = ({ palette, onFormat }) => (
  <button
    type="button"
    onClick={onFormat}
    data-tooltip="Format file (Ctrl+Alt+L)"
    data-shortcut-action="formatDocument"
    data-shortcut="Ctrl+Alt+L"
    aria-label="Format file"
    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] opacity-65 transition-all hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
    style={{ color: palette.muted }}
  >
    <RefreshCw className="h-3.5 w-3.5" />
  </button>
);
