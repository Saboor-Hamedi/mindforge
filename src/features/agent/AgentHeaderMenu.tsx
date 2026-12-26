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
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EyeOff, KeyRound, Trash2 } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

interface AgentHeaderMenuProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  palette: ThemePalette;
  providerLabel: string;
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
  hasMessages,
  onClearSession,
  onOpenAgentSettings,
  onOpenExcludeSettings,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 48, left: 0 });
  const widthPx = 220;

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.right - widthPx, window.innerWidth - widthPx - 8));
      setCoords({ top: rect.bottom + 6, left });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, anchorRef, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      data-no-drag="true"
      data-dropdown="true"
      className="mf-tooltip-pop fixed z-[999] overflow-hidden rounded-xl p-1.5 text-xs"
      style={{
        top: coords.top,
        left: coords.left,
        width: widthPx,
        backgroundColor: palette.surface,
        boxShadow: '0 18px 42px -10px rgba(0, 0, 0, 0.65)',
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        className="px-2.5 pt-1 pb-1 text-[9.5px] font-semibold tracking-wider uppercase"
        style={{ color: hexWithAlpha(palette.muted, 0.72) }}
      >
        Agent · {providerLabel}
      </div>

      {onOpenAgentSettings && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onOpenAgentSettings();
            onClose();
          }}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition-colors hover:bg-white/8"
          style={{ color: palette.text }}
        >
          <KeyRound className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
          <span>Keys &amp; Models</span>
        </button>
      )}

      {onOpenExcludeSettings && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onOpenExcludeSettings();
            onClose();
          }}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition-colors hover:bg-white/8"
          style={{ color: palette.text }}
        >
          <EyeOff className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
          <span>Excluded Files</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        disabled={!hasMessages}
        onClick={() => {
          onClearSession();
          onClose();
        }}
        className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition-colors hover:bg-rose-500/12 disabled:cursor-default disabled:opacity-40"
        style={{ color: '#FDA4AF' }}
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" />
        <span>Delete Session</span>
      </button>
    </div>,
    document.body
  );
};
