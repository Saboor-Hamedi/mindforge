/**
 * @file src/features/agent/AgentComposer.tsx
 * @description Isolated, ultra-lightweight composer input for the Engineering Mentor.
 * Owns its own `prompt` state so keystrokes NEVER re-render the chat transcript,
 * Markdown blocks, or parent `RightInspector`—even while the Mentor is actively streaming.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, AtSign, Square } from 'lucide-react';
import type { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getLanguageBadge } from '../../utils/workspace';
import { countLinesFast } from './mentorMemory';

export interface AgentComposerProps {
  palette: ThemePalette;
  activeFileAccessible: FileWithPath | null;
  accessibleFiles: FileWithPath[];
  pinnedPaths: string[];
  onTogglePinFile: (filePath: string) => void;
  onRemovePinnedFile: (filePath: string) => void;
  contextScope: 'project' | 'active';
  onChangeContextScope: (scope: 'project' | 'active') => void;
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
    onRemovePinnedFile: _onRemovePinnedFile,
    contextScope,
    onChangeContextScope,
    loading,
    open,
    activeTabIsAi,
    onSubmitPrompt,
    onStopStreaming,
  }) => {
    const [prompt, setPrompt] = useState('');
    const [mentionPickerOpen, setMentionPickerOpen] = useState(false);
    const [mentionFilter, setMentionFilter] = useState('');
    const composerRef = useRef<HTMLTextAreaElement | null>(null);
    const resizeRafRef = useRef<number | null>(null);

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
        // The right pane can finish mounting after this effect on slower frames.
        // Retry only while focus has not moved to a different control, so this
        // fallback cannot steal focus from an intentional click elsewhere.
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

    const handleSubmit = () => {
      const trimmed = prompt.trim();
      if (!trimmed || loading) return;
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

    return (
      <div className="relative shrink-0 p-3 pt-2">
        {mentionPickerOpen && (
          <div
            className="absolute right-3 bottom-full left-3 z-30 mb-1.5 overflow-hidden rounded-xl py-1.5"
            style={{
              backgroundColor: palette.surface,
              boxShadow: '0 16px 40px rgba(0,0,0,0.45)',
            }}
          >
            <div className="px-3 pb-1.5">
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
                placeholder="Filter workspace files to focus..."
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: palette.text }}
              />
            </div>
            <div className="max-h-44 overflow-y-auto">
              {mentionCandidates.length === 0 ? (
                <div className="px-3 py-2 text-[11px]" style={{ color: palette.muted }}>
                  No matching accessible files
                </div>
              ) : (
                mentionCandidates.map((f) => {
                  const b = getLanguageBadge(f.language);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => pickMention(f.path)}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:opacity-95"
                      style={{ color: palette.text }}
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate font-mono text-[11.5px]">
                        <span className="w-5 text-[10px] font-bold" style={{ color: b.color }}>
                          {b.short}
                        </span>
                        <span className="truncate">{f.path}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                        {countLinesFast(f.content)}L
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        <div
          className="rounded-xl transition-colors"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
            boxShadow: '0 6px 20px rgba(0,0,0,0.16)',
          }}
        >
          <div className="relative px-3.5 pt-3 pb-2">
            {/* Inline highlight mirror behind transparent textarea */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-3.5 top-3 bottom-2 max-h-36 overflow-hidden whitespace-pre-wrap break-words text-[13px] leading-[1.58]"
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
                if (e.key === 'Enter' && !e.shiftKey) {
                  // Let IME composition finish, and keep Enter available for a
                  // newline while the current Agent response is streaming.
                  if (e.nativeEvent.isComposing || loading) return;
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={
                activeFileAccessible
                  ? `Ask Mentor (@ to mention a file)...`
                  : 'Ask Mentor about your code, bugs, or architecture...'
              }
              className="relative max-h-36 w-full resize-none bg-transparent text-[13px] leading-[1.58] outline-none placeholder:opacity-50"
              style={{
                color: prompt.includes('@') ? 'transparent' : palette.text,
                caretColor: palette.text,
              }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 px-2.5 pb-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setMentionPickerOpen((v) => !v);
                  setMentionFilter('');
                }}
                data-tooltip="Mention a project file (@)"
                data-tooltip-pos="top"
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors"
                style={{
                  backgroundColor: mentionPickerOpen ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                  color: mentionPickerOpen ? palette.accent : palette.muted,
                }}
              >
                <AtSign className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onChangeContextScope('project')}
                data-tooltip="Read all non-excluded project files"
                data-tooltip-pos="top"
                className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor:
                    contextScope === 'project' ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                  color: contextScope === 'project' ? palette.accent : palette.muted,
                }}
              >
                Full Project
              </button>
              <button
                type="button"
                onClick={() => onChangeContextScope('active')}
                data-tooltip="Focus only on active & @mentioned files"
                data-tooltip-pos="top"
                className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor:
                    contextScope === 'active' ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                  color: contextScope === 'active' ? palette.accent : palette.muted,
                }}
              >
                Active File
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span
                className="hidden text-[10.5px] xl:inline"
                style={{ color: hexWithAlpha(palette.muted, 0.75) }}
              >
                Enter ↵
              </span>
              {loading ? (
                <button
                  type="button"
                  onClick={onStopStreaming}
                  data-tooltip="Stop Mentor stream"
                  data-tooltip-pos="top"
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-rose-500/20 text-rose-300 transition-colors hover:bg-rose-500/30"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!prompt.trim()}
                  onClick={handleSubmit}
                  data-tooltip="Ask Engineering Mentor"
                  data-shortcut="Enter"
                  data-tooltip-pos="top"
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
);

AgentComposer.displayName = 'AgentComposer';
