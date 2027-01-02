/**
 * @file src/components/setting/SettingTypes.ts
 * @description Shared types, section mapping, and presets for the modular Setting architecture.
 */
import React from 'react';
import {
  AppDataIndexSnapshot,
  AppSettings,
  CaretKind,
  ThemePalette,
  WorkspaceNode,
} from '../../types';

export type SettingsSection =
  | 'appearance'
  | 'editor'
  | 'terminal'
  | 'recording'
  | 'lsp'
  | 'databases'
  | 'agent'
  | 'exclusions'
  | 'keybindings'
  | 'vscode'
  | 'lua'
  | 'carets'
  | 'sounds'
  | 'lunaline'
  | 'update'
  | 'workspace';

export type SettingTabId =
  | 'appearance'
  | 'editor'
  | 'terminal'
  | 'recording'
  | 'lsp'
  | 'databases'
  | 'agent'
  | 'keybindings'
  | 'defaultLua'
  | 'exclusions'
  | 'sync'
  | 'update';

export interface SettingNavItem {
  id: SettingTabId;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  group: 'Preferences' | 'Integrations & System';
}

export interface SettingProps {
  isActive?: boolean;
  settings: AppSettings;
  palette: ThemePalette;
  sidebarWidth?: number;
  onResizeSidebarWidth?: (nextWidth: number) => void;
  initLuaSource: string;
  allNodes?: WorkspaceNode[];
  appDataIndex?: AppDataIndexSnapshot | null;
  initialSection?: SettingsSection;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSyncSettingsToLua: () => void;
  onOpenInitLua: () => void;
  onImportInitLuaSource: (luaSource: string) => void;
  onOpenSettingsDocs: () => void;
  onReindexAppData?: () => void;
  onCreatePythonDbScript?: (path: string, content: string) => void;
  onOpenUpdateWizard: () => void;
  onOpenMarketplace: () => void;
  onExportVault: () => void;
  onImportFiles: (files: FileList) => void;
  onResetVault: () => void;
  onStatusToast?: (msg: string) => void;
  onClose: () => void;
}

export function mapSectionToTab(s?: SettingsSection): SettingTabId {
  if (!s) return 'appearance';
  if (s === 'appearance' || s === 'carets' || s === 'sounds' || s === 'lunaline') return 'appearance';
  if (s === 'editor') return 'editor';
  if (s === 'terminal') return 'terminal';
  if (s === 'recording') return 'recording';
  if (s === 'lsp') return 'lsp';
  if (s === 'lua') return 'defaultLua';
  if (s === 'databases') return 'databases';
  if (s === 'agent') return 'agent';
  if (s === 'keybindings') return 'keybindings';
  if (s === 'exclusions') return 'exclusions';
  if (s === 'update') return 'update';
  return 'sync';
}

export const SETTING_CARET_PRESETS: Array<{ id: CaretKind; label: string; color?: string }> = [
  { id: 'neon', label: 'Neon' },
  { id: 'beam', label: 'Beam' },
  { id: 'block', label: 'Block' },
  { id: 'underline', label: 'Line' },
  { id: 'fire', label: 'Fire', color: '#FF7A29' },
  { id: 'candle', label: 'Candle', color: '#FF7A29' },
  { id: 'water', label: 'Water', color: '#38BDF8' },
  { id: 'ice', label: 'Ice', color: '#67E8F9' },
  { id: 'electric', label: 'Electric', color: '#93C5FD' },
  { id: 'matrix', label: 'Matrix', color: '#22C55E' },
  { id: 'snow', label: 'Snow', color: '#CBD5E1' },
  { id: 'rainbow', label: 'Prism', color: '#EC4899' },
  { id: 'glitch', label: 'Glitch', color: '#A855F7' },
  { id: 'heartbeat', label: 'Pulse', color: '#F43F5E' },
];
