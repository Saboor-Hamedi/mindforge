/**
 * @file src/components/ui/ConfirmDialogHost.tsx
 * @description Global non-blocking confirmation dialog rendered inside the app shell.
 * Reuses the exact `DialogMenuShell` floating popover style and position as
 * `DeleteConfirmModal`, plus an optional "Never ask me again" checkbox persisted
 * to `app_config.json`.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Trash2 } from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DialogMenuShell } from '../../features/commandPalette/WorkspaceDialogs';
import {
  resolveActiveConfirmDialog,
  subscribeConfirmDialog,
  type ConfirmDialogRequest,
} from '../../utils/confirmDialog';

export interface ConfirmDialogHostProps {
  palette: ThemePalette;
}

export const ConfirmDialogHost: React.FC<ConfirmDialogHostProps> = ({ palette }) => {
  const [req, setReq] = useState<ConfirmDialogRequest | null>(null);
  const [dontAskAgain, setDontAskAgain] = useState(false);
  const dontAskAgainRef = useRef(false);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  dontAskAgainRef.current = dontAskAgain;

  useEffect(
    () =>
      subscribeConfirmDialog((next) => {
        setDontAskAgain(false);
        setReq(next);
      }),
    []
  );

  useEffect(() => {
    if (!req) return;
    window.requestAnimationFrame(() => confirmBtnRef.current?.focus());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        resolveActiveConfirmDialog(true, dontAskAgainRef.current);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [req]);

  if (!req) return null;

  const showDontAsk = Boolean(req.dontAskAgainLabel || req.dontAskAgainConfigKey);
  const dontAskLabel = req.dontAskAgainLabel || 'Never ask me again';
  const handleClose = () => resolveActiveConfirmDialog(false, false);
  const handleConfirm = () => resolveActiveConfirmDialog(true, dontAskAgainRef.current);

  return (
    <DialogMenuShell
      palette={palette}
      accentColor={req.destructive ? '#FB7185' : palette.accent}
      icon={req.destructive ? <Trash2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
      title={req.title}
      subtitle={req.subtitle}
      onClose={handleClose}
    >
      <div className="space-y-2.5 p-3.5">
        <div
          className="rounded-lg px-2.5 py-2 text-[12px] leading-relaxed"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.65),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            color: palette.text,
          }}
        >
          {req.message}
        </div>

        {req.detail && (
          <pre
            className="mf-no-scrollbar max-h-28 overflow-auto rounded-lg px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.65),
              border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
              color: palette.muted,
            }}
          >
            {req.detail}
          </pre>
        )}

        {showDontAsk && (
          <label
            className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11.5px] select-none"
            style={{ color: palette.muted }}
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={dontAskAgain}
              onClick={() => setDontAskAgain((v) => !v)}
              className="flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] transition-colors"
              style={{
                backgroundColor: dontAskAgain ? palette.accent : hexWithAlpha(palette.bg, 0.8),
                border: `1px solid ${dontAskAgain ? palette.accent : hexWithAlpha(palette.border, 0.75)}`,
                color: palette.bg,
              }}
            >
              {dontAskAgain && <Check className="h-2.5 w-2.5 stroke-[3]" />}
            </button>
            <span onClick={() => setDontAskAgain((v) => !v)}>{dontAskLabel}</span>
          </label>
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
            onClick={handleClose}
            className="h-7 cursor-pointer rounded-md px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            {req.cancelLabel || 'Cancel'}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={handleConfirm}
            className="h-7 cursor-pointer rounded-md px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 outline-none focus:ring-2 focus:ring-rose-400/50"
            style={{
              backgroundColor: req.destructive ? '#F43F5E' : palette.accent,
              color: req.destructive ? '#FFFFFF' : palette.bg,
            }}
          >
            {req.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </DialogMenuShell>
  );
};
