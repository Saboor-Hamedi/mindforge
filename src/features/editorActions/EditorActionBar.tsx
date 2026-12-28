/**
 * @file src/features/editorActions/EditorActionBar.tsx
 * @description Unified, fluid action bar combining Format, History, Debug, and Run
 * buttons directly under the breadcrumb row without overlapping the minimap.
 * @structure feature: editorActions / utils / css
 * @calledBy src/components/CodeEditor.tsx
 * @collaborators
 *  - src/features/editorActions/FormatButton.tsx
 *  - src/features/editorActions/HistoryButton.tsx
 *  - src/features/editorActions/DebugButton.tsx
 *  - src/features/editorActions/RunButton.tsx
 */
import React from 'react';
import { ThemePalette } from '../../types';
import { FormatButton } from './FormatButton';
import { HistoryButton } from './HistoryButton';
import { DebugButton } from './DebugButton';
import { RunButton } from './RunButton';

export interface EditorActionBarProps {
  palette: ThemePalette;
  canFormat: boolean;
  onFormat?: () => void;
  canShowHistory: boolean;
  historyOpen: boolean;
  onToggleHistory?: () => void;
  canDebug: boolean;
  isDebugging: boolean;
  onDebug?: () => void;
  canRun: boolean;
  isSqlFile: boolean;
  isPythonFile: boolean;
  isHtmlFile?: boolean;
  onRun?: () => void;
  leading?: React.ReactNode;
}

export const EditorActionBar: React.FC<EditorActionBarProps> = ({
  palette,
  canFormat,
  onFormat,
  canShowHistory,
  historyOpen,
  onToggleHistory,
  canDebug,
  isDebugging,
  onDebug,
  canRun,
  isSqlFile,
  isPythonFile,
  isHtmlFile = false,
  onRun,
  leading,
}) => (
  <div className="flex shrink-0 items-center justify-end gap-1">
    {leading}
    {canFormat && onFormat && <FormatButton palette={palette} onFormat={onFormat} />}
    {canShowHistory && onToggleHistory && (
      <HistoryButton
        palette={palette}
        active={historyOpen}
        onToggleHistory={onToggleHistory}
      />
    )}
    {canDebug && onDebug && (
      <DebugButton palette={palette} isDebugging={isDebugging} onDebug={onDebug} />
    )}
    {canRun && onRun && (
      <RunButton
        palette={palette}
        isSqlFile={isSqlFile}
        isPythonFile={isPythonFile}
        isHtmlFile={isHtmlFile}
        onRun={onRun}
      />
    )}
  </div>
);
