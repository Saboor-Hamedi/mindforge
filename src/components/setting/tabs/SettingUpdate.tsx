/**
 * @file src/components/setting/tabs/SettingUpdate.tsx
 * @description Update tab inside Settings: shows the dynamic installed version,
 * checks GitHub Releases for a newer build, and launches the in-app update wizard.
 */
import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { Version, getAppVersion } from '../../Version';
import { fetchLiveReleaseInfo, LiveReleaseInfo } from '../../../features/updater/releaseClient';
import { SettingGroup, SettingRow, settingButtonStyle } from '../SettingPrimitives';

interface SettingUpdateProps {
  palette: ThemePalette;
  onOpenUpdateWizard: () => void;
  onStatusToast?: (msg: string) => void;
}

export const SettingUpdate: React.FC<SettingUpdateProps> = ({
  palette,
  onOpenUpdateWizard,
  onStatusToast,
}) => {
  const [release, setRelease] = useState<LiveReleaseInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const checkForUpdates = async (notify = false) => {
    setLoading(true);
    setError(null);
    try {
      const info = await fetchLiveReleaseInfo();
      setRelease(info);
      if (notify) {
        onStatusToast?.(
          info.hasUpdate
            ? `Update available: MF IDE v${info.version}`
            : `MF IDE v${info.currentVersion} is up to date`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to check for updates';
      setError(msg);
      if (notify) onStatusToast?.(`✗ ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void checkForUpdates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasUpdate = Boolean(release?.hasUpdate);
  const updateLabel = hasUpdate && release?.version
    ? `What's New (v${release.version})`
    : `Release Notes`;

  return (
    <div>
      <SettingGroup label="Application Update" palette={palette}>
        <div
          className="flex flex-wrap items-center justify-between gap-4 px-4 py-4"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px]"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.14),
                border: `1px solid ${hexWithAlpha(palette.accent, 0.32)}`,
                color: palette.accent,
              }}
            >
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold" style={{ color: palette.text }}>
                  MindForge IDE
                </span>
                <span
                  className="inline-flex items-center rounded-[5px] px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                  style={{
                    backgroundColor: hexWithAlpha(palette.accent, 0.14),
                    color: palette.accent,
                    border: `1px solid ${hexWithAlpha(palette.accent, 0.3)}`,
                  }}
                >
                  <Version />
                </span>
              </div>
              <div
                className="mt-0.5 text-[11.5px]"
                style={{ color: hexWithAlpha(palette.text, 0.62) }}
              >
                {loading
                  ? 'Checking GitHub Releases…'
                  : error
                    ? error
                    : hasUpdate && release
                      ? `New release available: v${release.version}`
                      : 'You are running the latest version of MindForge.'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void checkForUpdates(true)}
              disabled={loading}
              className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11.5px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
              style={settingButtonStyle(palette)}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Check</span>
            </button>
            <button
              type="button"
              onClick={onOpenUpdateWizard}
              data-tooltip={
                hasUpdate && release
                  ? `View release notes for MF IDE v${release.version}`
                  : `View release notes & changelog (v${getAppVersion()})`
              }
              data-tooltip-pos="top"
              className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-[11.5px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: palette.accent,
                color: palette.bg,
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>{updateLabel}</span>
            </button>
          </div>
        </div>

        <SettingRow
          label="Installed version"
          hint="Current build installed on this device"
          palette={palette}
        >
          <span
            className="rounded-[5px] px-2.5 py-1 font-mono text-[11.5px] font-semibold"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.7),
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
              color: palette.text,
            }}
          >
            <Version />
          </span>
        </SettingRow>

        <SettingRow
          label="Latest release"
          hint="Checked live against GitHub Releases"
          palette={palette}
          last
        >
          {loading ? (
            <span className="text-[11.5px]" style={{ color: palette.muted }}>
              Checking…
            </span>
          ) : release ? (
            <span className="flex items-center gap-2">
              <span
                className="font-mono text-[11.5px] font-semibold"
                style={{ color: palette.text }}
              >
                <Version version={release.version} />
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                style={{
                  backgroundColor: hexWithAlpha(hasUpdate ? palette.accent : '#34D399', 0.14),
                  color: hasUpdate ? palette.accent : '#34D399',
                }}
              >
                {hasUpdate ? 'Update Available' : 'Up to Date'}
              </span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-[11.5px]" style={{ color: palette.muted }}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Unavailable</span>
            </span>
          )}
        </SettingRow>
      </SettingGroup>
    </div>
  );
};
