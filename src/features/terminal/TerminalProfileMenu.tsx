/**
 * @file src/features/terminal/TerminalProfileMenu.tsx
 * @description Sleek, anchored Terminal Profile Picker dropdown:
 * opens cleanly above/below the header chevron button without overlapping the `+` button,
 * with borderless visual grouping, crisp shell rows, default-profile selection, and quick actions.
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
  anchorRef: React.RefObject<HTMLElement | null>;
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
  anchorRef,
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
  if (!open) return null;

  const hasActions = nativePtyMode || Boolean(savedDefaultProfileId) || Boolean(onOpenTerminalSettings);

  return (
    <DropdownContainer
      open={open}
      palette={palette}
      anchorRef={anchorRef}
      placement="bottom-end"
      width={248}
      offset={6}
      className="rounded-[12px]"
      bodyClassName="p-1.5"
      onClose={onClose}
    >
      {/* Header label & refresh */}
      <div className="flex items-center justify-between px-2 pt-0.5 pb-1.5">
        <span
          className="text-[10.5px] font-semibold tracking-wide uppercase"
          style={{ color: hexWithAlpha(palette.muted, 0.72) }}
        >
          Profiles
        </span>
        <button
          type="button"
          onClick={onRefreshProfiles}
          title="Re-scan installed shells"
          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--mf-hover-strong)]"
          style={{ color: hexWithAlpha(palette.muted, 0.8) }}
        >
          <RefreshCw className="h-3 w-3" />
        </button>
      </div>

      {/* Shell profiles */}
      <div className="max-h-52 space-y-0.5 overflow-y-auto">
        {profiles.map((prof) => {
          const isDefault = prof.id === defaultProfileId;
          return (
            <div
              key={prof.id}
              className="mf-menu-row group flex h-[30px] items-center justify-between gap-1.5 rounded-[7px] px-2 transition-colors"
              style={{
                backgroundColor: isDefault
                  ? hexWithAlpha(palette.text, palette.isLight ? 0.045 : 0.055)
                  : undefined,
              }}
            >
              <button
                type="button"
                onClick={() => {
                  onLaunchProfile(prof);
                  onClose();
                }}
                title={`${prof.name}\n${prof.path}`}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
              >
                <TerminalIcon
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: isDefault ? palette.accent : hexWithAlpha(palette.muted, 0.78) }}
                />
                <span
                  className="truncate text-[12px] font-medium"
                  style={{ color: palette.text }}
                >
                  {prof.name}
                </span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSetDefaultProfile(prof);
                }}
                title={isDefault ? 'Default profile' : `Set ${prof.name} as default`}
                className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] transition-all hover:bg-[var(--mf-hover-strong)] ${
                  isDefault ? 'opacity-100' : 'opacity-0 group-hover:opacity-75 hover:!opacity-100'
                }`}
                style={{ color: isDefault ? palette.accent : palette.muted }}
              >
                {isDefault ? (
                  <Check className="h-3 w-3" strokeWidth={2.4} />
                ) : (
                  <Star className="h-3 w-3" />
                )}
              </button>
            </div>
          );
        })}

        {profiles.length === 0 && (
          <div
            className="flex h-[30px] items-center gap-2 px-2 text-[11.5px]"
            style={{ color: hexWithAlpha(palette.muted, 0.78) }}
          >
            <TerminalIcon className="h-3.5 w-3.5 opacity-60" />
            <span>Detecting shells…</span>
          </div>
        )}
      </div>

      {/* Borderless tonal action group (no divider lines) */}
      {hasActions && (
        <div
          className="mt-1.5 space-y-0.5 rounded-[8px] p-1 text-[12px] font-medium"
          style={{
            backgroundColor: palette.isLight
              ? 'rgba(15, 23, 42, 0.035)'
              : 'rgba(255, 255, 255, 0.035)',
          }}
        >
          {nativePtyMode && (
            <button
              type="button"
              onClick={() => {
                onSplitDefault();
                onClose();
              }}
              className="mf-menu-row flex h-[28px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2 text-left"
              style={{ color: hexWithAlpha(palette.text, 0.92) }}
            >
              <Columns2 className="h-3.5 w-3.5 shrink-0" style={{ color: hexWithAlpha(palette.muted, 0.85) }} />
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
              className="mf-menu-row flex h-[28px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2 text-left"
              style={{ color: hexWithAlpha(palette.text, 0.92) }}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
              <span>Clean Restart</span>
            </button>
          )}

          {savedDefaultProfileId && (
            <button
              type="button"
              onClick={() => {
                onResetDefaultProfile();
                onClose();
              }}
              className="mf-menu-row flex h-[28px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2 text-left"
              style={{ color: hexWithAlpha(palette.muted, 0.92) }}
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0 opacity-80" />
              <span>Reset Default (Auto)</span>
            </button>
          )}

          {onOpenTerminalSettings && (
            <button
              type="button"
              onClick={() => {
                onOpenTerminalSettings();
                onClose();
              }}
              className="mf-menu-row flex h-[28px] w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2 text-left"
              style={{ color: hexWithAlpha(palette.text, 0.92) }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" style={{ color: hexWithAlpha(palette.muted, 0.85) }} />
              <span>Terminal Settings</span>
            </button>
          )}
        </div>
      )}
    </DropdownContainer>
  );
};
