/**
 * @file src/features/explorer/explorerTree.tsx
 * @description Recursive file & folder tree renderer for ExplorerSidebar.
 * Renders indent guides, icons, inline create/rename inputs, hover actions, and
 * `data-explorer-drop-id` hit-targets for Tauri-safe pointer drag-and-drop.
 * @calledBy src/components/ExplorerSidebar.tsx
 */
import React from 'react';
import {
  CheckSquare,
  Edit3,
  EyeOff,
  FilePlus2,
  FolderPlus,
  Minus,
  Plus,
  Square,
  Trash2,
} from 'lucide-react';
import { ThemePalette, WorkspaceNode } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { inferLanguageFromName } from '../../utils/workspace';
import { FileIconThemeId } from './iconThemeStore';
import { FileTypeIcon, FolderTypeIcon } from './FileTypeIcon';
import { countLinesFast, InlineCreateState } from './explorerTypes';

export interface ExplorerTreeProps {
  childrenByParent: Map<string | null, WorkspaceNode[]>;
  visibleByFilter: Set<string> | null;
  expanded: Record<string, boolean>;
  activeFileId: string | null;
  focusedFolderId: string | null;
  selectedIds: Set<string>;
  showCheckboxes: boolean;
  lastClickedId: string | null;
  renamingId: string | null;
  renameDraft: string;
  setRenameDraft: (val: string) => void;
  commitInlineRename: () => void;
  cancelInlineRename: () => void;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  inlineCreate: InlineCreateState | null;
  createDraft: string;
  setCreateDraft: (val: string) => void;
  commitInlineCreate: () => void;
  cancelInlineCreate: () => void;
  createInputRef: React.RefObject<HTMLInputElement | null>;
  dropTargetId: string | '__root__' | null;
  draggingIds: Set<string>;
  nodePathMap: Map<string, string>;
  excludedIdSet: Set<string>;
  gitStatusByPath?: Record<string, 'M' | 'A' | 'D' | 'U'>;
  gitDirtyFolders?: Set<string>;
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
  onToggleSelected: (id: string) => void;
  onStartInlineCreate: (kind: 'file' | 'folder', parentId: string | null) => void;
  onStartInlineRename: (node: WorkspaceNode) => void;
  onRequestDeleteNode: (node: WorkspaceNode) => void;
}

