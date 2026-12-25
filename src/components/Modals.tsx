/**
 * @file src/components/Modals.tsx
 * @description Compatibility re-export forwarding to the unified `src/features/commandPalette/`
 * module (`CommandPalette` and `WorkspaceDialogs`).
 * @calledBy Legacy imports referencing `components/Modals`
 */
export {
  CommandPalette as QuickPaletteModal,
  CreateNodeModal,
  RenameModal,
  DeleteConfirmModal,
} from '../features/commandPalette';
