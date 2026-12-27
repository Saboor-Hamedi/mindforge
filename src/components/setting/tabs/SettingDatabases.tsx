/**
 * @file src/components/setting/tabs/SettingDatabases.tsx
 * @description Databases tab inside SettingPanel rendering the elevated DatabaseSettingsPanel directly.
 */
import React from 'react';
import { AppSettings, ThemePalette } from '../../../types';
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
  <DatabaseSettingsPanel
    settings={settings}
    palette={palette}
    onUpdateSettings={onUpdateSettings}
    onCreatePythonDbScript={onCreatePythonDbScript}
    onStatusToast={onStatusToast}
  />
);
