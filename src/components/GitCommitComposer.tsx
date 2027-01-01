/**
 * @file src/components/GitCommitComposer.tsx
 * @description Memo-isolated Git commit message composer so typing never re-renders the
 * full GitPanel file list or diff tree.
 * @calledBy src/components/GitPanel.tsx
 */
import React, { useState } from 'react';
import { Archive, ArrowUpFromLine, Check } from 'lucide-react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';

const COMMIT_PREFIXES = ['feat:', 'fix:', 'refactor:', 'chore:'];

interface GitCommitComposerProps {
  palette: ThemePalette;
  stagedCount: number;
  changedCount: number;
  hasRemote: boolean;
  lastCommitMessage?: string;
  gitBusy: boolean;
  onCommit: (message: string, opts?: { amend?: boolean; pushAfter?: boolean }) => Promise<void> | void;
  onStash: (message?: string) => void;
}

export const GitCommitComposer: React.FC<GitCommitComposerProps> = React.memo(
  ({
    palette,
    stagedCount,
    changedCount,
    hasRemote,
    lastCommitMessage,
    gitBusy,
    onCommit,
    onStash,
  }) => {
    const [commitMsg, setCommitMsg] = useState('');
    const [amendMode, setAmendMode] = useState(false);

    const handleSubmit = (pushAfter = false) => {
      const trimmed = commitMsg.trim();
      if (!trimmed) return;
      if (!amendMode && changedCount === 0) return;
      void onCommit(trimmed, { amend: amendMode, pushAfter });
      setCommitMsg('');
      setAmendMode(false);
    };

    const disabled = !commitMsg.trim() || (!amendMode && changedCount === 0) || gitBusy;

    return (
      <div className="mb-3 space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-0.5">
            {COMMIT_PREFIXES.map((prefix) => (
              <button
                key={prefix}
                type="button"
                onClick={() =>
                  setCommitMsg((prev) =>
                    prev.startsWith(prefix)
                      ? prev
                      : `${prefix} ${prev.replace(/^(feat|fix|refactor|chore):\s*/i, '')}`
                  )
                }
                className="cursor-pointer rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors hover:bg-[var(--mf-hover)]"
                style={{ color: palette.muted }}
              >
                {prefix}
              </button>
            ))}
          </div>
          {changedCount > 0 && (
            <button
              type="button"
              onClick={() => onStash()}
              data-tooltip="Stash working changes"
              className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: palette.muted }}
            >
              <Archive className="h-3 w-3" />
              <span>Stash</span>
            </button>
          )}
        </div>

        <textarea
          rows={2}
          value={commitMsg}
          onChange={(e) => setCommitMsg(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSubmit(false);
            }
          }}
          placeholder={amendMode ? 'Amend last commit message...' : 'Commit message (Ctrl+Enter)...'}
          className="w-full resize-none rounded-[6px] px-2.5 py-1.5 text-[11.5px] outline-none placeholder:opacity-50"
          style={{
            backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.035 : 0.045),
            border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.36 : 0.26)}`,
            color: palette.text,
          }}
        />

        <div className="flex items-center justify-between gap-1.5">
          <label
            className="flex cursor-pointer items-center gap-1.5 text-[10.5px] select-none"
            style={{ color: palette.muted }}
          >
            <input
              type="checkbox"
              checked={amendMode}
              onChange={(e) => {
                setAmendMode(e.target.checked);
                if (e.target.checked && !commitMsg.trim() && lastCommitMessage) {
                  setCommitMsg(lastCommitMessage);
                }
              }}
              className="accent-current"
            />
            <span>Amend</span>
          </label>
          <span className="font-mono text-[10px] tabular-nums opacity-75" style={{ color: palette.muted }}>
            {stagedCount > 0 ? `${stagedCount} staged` : `${changedCount} changed`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSubmit(false)}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.09 : 0.11),
              color: palette.text,
            }}
          >
            <Check className="h-3.5 w-3.5" />
            <span>
              {amendMode
                ? 'Amend Commit'
                : `Commit${stagedCount > 0 ? ` (${stagedCount})` : changedCount > 0 ? ` (${changedCount})` : ''}`}
            </span>
          </button>

          {hasRemote && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleSubmit(true)}
              data-tooltip="Commit & Push to remote"
              className="flex cursor-pointer items-center justify-center rounded-[6px] px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:cursor-not-allowed disabled:opacity-40"
              style={{
                backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.05 : 0.06),
                color: palette.text,
                border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.36 : 0.24)}`,
              }}
            >
              <ArrowUpFromLine className="h-3.5 w-3.5 opacity-80" />
            </button>
          )}
        </div>
      </div>
    );
  }
);

GitCommitComposer.displayName = 'GitCommitComposer';
