/**
 * @file src/features/terminal/TerminalHeaderBar.tsx
 * @description Header bar for InteractiveTerminal with session toggle, active terminal tab,
 * shell profile badge, workspace metadata, running controls, VS Code-style profile
 * launcher split-button (+ ▾), split toggle, and window actions.
 */
import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Bug,
  ChevronDown,
  Columns2,
  Eraser,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  Search,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  TerminalSessionConfig,
  TerminalShellProfile,
  ThemePalette,
} from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MenuContainer, MenuEntry } from '../../components/ui';
import {
  RuntimeSessionState,
  TerminalHeaderTabsVisibility,
  TerminalPanelTab,
} from './terminalHelpers';
import { TerminalProfileMenu } from './TerminalProfileMenu';

export interface TerminalHeaderBarProps {
  palette: ThemePalette;
  sessionsOpen: boolean;
  onToggleSessions: () => void;
  activeSession: TerminalSessionConfig;
  activeProfileId?: string;
  activeRuntime: RuntimeSessionState;
  profileSummary: string;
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
  onOpenTerminalSettings?: () => void;
  onOpenSearch: () => void;
  onClearSession: () => void;
  onKillAllTerminals: () => void;
  sessionCount: number;
  isMaximized: boolean;
  onToggleMaximized: () => void;
  onClose: () => void;
  activeTab?: TerminalPanelTab;
  onSelectTab?: (tab: TerminalPanelTab) => void;
  visibleTabs?: TerminalHeaderTabsVisibility;
  onToggleHeaderTab?: (tab: TerminalPanelTab) => void;
  problemCount?: number;
}

export const TerminalHeaderBar: React.FC<TerminalHeaderBarProps> = ({
  palette,
  sessionsOpen,
  onToggleSessions,
  activeSession,
  activeProfileId: _activeProfileId,
  activeRuntime,
  profileSummary,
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
  onOpenTerminalSettings,
  onOpenSearch,
  onClearSession,
  onKillAllTerminals,
  sessionCount,
  isMaximized,
  onToggleMaximized,
  onClose,
  activeTab = 'terminal',
  onSelectTab,
  visibleTabs = { terminal: true, problems: true, debug: true },
  onToggleHeaderTab,
  problemCount = 0,
}) => {
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [tabsMenuOpen, setTabsMenuOpen] = useState(false);
  const [tabsMenuPoint, setTabsMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const chevronBtnRef = useRef<HTMLButtonElement | null>(null);

  const tabsMenuItems: MenuEntry[] = [
    { kind: 'label', id: 'panel-tabs-label', label: 'Panel Tabs' },
    {
      id: 'toggle-terminal',
      label: 'Terminal',
      icon: <TerminalIcon className="h-3.5 w-3.5" />,
      checked: visibleTabs.terminal,
      onSelect: () => onToggleHeaderTab?.('terminal'),
    },
    {
      id: 'toggle-problems',
      label: 'Problems',
      icon: <AlertCircle className="h-3.5 w-3.5" />,
      checked: visibleTabs.problems,
      onSelect: () => onToggleHeaderTab?.('problems'),
    },
    {
      id: 'toggle-debug',
      label: 'Debug',
      icon: <Bug className="h-3.5 w-3.5" />,
      checked: visibleTabs.debug,
      onSelect: () => onToggleHeaderTab?.('debug'),
    },
  ];

  const toggleProfileMenu = () => {
    setProfileMenuOpen((prev) => !prev);
  };

  return (
    <div
      ref={headerRef}
      className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 text-[11px] select-none"
      onContextMenu={(e) => {
        if (!onToggleHeaderTab) return;
        e.preventDefault();
        setTabsMenuPoint({ x: e.clientX, y: e.clientY });
        setTabsMenuOpen(true);
      }}
      style={{
        backgroundColor: palette.sidebarBg,
        borderTop: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
        borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div className="flex min-w-0 items-center gap-0.5">
        {/* Sessions toggle button — only relevant on the Terminal tab */}
        {activeTab === 'terminal' && (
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
        )}

        {visibleTabs.terminal && (
          <button
            type="button"
            onClick={() => onSelectTab?.('terminal')}
            className="relative flex h-8 cursor-pointer items-center gap-1.5 px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: activeTab === 'terminal' ? palette.text : palette.muted }}
            title={profileSummary}
          >
            <TerminalIcon
              className="h-3 w-3 shrink-0 opacity-80"
              style={{ color: activeSession.color }}
            />
            <span className="truncate">Terminal</span>
            {activeTab === 'terminal' && (
              <span
                className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                style={{ backgroundColor: activeSession.color }}
              />
            )}
          </button>
        )}

        {onSelectTab && visibleTabs.problems && (
          <button
            type="button"
            onClick={() => onSelectTab('problems')}
            className="relative flex h-8 cursor-pointer items-center gap-1.5 px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: activeTab === 'problems' ? palette.text : palette.muted }}
          >
            <AlertCircle className="h-3 w-3 shrink-0 opacity-80" />
            <span>Problems</span>
            {problemCount > 0 && (
              <span
                className="rounded-full px-1.5 py-0 font-mono text-[9.5px] leading-[15px] tabular-nums"
                style={{
                  backgroundColor: hexWithAlpha('#FBBF24', 0.18),
                  color: '#FBBF24',
                }}
              >
                {problemCount}
              </span>
            )}
            {activeTab === 'problems' && (
              <span
                className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                style={{ backgroundColor: palette.accent }}
              />
            )}
          </button>
        )}

        {onSelectTab && visibleTabs.debug && (
          <button
            type="button"
            onClick={() => onSelectTab('debug')}
            className="relative flex h-8 cursor-pointer items-center gap-1.5 px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: activeTab === 'debug' ? palette.text : palette.muted }}
          >
            <Bug className="h-3 w-3 shrink-0 opacity-80" />
            <span>Debug</span>
            {activeTab === 'debug' && (
              <span
                className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                style={{ backgroundColor: palette.accent }}
              />
            )}
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {!activeRuntime.running && activeRuntime.lastElapsedMs !== undefined && (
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

        <button
          type="button"
          onClick={onOpenSearch}
          data-tooltip="Find in terminal (Ctrl+F)"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Search className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onToggleSplitTerminal}
          data-tooltip={splitSessionId ? 'Close split terminal' : 'Split terminal'}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: splitSessionId ? palette.accent : palette.muted, opacity: splitSessionId ? 1 : 0.7 }}
        >
          <Columns2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClearSession}
          data-tooltip="Clear output (Ctrl+L)"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Eraser className="h-3 w-3" />
        </button>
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

      <MenuContainer
        open={tabsMenuOpen}
        point={tabsMenuPoint}
        palette={palette}
        width={184}
        items={tabsMenuItems}
        onClose={() => {
          setTabsMenuOpen(false);
          setTabsMenuPoint(null);
        }}
      />

      <TerminalProfileMenu
        open={profileMenuOpen}
        anchorRef={chevronBtnRef}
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
        onOpenTerminalSettings={onOpenTerminalSettings}
      />
    </div>
  );
};
