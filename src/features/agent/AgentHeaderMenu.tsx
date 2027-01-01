/**
 * @file src/features/agent/AgentHeaderMenu.tsx
 * @description Subtle, borderless portaled settings menu for the top of the AI Agent panel.
 * Houses session management (clear/delete session) and links to Settings (API keys &
 * models, file exclusions) so the chat surface stays clean and focused.
 * @structure feature: agent / utils / css
 * @calledBy src/components/RightInspector.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useMemo } from 'react';
import { EyeOff, KeyRound, Trash2 } from 'lucide-react';
import { ThemePalette } from '../../types';
import { MenuContainer, MenuEntry } from '../../components/ui';

interface AgentHeaderMenuProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  palette: ThemePalette;
  providerLabel: string;
  accessibleFileCount?: number;
  hasMessages: boolean;
  onClearSession: () => void;
  onOpenAgentSettings?: () => void;
  onOpenExcludeSettings?: () => void;
  onClose: () => void;
}

export const AgentHeaderMenu: React.FC<AgentHeaderMenuProps> = ({
  open,
  anchorRef,
  palette,
  providerLabel,
  accessibleFileCount,
  hasMessages,
  onClearSession,
  onOpenAgentSettings,
  onOpenExcludeSettings,
  onClose,
}) => {
  const items = useMemo<MenuEntry[]>(() => {
    const list: MenuEntry[] = [];
    if (onOpenAgentSettings) {
      list.push({
        id: 'keys',
        label: 'Keys & Models',
        hint: providerLabel || undefined,
        icon: <KeyRound className="h-3.5 w-3.5" />,
        onSelect: onOpenAgentSettings,
      });
    }
    if (onOpenExcludeSettings) {
      list.push({
        id: 'excludes',
        label: 'Excluded Files',
        hint: accessibleFileCount !== undefined ? `${accessibleFileCount} files` : undefined,
        icon: <EyeOff className="h-3.5 w-3.5" />,
        onSelect: onOpenExcludeSettings,
      });
    }
    if (list.length > 0) {
      list.push({ kind: 'separator', id: 'sep_danger' });
    }
    list.push({
      id: 'delete_session',
      label: 'Delete Session',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      danger: true,
      disabled: !hasMessages,
      onSelect: onClearSession,
    });
    return list;
  }, [providerLabel, hasMessages, onOpenAgentSettings, onOpenExcludeSettings, onClearSession]);

  return (
    <MenuContainer
      open={open}
      anchorRef={anchorRef}
      palette={palette}
      placement="bottom-end"
      width={204}
      items={items}
      onClose={onClose}
    />
  );
};

