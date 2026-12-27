/**
 * @file src/features/commandPalette/index.ts
 * @description Barrel exports for the unified CommandPalette and workspace dialogs.
 * @calledBy
 *  - src/appContainer/AppModalsLayer.tsx
 *  - src/components/CommandDock.tsx
 *  - src/components/Modals.tsx
 */
export { CommandPalette } from './CommandPalette';
export type { CommandPaletteProps } from './CommandPalette';
export type { PaletteMode } from './paletteItems';
export { ThemePickerPalette } from './ThemePickerPalette';
export type { ThemePickerChoice, ThemePickerPaletteProps } from './ThemePickerPalette';
export { GoToLinePalette } from './GoToLinePalette';
export type { GoToLinePaletteProps } from './GoToLinePalette';
export { CreateNodeModal, RenameModal, DeleteConfirmModal } from './WorkspaceDialogs';
