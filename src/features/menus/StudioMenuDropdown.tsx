/**
 * @file src/features/menus/StudioMenuDropdown.tsx
 * @description Portaled, keyboard-navigable Studio & Settings dropdown menu anchored to
 * the title bar utility button. Renders in `document.body` outside Tauri's drag region
 * with grouped sections, subtle hover pills, and ArrowUp/ArrowDown/Enter/Esc support.
 * @calledBy src/components/AppTitleBar.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useMemo } from 'react';
import { ThemePalette } from '../../types';
import { MenuContainer, MenuEntry } from '../../components/ui';

export interface StudioMenuItem {
  id: string;
  section: 'Workspace' | 'Configuration' | 'Tools' | 'Plugins';
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
  onClick: () => void;
}

interface StudioMenuDropdownProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  items: StudioMenuItem[];
  palette: ThemePalette;
  onClose: () => void;
}

export const StudioMenuDropdown: React.FC<StudioMenuDropdownProps> = ({
  open,
  anchorRef,
  items,
  palette,
  onClose,
}) => {
  const entries = useMemo<MenuEntry[]>(() => {
    const sections: Array<StudioMenuItem['section']> = ['Workspace', 'Configuration', 'Tools', 'Plugins'];
    const list: MenuEntry[] = [];
    sections.forEach((sec, sIdx) => {
      const secItems = items.filter((it) => it.section === sec);
      if (secItems.length === 0) return;
      if (list.length > 0 && sIdx > 0) {
        list.push({ kind: 'separator', id: `sep_${sec}` });
      }
      list.push({ kind: 'label', id: `lbl_${sec}`, label: sec });
      for (const item of secItems) {
        list.push({
          id: item.id,
          label: item.label,
          icon: item.icon,
          shortcut: item.shortcut,
          onSelect: item.onClick,
        });
      }
    });
    return list;
  }, [items]);

  return (
    <MenuContainer
      open={open}
      anchorRef={anchorRef}
      palette={palette}
      placement="bottom-end"
      width={256}
      items={entries}
      onClose={onClose}
    />
  );
};

