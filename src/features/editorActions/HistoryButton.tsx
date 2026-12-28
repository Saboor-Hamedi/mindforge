/**
 * @file src/features/editorActions/HistoryButton.tsx
 * @description Standalone icon action button for toggling file snapshot history and inline diff.
 * @structure feature: editorActions / utils / css
 * @calledBy src/features/editorActions/EditorActionBar.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React from 'react';
import { History } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface HistoryButtonProps {
  palette: ThemePalette;
  active: boolean;
  onToggleHistory: () => void;
}

export const HistoryButton: React.FC<HistoryButtonProps> = ({
  palette,
  active,
  onToggleHistory,
}) => (
  <button
    type="button"
    onClick={onToggleHistory}
    data-tooltip="Code History & Inline Diff"
    data-shortcut="Alt+J / K"
    aria-label="File History"
    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] transition-all hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
    style={{
      backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
      color: active ? palette.accent : palette.muted,
      opacity: active ? 1 : 0.65,
    }}
  >
    <History className="h-3.5 w-3.5" />
  </button>
);
