/**
 * @file src/features/terminal/TerminalSessionsSidebar.tsx
 * @description Sessions rail, resize handle, shell profile badges, live background
 * activity indicators, session context menu, and color picker popover.
 */
import React from 'react';
import { GripVertical, Loader2, MoreHorizontal, Plus, X } from 'lucide-react';
import { TerminalSessionConfig, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DropdownContainer, MenuContainer, MenuEntry } from '../../components/ui';
import { RuntimeSessionState, SESSION_COLORS } from './terminalHelpers';
import { getShellBadge } from './terminalProfiles';

interface TerminalSessionsSidebarProps {
  sessions: TerminalSessionConfig[];
  activeSessionId: string;
  runtimeMap: Record<string, RuntimeSessionState>;
  ptyProfileMap: Record<string, string>;
  unreadActivityMap: Record<string, boolean>;
  palette: ThemePalette;
  sessionsOpen: boolean;
  sessionsWidth: number;
  isResizingSessions: boolean;
  onStartResize: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResetWidth: () => void;
  onAddDefaultSession: () => void;
  onSelectSession: (session: TerminalSessionConfig) => void;
  onCloseSession: (id: string) => void;
  renamingId: string | null;
  renameDraft: string;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  onStartRename: (session: TerminalSessionConfig) => void;
  onRenameDraftChange: (value: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  sessionMenu: { id: string; x: number; y: number } | null;
  menuSession: TerminalSessionConfig | null;
  sessionMenuItems: MenuEntry[];
  onOpenSessionMenu: (menu: { id: string; x: number; y: number }) => void;
  onCloseSessionMenu: () => void;
  colorPickerId: string | null;
  colorPickerPos: { x: number; y: number };
  onToggleColorPicker: (sessionId: string, pos: { x: number; y: number }) => void;
  onCloseColorPicker: () => void;
  onSetSessionColor: (sessionId: string, hex: string) => void;
}

export const TerminalSessionsSidebar: React.FC<TerminalSessionsSidebarProps> = React.memo(
  ({
    sessions,
    activeSessionId,
    runtimeMap,
    ptyProfileMap,
    unreadActivityMap,
    palette,
    sessionsOpen,
    sessionsWidth,
    isResizingSessions,
    onStartResize,
    onResetWidth,
    onAddDefaultSession,
    onSelectSession,
    onCloseSession,
    renamingId,
    renameDraft,
    renameInputRef,
    onStartRename,
    onRenameDraftChange,
    onCommitRename,
    onCancelRename,
    sessionMenu,
    menuSession,
    sessionMenuItems,
    onOpenSessionMenu,
    onCloseSessionMenu,
    colorPickerId,
    colorPickerPos,
    onToggleColorPicker,
    onCloseColorPicker,
    onSetSessionColor,
  }) => {
    return (
      <>
        {sessionsOpen && (
          <>
            <div
              className="flex shrink-0 flex-col overflow-hidden select-none"
              style={{
                width: `${sessionsWidth}px`,
                backgroundColor: hexWithAlpha(palette.bg, 0.36),
                borderRight: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
              }}
            >
              <div
                className="flex h-7 shrink-0 items-center justify-between px-2.5 text-[10px] font-semibold tracking-wider uppercase"
                style={{
                  color: palette.muted,
                  borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
                }}
              >
                <span>Sessions ({sessions.length})</span>
                <button
                  type="button"
                  onClick={onAddDefaultSession}
                  title="New default shell session"
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded opacity-75 transition-opacity hover:opacity-100"
                  style={{ color: palette.accent }}
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
              <div className="mf-no-scrollbar flex-1 space-y-0.5 overflow-y-auto p-1.5">
                {sessions.map((sess) => {
                  const isActive = sess.id === activeSessionId;
                  const rt = runtimeMap[sess.id];
                  const isRenaming = renamingId === sess.id;
                  const hasBgActivity = !isActive && Boolean(unreadActivityMap[sess.id]);
                  const badge = getShellBadge(ptyProfileMap[sess.id] || sess.profileId || sess.shell);
                  return (
                    <div
                      key={sess.id}
                      onClick={() => onSelectSession(sess)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onStartRename(sess);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenSessionMenu({ id: sess.id, x: e.clientX, y: e.clientY });
                      }}
                      className="group flex cursor-pointer items-center justify-between gap-1 rounded-[5px] px-2 py-1 text-[11px] transition-colors hover:bg-[var(--mf-hover)]"
                      style={{
                        backgroundColor: isActive ? hexWithAlpha(sess.color, 0.14) : 'transparent',
                        color: isActive ? palette.text : palette.muted,
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            onToggleColorPicker(sess.id, { x: rect.right + 6, y: rect.top });
                          }}
                          title="Click to change session color"
                          className="flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-125"
                        >
                          {rt?.running ? (
                            <Loader2
                              className="h-2.5 w-2.5 animate-spin"
                              style={{ color: sess.color }}
                            />
                          ) : (
                            <span
                              className={`h-2 w-2 rounded-full ${hasBgActivity ? 'animate-pulse' : ''}`}
                              style={{ backgroundColor: sess.color }}
                            />
                          )}
                        </button>
                        {isRenaming ? (
                          <input
                            ref={renameInputRef}
                            value={renameDraft}
                            onChange={(e) => onRenameDraftChange(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onBlur={onCommitRename}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') onCommitRename();
                              else if (e.key === 'Escape') onCancelRename();
                            }}
                            className="min-w-0 flex-1 rounded bg-black/30 px-1 py-0 font-mono text-[11px] outline-none"
                            style={{ color: palette.text, boxShadow: `0 0 0 1px ${sess.color}` }}
                          />
                        ) : (
                          <>
                            <span
                              className="truncate font-mono text-[11px]"
                              title={`${sess.name} (${badge.label}) — double-click to rename`}
                            >
                              {sess.name}
                            </span>
                            <span
                              className="shrink-0 rounded px-1 py-px font-mono text-[8.5px] font-semibold opacity-75"
                              style={{
                                backgroundColor: hexWithAlpha(badge.color, 0.14),
                                color: badge.color,
                              }}
                            >
                              {badge.short}
                            </span>
                          </>
                        )}
                      </div>
                      {!isRenaming && (
                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              onOpenSessionMenu({
                                id: sess.id,
                                x: Math.min(rect.right, window.innerWidth - 190),
                                y: Math.min(rect.bottom + 4, window.innerHeight - 220),
                              });
                            }}
                            className="flex h-4 w-4 cursor-pointer items-center justify-center rounded hover:bg-[var(--mf-hover-strong)]"
                            style={{ color: palette.muted }}
                            title="Session options"
                          >
                            <MoreHorizontal className="h-3 w-3" />
                          </button>
                          {sessions.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCloseSession(sess.id);
                              }}
                              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded hover:bg-[var(--mf-hover-strong)]"
                              style={{ color: palette.muted }}
                              title={`Close ${sess.name}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              onPointerDown={onStartResize}
              onDoubleClick={onResetWidth}
              title="Drag to resize sessions panel"
              className="group flex w-1.5 shrink-0 cursor-ew-resize items-center justify-center select-none"
              style={{
                backgroundColor: isResizingSessions
                  ? hexWithAlpha(palette.accent, 0.16)
                  : 'transparent',
              }}
            >
              <GripVertical
                className="h-3 w-3 opacity-30 transition-opacity group-hover:opacity-90"
                style={{ color: isResizingSessions ? palette.accent : palette.muted }}
              />
            </div>
          </>
        )}

        {/* Session Context Menu (reuses unified MenuContainer) */}
        <MenuContainer
          open={Boolean(sessionMenu && menuSession)}
          point={sessionMenu ? { x: sessionMenu.x, y: sessionMenu.y } : null}
          palette={palette}
          items={sessionMenuItems}
          onClose={onCloseSessionMenu}
        />

        {/* Session Color Picker Popover (reuses unified DropdownContainer) */}
        {colorPickerId && (
          <DropdownContainer
            open={Boolean(colorPickerId)}
            palette={palette}
            point={colorPickerPos}
            width={168}
            bodyClassName="p-2"
            onClose={onCloseColorPicker}
          >
            <div className="mb-1.5 text-[10px] font-medium" style={{ color: palette.muted }}>
              Session Color
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {SESSION_COLORS.map((swatch) => {
                const currentColor = sessions.find((s) => s.id === colorPickerId)?.color;
                const selected = currentColor === swatch.hex;
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={swatch.label}
                    onClick={() => onSetSessionColor(colorPickerId, swatch.hex)}
                    className="h-5 w-5 cursor-pointer rounded-full transition-transform hover:scale-115"
                    style={{
                      backgroundColor: swatch.hex,
                      boxShadow: selected
                        ? `0 0 0 2px ${palette.sidebarBg}, 0 0 0 3.5px ${palette.text}`
                        : undefined,
                    }}
                  />
                );
              })}
            </div>
          </DropdownContainer>
        )}
      </>
    );
  }
);

TerminalSessionsSidebar.displayName = 'TerminalSessionsSidebar';
