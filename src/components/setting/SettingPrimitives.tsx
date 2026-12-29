/**
 * @file src/components/setting/SettingPrimitives.tsx
 * @description High-contrast, crisp reusable UI primitives for every Setting tab:
 * SettingCard, SettingGroup, SettingRow, SettingSwitch, SettingSegmented, SettingStepper.
 */
import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export const SettingGroup: React.FC<{
  label: string;
  description?: string;
  palette: ThemePalette;
  children: React.ReactNode;
}> = ({ label, description, palette, children }) => (
  <section className="pt-6 first:pt-1">
    <div
      className="mb-1 flex items-baseline justify-between gap-4 pb-2"
      style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.34 : 0.22)}` }}
    >
      <h3
        className="text-[11px] font-semibold tracking-[0.05em] uppercase"
        style={{ color: hexWithAlpha(palette.muted, 0.92) }}
      >
        {label}
      </h3>
      {description && (
        <span className="text-[11px]" style={{ color: hexWithAlpha(palette.muted, 0.72) }}>
          {description}
        </span>
      )}
    </div>
    <div>{children}</div>
  </section>
);

export const SettingRow: React.FC<{
  label: string;
  hint?: string;
  palette: ThemePalette;
  last?: boolean;
  children: React.ReactNode;
}> = ({ label, hint, palette, last, children }) => (
  <div
    className="flex flex-wrap items-center justify-between gap-4 rounded-[4px] px-1.5 py-3 transition-colors hover:bg-[var(--mf-hover)]"
    style={{
      borderBottom: last
        ? undefined
        : `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.24 : 0.16)}`,
    }}
  >
    <div className="min-w-[180px] flex-1">
      <div className="text-[13px] font-medium leading-snug" style={{ color: palette.text }}>
        {label}
      </div>
      {hint && (
        <div
          className="mt-0.5 text-[11.5px] leading-relaxed"
          style={{ color: hexWithAlpha(palette.muted, 0.85) }}
        >
          {hint}
        </div>
      )}
    </div>
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</div>
  </div>
);

export const SettingSwitch: React.FC<{
  checked: boolean;
  palette: ThemePalette;
  ariaLabel?: string;
  onChange: (next: boolean) => void;
}> = ({ checked, palette, ariaLabel, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className="relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.96]"
    style={{
      backgroundColor: checked
        ? palette.accent
        : hexWithAlpha(palette.muted, palette.isLight ? 0.3 : 0.24),
      outlineColor: palette.accent,
    }}
  >
    <span
      className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-150"
      style={{ transform: checked ? 'translateX(19px)' : 'translateX(3px)' }}
    />
  </button>
);

export function SettingSegmented<T extends string | number>({
  value,
  options,
  palette,
  mono,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string; fontFamily?: string }>;
  palette: ThemePalette;
  mono?: boolean;
  onChange: (next: T) => void;
}) {
  return (
    <div
      className="inline-flex items-center rounded-[5px] p-0.5"
      style={{
        backgroundColor: palette.bg,
        boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.56)}`,
      }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer rounded-[4px] px-2.5 py-1.5 text-[11.5px] font-semibold transition-all ${
              mono ? 'font-mono tabular-nums' : ''
            }`}
            style={{
              fontFamily: opt.fontFamily,
              backgroundColor: active ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
              color: active ? palette.text : hexWithAlpha(palette.text, 0.65),
              boxShadow: active
                ? `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.58)}`
                : 'none',
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export const SettingStepper: React.FC<{
  display: string;
  onDec: () => void;
  onInc: () => void;
  onReset?: () => void;
  decDisabled?: boolean;
  incDisabled?: boolean;
  palette: ThemePalette;
}> = ({ display, onDec, onInc, onReset, decDisabled, incDisabled, palette }) => (
  <div
    className="inline-flex items-center rounded-[5px]"
    style={{
      backgroundColor: palette.bg,
      boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.5)}`,
    }}
  >
    <button
      type="button"
      aria-label="Decrease"
      disabled={decDisabled}
      onClick={onDec}
      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-l-[5px] opacity-80 transition-colors hover:bg-[var(--mf-hover-strong)] hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
      style={{ color: palette.text }}
    >
      <Minus className="h-3 w-3" />
    </button>
    <button
      type="button"
      onClick={onReset}
      disabled={!onReset}
      title={onReset ? 'Click to reset to default' : undefined}
      className={`min-w-[52px] px-1.5 text-center font-mono text-[11.5px] font-semibold tabular-nums ${
        onReset ? 'cursor-pointer hover:underline' : 'cursor-default'
      }`}
      style={{ color: palette.text }}
    >
      {display}
    </button>
    <button
      type="button"
      aria-label="Increase"
      disabled={incDisabled}
      onClick={onInc}
      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-r-[5px] opacity-80 transition-colors hover:bg-[var(--mf-hover-strong)] hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
      style={{ color: palette.text }}
    >
      <Plus className="h-3 w-3" />
    </button>
  </div>
);

export const settingButtonStyle = (palette: ThemePalette): React.CSSProperties => ({
  backgroundColor: hexWithAlpha(palette.surface, palette.isLight ? 0.9 : 0.78),
  border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.65 : 0.48)}`,
  color: palette.text,
});
