/**
 * @file src/features/explorer/ExplorerTreeRow.tsx
 * @description Memoized single-row renderer for the virtualized Explorer tree.
 * Avoids eager newline scanning (`countLinesFast`) during renders and isolates per-row
 * visual state so clicking or scrolling through huge React/Rust repositories stays snappy.
 * @calledBy src/features/explorer/explorerTree.tsx
 */
import React from 'react';
import {
  Edit3,
  EyeOff,
  FilePlus2,
  FolderPlus,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react';
import { ThemePalette, WorkspaceNode } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { inferLanguageFromName } from '../../utils/workspace';
import { FileIconThemeId } from './iconThemeStore';
import { FileTypeIcon, FolderTypeIcon } from './FileTypeIcon';
import { formatCompactByteLabel } from './explorerTreeVirtual';

export interface ExplorerTreeRowProps {
  node: WorkspaceNode;
  depth: number;
  isOpen: boolean;
  childCount: number;
  isActive: boolean;
  isFocusedFolder: boolean;
  isKeyboardFocus: boolean;
  isRenaming: boolean;
  renameDraft: string;
  setRenameDraft: (val: string) => void;
  commitInlineRename: () => void;
  cancelInlineRename: () => void;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  isDropHere: boolean;
  isBeingDragged: boolean;
  hasActiveDrag: boolean;
  nodePath: string;
  isExcludedNode: boolean;
  gitBadge: 'M' | 'A' | 'D' | 'U' | null;
  folderHasGitChanges: boolean;
  iconTheme: FileIconThemeId;
  palette: ThemePalette;
  effectiveSidebarFontSize: number;
  sidebarLineHeight: number;
  sidebarIconSize: number;
  sidebarChevronSize: number;
  rowElMapRef: React.MutableRefObject<Map<string, HTMLDivElement>>;
  onRowClick: (e: React.MouseEvent, node: WorkspaceNode) => void;
  onRowPointerDown: (e: React.PointerEvent, node: WorkspaceNode) => void;
  onRowContextMenu: (e: React.MouseEvent, node: WorkspaceNode) => void;
  onStartInlineCreate: (kind: 'file' | 'folder', parentId: string | null) => void;
  onStartInlineRename: (node: WorkspaceNode) => void;
  onRequestDeleteNode: (node: WorkspaceNode) => void;
}

export const ExplorerTreeRow: React.FC<ExplorerTreeRowProps> = React.memo(({
  node,
  depth,
  isOpen,
  childCount,
  isActive,
  isFocusedFolder,
  isKeyboardFocus,
  isRenaming,
  renameDraft,
  setRenameDraft,
  commitInlineRename,
  cancelInlineRename,
  renameInputRef,
  isDropHere,
  isBeingDragged,
  hasActiveDrag,
  nodePath,
  isExcludedNode,
  gitBadge,
  folderHasGitChanges,
  iconTheme,
  palette,
  effectiveSidebarFontSize,
  sidebarLineHeight,
  sidebarIconSize,
  sidebarChevronSize,
  rowElMapRef,
  onRowClick,
  onRowPointerDown,
  onRowContextMenu,
  onStartInlineCreate,
  onStartInlineRename,
  onRequestDeleteNode,
}) => {
  const isFolder = node.kind === 'folder';
  const lang = !isFolder ? node.language ?? inferLanguageFromName(node.name) : null;
  const dropId = isFolder ? node.id : node.parentId ?? '__root__';
  const gitBadgeColor =
    gitBadge === 'A' || gitBadge === 'U'
      ? palette.isLight ? '#059669' : '#34D399'
      : gitBadge === 'D'
        ? palette.isLight ? '#E11D48' : '#FB7185'
        : gitBadge === 'M'
          ? palette.isLight ? '#D97706' : '#FBBF24'
          : undefined;

  return (
    <div
      ref={(el) => {
        if (el) rowElMapRef.current.set(node.id, el);
        else rowElMapRef.current.delete(node.id);
      }}
      data-explorer-drop-id={dropId}
      data-explorer-node-id={node.id}
      data-tooltip={!isRenaming && !hasActiveDrag ? nodePath : undefined}
      data-tooltip-sub={
        !isRenaming && !hasActiveDrag
          ? isFolder
            ? `${childCount} ${childCount === 1 ? 'item' : 'items'}`
            : `${(lang ?? 'text').toUpperCase()} · ${formatCompactByteLabel(node.content)}`
          : undefined
      }
      data-tooltip-pos="right"
      onPointerDown={(e) => {
        if (!isRenaming) onRowPointerDown(e, node);
      }}
      onClick={(e) => onRowClick(e, node)}
      onContextMenu={(e) => onRowContextMenu(e, node)}
      className="group relative flex cursor-pointer items-center justify-between rounded-[3px] py-[2.5px] pr-1.5 transition-colors duration-100 hover:bg-[var(--mf-hover)]"
      title={isExcludedNode ? `${nodePath} (Hidden from search & AI)` : undefined}
      style={{
        fontSize: `${effectiveSidebarFontSize}px`,
        lineHeight: `${sidebarLineHeight}px`,
        paddingLeft: `${depth * 12 + (isFolder ? 6 : 6 + sidebarChevronSize + 5)}px`,
        opacity: isBeingDragged ? 0.42 : isExcludedNode ? 0.44 : 1,
        backgroundColor: isDropHere
          ? hexWithAlpha(palette.accent, 0.18)
          : isActive
            ? hexWithAlpha(palette.text, 0.065)
            : isKeyboardFocus
              ? hexWithAlpha(palette.text, 0.035)
              : isFocusedFolder
                ? hexWithAlpha(palette.text, 0.025)
                : 'transparent',
        boxShadow: isDropHere
          ? `inset 2px 0 0 ${palette.accent}, inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.55)}`
          : 'none',
        outline: 'none',
        color: isActive
          ? palette.text
          : isFolder
            ? hexWithAlpha(palette.text, 0.88)
            : hexWithAlpha(palette.text, 0.76),
      }}
    >
      {/* Quiet thin active indicator */}
      {isActive && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[4px] bottom-[4px] left-0 w-[1.5px] rounded-full"
          style={{ backgroundColor: hexWithAlpha(palette.accent, 0.75) }}
        />
      )}

      {/* Crisp folder tree indent guides + horizontal branch connector */}
      {Array.from({ length: depth }).map((_, d) => (
        <span
          key={d}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 w-px transition-opacity"
          style={{
            left: `${d * 12 + 12}px`,
            backgroundColor:
              isDropHere && d === depth - 1
                ? hexWithAlpha(palette.accent, 0.55)
                : hexWithAlpha(palette.border, 0.42),
          }}
        />
      ))}
      {depth > 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 h-px w-[6px]"
          style={{
            left: `${(depth - 1) * 12 + 12}px`,
            backgroundColor: isDropHere
              ? hexWithAlpha(palette.accent, 0.55)
              : hexWithAlpha(palette.border, 0.42),
          }}
        />
      )}

      <div className="flex min-w-0 flex-1 items-center gap-[5px]">
        {isFolder ? (
          <>
            <span
              aria-hidden="true"
              className="flex shrink-0 items-center justify-center opacity-70 transition-opacity group-hover:opacity-100"
              style={{
                width: Math.max(12, sidebarChevronSize),
                height: Math.max(12, sidebarChevronSize),
                color: isOpen ? palette.accent : palette.muted,
              }}
            >
              {isOpen ? (
                <Plus className="h-[11px] w-[11px]" strokeWidth={2.25} />
              ) : (
                <Minus className="h-[11px] w-[11px]" strokeWidth={2.25} />
              )}
            </span>
            <FolderTypeIcon
              name={node.name}
              isOpen={isOpen}
              theme={iconTheme}
              fallbackColor={palette.highlight}
              mutedColor={palette.muted}
              size={sidebarIconSize}
            />
          </>
        ) : (
          <FileTypeIcon
            name={node.name}
            theme={iconTheme}
            mutedColor={palette.muted}
            size={sidebarIconSize}
          />
        )}

        {isRenaming ? (
          <input
            ref={renameInputRef}
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onBlur={commitInlineRename}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commitInlineRename();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelInlineRename();
              }
            }}
            className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs outline-none"
            style={{
              backgroundColor: palette.bg,
              border: `1px solid ${palette.accent}`,
              color: palette.text,
            }}
          />
        ) : (
          <span className={`truncate ${isActive || isFolder ? 'font-medium' : ''}`}>{node.name}</span>
        )}
      </div>

      {!isRenaming && (
        <div className="ml-1 flex shrink-0 items-center gap-0.5">
          {isExcludedNode && (
            <EyeOff
              className="mr-0.5 h-3 w-3 shrink-0 opacity-75 group-hover:hidden"
              style={{ color: palette.muted }}
            />
          )}
          {gitBadge && (
            <span
              className="mr-1 font-mono text-[10px] font-semibold group-hover:hidden"
              style={{ color: gitBadgeColor }}
              title={
                gitBadge === 'M'
                  ? 'Git: Modified since last commit'
                  : gitBadge === 'A'
                    ? 'Git: Added (staged new file)'
                    : gitBadge === 'D'
                      ? 'Git: Deleted'
                      : 'Git: Untracked (new file)'
              }
            >
              {gitBadge}
            </span>
          )}
          {folderHasGitChanges && (
            <span
              aria-label="Git: contains modified or new files"
              title="Git: contains modified or new files"
              className="mr-1 h-1.5 w-1.5 shrink-0 rounded-full group-hover:hidden"
              style={{ backgroundColor: palette.isLight ? '#D97706' : '#FBBF24' }}
            />
          )}
          {isFolder && !isOpen && childCount > 0 && (
            <span
              className="mr-1 text-[10px] tabular-nums opacity-55 group-hover:hidden"
              style={{ color: palette.muted }}
            >
              {childCount}
            </span>
          )}
          <div
            className="hidden items-center gap-0.5 group-hover:flex"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {isFolder && (
              <>
                <button
                  type="button"
                  data-tooltip={`New file in ${node.name}`}
                  data-tooltip-pos="top"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartInlineCreate('file', node.id);
                  }}
                  className="cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <FilePlus2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  data-tooltip={`New folder in ${node.name}`}
                  data-tooltip-pos="top"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartInlineCreate('folder', node.id);
                  }}
                  className="cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <FolderPlus className="h-3 w-3" />
                </button>
              </>
            )}
            <button
              type="button"
              data-tooltip="Rename"
              data-shortcut="F2"
              data-tooltip-pos="top"
              onClick={(e) => {
                e.stopPropagation();
                onStartInlineRename(node);
              }}
              className="cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Edit3 className="h-3 w-3" />
            </button>
            {!isFolder && (
              <button
                type="button"
                data-tooltip="Delete"
                data-tooltip-pos="top"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestDeleteNode(node);
                }}
                className="cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

ExplorerTreeRow.displayName = 'ExplorerTreeRow';
