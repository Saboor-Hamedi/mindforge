/**
 * @file src/features/terminal/TerminalHeaderBar.tsx
 * @description Header bar for InteractiveTerminal with session toggle, console/SQL tabs,
 * shell profile badge, workspace metadata, running controls, VS Code-style profile
 * launcher split-button (+ ▾), split toggle, and window actions.
 */
import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  Columns2,
  Database,
  Eraser,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  Search,
  Square,
  Table2,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  DatabaseConnection,
  TerminalSessionConfig,
  TerminalShellProfile,
  ThemePalette,
} from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { RuntimeSessionState } from './terminalHelpers';
import { getShellBadge } from './terminalProfiles';
import { TerminalProfileMenu } from './TerminalProfileMenu';

export interface TerminalHeaderBarProps {
  palette: ThemePalette;
  sessionsOpen: boolean;
  onToggleSessions: () => void;
  activeTab: 'console' | 'sql';
  onTabChange: (tab: 'console' | 'sql') => void;
  activeSession: TerminalSessionConfig;
  activeProfileId?: string;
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
  profiles: TerminalShellProfile[];
  defaultProfile: TerminalShellProfile | null;
  savedDefaultProfileId: string | null;
  onAddDefaultSession: () => void;
  onLaunchProfile: (profile: TerminalShellProfile) => void;
  onSetDefaultProfile: (profile: TerminalShellProfile) => void;
  onResetDefaultProfile: () => void;
  onResetActiveProfileClean: () => void;
  onRefreshProfiles: () => void;
  onNewSqlSession: () => void;
  onOpenTerminalSettings?: () => void;
  onOpenSearch: () => void;
  onClearSession: () => void;
  onKillAllTerminals: () => void;
  sessionCount: number;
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
  activeProfileId,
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
  profiles,
  defaultProfile,
  savedDefaultProfileId,
  onAddDefaultSession,
  onLaunchProfile,
  onSetDefaultProfile,
  onResetDefaultProfile,
  onResetActiveProfileClean,
  onRefreshProfiles,
  onNewSqlSession,
  onOpenTerminalSettings,
  onOpenSearch,
  onClearSession,
  onKillAllTerminals,
  sessionCount,
  isMaximized,
  onToggleMaximized,
  onClose,
}) => {
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [menuAnchorRect, setMenuAnchorRect] = useState<DOMRect | null>(null);
  const chevronBtnRef = useRef<HTMLButtonElement | null>(null);

  const shellBadge = getShellBadge(activeProfileId || activeSession.profileId || activeSession.shell);

  const toggleProfileMenu = () => {
    if (profileMenuOpen) {
      setProfileMenuOpen(false);
      return;
    }
    const rect = chevronBtnRef.current?.getBoundingClientRect() ?? null;
    setMenuAnchorRect(rect);
    setProfileMenuOpen(true);
  };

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
          <span
            className="rounded px-1 py-px font-mono text-[9px] font-semibold"
            style={{
              backgroundColor: hexWithAlpha(shellBadge.color, 0.14),
              color: shellBadge.color,
            }}
          >
            {shellBadge.short}
          </span>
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

        {/* VS Code-style New Terminal (+ ▾) Profile Split Button */}
        <div
          className="flex items-center rounded-[4px]"
          style={{
            backgroundColor: profileMenuOpen ? hexWithAlpha(palette.text, 0.08) : 'transparent',
          }}
        >
          <button
            type="button"
            onClick={onAddDefaultSession}
            data-tooltip={`New ${defaultProfile?.name ?? 'Terminal'}`}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-l-[4px] opacity-75 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            ref={chevronBtnRef}
            type="button"
            onClick={toggleProfileMenu}
            data-tooltip="Launch Profile / Set Default Profile"
            className="flex h-6 w-4 cursor-pointer items-center justify-center rounded-r-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: profileMenuOpen ? palette.accent : palette.muted }}
          >
            <ChevronDown className="h-3 w-3" />
          </button>
        </div>

        {activeTab === 'console' && nativePtyMode && (
          <button
            type="button"
            onClick={onOpenSearch}
            data-tooltip="Find in terminal (Ctrl+F)"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <Search className="h-3 w-3" />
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
        {activeTab === 'console' && (
          <button
            type="button"
            onClick={onClearSession}
            data-tooltip="Clear output (Ctrl+L)"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <Eraser className="h-3 w-3" />
          </button>
        )}
        <button
          type="button"
          onClick={onKillAllTerminals}
          data-tooltip={`Kill all terminals (${sessionCount})`}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-rose-500/15 hover:text-rose-400 hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Trash2 className="h-3 w-3" />
        </button>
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
          data-tooltip="Hide terminal (Ctrl+J — keeps running in background)"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <TerminalProfileMenu
        open={profileMenuOpen}
        anchorRect={menuAnchorRect}
        palette={palette}
        profiles={profiles}
        defaultProfileId={defaultProfile?.id ?? null}
        savedDefaultProfileId={savedDefaultProfileId}
        nativePtyMode={nativePtyMode}
        onClose={() => setProfileMenuOpen(false)}
        onLaunchProfile={onLaunchProfile}
        onSetDefaultProfile={onSetDefaultProfile}
        onResetDefaultProfile={onResetDefaultProfile}
        onResetActiveProfileClean={onResetActiveProfileClean}
        onRefreshProfiles={onRefreshProfiles}
        onSplitDefault={onToggleSplitTerminal}
        onNewSqlSession={onNewSqlSession}
        onOpenTerminalSettings={onOpenTerminalSettings}
      />
    </div>
  );
};
