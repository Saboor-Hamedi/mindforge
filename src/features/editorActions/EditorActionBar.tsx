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
import { Download, Radio, Square } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DynamicMenuAction } from '../menus/dynamicMenuRegistry';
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
  dynamicActions?: DynamicMenuAction[];
  onDynamicAction?: (action: DynamicMenuAction) => void;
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
  dynamicActions,
  onDynamicAction,
  leading,
}) => (
  <div className="flex shrink-0 items-center justify-end gap-1">
    {leading}
    {dynamicActions && onDynamicAction && dynamicActions.map((action) => {
      const isLiveActive = action.kind === 'run-live' && action.shortLabel === 'Stop Live';
      const tone = isLiveActive ? '#34D399' : action.installed ? palette.accent : palette.muted;
      return (
        <button
          key={action.id}
          type="button"
          onClick={() => onDynamicAction(action)}
          data-tooltip={action.description}
          title={action.description}
          className="inline-flex h-[22px] shrink-0 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[10.5px] font-medium transition-all duration-150 hover:opacity-100 active:scale-[0.96]"
          style={{
            color: tone,
            backgroundColor: hexWithAlpha(tone, action.installed ? 0.14 : 0.08),
            border: `1px solid ${hexWithAlpha(tone, action.installed ? 0.34 : 0.22)}`,
          }}
        >
          {isLiveActive ? (
            <Square className="h-2.5 w-2.5 shrink-0 fill-current" />
          ) : action.kind === 'run-live' ? (
            <Radio className="h-3 w-3 shrink-0" />
          ) : (
            <Download className="h-2.5 w-2.5 shrink-0" />
          )}
          <span className="leading-none">{action.shortLabel}</span>
        </button>
      );
    })}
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
