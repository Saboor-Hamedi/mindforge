/**
 * @file src/features/editorActions/RunButton.tsx
 * @description Standalone icon action button for executing Python, JavaScript, or SQL files.
 * @structure feature: editorActions / utils / css
 * @calledBy src/features/editorActions/EditorActionBar.tsx
 * @collaborators
 *  - src/types.ts (ThemePalette)
 */
import React from 'react';
import { Play } from 'lucide-react';
import { ThemePalette } from '../../types';

export interface RunButtonProps {
  palette: ThemePalette;
  isSqlFile: boolean;
  isPythonFile: boolean;
  onRun: () => void;
}

export const RunButton: React.FC<RunButtonProps> = ({
  palette,
  isSqlFile,
  isPythonFile,
  onRun,
}) => (
  <button
    type="button"
    onClick={onRun}
    data-tooltip={
      isSqlFile
        ? 'Run SQL query (Ctrl+Enter runs selection or statement at cursor)'
        : isPythonFile
          ? 'Run Python file (F5)'
          : 'Run file (Ctrl+Enter)'
    }
    data-shortcut-action={isSqlFile ? 'runSql' : 'runFile'}
    data-shortcut={isSqlFile ? 'Ctrl+Enter' : 'F5'}
    aria-label="Run file"
    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] transition-all hover:bg-white/10"
    style={{ color: palette.accent }}
  >
    <Play className="h-3.5 w-3.5 fill-current" />
  </button>
);
