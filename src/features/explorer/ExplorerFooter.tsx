/**
 * @file src/features/explorer/ExplorerFooter.tsx
 * @description Minimal footer for `ExplorerSidebar` showing only the active project
 * folder (clicking opens the project folder picker). Keeps the sidebar clean and uncluttered.
 */
import React from 'react';
import { HardDrive } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

/** Extracts the concise display name for the footer from a workspace root path. */
export function getExplorerProjectLabel(workspaceRootPath?: string | null): string {
  const leaf = workspaceRootPath?.split(/[\\/]/).filter(Boolean).pop();
  return leaf || 'No project';
}

export interface ExplorerFooterProps {
  workspaceRootPath?: string;
  palette: ThemePalette;
  onChooseProjectFolder?: () => void;
  // Optional legacy props preserved for backwards compatibility with callers/tests.
  visibleFileCount?: number;
  hiddenCount?: number;
  hiddenPathsSample?: string[];
  onRefreshFromDisk?: () => void;
  onOpenExcludeSettings?: () => void;
  onOpenInitLua?: () => void;
}

export const ExplorerFooter: React.FC<ExplorerFooterProps> = React.memo(
  ({ workspaceRootPath, palette, onChooseProjectFolder }) => {
    const label = getExplorerProjectLabel(workspaceRootPath);
    return (
      <div
        className="flex shrink-0 items-center px-2.5 py-1.5 text-[10.5px]"
        style={{
          color: hexWithAlpha(palette.muted, 0.72),
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
        }}
      >
        <button
          type="button"
          onClick={onChooseProjectFolder}
          data-tooltip={workspaceRootPath || 'No project folder open'}
          data-tooltip-sub="Click to choose or change project folder"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 truncate text-left transition-opacity hover:opacity-100"
          style={{ color: workspaceRootPath ? palette.text : palette.muted }}
        >
          <HardDrive
            className="h-3 w-3 shrink-0"
            style={{ color: workspaceRootPath ? palette.accent : palette.muted }}
          />
          <span className="truncate font-medium">{label}</span>
        </button>
      </div>
    );
  }
);

ExplorerFooter.displayName = 'ExplorerFooter';

/** Backwards-compatible alias for `ExplorerFooter`. */
export const ExplorerMetadataFooter = ExplorerFooter;
