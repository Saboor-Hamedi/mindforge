/**
 * @file src/components/CommandDock.tsx
 * @description Compatibility re-export forwarding to the dedicated Neovim bottom
 * command-line popup in `src/features/nvim/NvimCmdlinePopup.tsx`.
 * @calledBy Legacy imports referencing `components/CommandDock`
 */
export { NvimCmdlinePopup as CommandDock } from '../features/nvim/NvimCmdlinePopup';
