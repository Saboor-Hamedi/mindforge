/**
 * @file src/features/explorer/ExplorerChrome.tsx
 * @description Thin backwards-compatible barrel re-exporting from `ExplorerHeader` and `ExplorerFooter`.
 */
export {
  ExplorerHeader,
  ExplorerSubHeader,
  ExplorerViewSwitcher,
} from './ExplorerHeader';
export type {
  ExplorerHeaderProps,
  ExplorerSubHeaderProps,
  ExplorerViewSwitcherProps,
} from './ExplorerHeader';
export {
  ExplorerFooter,
  ExplorerMetadataFooter,
  getExplorerProjectLabel,
} from './ExplorerFooter';
export type { ExplorerFooterProps } from './ExplorerFooter';
