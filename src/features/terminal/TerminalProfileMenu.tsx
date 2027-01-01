/**
 * @file src/features/terminal/TerminalProfileMenu.tsx
 * @description VS Code-style Terminal Profile Picker dropdown:
 * lists all auto-detected shells (PowerShell 7, Windows PowerShell, Git Bash,
 * Command Prompt, WSL, Zsh, Bash, Fish, Nushell), lets the user launch any
 * profile, set/reset the Default Profile, reset the active shell with a clean
 * profile (-NoProfile / --norc), or refresh detected shells.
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
  Terminal as TerminalIcon,
} from 'lucide-react';
import { TerminalShellProfile, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DropdownContainer } from '../../components/ui';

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
      className="rounded-[12px]"
      bodyClassName="p-1"
      onClose={onClose}
    >
      <div
        className="flex items-center justify-between px-2.5 pt-1.5 pb-1 text-[10.5px] font-medium"
        style={{ color: hexWithAlpha(palette.muted, 0.78) }}
      >
        <span>Launch Profile</span>
        <button
          type="button"
          onClick={() => {
            onRefreshProfiles();
          }}
          title="Re-scan installed shells"
          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--mf-hover-strong)]"
          style={{ color: palette.muted }}
        >
          <RefreshCw className="h-3 w-3" />
        </button>
      </div>

      <div className="max-h-56 space-y-px overflow-y-auto py-0.5">
        {profiles.map((prof) => {
          const isDefault = prof.id === defaultProfileId;
          return (
            <div
              key={prof.id}
              className="mf-menu-row group flex min-h-[30px] items-center justify-between gap-1.5 rounded-[7px] px-2 py-1"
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
                <TerminalIcon
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: isDefault ? palette.text : hexWithAlpha(palette.muted, 0.8) }}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                    {prof.name}
                  </div>
                  <div
                    className="truncate font-mono text-[9.5px] opacity-55"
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
                className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] transition-all hover:bg-[var(--mf-hover-strong)] ${
                  isDefault ? 'opacity-100' : 'opacity-0 group-hover:opacity-80 hover:!opacity-100'
                }`}
                style={{ color: isDefault ? palette.accent : palette.muted }}
              >
                {isDefault ? <Check className="h-3 w-3" strokeWidth={2.4} /> : <Star className="h-3 w-3" />}
              </button>
            </div>
          );
        })}
      </div>

      <div
        className="mx-1.5 my-1 h-px"
        style={{ backgroundColor: palette.isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.075)' }}
      />

      <div className="space-y-px text-[12px] font-medium">
        {nativePtyMode && (
          <button
            type="button"
            onClick={() => {
              onSplitDefault();
              onClose();
            }}
            className="mf-menu-row flex min-h-[29px] w-full cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 py-1 text-left"
            style={{ color: hexWithAlpha(palette.text, 0.9) }}
          >
            <Columns2 className="h-3.5 w-3.5" style={{ color: hexWithAlpha(palette.muted, 0.88) }} />
            <span>Split Terminal</span>
          </button>
        )}

        {nativePtyMode && (
          <button
            type="button"
            onClick={() => {
              onResetActiveProfileClean();
              onClose();
            }}
            title="Restart active terminal without rc/profile scripts (-NoProfile / --norc)"
            className="mf-menu-row flex min-h-[29px] w-full cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 py-1 text-left"
            style={{ color: hexWithAlpha(palette.text, 0.9) }}
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: palette.accent }} />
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
            className="mf-menu-row flex min-h-[29px] w-full cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 py-1 text-left"
            style={{ color: palette.muted }}
          >
            <RotateCcw className="h-3.5 w-3.5 opacity-80" />
            <span>Reset Default Profile (Auto)</span>
          </button>
        )}

        {onOpenTerminalSettings && (
          <>
            <div
              className="mx-1.5 my-1 h-px"
              style={{ backgroundColor: palette.isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.075)' }}
            />
            <button
              type="button"
              onClick={() => {
                onOpenTerminalSettings();
                onClose();
              }}
              className="mf-menu-row flex min-h-[29px] w-full cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 py-1 text-left"
              style={{ color: hexWithAlpha(palette.text, 0.9) }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: hexWithAlpha(palette.muted, 0.88) }} />
              <span>Terminal Settings</span>
            </button>
          </>
        )}

        {profiles.length === 0 && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 text-[11px]" style={{ color: palette.muted }}>
            <TerminalIcon className="h-3 w-3" />
            <span>Detecting shells…</span>
          </div>
        )}
      </div>
    </DropdownContainer>
  );
};
