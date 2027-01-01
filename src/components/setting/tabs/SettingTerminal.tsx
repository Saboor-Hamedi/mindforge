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
        <div className="py-3.5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-medium" style={{ color: palette.text }}>
                Default shell profile
              </div>
              <div className="mt-0.5 text-[11.5px]" style={{ color: hexWithAlpha(palette.muted, 0.85) }}>
                Used whenever you open a new terminal session or split pane.
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {savedDefaultId && (
                <button
                  type="button"
                  onClick={handleResetAuto}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ color: palette.muted }}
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
                style={{ color: palette.muted }}
              >
                <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Scan</span>
              </button>
            </div>
          </div>

          <div className="space-y-0.5">
            {profiles.map((prof) => {
              const isSelected = effectiveDefault?.id === prof.id;
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => handleSelectDefault(prof)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[6px] px-3 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: isSelected
                      ? hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.07)
                      : 'transparent',
                  }}
                >
                  <div className="flex min-w-0 items-baseline gap-2.5">
                    <span
                      className="truncate text-[12.5px] font-medium"
                      style={{ color: isSelected ? palette.text : hexWithAlpha(palette.text, 0.8) }}
                    >
                      {prof.name}
                    </span>
                    <span
                      className="truncate font-mono text-[10.5px] opacity-60"
                      style={{ color: palette.muted }}
                    >
                      {prof.path}
                    </span>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: palette.text }} />}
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
