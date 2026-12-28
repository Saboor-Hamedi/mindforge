/**
 * @file src/features/terminal/TerminalHeaderBar.tsx
 * @description Header bar for InteractiveTerminal with session toggle, console/SQL tabs,
 * workspace metadata, running controls, split toggle, and window actions.
 */
import React from 'react';
import {
  Columns2,
  Database,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  Square,
  Table2,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import { DatabaseConnection, TerminalSessionConfig, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { RuntimeSessionState } from './terminalHelpers';

export interface TerminalHeaderBarProps {
  palette: ThemePalette;
  sessionsOpen: boolean;
  onToggleSessions: () => void;
  activeTab: 'console' | 'sql';
  onTabChange: (tab: 'console' | 'sql') => void;
  activeSession: TerminalSessionConfig;
  activeRuntime: RuntimeSessionState;
  sqlResultCount: number;
  totalSqlRows: number;
  displayCwd: string;
  displayBranch?: string;
  profileSummary: string;
  activeDatabase: DatabaseConnection | null;
  dialectColor: string;
  dialectLabel: string;
  dialectShortLabel: string;
  isRunningPython: boolean;
  onStopActive: () => void;
  nativePtyMode: boolean;
  splitSessionId: string | null;
  onToggleSplitTerminal: () => void;
  onAddSession: () => void;
  onClearSession: () => void;
  isMaximized: boolean;
  onToggleMaximized: () => void;
  onClose: () => void;
}

export const TerminalHeaderBar: React.FC<TerminalHeaderBarProps> = ({
  palette,
  sessionsOpen,
  onToggleSessions,
  activeTab,
  onTabChange,
  activeSession,
  activeRuntime,
  sqlResultCount,
  totalSqlRows,
  displayCwd,
  displayBranch,
  profileSummary,
  activeDatabase,
  dialectColor,
  dialectLabel,
  dialectShortLabel,
  isRunningPython,
  onStopActive,
  nativePtyMode,
  splitSessionId,
  onToggleSplitTerminal,
  onAddSession,
  onClearSession,
  isMaximized,
  onToggleMaximized,
  onClose,
}) => {
  return (
    <div
      className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 text-[11px] select-none"
      style={{
        backgroundColor: palette.sidebarBg,
        borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div className="flex min-w-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onToggleSessions}
          data-tooltip={sessionsOpen ? 'Hide sessions' : 'Show sessions'}
          className="mr-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: sessionsOpen ? hexWithAlpha(palette.text, 0.06) : 'transparent',
            color: sessionsOpen ? palette.text : palette.muted,
          }}
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onTabChange('console')}
          className="relative flex h-8 cursor-pointer items-center gap-1.5 px-2.5 font-medium transition-colors"
          style={{ color: activeTab === 'console' ? palette.text : palette.muted }}
        >
          <TerminalIcon
            className="h-3 w-3 opacity-80"
            style={{ color: activeTab === 'console' ? activeSession.color : palette.muted }}
          />
          <span className="truncate">{activeSession.name}</span>
          {activeTab === 'console' && (
            <span
              className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
              style={{ backgroundColor: activeSession.color }}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => onTabChange('sql')}
          className="relative flex h-8 cursor-pointer items-center gap-1.5 px-2.5 font-medium transition-colors"
          style={{ color: activeTab === 'sql' ? palette.text : palette.muted }}
        >
          <Table2
            className="h-3 w-3 opacity-80"
            style={{ color: activeTab === 'sql' ? palette.accent : palette.muted }}
          />
          <span>SQL</span>
          {sqlResultCount > 0 && (
            <span className="font-mono text-[10px] tabular-nums opacity-70">{totalSqlRows}</span>
          )}
          {activeTab === 'sql' && (
            <span
              className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
              style={{ backgroundColor: palette.accent }}
            />
          )}
        </button>

        <span
          className="mx-2 hidden h-3 w-px sm:inline"
          style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }}
        />
        <span
          className="hidden items-center gap-1.5 truncate font-mono text-[10.5px] sm:flex"
          style={{ color: hexWithAlpha(palette.muted, 0.85) }}
          title={profileSummary}
        >
          <span>{displayCwd}</span>
          {displayBranch && (
            <span style={{ color: palette.accent, opacity: 0.85 }}>({displayBranch})</span>
          )}
        </span>
        <span
          className="hidden items-center gap-1 pl-2 font-mono text-[10px] opacity-65 lg:flex"
          style={{ color: palette.muted }}
        >
          <Database className="h-2.5 w-2.5" style={{ color: dialectColor }} />
          <span>{activeDatabase ? dialectShortLabel : dialectLabel}</span>
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {!activeRuntime.running && activeRuntime.lastElapsedMs !== undefined && activeTab === 'console' && (
          <span
            className="mr-1 font-mono text-[10px] tabular-nums"
            style={{ color: activeRuntime.lastExitCode ? '#FB7185' : hexWithAlpha(palette.muted, 0.72) }}
          >
            {activeRuntime.lastExitCode ? `exit ${activeRuntime.lastExitCode} · ` : ''}
            {activeRuntime.lastElapsedMs < 1000
              ? `${activeRuntime.lastElapsedMs}ms`
              : `${(activeRuntime.lastElapsedMs / 1000).toFixed(1)}s`}
          </span>
        )}
        {(activeRuntime.running || isRunningPython) && (
          <button
            type="button"
            onClick={onStopActive}
            className="flex cursor-pointer items-center gap-1 rounded-[4px] px-2 py-0.5 text-[10.5px] font-medium text-rose-300 transition-colors hover:bg-rose-500/20"
            style={{ backgroundColor: 'rgba(244, 63, 94, 0.14)' }}
            title="Stop running command (Ctrl+C)"
          >
            <Loader2 className="h-2.5 w-2.5 animate-spin" />
            <Square className="h-2 w-2 fill-current" />
            <span>Stop</span>
          </button>
        )}
        {activeTab === 'console' && nativePtyMode && (
          <button
            type="button"
            onClick={onToggleSplitTerminal}
            data-tooltip={splitSessionId ? 'Close split terminal' : 'Split terminal'}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: splitSessionId ? palette.accent : palette.muted, opacity: splitSessionId ? 1 : 0.7 }}
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onAddSession}
          data-tooltip="New shell session"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        {activeTab === 'console' && (
          <button
            type="button"
            onClick={onClearSession}
            data-tooltip="Clear output (Ctrl+L)"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleMaximized}
          data-tooltip={isMaximized ? 'Restore height' : 'Maximize terminal'}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.muted }}
        >
          {isMaximized ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={onClose}
          data-tooltip="Close terminal (Ctrl+J)"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
