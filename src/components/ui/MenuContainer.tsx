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
import { createPortal } from 'react-dom';
import { Check, ChevronRight } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DropdownContainer, DropdownPlacement, getDropdownSurfaceStyle } from './DropdownContainer';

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
  /** Optional cascading submenu entries opened on hover, click, or ArrowRight. */
  submenu?: MenuEntry[];
  submenuWidth?: number;
  onSelect?: () => void;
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
    style={{
      backgroundColor: palette.isLight
        ? 'rgba(15, 23, 42, 0.08)'
        : 'rgba(255, 255, 255, 0.075)',
    }}
  />
);

export const MenuLabel: React.FC<{
  palette: ThemePalette;
  children: React.ReactNode;
  icon?: React.ReactNode;
}> = ({ palette, children, icon }) => (
  <div
    className="flex items-center gap-1.5 px-2.5 pt-1.5 pb-1 text-[10.5px] font-medium tracking-[0.01em] select-none"
    style={{ color: hexWithAlpha(palette.muted, 0.78) }}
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
  hasSubmenu?: boolean;
  active?: boolean;
  onMouseEnter?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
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
  hasSubmenu = false,
  active = false,
  onMouseEnter,
  onClick,
}) => {
  const dangerColor = palette.isLight ? '#BE2A3E' : '#FB7185';
  const textColor = danger
    ? dangerColor
    : active
      ? palette.text
      : hexWithAlpha(palette.text, 0.88);
  const iconColor = danger
    ? dangerColor
    : active
      ? palette.text
      : hexWithAlpha(palette.muted, 0.88);

  const activeBg = danger
    ? palette.isLight
      ? 'rgba(190, 42, 62, 0.09)'
      : 'rgba(244, 63, 94, 0.14)'
    : palette.isLight
      ? 'rgba(15, 23, 42, 0.075)'
      : 'rgba(255, 255, 255, 0.105)';

  const activeShadow = danger
    ? palette.isLight
      ? 'inset 0 0 0 1px rgba(190, 42, 62, 0.16)'
      : 'inset 0 0 0 1px rgba(244, 63, 94, 0.22)'
    : palette.isLight
      ? 'inset 0 0 0 1px rgba(15, 23, 42, 0.08)'
      : 'inset 0 0 0 1px rgba(255, 255, 255, 0.09)';

  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onMouseEnter={onMouseEnter}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`group flex min-h-[29px] w-full cursor-pointer items-center justify-between gap-3 rounded-[7px] px-2.5 py-1 text-left text-[12px] font-medium disabled:cursor-default disabled:opacity-35 ${
        danger ? 'mf-menu-row mf-menu-row-danger' : 'mf-menu-row'
      }`}
      style={{
        backgroundColor: active && !disabled ? activeBg : undefined,
        boxShadow: active && !disabled ? activeShadow : undefined,
        color: textColor,
      }}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        {icon !== undefined && (
          <span
            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center transition-colors duration-75"
            style={{ color: iconColor }}
          >
            {icon}
          </span>
        )}
        <span className="truncate leading-[17px]">{label}</span>
      </span>

      <span className="flex shrink-0 items-center gap-2">
        {hint && (
          <span
            className="max-w-[116px] truncate text-[10.5px] font-normal"
            style={{ color: hexWithAlpha(palette.muted, active ? 0.85 : 0.62) }}
          >
            {hint}
          </span>
        )}
        {shortcut && (
          <span
            className="font-mono text-[10px] font-normal tracking-tight transition-colors duration-75"
            style={{
              color: active
                ? hexWithAlpha(palette.text, 0.72)
                : hexWithAlpha(palette.muted, 0.6),
            }}
          >
            {shortcut}
          </span>
        )}
        {checked && (
          <span
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
            style={{
              backgroundColor: palette.isLight ? '#059669' : '#22C55E',
              boxShadow: `0 0 0 2px ${hexWithAlpha(palette.isLight ? '#059669' : '#22C55E', palette.isLight ? 0.16 : 0.22)}`,
            }}
          >
            <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.2} />
          </span>
        )}
        {hasSubmenu && (
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 transition-transform duration-100 group-hover:translate-x-[1px]"
            style={{ color: hexWithAlpha(palette.muted, active ? 0.9 : 0.55) }}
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
  width = 196,
  maxHeight = 420,
  offset = 6,
  items,
  children,
  header,
  footer,
  className = '',
  onClose,
}) => {
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const [openSubmenu, setOpenSubmenu] = useState<{
    id: string;
    items: MenuEntry[];
    rect: { top: number; right: number; left: number; bottom: number };
    width: number;
  } | null>(null);
  const submenuCloseTimerRef = useRef<number | null>(null);
  const actionsRef = useRef<MenuActionEntry[]>([]);

  const clearSubmenuCloseTimer = () => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
  };

  const scheduleCloseSubmenu = () => {
    clearSubmenuCloseTimer();
    submenuCloseTimerRef.current = window.setTimeout(() => {
      setOpenSubmenu(null);
    }, 110);
  };

  useEffect(() => {
    if (!open) {
      clearSubmenuCloseTimer();
      setOpenSubmenu(null);
    }
    return () => clearSubmenuCloseTimer();
  }, [open]);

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

      if (e.key === 'ArrowLeft' && openSubmenu) {
        e.preventDefault();
        e.stopPropagation();
        setOpenSubmenu(null);
        return;
      }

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
          if (chosen && !chosen.disabled && !chosen.submenu) {
            chosen.onSelect?.();
            onClose();
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, items, activeIdx, openSubmenu, onClose]);

  let actionCounter = 0;

  const submenuPortal =
    open && openSubmenu && typeof document !== 'undefined'
      ? createPortal(
          (() => {
            const subW = openSubmenu.width;
            const pad = 8;
            const fitsRight = openSubmenu.rect.right + 4 + subW <= window.innerWidth - pad;
            const left = fitsRight
              ? openSubmenu.rect.right + 2
              : Math.max(pad, openSubmenu.rect.left - subW - 2);
            const maxH = Math.min(360, window.innerHeight - pad * 2);
            const top = Math.max(
              pad,
              Math.min(openSubmenu.rect.top - 4, window.innerHeight - Math.min(maxH, 260) - pad)
            );
            return (
              <div
                role="menu"
                data-dropdown="true"
                data-mf-submenu="true"
                onMouseEnter={clearSubmenuCloseTimer}
                onMouseLeave={scheduleCloseSubmenu}
                onMouseDown={(e) => e.stopPropagation()}
                className="mf-popover-down fixed z-[10050] space-y-px overflow-y-auto rounded-[12px] p-1"
                style={{
                  ...getDropdownSurfaceStyle(palette),
                  left,
                  top,
                  width: subW,
                  maxHeight: maxH,
                }}
              >
                {openSubmenu.items.map((sub, sIdx) => {
                  if (sub.kind === 'separator') {
                    return <MenuSeparator key={sub.id ?? `sub_sep_${sIdx}`} palette={palette} />;
                  }
                  if (sub.kind === 'label') {
                    return (
                      <MenuLabel key={sub.id ?? `sub_lbl_${sIdx}`} palette={palette} icon={sub.icon}>
                        {sub.label}
                      </MenuLabel>
                    );
                  }
                  return (
                    <MenuItem
                      key={sub.id}
                      palette={palette}
                      label={sub.label}
                      icon={sub.icon}
                      shortcut={sub.shortcut}
                      hint={sub.hint}
                      danger={sub.danger}
                      disabled={sub.disabled}
                      checked={sub.checked}
                      onClick={() => {
                        if (sub.disabled) return;
                        sub.onSelect?.();
                        setOpenSubmenu(null);
                        onClose();
                      }}
                    />
                  );
                })}
              </div>
            );
          })(),
          document.body
        )
      : null;

  return (
    <>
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
      className={`rounded-[12px] ${className}`}
      bodyClassName="space-y-px p-1"
      header={header}
      footer={footer}
      onClose={onClose}
      onMouseLeave={() => {
        setActiveIdx(-1);
        scheduleCloseSubmenu();
      }}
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
            const hasSub = Boolean(entry.submenu && entry.submenu.length > 0);
            const openEntrySubmenu = (el: HTMLButtonElement) => {
              if (!entry.submenu || entry.submenu.length === 0) return;
              clearSubmenuCloseTimer();
              const r = el.getBoundingClientRect();
              setOpenSubmenu({
                id: entry.id,
                items: entry.submenu,
                rect: { top: r.top, right: r.right, left: r.left, bottom: r.bottom },
                width: entry.submenuWidth ?? 252,
              });
            };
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
                hasSubmenu={hasSub}
                active={
                  (myActionIdx >= 0 && myActionIdx === activeIdx) ||
                  openSubmenu?.id === entry.id
                }
                onMouseEnter={(e) => {
                  if (myActionIdx >= 0) setActiveIdx(myActionIdx);
                  if (hasSub && !entry.disabled) {
                    openEntrySubmenu(e.currentTarget);
                  } else {
                    scheduleCloseSubmenu();
                  }
                }}
                onClick={(e) => {
                  if (entry.disabled) return;
                  if (hasSub) {
                    if (openSubmenu?.id === entry.id) {
                      setOpenSubmenu(null);
                    } else {
                      openEntrySubmenu(e.currentTarget);
                    }
                    return;
                  }
                  entry.onSelect?.();
                  onClose();
                }}
              />
            );
          })
        : children}
    </DropdownContainer>
    {submenuPortal}
    </>
  );
};

/** Alias matching the MindForge UI primitive naming convention. */
export const menuContainer = MenuContainer;
