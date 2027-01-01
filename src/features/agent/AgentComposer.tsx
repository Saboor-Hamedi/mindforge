/**
 * @file src/features/agent/AgentComposer.tsx
 * @description Isolated, ultra-lightweight composer input for the Engineering Mentor.
 * Owns its own `prompt` state so keystrokes NEVER re-render the chat transcript,
 * Markdown blocks, or parent `RightInspector`—even while the Mentor is actively streaming.
 * Includes a borderless context attach strip (Active file, Selection, Problems, Terminal),
 * upward `/slash` command & `@file` mention pickers, an Explain/Edit mode toggle,
 * and a compact model quick-switch dropdown.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Code2,
  FileCode2,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import type { FileWithPath, ThemePalette } from '../../types';
import type { WorkspaceProblemsReport } from '../diagnostics/workspaceDiagnostics';
import { hexWithAlpha } from '../../data/themes';
import { getLanguageBadge } from '../../utils/workspace';
import { getDropdownSurfaceStyle } from '../../components/ui';
import { countLinesFast } from './mentorMemory';
import type { AgentConfigState, AgentProviderId } from './agentConfig';
import type { AgentMode } from './directAgentTools';
import type { EditorSelectionSnapshot } from './editorSelectionStore';
import type { TerminalContextSnapshot } from './terminalContextStore';
import {
  matchSlashCommands,
  parseLeadingSlashCommand,
  type AgentSlashCommand,
} from './slashCommands';
import { AgentModelQuickSwitch } from './AgentModelQuickSwitch';

export interface AgentComposerProps {
  palette: ThemePalette;
  activeFileAccessible: FileWithPath | null;
  accessibleFiles: FileWithPath[];
  pinnedPaths: string[];
  onTogglePinFile: (filePath: string) => void;
  onRemovePinnedFile: (filePath: string) => void;
  contextScope: 'project' | 'active';
  onChangeContextScope: (scope: 'project' | 'active') => void;
  includeSelection: boolean;
  onToggleSelection: () => void;
  selectionSnapshot: EditorSelectionSnapshot | null;
  includeProblems: boolean;
  onToggleProblems: () => void;
  problemsReport: WorkspaceProblemsReport | null;
  includeTerminal: boolean;
  onToggleTerminal: () => void;
  terminalSnapshot: TerminalContextSnapshot;
  agentMode: AgentMode;
  onChangeAgentMode: (mode: AgentMode) => void;
  agentConfig: AgentConfigState;
  onSelectModel: (providerId: AgentProviderId, model: string) => void;
  onOpenAgentSettings?: () => void;
  onNewSession?: () => void;
  loading: boolean;
  open: boolean;
  activeTabIsAi: boolean;
  onSubmitPrompt: (text: string) => void;
  onStopStreaming: () => void;
}

const MENTION_RE = /(@[A-Za-z0-9_./-]+\.[A-Za-z0-9]+|@[A-Za-z0-9_./-]+)/g;

function renderHighlightedPrompt(text: string, accent: string, accentBg: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(MENTION_RE);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="rounded-[3px] px-0.5 font-medium"
        style={{ backgroundColor: accentBg, color: accent }}
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const AgentComposer: React.FC<AgentComposerProps> = React.memo(
  ({
    palette,
    activeFileAccessible,
    accessibleFiles,
    pinnedPaths,
    onTogglePinFile,
    onRemovePinnedFile,
    contextScope: _contextScope,
    onChangeContextScope: _onChangeContextScope,
    includeSelection,
    onToggleSelection,
    selectionSnapshot,
    includeProblems,
    onToggleProblems,
    problemsReport,
    includeTerminal,
    onToggleTerminal,
    terminalSnapshot,
    agentMode,
    onChangeAgentMode,
    agentConfig,
    onSelectModel,
    onOpenAgentSettings,
    onNewSession,
    loading,
    open,
    activeTabIsAi,
    onSubmitPrompt,
    onStopStreaming,
  }) => {
    const [prompt, setPrompt] = useState('');
    const [mentionPickerOpen, setMentionPickerOpen] = useState(false);
    const [mentionFilter, setMentionFilter] = useState('');
    const [slashSelectedIdx, setSlashSelectedIdx] = useState(0);
    const composerRef = useRef<HTMLTextAreaElement | null>(null);
    const resizeRafRef = useRef<number | null>(null);

    const activeFilePinned = Boolean(activeFileAccessible && pinnedPaths.includes(activeFileAccessible.path));
    const problemCount = (problemsReport?.errorCount ?? 0) + (problemsReport?.warningCount ?? 0);
    const hasErrors = (problemsReport?.errorCount ?? 0) > 0;
    const hasTerminalData = Boolean(terminalSnapshot.lastCommand || terminalSnapshot.outputTail);
    const terminalErrored = terminalSnapshot.hasError;

    const slashMatches = useMemo(() => matchSlashCommands(prompt), [prompt]);
    const showSlashMenu = slashMatches.length > 0 && !mentionPickerOpen;

    useEffect(() => {
      setSlashSelectedIdx(0);
    }, [slashMatches.length]);

    // Focus composer immediately when opening the Agent tab (with rAF fallback if DOM is still transitioning)
    useEffect(() => {
      if (!open || !activeTabIsAi) return;
      const activeAtOpen = document.activeElement;
      const focusNow = () => {
        const comp = composerRef.current;
        if (!comp) return false;
        comp.focus({ preventScroll: true });
        const len = comp.value.length;
        comp.setSelectionRange(len, len);
        return document.activeElement === comp;
      };
      if (focusNow()) return;
      let timer = 0;
      const raf = window.requestAnimationFrame(() => {
        if (focusNow()) return;
        timer = window.setTimeout(() => {
          if (document.activeElement === activeAtOpen || document.activeElement === document.body) {
            focusNow();
          }
        }, 180);
      });
      return () => {
        window.cancelAnimationFrame(raf);
        if (timer) window.clearTimeout(timer);
      };
    }, [open, activeTabIsAi]);

    // Throttle textarea auto-resize to rAF so typing avoids forced synchronous layout thrash
    const scheduleResize = () => {
      if (resizeRafRef.current !== null) return;
      resizeRafRef.current = window.requestAnimationFrame(() => {
        resizeRafRef.current = null;
        const el = composerRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(148, Math.max(44, el.scrollHeight))}px`;
      });
    };

    useEffect(() => {
      return () => {
        if (resizeRafRef.current !== null) window.cancelAnimationFrame(resizeRafRef.current);
      };
    }, []);

    const mentionCandidates = useMemo(() => {
      if (!mentionPickerOpen) return [];
      const q = mentionFilter.trim().toLowerCase();
      return accessibleFiles
        .filter((f) => !pinnedPaths.includes(f.path))
        .filter((f) => !q || f.path.toLowerCase().includes(q) || f.name.toLowerCase().includes(q))
        .slice(0, 8);
    }, [mentionPickerOpen, accessibleFiles, pinnedPaths, mentionFilter]);

    const applySlashCommand = (cmd: AgentSlashCommand) => {
      if (cmd.id === 'clear') {
        setPrompt('');
        onNewSession?.();
        return;
      }
      if (cmd.preferredMode) onChangeAgentMode(cmd.preferredMode);
      const built = cmd.buildPrompt('', activeFileAccessible?.path ?? null);
      setPrompt('');
      onSubmitPrompt(built);
      window.requestAnimationFrame(() => {
        if (composerRef.current) composerRef.current.style.height = '44px';
      });
    };

    const handleSubmit = () => {
      const trimmed = prompt.trim();
      if (!trimmed || loading) return;

      const parsedSlash = parseLeadingSlashCommand(trimmed, activeFileAccessible?.path ?? null);
      if (parsedSlash) {
        if (parsedSlash.command.id === 'clear') {
          setPrompt('');
          onNewSession?.();
          return;
        }
        if (parsedSlash.command.preferredMode) {
          onChangeAgentMode(parsedSlash.command.preferredMode);
        }
        setPrompt('');
        setMentionPickerOpen(false);
        setMentionFilter('');
        onSubmitPrompt(parsedSlash.prompt);
        window.requestAnimationFrame(() => {
          if (composerRef.current) composerRef.current.style.height = '44px';
        });
        return;
      }

      setPrompt('');
      setMentionPickerOpen(false);
      setMentionFilter('');
      onSubmitPrompt(trimmed);
      window.requestAnimationFrame(() => {
        if (composerRef.current) composerRef.current.style.height = '44px';
      });
    };

    const pickMention = (filePath: string) => {
      const fileName = filePath.split('/').pop() ?? filePath;
      onTogglePinFile(filePath);
      setPrompt((prev) => {
        const el = composerRef.current;
        const pos = el ? el.selectionStart ?? prev.length : prev.length;
        const before = prev.slice(0, pos);
        const after = prev.slice(pos);
        const replacedBefore = before.endsWith('@') ? before.slice(0, -1) : before;
        const needsSpace = replacedBefore.length > 0 && !/\s$/.test(replacedBefore);
        const token = `${needsSpace ? ' ' : ''}@${fileName} `;
        return replacedBefore + token + after.replace(/^\s+/, '');
      });
      setMentionPickerOpen(false);
      setMentionFilter('');
      window.requestAnimationFrame(() => {
        const comp = composerRef.current;
        if (!comp) return;
        comp.focus({ preventScroll: true });
        const len = comp.value.length;
        comp.setSelectionRange(len, len);
        scheduleResize();
      });
    };

    const hasAttachedExtra = pinnedPaths.length > 0 || includeProblems || includeTerminal || includeSelection;
    const selectionLabel = selectionSnapshot
      ? selectionSnapshot.startLine === selectionSnapshot.endLine
        ? `L${selectionSnapshot.startLine}`
        : `L${selectionSnapshot.startLine}–${selectionSnapshot.endLine}`
      : null;

    return (
      <div className="relative shrink-0 p-3 pt-1.5">
        {showSlashMenu && (
          <div
            className="mf-popover-up absolute right-3 bottom-full left-3 z-30 mb-1.5 overflow-hidden rounded-[10px] p-1.5"
            style={getDropdownSurfaceStyle(palette)}
          >
            {slashMatches.map((cmd, idx) => {
              const active = idx === slashSelectedIdx;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => applySlashCommand(cmd)}
                  onMouseEnter={() => setSlashSelectedIdx(idx)}
                  className="mf-menu-row flex min-h-[30px] w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1 text-left"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : undefined,
                    color: palette.text,
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="shrink-0 font-mono text-[11px] font-semibold"
                      style={{ color: active ? palette.accent : hexWithAlpha(palette.accent, 0.85) }}
                    >
                      {cmd.trigger}
                    </span>
                    <span className="truncate text-[11.5px] opacity-75" style={{ color: palette.muted }}>
                      {cmd.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {mentionPickerOpen && (
          <div
            className="mf-popover-up absolute right-3 bottom-full left-3 z-30 mb-1.5 overflow-hidden rounded-[10px]"
            style={getDropdownSurfaceStyle(palette)}
          >
            <div
              className="px-3 py-2"
              style={{
                borderBottom: `1px solid ${
                  palette.isLight ? 'rgba(15, 23, 42, 0.07)' : hexWithAlpha(palette.border, 0.2)
                }`,
              }}
            >
              <input
                autoFocus
                value={mentionFilter}
                onChange={(e) => setMentionFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setMentionPickerOpen(false);
                    composerRef.current?.focus({ preventScroll: true });
                  } else if (e.key === 'Enter' && mentionCandidates[0]) {
                    e.preventDefault();
                    pickMention(mentionCandidates[0].path);
                  }
                }}
                placeholder="Filter files to mention..."
                className="w-full bg-transparent text-[12px] outline-none placeholder:opacity-50"
                style={{ color: palette.text }}
              />
            </div>
            <div className="max-h-48 overflow-y-auto p-1.5">
              {mentionCandidates.length === 0 ? (
                <div className="px-2.5 py-2 text-[11.5px] opacity-65" style={{ color: palette.muted }}>
                  No matching files
                </div>
              ) : (
                mentionCandidates.map((f) => {
                  const b = getLanguageBadge(f.language);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => pickMention(f.path)}
                      className="mf-menu-row flex min-h-[28px] w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1 text-left text-[12px]"
                      style={{ color: palette.text }}
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate font-mono text-[11.5px]">
                        <span className="w-5 text-[10px] font-bold" style={{ color: b.color }}>
                          {b.short}
                        </span>
                        <span className="truncate">{f.path}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums opacity-55" style={{ color: palette.muted }}>
                        {countLinesFast(f.content)}L
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Active context attach bar — compact borderless ghost triggers */}
        <div className="mb-1.5 flex flex-wrap items-center gap-1 px-0.5">
          {activeFileAccessible && (
            <button
              type="button"
              onClick={() => onTogglePinFile(activeFileAccessible.path)}
              data-tooltip={activeFilePinned ? 'Detach active file' : `Attach ${activeFileAccessible.path}`}
              data-tooltip-pos="top"
              className="inline-flex h-6 max-w-[140px] cursor-pointer items-center gap-1 rounded-[6px] px-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{
                backgroundColor: activeFilePinned ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                color: activeFilePinned ? palette.accent : palette.muted,
              }}
            >
              <FileCode2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{activeFileAccessible.name}</span>
            </button>
          )}

          {selectionSnapshot && selectionLabel && (
            <button
              type="button"
              onClick={onToggleSelection}
              data-tooltip={
                includeSelection
                  ? `Detach selection (${selectionSnapshot.filePath}:${selectionLabel})`
                  : `Attach selection (${selectionSnapshot.filePath}:${selectionLabel})`
              }
              data-tooltip-pos="top"
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{
                backgroundColor: includeSelection ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.border, 0.18),
                color: includeSelection ? palette.accent : palette.text,
              }}
            >
              <Code2 className="h-3 w-3 shrink-0" />
              <span className="tabular-nums">{selectionLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleProblems}
            disabled={!includeProblems && problemCount === 0}
            data-tooltip={
              includeProblems
                ? 'Detach workspace problems'
                : problemCount > 0
                  ? `Attach ${problemCount} diagnostic${problemCount === 1 ? '' : 's'}`
                  : 'No active problems'
            }
            data-tooltip-pos="top"
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:cursor-default disabled:opacity-45"
            style={{
              backgroundColor: includeProblems
                ? hexWithAlpha(hasErrors ? '#F43F5E' : '#F59E0B', 0.15)
                : 'transparent',
              color: includeProblems
                ? hasErrors
                  ? palette.isLight ? '#BE123C' : '#FDA4AF'
                  : palette.isLight ? '#B45309' : '#FCD34D'
                : hasErrors
                  ? palette.isLight ? '#BE123C' : '#FB7185'
                  : palette.muted,
            }}
          >
            <AlertCircle className="h-3 w-3 shrink-0" />
            <span className="tabular-nums">
              Problems{problemCount > 0 ? ` ${problemCount}` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleTerminal}
            disabled={!includeTerminal && !hasTerminalData}
            data-tooltip={
              includeTerminal
                ? 'Detach terminal output'
                : hasTerminalData
                  ? `Attach latest terminal output${terminalSnapshot.exitCode !== null ? ` (exit ${terminalSnapshot.exitCode})` : ''}`
                  : 'No terminal output captured yet'
            }
            data-tooltip-pos="top"
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:cursor-default disabled:opacity-45"
            style={{
              backgroundColor: includeTerminal
                ? hexWithAlpha(terminalErrored ? '#F43F5E' : palette.accent, 0.15)
                : 'transparent',
              color: includeTerminal
                ? terminalErrored
                  ? palette.isLight ? '#BE123C' : '#FDA4AF'
                  : palette.accent
                : terminalErrored
                  ? palette.isLight ? '#BE123C' : '#FB7185'
                  : palette.muted,
            }}
          >
            <Terminal className="h-3 w-3 shrink-0" />
            <span>
              Terminal
              {terminalSnapshot.exitCode !== null && terminalSnapshot.exitCode !== 0
                ? ` · ${terminalSnapshot.exitCode}`
                : ''}
            </span>
          </button>

          {hasAttachedExtra && pinnedPaths.length > 0 && (
            <>
              {pinnedPaths
                .filter((p) => p !== activeFileAccessible?.path)
                .map((p) => {
                  const name = p.split('/').pop() ?? p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onRemovePinnedFile(p)}
                      data-tooltip={`Remove ${p}`}
                      data-tooltip-pos="top"
                      className="inline-flex h-6 max-w-[140px] cursor-pointer items-center gap-1 rounded-[6px] px-1.5 text-[10.5px] font-medium transition-opacity hover:opacity-80"
                      style={{
                        backgroundColor: hexWithAlpha(palette.accent, 0.12),
                        color: palette.accent,
                      }}
                    >
                      <span className="truncate">@{name}</span>
                      <X className="h-2.5 w-2.5 shrink-0 opacity-75" />
                    </button>
                  );
                })}
            </>
          )}
        </div>

        <div
          className="rounded-[12px] p-2 pb-1.5 transition-colors"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${
              palette.isLight ? 'rgba(15, 23, 42, 0.1)' : hexWithAlpha(palette.border, 0.34)
            }`,
            boxShadow: palette.isLight
              ? '0 2px 10px -4px rgba(15, 23, 42, 0.08)'
              : '0 4px 16px -6px rgba(0, 0, 0, 0.35)',
          }}
        >
          <div className="flex items-end gap-2">
            <div className="relative min-w-0 flex-1 px-1.5 py-1">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1.5 inset-y-1 max-h-36 overflow-hidden whitespace-pre-wrap break-words text-[13px] leading-[1.55]"
                style={{ color: palette.text }}
              >
                {renderHighlightedPrompt(prompt, palette.accent, hexWithAlpha(palette.accent, 0.16))}
                {prompt.endsWith('\n') ? ' ' : ''}
              </div>
              <textarea
                ref={composerRef}
                rows={2}
                value={prompt}
                onChange={(e) => {
                  const val = e.target.value;
                  setPrompt(val);
                  scheduleResize();
                  if (val.endsWith(' @') || val === '@') {
                    setMentionPickerOpen(true);
                    setMentionFilter('');
                  }
                }}
                onKeyDown={(e) => {
                  if (showSlashMenu) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSlashSelectedIdx((i) => (i + 1) % slashMatches.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSlashSelectedIdx((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setPrompt('');
                      return;
                    }
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      const picked = slashMatches[slashSelectedIdx] ?? slashMatches[0];
                      if (picked) applySlashCommand(picked);
                      return;
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    if (e.nativeEvent.isComposing || loading) return;
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder={
                  agentMode === 'edit'
                    ? 'Describe a patch… Type / for commands or @ for files'
                    : 'Ask anything… Type / for commands or @ for files'
                }
                className="relative max-h-36 w-full resize-none bg-transparent text-[13px] leading-[1.55] outline-none placeholder:opacity-50"
                style={{
                  color: prompt.includes('@') ? 'transparent' : palette.text,
                  caretColor: palette.text,
                }}
              />
            </div>

            {loading ? (
              <button
                type="button"
                onClick={onStopStreaming}
                data-tooltip="Stop"
                data-tooltip-pos="top"
                aria-label="Stop response"
                className="mb-0.5 flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-rose-500/20 text-rose-300 transition-colors hover:bg-rose-500/30"
              >
                <Square className="h-3 w-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!prompt.trim()}
                onClick={handleSubmit}
                data-tooltip="Send"
                data-shortcut="Enter"
                data-tooltip-pos="top"
                aria-label="Send message"
                className="mb-0.5 flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Subtle bottom mode & model bar */}
          <div className="mt-1 flex items-center justify-between gap-2 px-0.5 pt-0.5">
            <div className="inline-flex items-center gap-0.5" role="group" aria-label="Agent mode">
              {(['explain', 'edit'] as const).map((mode) => {
                const active = agentMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeAgentMode(mode)}
                    data-tooltip={
                      mode === 'edit'
                        ? 'Edit mode: focused diff patches ready to apply'
                        : 'Explain mode: concise mentoring and walkthroughs'
                    }
                    data-tooltip-pos="top"
                    className="h-6 cursor-pointer rounded-[6px] px-2 text-[10.5px] font-medium capitalize transition-colors hover:bg-[var(--mf-hover-strong)]"
                    style={{
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                      color: active ? palette.accent : palette.muted,
                    }}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>

            <AgentModelQuickSwitch
              palette={palette}
              agentConfig={agentConfig}
              onSelectModel={onSelectModel}
              onOpenAgentSettings={onOpenAgentSettings}
            />
          </div>
        </div>
      </div>
    );
  }
);

AgentComposer.displayName = 'AgentComposer';
