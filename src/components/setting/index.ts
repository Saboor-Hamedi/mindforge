/**
 * @file src/components/setting/index.ts
 * @description Barrel exports for the modular Setting architecture.
 */
export { Setting } from './Setting';
export { SettingTabs } from './SettingTabs';
export { SettingPanel } from './SettingPanel';
export type {
  SettingNavItem,
  SettingProps,
  SettingsSection,
  SettingTabId,
} from './SettingTypes';
export { SettingAppearance } from './tabs/SettingAppearance';
export { SettingEditor } from './tabs/SettingEditor';
export { SettingKeybindings } from './tabs/SettingKeybindings';
export { SettingExclusions } from './tabs/SettingExclusions';
export { SettingDatabases } from './tabs/SettingDatabases';
export { SettingAgent } from './tabs/SettingAgent';
export { SettingSync } from './tabs/SettingSync';
export { SettingUpdate } from './tabs/SettingUpdate';
