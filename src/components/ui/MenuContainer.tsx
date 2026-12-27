/**
 * @file src/components/ui/MenuContainer.tsx
 * @description Canonical MindForge menu container (`MenuContainer` / `menuContainer`) built on top
 * of `DropdownContainer`. Unifies every context menu (file, folder, explorer root, editor tabs)
 * and every action menu (explorer toolbar, studio menu, agent header, statusbar quick menu)
 * with consistent spacing, hairline separators, calm sentence-case section labels, subtle
 * muted icons, checkmark states, keyboard navigation (ArrowUp/ArrowDown/Home/End/Enter/Esc),
 * and refined danger tones.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DropdownContainer, DropdownPlacement } from './DropdownContainer';

export interface MenuSeparatorEntry {
  kind: 'separator';
  id?: string;
}

export interface MenuLabelEntry {
  kind: 'label';
  id?: string;
  label: string;
  icon?: React.ReactNode;
}

export interface MenuActionEntry {
  kind?: 'item';
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

export type MenuEntry = MenuSeparatorEntry | MenuLabelEntry | MenuActionEntry;

export interface MenuContainerProps {
  open: boolean;
  palette: ThemePalette;
  anchorRef?: React.RefObject<HTMLElement | null>;
  point?: { x: number; y: number } | null;
  placement?: DropdownPlacement;
  width?: number;
  maxHeight?: number;
  offset?: number;
  /** Declarative menu items with built-in keyboard navigation & uniform styling. */
  items?: MenuEntry[];
  /** Optional custom children if a menu embeds bespoke rows. */
  children?: React.ReactNode;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  onClose: () => void;
}

export const MenuSeparator: React.FC<{ palette: ThemePalette }> = ({ palette }) => (
  <div
    role="separator"
    className="mx-1.5 my-1 h-px"
    style={{ backgroundColor: hexWithAlpha(palette.border, palette.isLight ? 0.35 : 0.24) }}
  />
);

export const MenuLabel: React.FC<{
  palette: ThemePalette;
  children: React.ReactNode;
  icon?: React.ReactNode;
}> = ({ palette, children, icon }) => (
  <div
    className="flex items-center gap-1.5 px-2.5 pt-1.5 pb-1 text-[10px] font-medium tracking-[0.01em] select-none"
    style={{ color: hexWithAlpha(palette.muted, 0.72) }}
  >
    {icon && <span className="shrink-0 opacity-75">{icon}</span>}
    <span className="truncate">{children}</span>
  </div>
);

export interface MenuItemProps {
  palette: ThemePalette;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  active?: boolean;
  onMouseEnter?: () => void;
  onClick: () => void;
}

export const MenuItem: React.FC<MenuItemProps> = ({
  palette,
  label,
  icon,
  shortcut,
  hint,
  danger = false,
  disabled = false,
  checked,
  active = false,
  onMouseEnter,
  onClick,
}) => {
  const dangerColor = palette.isLight ? '#BE3A4A' : '#D47B84';
  const textColor = danger
    ? dangerColor
    : active
      ? palette.text
      : hexWithAlpha(palette.text, 0.9);
  const iconColor = danger
    ? dangerColor
    : active
      ? palette.accent
      : hexWithAlpha(palette.muted, 0.85);

  const activeBg = danger
    ? hexWithAlpha(dangerColor, 0.12)
    : hexWithAlpha(palette.accent, palette.isLight ? 0.1 : 0.13);

  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onMouseEnter={onMouseEnter}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`group flex min-h-[26px] w-full cursor-pointer items-center justify-between gap-3 rounded-[4px] px-2 py-1 text-left text-[11.5px] font-normal disabled:cursor-default disabled:opacity-38 ${
        danger ? 'mf-menu-row mf-menu-row-danger' : 'mf-menu-row'
      }`}
      style={{
        backgroundColor: active && !disabled ? activeBg : undefined,
        color: textColor,
      }}
    >
      <span className="flex min-w-0 items-center gap-2">
        {icon !== undefined && (
          <span
            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center transition-colors"
            style={{ color: iconColor }}
          >
            {icon}
          </span>
        )}
        <span className="truncate leading-[16px]">{label}</span>
      </span>

      <span className="flex shrink-0 items-center gap-2">
        {hint && (
          <span
            className="text-[10px] opacity-60"
            style={{ color: palette.muted }}
          >
            {hint}
          </span>
        )}
        {shortcut && (
          <span
            className="font-mono text-[10px] tracking-tight opacity-50"
            style={{ color: palette.muted }}
          >
            {shortcut}
          </span>
        )}
        {checked && (
          <Check
            className="h-3 w-3 shrink-0"
            strokeWidth={2.2}
            style={{ color: palette.accent }}
          />
        )}
      </span>
    </button>
  );
};

