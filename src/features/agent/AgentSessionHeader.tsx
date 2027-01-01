/**
 * @file src/features/agent/AgentSessionHeader.tsx
 * @description Clean, borderless session switcher, search dropdown, learner level toggle,
 * exclusion badge, and Agent settings menu header for the Mentor tab.
 * @calledBy src/components/RightInspector.tsx
 */
import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  FolderKanban,
  History,
  Loader2,
  Pin,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DropdownContainer } from '../../components/ui';
import { AgentHeaderMenu } from './AgentHeaderMenu';
import { AgentSessionMeta } from './agentSessionsClient';
import { LearnerLevel } from './mentorMemory';

interface AgentSessionHeaderProps {
  palette: ThemePalette;
  sessions: AgentSessionMeta[];
  activeSessionId: string | null;
  activeSessionMeta: AgentSessionMeta | null;
  sessionsLoading: boolean;
  sessionSearchQuery: string;
  onSessionSearchChange: (q: string) => void;
  sessionDropdownOpen: boolean;
  onSetSessionDropdownOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onTogglePinSession: (e: React.MouseEvent, s: AgentSessionMeta) => void;
  onDeleteSession: (e: React.MouseEvent, id: string) => void;
  hasMessages: boolean;
  accessibleFileCount: number;
  learnerLevel: LearnerLevel;
  onCycleLearnerLevel: () => void;
  excludePatterns: string[];
  providerLabel: string;
  hasAgentKey: boolean;
  onOpenExcludeSettings?: () => void;
  onOpenAgentSettings?: () => void;
}

