/**
 * @file src/components/ui/ConfirmDialogHost.tsx
 * @description Global non-blocking confirmation dialog rendered inside the app shell.
 * Subscribes to `src/utils/confirmDialog.ts` and replaces native `window.confirm`.
 */
import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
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

  useEffect(() => subscribeConfirmDialog(setReq), []);

  useEffect(() => {
    if (!req) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        resolveActiveConfirmDialog(false);
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        resolveActiveConfirmDialog(true);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [req]);

  if (!req) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4"
      style={{
        backgroundColor: 'rgba(0, 0, 0, 0.56)',
        backdropFilter: 'blur(4px)',
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="mf-confirm-title"
      onClick={() => resolveActiveConfirmDialog(false)}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-xl"
        style={{
          backgroundColor: palette.surface,
          border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-3 p-5">
          <div className="flex items-start gap-3">
            {req.destructive && (
              <div
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{ backgroundColor: hexWithAlpha('#F43F5E', 0.14), color: '#FB7185' }}
              >
                <AlertTriangle className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <h2 id="mf-confirm-title" className="text-[14px] font-semibold" style={{ color: palette.text }}>
                {req.title}
              </h2>
              <p className="text-[13px] leading-[1.6]" style={{ color: hexWithAlpha(palette.text, 0.84) }}>
                {req.message}
              </p>
            </div>
          </div>

          {req.detail && (
            <pre
              className="max-h-32 overflow-auto rounded-lg px-3 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.7),
                border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                color: palette.muted,
              }}
            >
              {req.detail}
            </pre>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-3"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.32),
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <button
            type="button"
            onClick={() => resolveActiveConfirmDialog(false)}
            className="cursor-pointer rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
            style={{ color: palette.muted }}
          >
            {req.cancelLabel || 'Cancel'}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => resolveActiveConfirmDialog(true)}
            className="cursor-pointer rounded-lg px-3.5 py-1.5 text-[12px] font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: req.destructive ? '#E11D48' : palette.accent,
              color: req.destructive ? '#FFFFFF' : palette.bg,
            }}
          >
            {req.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
};
