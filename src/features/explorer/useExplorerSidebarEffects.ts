/**
 * @file src/features/explorer/useExplorerSidebarEffects.ts
 * @description Window event listeners, input focus orchestration, active-file
 * reveal helper, and drag-resize pointer handling extracted from ExplorerSidebar.
 *
 * Isolating these DOM/event lifecycles keeps `ExplorerSidebar.tsx` cleanly
 * focused on state composition and layout under the 700-line ceiling.
 */
import React, { useCallback, useEffect } from 'react';
import { WorkspaceNode } from '../../types';
import { ContextMenuState, InlineCreateState } from './explorerTypes';

interface UseExplorerSidebarEffectsParams {
  width: number;
  activeFileId: string | null;
  focusedFolderId: string | null;
  renamingId: string | null;
  inlineCreate: InlineCreateState | null;
  contextMenu: ContextMenuState | null;
  bodyContextMenu: { x: number; y: number } | null;
  nodesById: Map<string, WorkspaceNode>;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  createInputRef: React.RefObject<HTMLInputElement | null>;
  onResizeWidth?: (nextWidth: number) => void;
  onStatusToast: (msg: string) => void;
  scrollToNode: (nodeId: string, block?: 'center' | 'nearest') => void;
  setExpanded: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setFocusedFolderId: React.Dispatch<React.SetStateAction<string | null>>;
  setLastClickedId: React.Dispatch<React.SetStateAction<string | null>>;
  setRenamingId: React.Dispatch<React.SetStateAction<string | null>>;
  setInlineCreate: React.Dispatch<React.SetStateAction<InlineCreateState | null>>;
  setCreateDraft: React.Dispatch<React.SetStateAction<string>>;
  setContextMenu: React.Dispatch<React.SetStateAction<ContextMenuState | null>>;
  setBodyContextMenu: React.Dispatch<React.SetStateAction<{ x: number; y: number } | null>>;
  setShowFilter: React.Dispatch<React.SetStateAction<boolean>>;
  setTreeFilter: React.Dispatch<React.SetStateAction<string>>;
  setResizing: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useExplorerSidebarEffects({
  width,
  activeFileId,
  focusedFolderId,
  renamingId,
  inlineCreate,
  contextMenu,
  bodyContextMenu,
  nodesById,
  renameInputRef,
  createInputRef,
  onResizeWidth,
  onStatusToast,
  scrollToNode,
  setExpanded,
  setFocusedFolderId,
  setLastClickedId,
  setRenamingId,
  setInlineCreate,
  setCreateDraft,
  setContextMenu,
  setBodyContextMenu,
  setShowFilter,
  setTreeFilter,
  setResizing,
}: UseExplorerSidebarEffectsParams) {
  // Reveal-node global event (O(1) ancestor lookup via nodesById)
  useEffect(() => {
    const onRevealNode = (ev: Event) => {
      const nodeId = (ev as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
      if (!nodeId) return;
      const target = nodesById.get(nodeId);
      if (!target) return;
      const toExpand: string[] = [];
      if (target.kind === 'folder') {
        toExpand.push(target.id);
        setFocusedFolderId(target.id);
      }
      let curParent = target.parentId;
      let guard = 0;
      while (curParent && guard++ < 64) {
        toExpand.push(curParent);
        curParent = nodesById.get(curParent)?.parentId ?? null;
      }
      if (toExpand.length > 0) {
        setExpanded((prev) => {
          const next = { ...prev };
          for (const id of toExpand) next[id] = true;
          return next;
        });
      }
      setLastClickedId(target.id);
      window.setTimeout(() => scrollToNode(target.id, 'center'), 60);
    };
    window.addEventListener('mindforge:reveal-node', onRevealNode);
    return () => window.removeEventListener('mindforge:reveal-node', onRevealNode);
  }, [nodesById, scrollToNode, setExpanded, setFocusedFolderId, setLastClickedId]);

  useEffect(() => {
    if (focusedFolderId && !nodesById.has(focusedFolderId)) setFocusedFolderId(null);
  }, [nodesById, focusedFolderId, setFocusedFolderId]);

  // Select filename stem (excluding extension) when entering inline rename mode
  useEffect(() => {
    if (!renamingId) return;
    requestAnimationFrame(() => {
      const el = renameInputRef.current;
      if (!el) return;
      el.focus();
      const dot = el.value.lastIndexOf('.');
      if (dot > 0) el.setSelectionRange(0, dot);
      else el.select();
    });
  }, [renamingId, renameInputRef]);

  // Focus newly mounted inline create input across paint frames
  useEffect(() => {
    if (!inlineCreate) return;
    const focusInput = () => createInputRef.current?.focus();
    requestAnimationFrame(focusInput);
    const timer = window.setTimeout(focusInput, 40);
    return () => window.clearTimeout(timer);
  }, [inlineCreate, createInputRef]);

  // Global shortcut event to trigger inline file/folder creation from Command Dock or menus
  useEffect(() => {
    const onGlobalInlineCreate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind?: 'file' | 'folder'; parentId?: string | null }>).detail;
      const kind = detail?.kind === 'folder' ? 'folder' : 'file';
      const targetParent = detail?.parentId !== undefined ? detail.parentId : focusedFolderId;
      if (targetParent) setExpanded((p) => ({ ...p, [targetParent]: true }));
      setRenamingId(null);
      setCreateDraft('');
      setContextMenu(null);
      setBodyContextMenu(null);
      setInlineCreate({ kind, parentId: targetParent });
    };
    window.addEventListener('mindforge:explorer-inline-create', onGlobalInlineCreate);
    return () => window.removeEventListener('mindforge:explorer-inline-create', onGlobalInlineCreate);
  }, [
    focusedFolderId,
    setBodyContextMenu,
    setContextMenu,
    setCreateDraft,
    setExpanded,
    setInlineCreate,
    setRenamingId,
  ]);

  // Dismiss Explorer context menus when clicking outside dropdown portals
  useEffect(() => {
    if (!contextMenu && !bodyContextMenu) return;
    const close = (e: Event) => {
      const target = e.target;
      if (
        target instanceof Element &&
        (target.closest('[data-mf-dropdown="true"]') || target.closest('[data-mf-submenu="true"]'))
      ) {
        return;
      }
      setContextMenu(null);
      setBodyContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [contextMenu, bodyContextMenu, setBodyContextMenu, setContextMenu]);

  /** Expands every ancestor folder of the active editor tab and scrolls it into view. */
  const revealActiveFile = useCallback(() => {
    if (!activeFileId) {
      onStatusToast('No active file open');
      return;
    }
    const targetNode = nodesById.get(activeFileId);
    if (!targetNode) {
      onStatusToast('Active file not found in Explorer');
      return;
    }
    const ancestors: string[] = [];
    let cur = targetNode.parentId ?? null;
    while (cur) {
      ancestors.push(cur);
      cur = nodesById.get(cur)?.parentId ?? null;
    }
    if (ancestors.length > 0) {
      setExpanded((prev) => {
        const next = { ...prev };
        for (const id of ancestors) next[id] = true;
        return next;
      });
    }
    setShowFilter(false);
    setTreeFilter('');
    setLastClickedId(activeFileId);
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => scrollToNode(activeFileId, 'center'))
    );
  }, [
    activeFileId,
    nodesById,
    onStatusToast,
    scrollToNode,
    setExpanded,
    setLastClickedId,
    setShowFilter,
    setTreeFilter,
  ]);

  /** Pointer drag handler for smoothly resizing the Explorer sidebar width. */
  const startResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!onResizeWidth) return;
      e.preventDefault();
      setResizing(true);
      const startX = e.clientX;
      const startW = width;
      const onMove = (mv: PointerEvent) => {
        if ((mv.buttons & 1) === 0) return onUp();
        onResizeWidth(Math.max(180, Math.min(520, startW + (mv.clientX - startX))));
      };
      const onUp = () => {
        setResizing(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('blur', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      window.addEventListener('blur', onUp);
    },
    [onResizeWidth, setResizing, width]
  );

  return { revealActiveFile, startResize };
}