export const MenuContainer: React.FC<MenuContainerProps> = ({
  open,
  palette,
  anchorRef,
  point,
  placement = 'bottom-start',
  width = 216,
  maxHeight = 420,
  offset = 5,
  items,
  children,
  header,
  footer,
  className = '',
  onClose,
}) => {
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const actionsRef = useRef<MenuActionEntry[]>([]);

  const actionableItems: MenuActionEntry[] = items
    ? items.filter(
        (entry): entry is MenuActionEntry =>
          entry.kind !== 'separator' && entry.kind !== 'label' && !entry.disabled
      )
    : [];
  actionsRef.current = actionableItems;

  useEffect(() => {
    if (!open) return;
    setActiveIdx(-1);
    if (!items || items.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const list = actionsRef.current;
      if (list.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx((i) => (i < 0 ? 0 : (i + 1) % list.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx((i) => (i <= 0 ? list.length - 1 : i - 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx(list.length - 1);
      } else if (e.key === 'Enter') {
        if (activeIdx >= 0 && activeIdx < list.length) {
          e.preventDefault();
          e.stopPropagation();
          const chosen = list[activeIdx];
          if (chosen && !chosen.disabled) {
            chosen.onSelect();
            onClose();
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, items, activeIdx, onClose]);

  let actionCounter = 0;

  return (
    <DropdownContainer
      open={open}
      palette={palette}
      anchorRef={anchorRef}
      point={point}
      placement={placement}
      width={width}
      maxHeight={maxHeight}
      offset={offset}
      role="menu"
      className={className}
      bodyClassName="p-1"
      header={header}
      footer={footer}
      onClose={onClose}
      onMouseLeave={() => setActiveIdx(-1)}
    >
      {items
        ? items.map((entry, idx) => {
            if (entry.kind === 'separator') {
              return <MenuSeparator key={entry.id ?? `sep_${idx}`} palette={palette} />;
            }
            if (entry.kind === 'label') {
              return (
                <MenuLabel key={entry.id ?? `lbl_${idx}`} palette={palette} icon={entry.icon}>
                  {entry.label}
                </MenuLabel>
              );
            }
            const myActionIdx = entry.disabled ? -1 : actionCounter++;
            return (
              <MenuItem
                key={entry.id}
                palette={palette}
                label={entry.label}
                icon={entry.icon}
                shortcut={entry.shortcut}
                hint={entry.hint}
                danger={entry.danger}
                disabled={entry.disabled}
                checked={entry.checked}
                active={myActionIdx >= 0 && myActionIdx === activeIdx}
                onMouseEnter={() => {
                  if (myActionIdx >= 0) setActiveIdx(myActionIdx);
                }}
                onClick={() => {
                  if (entry.disabled) return;
                  entry.onSelect();
                  onClose();
                }}
              />
            );
          })
        : children}
    </DropdownContainer>
  );
};

/** Alias matching the MindForge UI primitive naming convention. */
export const menuContainer = MenuContainer;
