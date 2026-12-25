/**
 * @file src/features/breadcrumb/index.ts
 * @description Public barrel exports for the modular breadcrumb & unified dropdown system.
 * @calledBy
 *  - src/components/CodeEditor.tsx
 *  - src/components/EditorTabBar.tsx
 */
export { BreadcrumbBar } from './BreadcrumbBar';
export { UnifiedDropdown } from './UnifiedDropdown';
export type { BreadcrumbSymbolItem, FolderEntry, BreadcrumbDropdownState } from './breadcrumbTypes';
