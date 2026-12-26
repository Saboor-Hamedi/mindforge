/**
 * @file src/features/editorActions/DebugButton.tsx
 * @description Standalone icon action button for launching the step-by-step Python debugger.
 * @structure feature: editorActions / utils / css
 * @calledBy src/features/editorActions/EditorActionBar.tsx
 * @collaborators
 *  - src/types.ts (ThemePalette)
 */
import React from 'react';
import { Bug } from 'lucide-react';
import { ThemePalette } from '../../types';

export interface DebugButtonProps {
  palette: ThemePalette;
  isDebugging: boolean;
  onDebug: () => void;
}

export const DebugButton: React.FC<DebugButtonProps> = ({ isDebugging, onDebug }) => (
  <button
    type="button"
    onClick={onDebug}
    data-tooltip="Step-by-step Python Debugger"
    data-shortcut="F5"
    aria-label="Debug Python file"
    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] opacity-75 transition-all hover:bg-amber-500/16 hover:opacity-100"
    style={{
      backgroundColor: isDebugging ? 'rgba(245, 158, 11, 0.2)' : 'transparent',
      color: '#fbbf24',
    }}
  >
    <Bug className="h-3.5 w-3.5" />
  </button>
);