export const AgentSessionHeader: React.FC<AgentSessionHeaderProps> = React.memo(({
  palette,
  sessions,
  activeSessionId,
  activeSessionMeta,
  sessionsLoading,
  sessionSearchQuery,
  onSessionSearchChange,
  sessionDropdownOpen,
  onSetSessionDropdownOpen,
  onSelectSession,
  onNewSession,
  onTogglePinSession,
  onDeleteSession,
  hasMessages,
  accessibleFileCount,
  learnerLevel,
  onCycleLearnerLevel,
  excludePatterns,
  providerLabel,
  hasAgentKey,
  onOpenExcludeSettings,
  onOpenAgentSettings,
}) => {
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const agentMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const sessionDropdownRef = useRef<HTMLDivElement | null>(null);

  return (
    <div
      className="relative flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
      style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.3 : 0.2)}` }}
    >
      <div ref={sessionDropdownRef} className="relative flex min-w-0 flex-1 items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSetSessionDropdownOpen((v) => !v)}
          data-tooltip="Switch or search saved sessions"
          className="flex max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: sessionDropdownOpen
              ? hexWithAlpha(palette.text, palette.isLight ? 0.055 : 0.07)
              : 'transparent',
            color: palette.text,
          }}
        >
          <History className="h-3.5 w-3.5 shrink-0 opacity-75" style={{ color: palette.text }} />
          <span className="truncate font-medium">
            {activeSessionMeta?.title || (hasMessages ? 'Current session' : 'New session')}
          </span>
          <ChevronDown className="h-3 w-3 shrink-0 opacity-50" />
        </button>

        <DropdownContainer
          open={sessionDropdownOpen}
          anchorRef={sessionDropdownRef}
          palette={palette}
          placement="bottom-start"
          width={268}
          maxHeight={260}
          bodyClassName="p-1.5 space-y-0.5"
          onClose={() => onSetSessionDropdownOpen(false)}
          header={
            <div className="flex items-center gap-2 px-2.5 py-2">
              <Search className="h-3 w-3 shrink-0 opacity-55" style={{ color: palette.muted }} />
              <input
                autoFocus
                value={sessionSearchQuery}
                onChange={(e) => onSessionSearchChange(e.target.value)}
                placeholder="Search sessions…"
                className="w-full bg-transparent text-[11.5px] outline-none placeholder:opacity-55"
                style={{ color: palette.text }}
              />
              {sessionSearchQuery && (
                <button
                  type="button"
                  onClick={() => onSessionSearchChange('')}
                  className="cursor-pointer opacity-60 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          }
        >
          {sessionsLoading && sessions.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-3 text-[11px]" style={{ color: palette.muted }}>
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>Searching sessions…</span>
            </div>
          ) : sessions.length === 0 ? (
            <div className="px-3 py-3 text-[11px] opacity-75" style={{ color: palette.muted }}>
              {sessionSearchQuery.trim()
                ? `No sessions matching "${sessionSearchQuery.trim()}"`
                : 'No saved sessions yet — send a prompt to start one.'}
            </div>
          ) : (
            sessions.map((s) => {
              const isActive = s.id === activeSessionId;
              return (
                <div
                  key={s.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectSession(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectSession(s.id);
                    }
                  }}
                  className="mf-menu-row group flex cursor-pointer items-start justify-between gap-2 rounded-[6px] px-2.5 py-1.5"
                  style={{
                    backgroundColor: isActive
                      ? hexWithAlpha(palette.text, palette.isLight ? 0.055 : 0.07)
                      : 'transparent',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {s.pinned && <Pin className="h-2.5 w-2.5 shrink-0" style={{ color: palette.accent }} />}
                      <span
                        className="truncate text-[11.5px] font-medium"
                        style={{ color: isActive ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                      >
                        {s.title}
                      </span>
                    </div>
                    {s.matchSnippet ? (
                      <div
                        className="mt-0.5 line-clamp-2 text-[10px] leading-snug opacity-75"
                        style={{ color: palette.muted }}
                      >
                        {s.matchSnippet.replace(/\[|\]/g, '')}
                      </div>
                    ) : (
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] opacity-70" style={{ color: palette.muted }}>
                        <span className="tabular-nums">{s.messageCount} msgs</span>
                        <span>·</span>
                        <span className="truncate">{s.model || s.provider}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={(e) => onTogglePinSession(e, s)}
                      data-tooltip={s.pinned ? 'Unpin session' : 'Pin session'}
                      className="mf-menu-row flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px]"
                      style={{ color: s.pinned ? palette.accent : palette.muted }}
                    >
                      <Pin className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => onDeleteSession(e, s.id)}
                      data-tooltip="Delete session"
                      className="mf-menu-row-danger flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px]"
                      style={{ color: '#D47B84' }}
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </DropdownContainer>

        <span className="hidden shrink-0 items-center gap-1.5 text-[11px] sm:inline-flex" style={{ color: palette.muted }}>
          <span aria-hidden="true" className="opacity-45">·</span>
          <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums opacity-85">
            <FolderKanban className="h-3 w-3 shrink-0 opacity-80" style={{ color: palette.muted }} />
            {accessibleFileCount}f
          </span>
          <span aria-hidden="true" className="opacity-45">·</span>
          <button
            type="button"
            onClick={onCycleLearnerLevel}
            data-tooltip="Mentor level (click to cycle)"
            data-tooltip-sub={`Currently: ${learnerLevel}`}
            className="cursor-pointer rounded px-1 py-0.5 text-[11px] font-medium capitalize transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: hexWithAlpha(palette.accent, 0.92) }}
          >
            {learnerLevel}
          </button>
          {excludePatterns.length > 0 && (
            <button
              type="button"
              onClick={onOpenExcludeSettings}
              data-tooltip="Excluded from Agent & Search"
              data-tooltip-sub={excludePatterns.join(', ')}
              className="inline-flex cursor-pointer items-center gap-0.5 transition-colors hover:underline"
              style={{ color: palette.muted }}
            >
              <ShieldCheck className="h-3 w-3 text-emerald-400" />
              <span className="font-mono text-[10.5px] tabular-nums">{excludePatterns.length}</span>
            </button>
          )}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onNewSession}
          data-tooltip="New session"
          aria-label="New session"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-75 transition-all hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
          style={{ color: palette.text }}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <button
          ref={agentMenuBtnRef}
          type="button"
          onClick={() => setAgentMenuOpen((v) => !v)}
          data-tooltip="Agent settings & session"
          aria-label="Agent settings"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-75 transition-all hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
          style={{
            color: agentMenuOpen || hasAgentKey ? palette.text : palette.muted,
            backgroundColor: agentMenuOpen
              ? hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.08)
              : 'transparent',
          }}
        >
          <Settings2 className="h-3.5 w-3.5" />
        </button>

        <AgentHeaderMenu
          open={agentMenuOpen}
          anchorRef={agentMenuBtnRef}
          palette={palette}
          providerLabel={providerLabel}
          hasMessages={hasMessages}
          onClearSession={onNewSession}
          onOpenAgentSettings={onOpenAgentSettings}
          onOpenExcludeSettings={onOpenExcludeSettings}
          onClose={() => setAgentMenuOpen(false)}
        />
      </div>
    </div>
  );
});
AgentSessionHeader.displayName = 'AgentSessionHeader';
