/**
 * @file src/components/SettingsStudio.tsx
 * @description Thin backwards-compatible re-export of the modular Setting architecture
 * living under `src/components/setting/`.
 */
export { Setting as SettingsStudio } from './setting/Setting';
export type { SettingProps as SettingsStudioProps, SettingsSection } from './setting/SettingTypes';