export const ExplorerTree: React.FC<ExplorerTreeProps> = ({
  childrenByParent,
  visibleByFilter,
  expanded,
  activeFileId,
  focusedFolderId,
  selectedIds,
  showCheckboxes,
  lastClickedId,
  renamingId,
  renameDraft,
  setRenameDraft,
  commitInlineRename,
  cancelInlineRename,
  renameInputRef,
  inlineCreate,
  createDraft,
  setCreateDraft,
  commitInlineCreate,
  cancelInlineCreate,
  createInputRef,
  dropTargetId,
  draggingIds,
  nodePathMap,
  excludedIdSet,
  gitStatusByPath,
  gitDirtyFolders,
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
  onToggleSelected,
  onStartInlineCreate,
  onStartInlineRename,
  onRequestDeleteNode,
}) => {
  const countDirectChildren = (folderId: string): number =>
    (childrenByParent.get(folderId) ?? []).length;

  const renderInlineCreateRow = (depth: number) => {
    if (!inlineCreate) return null;
    return (
      <div
        className="relative flex items-center gap-[5px] rounded-[3px] py-[2.5px] pr-2 text-[11.5px]"
        style={{
          paddingLeft: `${depth * 12 + 8}px`,
          backgroundColor: hexWithAlpha(palette.text, 0.05),
        }}
      >
        {Array.from({ length: depth }).map((_, d) => (
          <span
            key={d}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 w-px"
            style={{
              left: `${d * 12 + 13}px`,
              backgroundColor: hexWithAlpha(palette.border, 0.25),
            }}
          />
        ))}
        {inlineCreate.kind === 'folder' ? (
          <FolderPlus className="h-[13px] w-[13px] shrink-0 opacity-75" style={{ color: palette.muted }} />
        ) : (
          <FilePlus2 className="h-[13px] w-[13px] shrink-0 opacity-75" style={{ color: palette.muted }} />
        )}
        <input
          ref={createInputRef}
          value={createDraft}
          onChange={(e) => setCreateDraft(e.target.value)}
          onBlur={commitInlineCreate}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              commitInlineCreate();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelInlineCreate();
            }
          }}
          placeholder={inlineCreate.kind === 'folder' ? 'folder_name or a/b' : 'script.py or dir/app.py'}
          className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs outline-none"
          style={{
            backgroundColor: palette.bg,
            border: `1px solid ${palette.accent}`,
            color: palette.text,
          }}
        />
      </div>
    );
  };

  const renderBranch = (parentId: string | null, depth: number): React.ReactNode => {
    const list = (childrenByParent.get(parentId) ?? []).filter(
      (n) => !visibleByFilter || visibleByFilter.has(n.id)
    );
    const creatingHere = inlineCreate && inlineCreate.parentId === parentId;

    return (
      <>
        {creatingHere && renderInlineCreateRow(depth)}
        {list.map((node) => {
          const isFolder = node.kind === 'folder';
          const isOpen = visibleByFilter ? true : (expanded[node.id] ?? true);
          const isActive = !isFolder && node.id === activeFileId;
          const isFocusedFolder = isFolder && focusedFolderId === node.id;
          const isSelected = selectedIds.has(node.id);
          const isRenaming = renamingId === node.id;
          const isDropHere = isFolder && dropTargetId === node.id;
          const isBeingDragged = draggingIds.has(node.id);
          const lang = !isFolder ? node.language ?? inferLanguageFromName(node.name) : null;
          const childCount = isFolder ? countDirectChildren(node.id) : 0;
          const nodePath = nodePathMap.get(node.id) ?? node.name;
          const fileLineCount = !isFolder ? countLinesFast(node.content) : 0;
          const isExcludedNode = excludedIdSet.has(node.id);
          const normNodePath = nodePath.replace(/\\/g, '/').replace(/^\/+/, '');
          const gitBadge = !isFolder ? gitStatusByPath?.[normNodePath] ?? null : null;
          const folderHasGitChanges = isFolder ? Boolean(gitDirtyFolders?.has(normNodePath)) : false;
          const gitBadgeColor =
            gitBadge === 'A' || gitBadge === 'U'
              ? palette.isLight ? '#059669' : '#34D399'
              : gitBadge === 'D'
                ? palette.isLight ? '#E11D48' : '#FB7185'
                : gitBadge === 'M'
                  ? palette.isLight ? '#D97706' : '#FBBF24'
                  : undefined;
          const isKeyboardFocus = lastClickedId === node.id && !isActive && !isSelected;
          const dropId = isFolder ? node.id : node.parentId ?? '__root__';

          return (
            <div key={node.id}>
              <div
                ref={(el) => {
                  if (el) rowElMapRef.current.set(node.id, el);
                  else rowElMapRef.current.delete(node.id);
                }}
                data-explorer-drop-id={dropId}
                data-explorer-node-id={node.id}
                data-tooltip={!isRenaming && draggingIds.size === 0 ? nodePath : undefined}
                data-tooltip-sub={
                  !isRenaming && draggingIds.size === 0
                    ? isFolder
                      ? `${childCount} ${childCount === 1 ? 'item' : 'items'}`
                      : `${(lang ?? 'text').toUpperCase()} · ${fileLineCount}L`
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
                    : isSelected
                      ? hexWithAlpha(palette.accent, 0.12)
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
                  color:
                    isSelected || isActive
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
                  {showCheckboxes && (
                    <button
                      type="button"
                      data-tooltip={isSelected ? 'Deselect item' : 'Select for bulk action'}
                      data-tooltip-pos="right"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelected(node.id);
                      }}
                      className="shrink-0 cursor-pointer"
                      style={{ color: isSelected ? palette.accent : palette.muted }}
                    >
                      {isSelected ? <CheckSquare className="h-3 w-3" /> : <Square className="h-3 w-3" />}
                    </button>
                  )}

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

              {isFolder && isOpen && (
                <div>
                  {isDropHere && draggingIds.size > 0 && (
                    <div
                      data-explorer-drop-id={node.id}
                      className="mx-1.5 my-[2px] flex items-center gap-1.5 rounded-[3px] px-2 py-[3px] text-[10.5px] font-medium"
                      style={{
                        marginLeft: `${(depth + 1) * 12 + 8}px`,
                        backgroundColor: hexWithAlpha(palette.accent, 0.1),
                        border: `1px dashed ${hexWithAlpha(palette.accent, 0.65)}`,
                        color: palette.accent,
                      }}
                    >
                      <span>Drop into {node.name}</span>
                    </div>
                  )}
                  {renderBranch(node.id, depth + 1)}
                  {childCount === 0 && !isDropHere && !(inlineCreate && inlineCreate.parentId === node.id) && (
                    <div
                      data-explorer-drop-id={node.id}
                      className="relative py-[2px] text-[10.5px] italic opacity-35"
                      style={{
                        paddingLeft: `${(depth + 1) * 12 + 20}px`,
                        color: palette.muted,
                      }}
                    >
                      empty
                    </div>
                  )}
                </div>
              )}
              {isFolder && !isOpen && isDropHere && draggingIds.size > 0 && (
                <div
                  data-explorer-drop-id={node.id}
                  className="mx-1.5 my-[2px] flex items-center gap-1.5 rounded-[3px] px-2 py-[3px] text-[10.5px] font-medium"
                  style={{
                    marginLeft: `${(depth + 1) * 12 + 8}px`,
                    backgroundColor: hexWithAlpha(palette.accent, 0.1),
                    border: `1px dashed ${hexWithAlpha(palette.accent, 0.65)}`,
                    color: palette.accent,
                  }}
                >
                  <span>Drop into {node.name}</span>
                </div>
              )}
            </div>
          );
        })}
      </>
    );
  };

  return <>{renderBranch(null, 0)}</>;
};

export interface ExplorerEmptyStateProps {
  workspaceRootPath?: string | null;
  palette: ThemePalette;
  onChooseProjectFolder?: () => void;
}

export const ExplorerEmptyState: React.FC<ExplorerEmptyStateProps> = ({
  workspaceRootPath,
  palette,
  onChooseProjectFolder,
}) => (
  <div
    className="flex h-full min-h-[240px] w-full flex-col items-center justify-center gap-2 px-4 py-10 text-center"
    style={{ fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
  >
    <p
      className="text-[12.5px] font-normal tracking-[-0.005em]"
      style={{ color: palette.muted }}
    >
      {workspaceRootPath ? 'Folder is empty' : 'No folder open'}
    </p>
    {onChooseProjectFolder && (
      <button
        type="button"
        onClick={onChooseProjectFolder}
        className="cursor-pointer bg-transparent p-0 text-[12px] font-medium transition-opacity hover:underline hover:opacity-100"
        style={{ color: palette.accent, opacity: 0.9 }}
      >
        {workspaceRootPath ? 'Switch Folder' : 'Open Project'}
      </button>
    )}
  </div>
);
