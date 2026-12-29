/**
 * @file src/features/inputSearch/index.ts
 * @description Barrel export for the modular InputSearch feature.
 */
export { InputSearch, InputSearch as EditorFindBar } from './InputSearch';
export type { InputSearchProps } from './InputSearch';
export {
  formatMatchCounter,
  resolveSearchShortcuts,
  validateSearchRegex,
} from './utils/searchUtils';
export type { SearchShortcuts } from './utils/searchUtils';
