/**
 * @file src/features/terminal/TerminalProfileMenu.tsx
 * @description VS Code-style Terminal Profile Picker dropdown:
 * lists all auto-detected shells (PowerShell 7, Windows PowerShell, Git Bash,
 * Command Prompt, WSL, Zsh, Bash, Fish, Nushell), lets the user launch any
 * profile, set/reset the Default Profile, reset the active shell with a clean
 * profile (-NoProfile / --norc), refresh detected shells, or open SQL console.
 */
import React from 'react';
import {
  Check,
  Columns2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Table2,
  Terminal as TerminalIcon,
} from 'lucide-react';
import { TerminalShellProfile, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DropdownContainer } from '../../components/ui';
import { getShellBadge } from './terminalProfiles';

interface TerminalProfileMenuProps {
  open: boolean;
  anchorRect: DOMRect | null;
  palette: ThemePalette;
  profiles: TerminalShellProfile[];
  defaultProfileId: string | null;
  savedDefaultProfileId: string | null;
  nativePtyMode: boolean;
  onClose: () => void;
  onLaunchProfile: (profile: TerminalShellProfile) => void;
  onSetDefaultProfile: (profile: TerminalShellProfile) => void;
  onResetDefaultProfile: () => void;
  onResetActiveProfileClean: () => void;
  onRefreshProfiles: () => void;
  onSplitDefault: () => void;
  onNewSqlSession: () => void;
  onOpenTerminalSettings?: () => void;
}

export const TerminalProfileMenu: React.FC<TerminalProfileMenuProps> = ({
  open,
  anchorRect,
  palette,
  profiles,
  defaultProfileId,
  savedDefaultProfileId,
  nativePtyMode,
  onClose,
  onLaunchProfile,
  onSetDefaultProfile,
  onResetDefaultProfile,
  onResetActiveProfileClean,
  onRefreshProfiles,
  onSplitDefault,
  onNewSqlSession,
  onOpenTerminalSettings,
}) => {
  if (!open || !anchorRect) return null;

  const menuWidth = 264;
  const x = Math.max(8, Math.min(anchorRect.right - menuWidth, window.innerWidth - menuWidth - 8));
  const y = Math.min(anchorRect.bottom + 4, window.innerHeight - 360);

  return (
    <DropdownContainer
      open={open}
      palette={palette}
      point={{ x, y }}
      width={menuWidth}
      bodyClassName="p-1.5"
      onClose={onClose}
    >
      <div
        className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold tracking-wider uppercase"
        style={{ color: palette.muted }}
      >
        <span>Launch Profile</span>
        <button
          type="button"
          onClick={() => {
            onRefreshProfiles();
          }}
          title="Re-scan installed shells"
          className="flex h-4 w-4 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover-strong)]"
          style={{ color: palette.muted }}
        >
          <RefreshCw className="h-2.5 w-2.5" />
        </button>
      </div>

      <div className="max-h-56 space-y-0.5 overflow-y-auto py-0.5">
        {profiles.map((prof) => {
          const badge = getShellBadge(prof.id);
          const isDefault = prof.id === defaultProfileId;
          return (
            <div
              key={prof.id}
              className="group flex items-center justify-between gap-1 rounded-[5px] px-1.5 py-1 transition-colors hover:bg-[var(--mf-hover)]"
            >
              <button
                type="button"
                onClick={() => {
                  onLaunchProfile(prof);
                  onClose();
                }}
                title={`${prof.name}\n${prof.path}`}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
              >
                <span
                  className="inline-flex h-4 min-w-[28px] shrink-0 items-center justify-center rounded px-1 font-mono text-[9.5px] font-semibold"
                  style={{
                    backgroundColor: hexWithAlpha(badge.color, 0.16),
                    color: badge.color,
                  }}
                >
                  {badge.short}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[11.5px] font-medium" style={{ color: palette.text }}>
                      {prof.name}
                    </span>
                    {isDefault && (
                      <span
                        className="shrink-0 rounded px-1 py-px text-[9px] font-semibold"
                        style={{
                          backgroundColor: hexWithAlpha(palette.accent, 0.16),
                          color: palette.accent,
                        }}
                      >
                        Default
                      </span>
                    )}
                  </div>
                  <div
                    className="truncate font-mono text-[9.5px] opacity-60"
                    style={{ color: palette.muted }}
                  >
                    {prof.path}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSetDefaultProfile(prof);
                }}
                title={isDefault ? 'Current default profile' : `Set ${prof.name} as default profile`}
                className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded transition-all hover:bg-[var(--mf-hover-strong)] ${
                  isDefault ? 'opacity-100' : 'opacity-0 group-hover:opacity-80 hover:!opacity-100'
                }`}
                style={{ color: isDefault ? palette.accent : palette.muted }}
              >
                {isDefault ? <Check className="h-3 w-3" /> : <Star className="h-3 w-3" />}
              </button>
            </div>
          );
        })}
      </div>

      <div
        className="my-1 h-px"
        style={{ backgroundColor: hexWithAlpha(palette.border, 0.3) }}
      />

      <div className="space-y-0.5 text-[11.5px]">
        {nativePtyMode && (
          <button
            type="button"
            onClick={() => {
              onSplitDefault();
              onClose();
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.text }}
          >
            <Columns2 className="h-3.5 w-3.5 opacity-75" style={{ color: palette.muted }} />
            <span>Split Terminal</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onNewSqlSession();
            onClose();
          }}
          className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.text }}
        >
          <Table2 className="h-3.5 w-3.5 opacity-75" style={{ color: '#F472B6' }} />
          <span>New SQL Console</span>
        </button>

        {nativePtyMode && (
          <button
            type="button"
            onClick={() => {
              onResetActiveProfileClean();
              onClose();
            }}
            title="Restart active terminal without rc/profile scripts (-NoProfile / --norc)"
            className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.text }}
          >
            <Sparkles className="h-3.5 w-3.5 opacity-80" style={{ color: palette.accent }} />
            <span>Reset Active Profile (Clean Shell)</span>
          </button>
        )}

        {savedDefaultProfileId && (
          <button
            type="button"
            onClick={() => {
              onResetDefaultProfile();
              onClose();
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            <RotateCcw className="h-3.5 w-3.5 opacity-75" />
            <span>Reset Default Profile (Auto)</span>
          </button>
        )}

        {onOpenTerminalSettings && (
          <>
            <div
              className="my-1 h-px"
              style={{ backgroundColor: hexWithAlpha(palette.border, 0.3) }}
            />
            <button
              type="button"
              onClick={() => {
                onOpenTerminalSettings();
                onClose();
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: palette.text }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 opacity-75" style={{ color: palette.muted }} />
              <span>Terminal Settings…</span>
            </button>
          </>
        )}

        {profiles.length === 0 && (
          <div className="flex items-center gap-2 px-2 py-1 text-[11px]" style={{ color: palette.muted }}>
            <TerminalIcon className="h-3 w-3" />
            <span>Detecting shells…</span>
          </div>
        )}
      </div>
    </DropdownContainer>
  );
};
