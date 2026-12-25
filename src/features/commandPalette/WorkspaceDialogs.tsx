/**
 * @file src/features/commandPalette/WorkspaceDialogs.tsx
 * @description Sleek, unified floating menu-style confirmation and rename dialogs
 * (`RenameModal`, `DeleteConfirmModal`, and `CreateNodeModal`) that share the exact
 * visual language of CommandPalette, UnifiedDropdown, and StudioMenuDropdown.
 * @calledBy
 *  - src/appContainer/AppModalsLayer.tsx
 *  - src/components/Modals.tsx (compatibility re-export)
 * @collaborators
 *  - src/types.ts (ThemePalette, WorkspaceNode)
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useEffect, useRef, useState } from 'react';
import { Edit3, File, FilePlus2, Folder, FolderPlus, Trash2, X } from 'lucide-react';
import { ThemePalette, WorkspaceNode } from '../../types';
import { hexWithAlpha } from '../../data/themes';

const MENU_UI_FONT = "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";

interface DialogMenuShellProps {
  palette: ThemePalette;
  accentColor?: string;
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

const DialogMenuShell: React.FC<DialogMenuShellProps> = ({
  palette,
  accentColor,
  icon,
  title,
  subtitle,
  onClose,
  children,
}) => {
  const tone = accentColor ?? palette.accent;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <div
      data-no-drag="true"
      className="fixed inset-0 z-[1000] flex items-start justify-center bg-black/25 px-4 pt-[14vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ fontFamily: MENU_UI_FONT }}
    >
      <div
        data-dropdown="true"
        onMouseDown={(e) => e.stopPropagation()}
        className="mf-tooltip-pop w-full max-w-[380px] overflow-hidden rounded-xl shadow-2xl backdrop-blur-xl"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.97),
          border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
          boxShadow: `0 22px 54px -12px ${hexWithAlpha('#000000', 0.65)}`,
        }}
      >
        {/* Unified Menu Header */}
        <div
          className="flex items-center justify-between gap-2.5 px-3.5 py-2.5"
          style={{
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            backgroundColor: hexWithAlpha(palette.bg, 0.35),
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
              style={{
                backgroundColor: hexWithAlpha(tone, 0.14),
                color: tone,
              }}
            >
              {icon}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12px] font-semibold leading-tight" style={{ color: palette.text }}>
                {title}
              </div>
              {subtitle && (
                <div className="truncate font-mono text-[10px] leading-tight" style={{ color: palette.muted }}>
                  {subtitle}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-white/5"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
};

export const CreateNodeModal: React.FC<{
  request: { kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null;
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (kind: 'file' | 'folder', parentId: string | null, name: string) => void;
  onClose: () => void;
}> = ({ request, palette, fontFamily, onConfirm, onClose }) => {
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!request) return;
    setName('');
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [request]);

  if (!request) return null;

  return (
    <DialogMenuShell
      palette={palette}
      icon={
        request.kind === 'folder' ? (
          <FolderPlus className="h-3.5 w-3.5" />
        ) : (
          <FilePlus2 className="h-3.5 w-3.5" />
        )
      }
      title={request.kind === 'folder' ? 'New Folder' : 'New File'}
      subtitle={request.parentPath || '/ (workspace root)'}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            onConfirm(request.kind, request.parentId, name.trim());
            onClose();
          }
        }}
      >
        <div className="p-3.5">
          <input
            ref={inputRef}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              request.kind === 'folder'
                ? 'folder_name or nested/path'
                : 'script.py, query.sql, notes.md'
            }
            className="h-8 w-full rounded-lg px-2.5 text-[12px] outline-none transition-colors"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.8),
              border: `1px solid ${hexWithAlpha(palette.accent, 0.45)}`,
              color: palette.text,
              fontFamily: `"${fontFamily}", monospace`,
            }}
          />
        </div>
        <div
          className="flex items-center justify-between px-3.5 py-2 text-[11px]"
          style={{
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.32)}`,
            backgroundColor: hexWithAlpha(palette.bg, 0.3),
          }}
        >
          <span className="text-[10px]" style={{ color: palette.muted }}>
            Enter create · Esc cancel
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              className="h-7 cursor-pointer rounded-md px-2.5 text-[11px] font-medium transition-colors hover:bg-white/5"
              style={{ color: palette.muted }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="h-7 cursor-pointer rounded-md px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              Create
            </button>
          </div>
        </div>
      </form>
    </DialogMenuShell>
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
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!node) return;
    setName(node.name);
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const dot = node.kind === 'file' ? node.name.lastIndexOf('.') : -1;
      if (dot > 0) el.setSelectionRange(0, dot);
      else el.select();
    });
  }, [node]);

  if (!node) return null;

  const trimmed = name.trim();
  const canSubmit = Boolean(trimmed) && trimmed !== node.name;

  return (
    <DialogMenuShell
      palette={palette}
      icon={<Edit3 className="h-3.5 w-3.5" />}
      title={`Rename ${node.kind === 'folder' ? 'Folder' : 'File'}`}
      subtitle={node.name}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) {
            onConfirm(node.id, trimmed);
            onClose();
          }
        }}
      >
        <div className="p-3.5">
          <input
            ref={inputRef}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-8 w-full rounded-lg px-2.5 text-[12px] outline-none transition-colors"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.8),
              border: `1px solid ${hexWithAlpha(palette.accent, 0.48)}`,
              color: palette.text,
              fontFamily: `"${fontFamily}", monospace`,
            }}
          />
        </div>
        <div
          className="flex items-center justify-between px-3.5 py-2 text-[11px]"
          style={{
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.32)}`,
            backgroundColor: hexWithAlpha(palette.bg, 0.3),
          }}
        >
          <span className="text-[10px]" style={{ color: palette.muted }}>
            Enter rename · Esc cancel
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              className="h-7 cursor-pointer rounded-md px-2.5 text-[11px] font-medium transition-colors hover:bg-white/5"
              style={{ color: palette.muted }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="h-7 cursor-pointer rounded-md px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              Rename
            </button>
          </div>
        </div>
      </form>
    </DialogMenuShell>
  );
};

