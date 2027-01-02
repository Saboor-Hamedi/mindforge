/**
 * @file src/utils/vscodeImport.ts
 * @description Thin backwards-compatible barrel re-exporting from `src/features/settings/utils/`.
 */
export { SETTINGS_SCHEMA_DOCS } from '../features/settings/utils/settingsSchema';
export type { SettingSchemaDoc } from '../features/settings/utils/settingsSchema';
export {
  DEFAULT_KEYBINDINGS,
  eventToKeyCombo,
  findDuplicateKeybinding,
  formatKeyComboDisplay,
  normalizeKeyCombo,
} from '../features/settings/utils/settingsKeybindings';
export {
  analyzeSettingsJson,
  getSettingSchemaByKey,
  importVsCodeKeybindingsJson,
  importVsCodeSettingsJson,
  serializeKeybindingsToVsCodeJson,
  serializeSettingsToVsCodeJson,
  stripJsonComments,
} from '../features/settings/utils/settingsJsonSync';
export type {
  VsCodeKeybindingsImportResult,
  VsCodeSettingsImportResult,
} from '../features/settings/utils/settingsJsonSync';
