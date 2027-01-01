/**
 * @file src/features/explorer/useExplorerClipboardPaste.ts
 * @description Handles Ctrl+V / Cmd+V pasting of images and files directly into the focused
 * Explorer folder with automatic unique-filename collision avoidance.
 * @calledBy src/components/ExplorerSidebar.tsx
 */
import React, { useCallback } from 'react';
import type { WorkspaceNode } from '../../types';

interface UseExplorerClipboardPasteArgs {
  view: string;
  focusedFolderId: string | null;
  nodes: WorkspaceNode[];
  onCreateNode: (kind: 'file' | 'folder', parentId: string | null, name: string, content?: string) => void;
  setExpanded: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  onStatusToast?: (msg: string) => void;
}

export function useExplorerClipboardPaste({
  view,
  focusedFolderId,
  nodes,
  onCreateNode,
  setExpanded,
  onStatusToast,
}: UseExplorerClipboardPasteArgs) {
  return useCallback(
    (e: React.ClipboardEvent<HTMLElement>) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (view !== 'explorer') return;

      const items = Array.from(e.clipboardData?.items ?? []);
      const files = Array.from(e.clipboardData?.files ?? []);
      const imageItems = items.filter((it) => it.kind === 'file' && it.type.startsWith('image/'));
      if (imageItems.length === 0 && files.length === 0) return;

      e.preventDefault();
      e.stopPropagation();

      const targetParentId = focusedFolderId ?? null;
      const existingNames = new Set(
        nodes
          .filter((n) => n.parentId === targetParentId)
          .map((n) => n.name.toLowerCase())
      );

      const allocateUniqueName = (desired: string): string => {
        const clean = desired.trim().replace(/[\\/]/g, '_') || 'pasted-file';
        if (!existingNames.has(clean.toLowerCase())) {
          existingNames.add(clean.toLowerCase());
          return clean;
        }
        const dot = clean.lastIndexOf('.');
        const base = dot > 0 ? clean.slice(0, dot) : clean;
        const ext = dot > 0 ? clean.slice(dot) : '';
        let n = 1;
        while (existingNames.has(`${base}-${n}${ext}`.toLowerCase())) {
          n++;
        }
        const next = `${base}-${n}${ext}`;
        existingNames.add(next.toLowerCase());
        return next;
      };

      const readFileAsDataUrl = (blob: Blob): Promise<string> =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(reader.error ?? new Error('Failed to read image'));
          reader.readAsDataURL(blob);
        });

      const toProcess: File[] =
        files.length > 0
          ? files
          : imageItems
              .map((it) => it.getAsFile())
              .filter((f): f is File => f !== null);

      if (toProcess.length === 0) return;

      void (async () => {
        let count = 0;
        let lastName = '';
        for (const file of toProcess) {
          const isRasterImgExt = /\.(png|jpe?g|gif|webp|bmp|ico|icns|avif)$/i.test(file.name || '');
          const isImg =
            (file.type.startsWith('image/') && !file.type.includes('svg')) || isRasterImgExt;
          const extFromType =
            file.type.split('/')[1]?.replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'png';
          const rawName =
            file.name && file.name !== 'image.png'
              ? file.name
              : isImg
                ? `pasted-image.${extFromType}`
                : 'pasted-file.txt';
          const uniqueName = allocateUniqueName(rawName);
          try {
            const content = isImg ? await readFileAsDataUrl(file) : await file.text();
            onCreateNode('file', targetParentId, uniqueName, content);
            count++;
            lastName = uniqueName;
          } catch {
            // Skip unreadable clipboard item
          }
        }
        if (count > 0) {
          if (targetParentId) {
            setExpanded((prev) => ({ ...prev, [targetParentId]: true }));
          }
          onStatusToast?.(count === 1 ? `Pasted ${lastName}` : `Pasted ${count} files`);
        }
      })();
    },
    [view, focusedFolderId, nodes, onCreateNode, setExpanded, onStatusToast]
  );
}
