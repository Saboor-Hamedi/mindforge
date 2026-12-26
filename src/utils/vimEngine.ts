/**
 * @file src/utils/vimEngine.ts
 * @description Thin backwards-compatible barrel re-exporting from `src/features/nvim/utils/`.
 */
export {
  createInitialVimState,
  findNextSearchMatch,
} from '../features/nvim/utils/vimTypesAndMotions';
export type {
  VimSnapshot,
  VimState,
  VimStepResult,
} from '../features/nvim/utils/vimTypesAndMotions';
export { handleVimKey } from '../features/nvim/utils/vimEngine';