export const DeleteConfirmModal: React.FC<{
  nodes: WorkspaceNode[];
  palette: ThemePalette;
  fontFamily: string;
  onConfirm: (ids: string[]) => void;
  onClose: () => void;
}> = ({ nodes, palette, fontFamily, onConfirm, onClose }) => {
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (nodes.length === 0) return;
    window.requestAnimationFrame(() => confirmBtnRef.current?.focus());
  }, [nodes]);

  if (nodes.length === 0) return null;

  const isBulk = nodes.length > 1;
  const single = nodes[0];

  const handleConfirm = () => {
    onConfirm(nodes.map((n) => n.id));
    onClose();
  };

  return (
    <DialogMenuShell
      palette={palette}
      accentColor="#FB7185"
      icon={<Trash2 className="h-3.5 w-3.5" />}
      title={isBulk ? `Delete ${nodes.length} Items` : `Delete ${single.kind === 'folder' ? 'Folder' : 'File'}`}
      subtitle={isBulk ? 'Permanent removal' : single.name}
      onClose={onClose}
    >
      <div className="space-y-2.5 p-3.5">
        {isBulk ? (
          <>
            <p className="text-[12px] leading-relaxed" style={{ color: palette.text }}>
              Permanently remove <strong style={{ color: '#FB7185' }}>{nodes.length} selected items</strong> and any nested contents?
            </p>
            <div
              className="mf-no-scrollbar max-h-32 space-y-1 overflow-y-auto rounded-lg p-1.5"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.65),
                border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                fontFamily: `"${fontFamily}", monospace`,
              }}
            >
              {nodes.slice(0, 10).map((n) => (
                <div
                  key={n.id}
                  className="flex items-center gap-2 rounded px-1.5 py-0.5 text-[11px]"
                  style={{ color: palette.muted }}
                >
                  {n.kind === 'folder' ? (
                    <Folder className="h-3 w-3 shrink-0 opacity-70" />
                  ) : (
                    <File className="h-3 w-3 shrink-0 opacity-70" />
                  )}
                  <span className="truncate">{n.kind === 'folder' ? `${n.name}/` : n.name}</span>
                </div>
              ))}
              {nodes.length > 10 && (
                <div className="px-1.5 py-0.5 text-[10px]" style={{ color: palette.muted }}>
                  …and {nodes.length - 10} more
                </div>
              )}
            </div>
          </>
        ) : (
          <div
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.65),
              border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            }}
          >
            {single.kind === 'folder' ? (
              <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: '#FB7185' }} />
            ) : (
              <File className="h-3.5 w-3.5 shrink-0" style={{ color: '#FB7185' }} />
            )}
            <div className="min-w-0 flex-1">
              <div
                className="truncate text-[12px] font-medium"
                style={{ color: palette.text, fontFamily: `"${fontFamily}", monospace` }}
              >
                {single.name}
              </div>
              <div className="text-[10.5px]" style={{ color: palette.muted }}>
                {single.kind === 'folder'
                  ? 'This folder and all files inside it will be permanently deleted.'
                  : 'This file will be permanently deleted.'}
              </div>
            </div>
          </div>
        )}
      </div>

      <div
        className="flex items-center justify-between px-3.5 py-2 text-[11px]"
        style={{
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.32)}`,
          backgroundColor: hexWithAlpha(palette.bg, 0.3),
        }}
      >
        <span className="text-[10px]" style={{ color: palette.muted }}>
          Enter confirm · Esc cancel
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClose}
            className="h-7 cursor-pointer rounded-md px-2.5 text-[11px] font-medium transition-colors hover:bg-white/5"
            style={{ color: palette.muted }}
          >
            Cancel
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={handleConfirm}
            className="h-7 cursor-pointer rounded-md px-3 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 outline-none focus:ring-2 focus:ring-rose-400/50"
            style={{ backgroundColor: '#F43F5E' }}
          >
            {isBulk ? `Delete ${nodes.length}` : 'Delete'}
          </button>
        </div>
      </div>
    </DialogMenuShell>
  );
};
