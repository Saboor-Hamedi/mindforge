/**
 * @file src/components/setting/KeybindingRecorderModal.tsx
 * @description Sleek centered modal dialog for recording, swapping, resetting, and unbinding
 * keyboard shortcuts. Shares the exact visual shell of RenameModal & DeleteConfirmModal.
 */
import React, { useEffect, useRef } from 'react';
import { AlertTriangle, ArrowLeftRight, Keyboard, RotateCcw, Trash2, X } from 'lucide-react';
import { IdeKeybinding, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { formatKeyComboDisplay } from '../../utils/vscodeImport';
import { getDropdownSurfaceStyle } from '../ui';

const MENU_UI_FONT = "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";

interface KeybindingRecorderModalProps {
  binding: IdeKeybinding | null;
  defaultKeys?: string;
  pendingCombo: string;
  conflictBinding: IdeKeybinding | null;
  palette: ThemePalette;
  onSelectCombo: (combo: string) => void;
  onCommit: (mode: 'save' | 'unbind-other' | 'swap') => void;
  onUnbind: () => void;
  onResetDefault: () => void;
  onClose: () => void;
}

const Keycaps: React.FC<{ combo: string; palette: ThemePalette; accent?: boolean; muted?: boolean }> = ({
  combo,
  palette,
  accent,
  muted,
}) => {
  if (!combo) {
    return (
      <span className="font-mono text-[11px] italic" style={{ color: hexWithAlpha(palette.muted, 0.78) }}>
        Unbound
      </span>
    );
  }
  const parts = formatKeyComboDisplay(combo).split('+');
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-1">
      {parts.map((part, i) => (
        <React.Fragment key={`${part}-${i}`}>
          {i > 0 && (
            <span className="text-[10px] font-medium" style={{ color: hexWithAlpha(palette.muted, 0.7) }}>
              +
            </span>
          )}
          <kbd
            className="inline-flex min-w-[26px] items-center justify-center rounded-[5px] px-2 py-1 font-mono text-[11.5px] font-semibold leading-none shadow-sm"
            style={{
              backgroundColor: accent
                ? hexWithAlpha(palette.accent, 0.16)
                : muted
                  ? hexWithAlpha(palette.surface, 0.45)
                  : palette.bg,
              border: `1px solid ${
                accent
                  ? hexWithAlpha(palette.accent, 0.55)
                  : hexWithAlpha(palette.border, 0.55)
              }`,
              color: accent ? palette.accent : muted ? hexWithAlpha(palette.text, 0.7) : palette.text,
              boxShadow: accent
                ? `0 1px 0 ${hexWithAlpha(palette.accent, 0.25)}`
                : `0 1px 0 ${hexWithAlpha(palette.border, 0.35)}`,
            }}
          >
            {part}
          </kbd>
        </React.Fragment>
      ))}
    </span>
  );
};

