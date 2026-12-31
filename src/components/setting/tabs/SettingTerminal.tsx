/**
 * @file src/components/setting/tabs/SettingTerminal.tsx
 * @description Terminal tab inside SettingPanel: default shell profile selector,
 * cursor style & blink, terminal font size, scrollback buffer, and confirmation preferences.
 */
import React, { useEffect, useState } from 'react';
import { Check, RefreshCw, RotateCcw } from 'lucide-react';
import { AppSettings, TerminalShellProfile, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { getAppConfig, setAppConfig } from '../../../utils/appConfigStore';
import {
  fetchShellProfiles,
  getFallbackProfiles,
  getShellBadge,
  loadDefaultProfileId,
  resolveEffectiveDefaultProfile,
  saveDefaultProfileId,
} from '../../../features/terminal/terminalProfiles';
import {
  SettingGroup,
  SettingRow,
  SettingSegmented,
  SettingStepper,
  SettingSwitch,
} from '../SettingPrimitives';

const SKIP_KILL_ALL_KEY = 'mindforge_terminal_skip_kill_all_confirm_v1';

interface SettingTerminalProps {
  settings: AppSettings;
  palette: ThemePalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onStatusToast?: (msg: string) => void;
}

export const SettingTerminal: React.FC<SettingTerminalProps> = ({
  settings,
  palette,
  onUpdateSettings,
  onStatusToast,
}) => {
  const [profiles, setProfiles] = useState<TerminalShellProfile[]>(getFallbackProfiles);
  const [savedDefaultId, setSavedDefaultId] = useState<string | null>(loadDefaultProfileId);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmKillAll, setConfirmKillAll] = useState<boolean>(
    () => settings.terminalConfirmKillAll ?? !getAppConfig<boolean>(SKIP_KILL_ALL_KEY, false)
  );

  // Stay live-synced when init.lua, settings.json, or the Kill All dialog updates these settings
  useEffect(() => {
    if (typeof settings.terminalConfirmKillAll === 'boolean') {
      setConfirmKillAll(settings.terminalConfirmKillAll);
    }
  }, [settings.terminalConfirmKillAll]);

  useEffect(() => {
    if (settings.terminalDefaultProfile !== undefined) {
      setSavedDefaultId(settings.terminalDefaultProfile ?? null);
    }
  }, [settings.terminalDefaultProfile]);

  useEffect(() => {
    let alive = true;
    void fetchShellProfiles(false).then((list) => {
      if (alive && list.length > 0) setProfiles(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const effectiveDefault = resolveEffectiveDefaultProfile(profiles, savedDefaultId);
  const cursorStyle = settings.terminalCursorStyle ?? 'block';
  const cursorBlink = settings.terminalCursorBlink ?? true;
  const termFontSize = settings.terminalFontSize ?? settings.fontSize ?? 13;
  const scrollback = settings.terminalScrollback ?? 10000;

  const handleSelectDefault = (prof: TerminalShellProfile) => {
    saveDefaultProfileId(prof.id);
    setSavedDefaultId(prof.id);
    onUpdateSettings({ terminalDefaultProfile: prof.id });
    window.dispatchEvent(new CustomEvent('mindforge:terminal-default-profile-changed', { detail: prof.id }));
    onStatusToast?.(`Default terminal profile set to ${prof.name}`);
  };

  const handleResetAuto = () => {
    saveDefaultProfileId(null);
    setSavedDefaultId(null);
    onUpdateSettings({ terminalDefaultProfile: null });
    window.dispatchEvent(new CustomEvent('mindforge:terminal-default-profile-changed', { detail: null }));
    onStatusToast?.('Default terminal profile reset to OS auto-detect');
  };

  const handleRefreshShells = () => {
    setRefreshing(true);
    void fetchShellProfiles(true)
      .then((list) => {
        if (list.length > 0) setProfiles(list);
        onStatusToast?.(`Detected ${list.length} shell profile${list.length === 1 ? '' : 's'}`);
      })
      .finally(() => setRefreshing(false));
  };

  const handleToggleConfirmKillAll = (nextConfirm: boolean) => {
    setConfirmKillAll(nextConfirm);
    setAppConfig(SKIP_KILL_ALL_KEY, !nextConfirm);
    onUpdateSettings({ terminalConfirmKillAll: nextConfirm });
    onStatusToast?.(
      nextConfirm
        ? 'Kill All Terminals confirmation re-enabled'
        : 'Kill All Terminals will now run without prompting'
    );
  };

  return (
    <div>
      <SettingGroup label="Shell Profile" palette={palette}>
        <div className="px-4 py-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-medium" style={{ color: palette.text }}>
                Default shell profile
              </div>
              <div className="text-[11.5px]" style={{ color: palette.muted }}>
                Used whenever you open a new terminal session or split pane.
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {savedDefaultId && (
                <button
                  type="button"
                  onClick={handleResetAuto}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    color: palette.muted,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                  }}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Auto</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRefreshShells}
                disabled={refreshing}
                title="Re-scan installed shells"
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-50"
                style={{
                  color: palette.muted,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                }}
              >
                <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Scan</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {profiles.map((prof) => {
              const badge = getShellBadge(prof.id);
              const isSelected = effectiveDefault?.id === prof.id;
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => handleSelectDefault(prof)}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-3 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: isSelected
                      ? hexWithAlpha(palette.accent, palette.isLight ? 0.1 : 0.14)
                      : hexWithAlpha(palette.bg, 0.45),
                    border: `1px solid ${
                      isSelected
                        ? hexWithAlpha(palette.accent, 0.55)
                        : hexWithAlpha(palette.border, 0.32)
                    }`,
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="inline-flex h-5 min-w-[30px] shrink-0 items-center justify-center rounded px-1 font-mono text-[9.5px] font-semibold"
                      style={{
                        backgroundColor: hexWithAlpha(badge.color, 0.16),
                        color: badge.color,
                      }}
                    >
                      {badge.short}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                        {prof.name}
                      </div>
                      <div
                        className="truncate font-mono text-[10px] opacity-65"
                        style={{ color: palette.muted }}
                      >
                        {prof.path}
                      </div>
                    </div>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />}
                </button>
              );
            })}
          </div>
        </div>
      </SettingGroup>

      <SettingGroup label="Appearance & Typography" palette={palette}>
        <SettingRow
          label="Cursor style"
          hint="Shape of the live xterm cursor"
          palette={palette}
        >
          <SettingSegmented<'block' | 'bar' | 'underline'>
            value={cursorStyle}
            palette={palette}
            options={[
              { value: 'block', label: 'Block' },
              { value: 'bar', label: 'Bar' },
              { value: 'underline', label: 'Underline' },
            ]}
            onChange={(val) => onUpdateSettings({ terminalCursorStyle: val })}
          />
        </SettingRow>

        <SettingRow
          label="Cursor blink"
          hint="Animate the terminal cursor while focused"
          palette={palette}
        >
          <SettingSwitch
            checked={cursorBlink}
            palette={palette}
            onChange={(checked) => onUpdateSettings({ terminalCursorBlink: checked })}
          />
        </SettingRow>

        <SettingRow
          label="Terminal font size"
          hint="Independent of editor font size (also Ctrl+= / Ctrl+- / Ctrl+0)"
          palette={palette}
        >
          <SettingStepper
            display={`${termFontSize}px`}
            palette={palette}
            decDisabled={termFontSize <= 10}
            incDisabled={termFontSize >= 22}
            onDec={() => onUpdateSettings({ terminalFontSize: Math.max(10, termFontSize - 1) })}
            onInc={() => onUpdateSettings({ terminalFontSize: Math.min(22, termFontSize + 1) })}
            onReset={() => onUpdateSettings({ terminalFontSize: 13 })}
          />
        </SettingRow>

        <SettingRow
          label="Scrollback buffer"
          hint="Maximum history lines kept per terminal session"
          palette={palette}
          last
        >
          <SettingSegmented<number>
            value={scrollback}
            palette={palette}
            mono
            options={[
              { value: 2000, label: '2k' },
              { value: 5000, label: '5k' },
              { value: 10000, label: '10k' },
              { value: 25000, label: '25k' },
            ]}
            onChange={(val) => onUpdateSettings({ terminalScrollback: val })}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup label="Confirmations & Safety" palette={palette}>
        <SettingRow
          label="Confirm before Kill All Terminals"
          hint="Prompt before terminating all open terminal sessions (stored in app_config.json)"
          palette={palette}
          last
        >
          <SettingSwitch
            checked={confirmKillAll}
            palette={palette}
            onChange={handleToggleConfirmKillAll}
          />
        </SettingRow>
      </SettingGroup>
    </div>
  );
};
