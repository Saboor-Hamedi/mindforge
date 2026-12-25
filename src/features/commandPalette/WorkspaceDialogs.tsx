/**
 * @file src/features/commandPalette/WorkspaceDialogs.tsx
 * @description Focused file/folder confirmation dialogs (`CreateNodeModal`, `RenameModal`,
 * and `DeleteConfirmModal`) extracted cleanly from the old bloated `Modals.tsx`.
 * @calledBy
 *  - src/appContainer/AppModalsLayer.tsx
 *  - src/components/Modals.tsx (compatibility re-export)
 * @collaborators
 *  - src/types.ts (ThemePalette, WorkspaceNode)
 */
import React, { useEffect, useState } from 'react';
import { ThemePalette, WorkspaceNode } from '../../types';

export const CreateNodeModal: React.FC<{
  request: { kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null;
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (kind: 'file' | 'folder', parentId: string | null, name: string) => void;
  onClose: () => void;
}> = ({ request, palette, fontFamily, onConfirm, onClose }) => {
  const [name, setName] = useState('');

  useEffect(() => {
    if (request) setName('');
  }, [request]);

  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            onConfirm(request.kind, request.parentId, name.trim());
            onClose();
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl p-5 shadow-2xl"
        style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.accent}` }}
      >
        <div>
          <div className="text-xs font-bold" style={{ color: palette.accent }}>
            {request.kind === 'folder' ? 'New Directory' : 'New Source File'}
          </div>
          <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
            Location: {request.parentPath || '/ (workspace root)'}
          </div>
        </div>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={
            request.kind === 'folder'
              ? 'e.g. components or services'
              : 'e.g. script.py, query.sql, init.lua, notes.md'
          }
          className="w-full rounded px-3 py-2 text-xs outline-none"
          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
        />
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" onClick={onClose} className="cursor-pointer rounded px-3 py-1.5" style={{ backgroundColor: palette.surface, color: palette.muted }}>
            Cancel
          </button>
          <button type="submit" className="cursor-pointer rounded px-4 py-1.5 font-semibold" style={{ backgroundColor: palette.accent, color: palette.bg }}>
            Create
          </button>
        </div>
      </form>
    </div>
  );
};

export const RenameModal: React.FC<{
  node: WorkspaceNode | null;
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (id: string, newName: string) => void;
  onClose: () => void;
}> = ({ node, palette, fontFamily, onConfirm, onClose }) => {
  const [name, setName] = useState('');

  useEffect(() => {
    if (node) setName(node.name);
  }, [node]);

  if (!node) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            onConfirm(node.id, name.trim());
            onClose();
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl p-5 shadow-2xl"
        style={{ backgroundColor: palette.sidebarBg, border: `1px solid ${palette.accent}` }}
      >
        <div className="text-xs font-bold" style={{ color: palette.accent }}>
          Rename {node.kind === 'folder' ? 'Directory' : 'File'}
        </div>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded px-3 py-2 text-xs outline-none"
          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
        />
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" onClick={onClose} className="cursor-pointer rounded px-3 py-1.5" style={{ backgroundColor: palette.surface, color: palette.muted }}>
            Cancel
          </button>
          <button type="submit" className="cursor-pointer rounded px-4 py-1.5 font-semibold" style={{ backgroundColor: palette.accent, color: palette.bg }}>
            Rename
          </button>
        </div>
      </form>
    </div>
  );
};

export const DeleteConfirmModal: React.FC<{
  nodes: WorkspaceNode[];
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (ids: string[]) => void;
  onClose: () => void;
}> = ({ nodes, palette, fontFamily, onConfirm, onClose }) => {
  if (nodes.length === 0) return null;

  const isBulk = nodes.length > 1;
  const single = nodes[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl p-5 shadow-2xl"
        style={{ backgroundColor: palette.sidebarBg, border: '1px solid rgba(244,63,94,0.65)' }}
      >
        <div className="text-xs font-bold text-rose-400">
          {isBulk ? `Bulk Delete ${nodes.length} Items` : `Delete ${single.kind === 'folder' ? 'Directory' : 'File'}`}
        </div>
        {isBulk ? (
          <div className="space-y-2 text-xs">
            <p className="leading-relaxed" style={{ color: palette.text }}>
              Permanently remove <strong style={{ color: palette.accent }}>{nodes.length} selected items</strong> (including any nested folder contents)?
            </p>
            <div className="max-h-32 space-y-1 overflow-y-auto rounded p-2 text-[11px]" style={{ backgroundColor: palette.surface, color: palette.muted }}>
              {nodes.slice(0, 10).map((n) => (
                <div key={n.id} className="truncate">
                  {n.kind === 'folder' ? `${n.name}/` : n.name}
                </div>
              ))}
              {nodes.length > 10 && <div>…and {nodes.length - 10} more</div>}
            </div>
          </div>
        ) : (
          <p className="text-xs leading-relaxed" style={{ color: palette.text }}>
            Permanently remove <strong style={{ color: palette.accent }}>{single.name}</strong>
            {single.kind === 'folder' ? ' and all files inside it' : ''}?
          </p>
        )}
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" onClick={onClose} className="cursor-pointer rounded px-3 py-1.5" style={{ backgroundColor: palette.surface, color: palette.muted }}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm(nodes.map((n) => n.id));
              onClose();
            }}
            className="cursor-pointer rounded bg-rose-500 px-4 py-1.5 font-semibold text-white"
          >
            {isBulk ? `Delete ${nodes.length} Items` : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
};
