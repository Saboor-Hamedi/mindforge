/**
 * @file src/components/setting/tabs/SettingDatabases.tsx
 * @description Databases tab inside SettingPanel wrapping DatabaseSettingsPanel in a crisp container.
 */
import React from 'react';
import { AppSettings, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { DatabaseSettingsPanel } from '../../DatabaseSettingsPanel';

interface SettingDatabasesProps {
  settings: AppSettings;
  palette: ThemePalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onCreatePythonDbScript?: (path: string, content: string) => void;
  onStatusToast?: (msg: string) => void;
}

export const SettingDatabases: React.FC<SettingDatabasesProps> = ({
  settings,
  palette,
  onUpdateSettings,
  onCreatePythonDbScript,
  onStatusToast,
}) => (
  <div
    className="overflow-hidden rounded-[8px] p-4"
    style={{
      backgroundColor: palette.isLight
        ? hexWithAlpha('#FFFFFF', 0.9)
        : hexWithAlpha(palette.sidebarBg, 0.72),
      border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.62 : 0.45)}`,
    }}
  >
    <DatabaseSettingsPanel
      settings={settings}
      palette={palette}
      onUpdateSettings={onUpdateSettings}
      onCreatePythonDbScript={onCreatePythonDbScript}
      onStatusToast={onStatusToast}
    />
  </div>
);