export const KeybindingRecorderModal: React.FC<KeybindingRecorderModalProps> = ({
  binding,
  defaultKeys,
  pendingCombo,
  conflictBinding,
  palette,
  onSelectCombo,
  onCommit,
  onUnbind,
  onResetDefault,
  onClose,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!binding) return;
    window.requestAnimationFrame(() => modalRef.current?.focus());
  }, [binding]);

  if (!binding) return null;

  const hasConflict = Boolean(conflictBinding);
  const canSwap = hasConflict && Boolean(binding.keys);
  const isSameAsCurrent = Boolean(pendingCombo) && pendingCombo.toLowerCase() === binding.keys.toLowerCase();
  const isModified = typeof defaultKeys === 'string' && defaultKeys !== binding.keys;

  return (
    <div
      data-no-drag="true"
      data-keybinding-recorder="true"
      className="fixed inset-0 z-[1050] flex items-start justify-center bg-black/30 px-4 pt-[15vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ fontFamily: MENU_UI_FONT }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        data-dropdown="true"
        onMouseDown={(e) => e.stopPropagation()}
        className="mf-popover-down w-full max-w-[404px] overflow-hidden rounded-[8px] outline-none"
        style={getDropdownSurfaceStyle(palette)}
      >
        {/* Unified Modal Header */}
        <div
          className="flex items-center justify-between gap-2.5 px-3.5 py-2.5"
          style={{
            borderBottom: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.35 : 0.26)}`,
            backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.42 : 0.3),
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.15),
                color: palette.accent,
              }}
            >
              <Keyboard className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-semibold leading-tight" style={{ color: palette.text }}>
                {binding.label}
              </div>
              <div className="truncate font-mono text-[10px] leading-tight" style={{ color: palette.muted }}>
                {binding.category} · {binding.vscodeCommand || binding.id}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Cancel (Esc)"
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Capture Stage */}
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between text-[11px]">
            <span style={{ color: hexWithAlpha(palette.muted, 0.9) }}>Current shortcut</span>
            <Keycaps combo={binding.keys} palette={palette} muted />
          </div>

          <div
            className="flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-[7px] px-4 py-4 text-center transition-colors"
            style={{
              backgroundColor: pendingCombo
                ? hasConflict
                  ? hexWithAlpha('#F59E0B', 0.08)
                  : hexWithAlpha(palette.accent, 0.08)
                : hexWithAlpha(palette.bg, 0.78),
              border: `1.5px solid ${
                pendingCombo
                  ? hasConflict
                    ? hexWithAlpha('#F59E0B', 0.58)
                    : hexWithAlpha(palette.accent, 0.62)
                  : hexWithAlpha(palette.border, 0.5)
              }`,
            }}
          >
            {pendingCombo ? (
              <>
                <Keycaps combo={pendingCombo} palette={palette} accent={!hasConflict} />
                <span
                  className="text-[10.5px]"
                  style={{ color: hasConflict ? '#F59E0B' : hexWithAlpha(palette.muted, 0.85) }}
                >
                  {isSameAsCurrent
                    ? 'Same as current shortcut — press a new combination'
                    : hasConflict
                      ? 'Already assigned — choose how to resolve below'
                      : 'Press Enter to save, or press another key combo'}
                </span>
              </>
            ) : (
              <>
                <span className="text-[12.5px] font-medium" style={{ color: palette.text }}>
                  Press desired key combination…
                </span>
                <span className="text-[10.5px]" style={{ color: hexWithAlpha(palette.muted, 0.8) }}>
                  Example: Ctrl+., Ctrl+?, Alt+T, Ctrl+Shift+Z
                </span>
              </>
            )}
          </div>

          {/* Conflict Resolution Banner */}
          {conflictBinding && (
            <div
              className="flex items-start gap-2 rounded-[6px] px-3 py-2 text-[11.5px]"
              style={{
                backgroundColor: hexWithAlpha('#F59E0B', 0.1),
                border: `1px solid ${hexWithAlpha('#F59E0B', 0.38)}`,
                color: palette.isLight ? '#92400E' : '#FCD34D',
              }}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="min-w-0 leading-snug">
                Currently used by <strong>{conflictBinding.label}</strong> ({conflictBinding.category}).
                {canSwap
                  ? ` You can swap keys with it or unbind it.`
                  : ` Assigning will unbind it from ${conflictBinding.label}.`}
              </div>
            </div>
          )}

          {/* Quick Utility Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5">
              {binding.keys && (
                <button
                  type="button"
                  onClick={onUnbind}
                  className="flex h-6 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[10.5px] font-medium transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                  style={{
                    color: hexWithAlpha(palette.muted, 0.9),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                  Unbind
                </button>
              )}
              {isModified && defaultKeys && (
                <button
                  type="button"
                  onClick={onResetDefault}
                  className="flex h-6 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    color: hexWithAlpha(palette.muted, 0.95),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
                  }}
                >
                  <RotateCcw className="h-3 w-3" />
                  Default ({formatKeyComboDisplay(defaultKeys)})
                </button>
              )}
            </div>

            {pendingCombo && (
              <button
                type="button"
                onClick={() => onSelectCombo('')}
                className="cursor-pointer text-[10.5px] font-medium hover:underline"
                style={{ color: hexWithAlpha(palette.muted, 0.85) }}
              >
                Re-record
              </button>
            )}
          </div>
        </div>

        {/* Unified Modal Footer */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[11px]"
          style={{
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
            backgroundColor: hexWithAlpha(palette.bg, 0.32),
          }}
        >
          <span className="text-[10px]" style={{ color: palette.muted }}>
            {pendingCombo ? 'Enter save · Esc cancel' : 'Esc cancel'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              className="h-7 cursor-pointer rounded-md px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: palette.muted }}
            >
              Cancel
            </button>
            {canSwap && (
              <button
                type="button"
                onClick={() => onCommit('swap')}
                className="flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={{
                  backgroundColor: hexWithAlpha(palette.surface, 0.72),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.48)}`,
                  color: palette.text,
                }}
              >
                <ArrowLeftRight className="h-3 w-3" />
                Swap
              </button>
            )}
            <button
              type="button"
              disabled={!pendingCombo || isSameAsCurrent}
              onClick={() => onCommit(hasConflict ? 'unbind-other' : 'save')}
              className="h-7 cursor-pointer rounded-md px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              style={{
                backgroundColor: hasConflict ? '#F59E0B' : palette.accent,
                color: hasConflict ? '#111827' : palette.bg,
              }}
            >
              {hasConflict ? 'Assign & Unbind' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
