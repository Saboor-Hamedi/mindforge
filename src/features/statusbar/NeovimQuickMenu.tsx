/**
 * @file src/features/statusbar/NeovimQuickMenu.tsx
 * @description Borderless upward popover anchored to the LunaLine status bar Neovim
 * mode indicator. Gives quick access to Settings and Extensions.
 * @structure feature: statusbar / utils / css
 * @calledBy src/components/LunaLine.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useMemo } from 'react';
import { Blocks, Settings, TerminalSquare } from 'lucide-react';
import { ThemePalette } from '../../types';
import { MenuContainer, MenuEntry } from '../../components/ui';

interface NeovimQuickMenuProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  palette: ThemePalette;
  onOpenSettings: () => void;
  onClose: () => void;
}

export const NeovimQuickMenu: React.FC<NeovimQuickMenuProps> = ({
  open,
  anchorRef,
  palette,
  onOpenSettings,
  onClose,
}) => {
  const items = useMemo<MenuEntry[]>(
    () => [
      {
        kind: 'label',
        id: 'nvim_lbl',
        label: 'Neovim Engine',
        icon: <TerminalSquare className="h-3 w-3" />,
      },
      { kind: 'separator', id: 'nvim_sep' },
      {
        id: 'settings',
        label: 'Settings',
        icon: <Settings className="h-3.5 w-3.5" />,
        onSelect: onOpenSettings,
      },
      {
        id: 'extensions',
        label: 'Extensions',
        icon: <Blocks className="h-3.5 w-3.5" />,
        onSelect: () => {
          window.dispatchEvent(new CustomEvent('mindforge:open-marketplace'));
        },
      },
    ],
    [onOpenSettings]
  );

  return (
    <MenuContainer
      open={open}
      anchorRef={anchorRef}
      palette={palette}
      placement="top-start"
      width={212}
      items={items}
      onClose={onClose}
    />
  );
};

