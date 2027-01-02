/**
 * @file src/components/setting/tabs/SettingRecording.tsx
 * @description Dedicated Recording tab inside Settings: save folder, Open Folder action,
 * microphone/headset device selection, noise suppression, default volume boost, and shortcut info.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FolderOpen, Headphones, Keyboard, RefreshCw, RotateCcw } from 'lucide-react';
import { AppSettings, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { setAppConfig } from '../../../utils/appConfigStore';
import { MenuContainer, MenuEntry } from '../../ui';
import {
  clampVolumePercent,
  getRecorderSnapshot,
  openLastSavedFolder,
  RECORDING_SAVE_DIR_KEY,
  refreshAudioDevices,
  subscribeRecorder,
  updateRecorderPrefs,
} from '../../../features/recorder';
import {
  SettingGroup,
  SettingRow,
  SettingSegmented,
  SettingStepper,
  SettingSwitch,
  settingButtonStyle,
} from '../SettingPrimitives';

interface SettingRecordingProps {
  settings: AppSettings;
  palette: ThemePalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenShortcuts?: () => void;
  onStatusToast?: (msg: string) => void;
}

export const SettingRecording: React.FC<SettingRecordingProps> = ({
  settings,
  palette,
  onUpdateSettings,
  onOpenShortcuts,
  onStatusToast,
}) => {
  const [recSnap, setRecSnap] = useState(getRecorderSnapshot);
  const [defaultDir, setDefaultDir] = useState('Videos/MindForge');
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false);
  const deviceBtnRef = useRef<HTMLButtonElement | null>(null);

  const deviceMenuItems = useMemo<MenuEntry[]>(() => {
    const items: MenuEntry[] = [{ kind: 'label', id: 'set-mic-lbl', label: 'Audio Input' }];
    for (const dev of recSnap.audioDevices) {
      items.push({
        id: `set-mic-${dev}`,
        label: dev,
        icon: <Headphones className="h-3.5 w-3.5" />,
        checked: dev === recSnap.selectedAudioDevice,
        onSelect: () => updateRecorderPrefs({ selectedAudioDevice: dev }),
      });
    }
    return items;
  }, [recSnap.audioDevices, recSnap.selectedAudioDevice]);

  useEffect(() => {
    const unsub = subscribeRecorder(setRecSnap);
    void refreshAudioDevices();
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      void import('@tauri-apps/api/core').then(({ invoke }) =>
        invoke<string>('recorder_get_default_save_dir')
          .then((dir) => {
            if (dir) setDefaultDir(dir);
          })
          .catch(() => {})
      );
    }
    return unsub;
  }, []);

  const effectiveDir = settings.recordingSaveDir?.trim() || defaultDir;

  const handleBrowseFolder = async () => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const picked = await invoke<string | null>('pick_folder_dialog');
      if (picked && picked.trim()) {
        const dir = picked.trim();
        setAppConfig(RECORDING_SAVE_DIR_KEY, dir);
        onUpdateSettings({ recordingSaveDir: dir });
        onStatusToast?.(`Recordings folder updated`);
      }
    } catch {
      onStatusToast?.('Could not open folder picker');
    }
  };

  return (
    <div>
      <SettingGroup
        label="Storage"
        description="Recordings auto-save directly to disk on stop so takes are never lost"
        palette={palette}
      >
        <SettingRow label="Save folder" hint={effectiveDir} palette={palette}>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleBrowseFolder()}
              className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={settingButtonStyle(palette)}
            >
              <FolderOpen className="h-3 w-3" />
              <span>Browse…</span>
            </button>
            {settings.recordingSaveDir && (
              <button
                type="button"
                onClick={() => {
                  setAppConfig(RECORDING_SAVE_DIR_KEY, '');
                  onUpdateSettings({ recordingSaveDir: '' });
                  onStatusToast?.('Reset recordings folder to default');
                }}
                aria-label="Reset recording save folder"
                data-tooltip="Reset to default"
                className="flex cursor-pointer items-center justify-center rounded-[5px] p-1.5 transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={settingButtonStyle(palette)}
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>
        </SettingRow>

        <SettingRow
          label="Open recordings folder"
          hint="View or move your saved MP4 videos in the file manager"
          palette={palette}
          last
        >
          <button
            type="button"
            onClick={() => void openLastSavedFolder()}
            className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
            style={settingButtonStyle(palette)}
          >
            <FolderOpen className="h-3 w-3" />
            <span>Open Folder</span>
          </button>
        </SettingRow>
      </SettingGroup>

      <SettingGroup
        label="Audio & Microphone"
        description="Configure your headset or microphone defaults before recording"
        palette={palette}
      >
        <SettingRow
          label="Record microphone"
          hint="You can also mute/unmute live mid-recording from the recorder bar"
          palette={palette}
        >
          <SettingSwitch
            checked={recSnap.includeMic}
            palette={palette}
            onChange={(next) => updateRecorderPrefs({ includeMic: next })}
          />
        </SettingRow>

        <SettingRow
          label="Noise suppression"
          hint="Applies 85 Hz–14 kHz voice filtering, FFT denoise, and anti-clipping limiter"
          palette={palette}
        >
          <SettingSwitch
            checked={recSnap.noiseRemoval}
            palette={palette}
            onChange={(next) => updateRecorderPrefs({ noiseRemoval: next })}
          />
        </SettingRow>

        <SettingRow
          label="Microphone volume boost"
          hint="Default gain applied to your voice track (0%–300%)"
          palette={palette}
        >
          <SettingStepper
            display={`${recSnap.volumePct}%`}
            palette={palette}
            decDisabled={recSnap.volumePct <= 0}
            incDisabled={recSnap.volumePct >= 300}
            onDec={() =>
              updateRecorderPrefs({ volumePct: clampVolumePercent(recSnap.volumePct - 10) })
            }
            onInc={() =>
              updateRecorderPrefs({ volumePct: clampVolumePercent(recSnap.volumePct + 10) })
            }
            onReset={() => updateRecorderPrefs({ volumePct: 100 })}
          />
        </SettingRow>

        <SettingRow
          label="Input device"
          hint={
            recSnap.audioDevices.length > 0
              ? 'Automatically prefers connected headsets and USB/Bluetooth mics'
              : 'Connect a microphone or headset to choose a specific device'
          }
          palette={palette}
          last
        >
          <div className="flex items-center gap-1.5">
            {recSnap.audioDevices.length > 0 && (
              <>
                <button
                  ref={deviceBtnRef}
                  type="button"
                  disabled={recSnap.recording}
                  onClick={() => setDeviceMenuOpen((v) => !v)}
                  className="flex h-7 max-w-[220px] cursor-pointer items-center gap-1.5 truncate rounded-[5px] px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-50"
                  style={settingButtonStyle(palette)}
                >
                  <Headphones className="h-3 w-3 shrink-0 opacity-80" />
                  <span className="truncate">
                    {recSnap.selectedAudioDevice || recSnap.audioDevices[0]}
                  </span>
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
                </button>
                <MenuContainer
                  open={deviceMenuOpen}
                  anchorRef={deviceBtnRef}
                  placement="bottom-end"
                  offset={6}
                  width={248}
                  palette={palette}
                  items={deviceMenuItems}
                  onClose={() => setDeviceMenuOpen(false)}
                />
              </>
            )}
            <button
              type="button"
              onClick={() => void refreshAudioDevices()}
              data-tooltip="Refresh microphones"
              aria-label="Refresh microphones"
              className="flex cursor-pointer items-center justify-center rounded-[5px] p-1.5 transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={settingButtonStyle(palette)}
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        </SettingRow>
      </SettingGroup>

      <SettingGroup
        label="Capture & Shortcuts"
        description="Configure frame rate, countdown, and keyboard shortcuts"
        palette={palette}
      >
        <SettingRow
          label="Frame rate"
          hint="30 fps is lightest on CPU; 60 fps is smoother for fast scrolling"
          palette={palette}
        >
          <SettingSegmented<30 | 60>
            value={recSnap.fps}
            palette={palette}
            options={[
              { value: 30, label: '30 fps' },
              { value: 60, label: '60 fps' },
            ]}
            onChange={(fps) => updateRecorderPrefs({ fps })}
          />
        </SettingRow>

        <SettingRow
          label="3-second countdown"
          hint="Show a transparent 3-2-1 countdown before capture starts"
          palette={palette}
        >
          <SettingSwitch
            checked={recSnap.countdownEnabled}
            palette={palette}
            onChange={(next) => updateRecorderPrefs({ countdownEnabled: next })}
          />
        </SettingRow>

        <SettingRow
          label="Command line"
          hint="Type inside the : command bar or click its camera button"
          palette={palette}
        >
          <span
            className="rounded-[4px] px-2 py-0.5 font-mono text-[10.5px] opacity-85"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.55),
              border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
              color: palette.text,
            }}
          >
            :record · :rec · :recorder
          </span>
        </SettingRow>

        <SettingRow
          label="Keyboard shortcut"
          hint="Rebind Toggle IDE Screen Recorder anytime"
          palette={palette}
          last
        >
          <div className="flex items-center gap-1.5">
            <span
              className="rounded-[4px] px-2 py-0.5 font-mono text-[10.5px] opacity-85"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                color: palette.text,
              }}
            >
              Ctrl+Shift+R
            </span>
            {onOpenShortcuts && (
              <button
                type="button"
                onClick={onOpenShortcuts}
                className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={settingButtonStyle(palette)}
              >
                <Keyboard className="h-3 w-3" />
                <span>Customize</span>
              </button>
            )}
          </div>
        </SettingRow>
      </SettingGroup>
    </div>
  );
};
