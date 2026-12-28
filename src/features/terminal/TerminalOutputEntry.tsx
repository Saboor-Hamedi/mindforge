/**
 * @file src/features/terminal/TerminalOutputEntry.tsx
 * @description Rich, structured terminal output block renderer for Python, SQL, and shell runs.
 * Transforms raw run headers (`▶ conda:env file.py · 42ms · exit 0` / `✖ ...`) into sleek
 * execution cards with environment pill badges, clickable file links, duration, exit status
 * pills, one-click Copy Output, plain-English error hints, and one-click `pip install`.
 * @calledBy src/components/InteractiveTerminal.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 *  - src/features/learn/errorHints.ts (getPlainEnglishErrorHint, extractMissingPythonPackage)
 */
import React, { useState } from 'react';
import { Check, CheckCircle2, Clock, Copy, MessageSquare, Terminal, XCircle } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { renderAnsiLine, stripAnsiCodes } from './ansiRenderer';

export interface TerminalEntryItem {
  id: string;
  kind: 'command' | 'output' | 'error' | 'info';
  text: string;
}

interface ParsedRunHeader {
  ok: boolean;
  envTag: string;
  target: string;
  duration: string | null;
  exitCode: string | null;
  extraMeta: string | null;
}

function parseRunHeader(line: string): ParsedRunHeader | null {
  const isOk = line.startsWith('▶ ');
  const isErr = line.startsWith('✖ ');
  if (!isOk && !isErr) return null;

  const rest = line.slice(2).trim();
  // Format A: "<env> <target> · 42ms · exit 0" or "<env> <target>  ·  42ms  ·  exit 0"
  // Format B: "<env> <target> (exit 0)" or "<env> <target> (42ms · 5 rows)"
  let mainPart = rest;
  let duration: string | null = null;
  let exitCode: string | null = null;
  let extraMeta: string | null = null;

  const parenMatch = rest.match(/\(([^)]+)\)\s*$/);
  if (parenMatch) {
    mainPart = rest.slice(0, parenMatch.index).trim();
    const meta = parenMatch[1];
    const durM = meta.match(/\b(\d+\s*ms)\b/i);
    if (durM) duration = durM[1].replace(/\s+/g, '');
    const exitM = meta.match(/\bexit\s+(-?\d+)\b/i);
    if (exitM) exitCode = exitM[1];
    const extraParts = meta
      .split('·')
      .map((s) => s.trim())
      .filter((s) => s && !/^\d+\s*ms$/i.test(s) && !/^exit\s+-?\d+$/i.test(s));
    if (extraParts.length) extraMeta = extraParts.join(' · ');
  } else if (rest.includes('·')) {
    const segs = rest.split('·').map((s) => s.trim()).filter(Boolean);
    mainPart = segs[0] ?? rest;
    for (const seg of segs.slice(1)) {
      if (/^\d+\s*ms$/i.test(seg)) duration = seg.replace(/\s+/g, '');
      else if (/^exit\s+-?\d+$/i.test(seg)) exitCode = seg.replace(/^exit\s+/i, '');
      else extraMeta = extraMeta ? `${extraMeta} · ${seg}` : seg;
    }
  }

  const firstSpace = mainPart.indexOf(' ');
  if (firstSpace === -1) return null;
  const envTag = mainPart.slice(0, firstSpace).trim();
  const target = mainPart.slice(firstSpace + 1).trim();
  if (!envTag || !target) return null;

  return { ok: isOk, envTag, target, duration, exitCode, extraMeta };
}

interface TerminalOutputEntryProps {
  entry: TerminalEntryItem;
  palette: ThemePalette;
  renderClickableLine: (line: string) => React.ReactNode;
  onJumpToFileLine?: (filePath: string, line: number) => void;
  onAskMentorAboutError?: (errorText: string) => void;
  onExecuteCommand: (cmd: string) => void;
  onToast: (msg: string) => void;
}

export const TerminalOutputEntry: React.FC<TerminalOutputEntryProps> = ({
  entry,
  palette,
  renderClickableLine,
  onJumpToFileLine,
  onAskMentorAboutError,
}) => {
  const [copied, setCopied] = useState(false);

  const lines = entry.text.split('\n');
  const parsedHeader = lines.length > 0 ? parseRunHeader(lines[0]) : null;
  const bodyLines = parsedHeader ? lines.slice(1) : lines;
  const bodyText = bodyLines.join('\n');

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    const raw = parsedHeader ? bodyText || entry.text : entry.text;
    void navigator.clipboard?.writeText(stripAnsiCodes(raw));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  // Rich Execution Card for Python / SQL / JS / TS Runs
  if (parsedHeader) {
    const statusColor = parsedHeader.ok ? '#34D399' : '#FB7185';
    const isConda = parsedHeader.envTag.startsWith('conda:');
    const isVenv = parsedHeader.envTag.startsWith('venv:');
    const isSql = /^(psql|mariadb|mysql|sqlite3)$/i.test(parsedHeader.envTag);
    const envAccent = isConda ? '#34D399' : isVenv ? '#38BDF8' : isSql ? '#F59E0B' : palette.accent;
    const isClickableFile = /\.[a-z0-9]+$/i.test(parsedHeader.target) && Boolean(onJumpToFileLine);

    return (
      <div className="group my-1.5 rounded-[5px] px-2 py-1.5" style={{ backgroundColor: hexWithAlpha(palette.bg, 0.28) }}>
        {/* Clean, badge-free execution header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <div className="flex min-w-0 items-center gap-2">
            {parsedHeader.ok ? (
              <CheckCircle2 className="h-3 w-3 shrink-0" style={{ color: statusColor }} />
            ) : (
              <XCircle className="h-3 w-3 shrink-0" style={{ color: statusColor }} />
            )}

            <span
              className="shrink-0 font-mono text-[10.5px] font-medium"
              style={{ color: envAccent }}
            >
              {parsedHeader.envTag}
            </span>

            {isClickableFile ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onJumpToFileLine?.(parsedHeader.target, 1);
                }}
                className="truncate font-mono text-[11.5px] font-medium hover:underline cursor-pointer"
                style={{ color: palette.text }}
                title={`Open ${parsedHeader.target}`}
              >
                {parsedHeader.target}
              </button>
            ) : (
              <span className="truncate font-mono text-[11.5px] font-medium" style={{ color: palette.text }}>
                {parsedHeader.target}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {parsedHeader.extraMeta && (
              <span className="font-sans text-[10px]" style={{ color: palette.muted }}>
                {parsedHeader.extraMeta}
              </span>
            )}
            {parsedHeader.duration && (
              <span
                className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums opacity-75"
                style={{ color: palette.muted }}
              >
                <Clock className="h-2.5 w-2.5 opacity-70" />
                {parsedHeader.duration}
              </span>
            )}
            {parsedHeader.exitCode !== null && (
              <span
                className="font-mono text-[10px] tabular-nums opacity-85"
                style={{ color: statusColor }}
              >
                exit {parsedHeader.exitCode}
              </span>
            )}
            <button
              type="button"
              onClick={handleCopy}
              data-tooltip={copied ? 'Copied' : 'Copy output'}
              aria-label="Copy output"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] opacity-0 transition-opacity group-hover:opacity-80 hover:!opacity-100 hover:bg-[var(--mf-hover)]"
              style={{ color: copied ? '#34D399' : palette.muted }}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            </button>
            {!parsedHeader.ok && onAskMentorAboutError && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAskMentorAboutError(stripAnsiCodes(entry.text));
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[5px] px-1.5 py-0.5 font-sans text-[10px] font-medium transition-opacity hover:bg-[var(--mf-hover)]"
                style={{ color: palette.accent }}
                title="Ask Engineering Mentor to diagnose this error"
              >
                <MessageSquare className="h-2.5 w-2.5" />
                <span>Ask Mentor</span>
              </button>
            )}
          </div>
        </div>

        {/* Stdout / Stderr Body */}
        {bodyLines.length > 0 && (
          <div
            className="pl-5 pt-0.5 text-[12px] leading-relaxed whitespace-pre-wrap break-words"
            style={{ color: parsedHeader.ok ? palette.text : '#FCA5A5' }}
          >
            {bodyLines.map((ln, idx) => (
              <div key={idx} className="min-h-[1.25em]">
                {renderAnsiLine(ln, renderClickableLine)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Interactive Command Echo ($ ...)
  if (entry.kind === 'command') {
    const cmdText = entry.text.startsWith('$ ') ? entry.text.slice(2) : entry.text;
    return (
      <div className="mt-1.5 mb-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold">
        <Terminal className="h-3 w-3 shrink-0 opacity-70" style={{ color: palette.accent }} />
        <span style={{ color: palette.accent }}>{cmdText}</span>
      </div>
    );
  }

  // Standard Shell / Info / Error Output (supports full ANSI colors)
  return (
    <div className="group mb-1 space-y-0.5">
      <div
        className="flex items-start justify-between gap-2 whitespace-pre-wrap break-words"
        style={{
          color:
            entry.kind === 'error'
              ? '#FB7185'
              : entry.kind === 'info'
                ? palette.muted
                : palette.text,
        }}
      >
        <div className="min-w-0 flex-1 leading-[1.45]">
          {lines.map((line, i) => (
            <div key={i} className="min-h-[1.2em]">
              {renderAnsiLine(line, renderClickableLine)}
            </div>
          ))}
        </div>
        {entry.kind === 'error' && onAskMentorAboutError && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAskMentorAboutError(entry.text);
            }}
            className="mt-0.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-2 py-0.5 font-sans text-[10.5px] font-medium transition-opacity hover:opacity-100"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.16),
              color: palette.accent,
            }}
            title="Ask Engineering Mentor to diagnose this error"
          >
            <MessageSquare className="h-3 w-3" />
            <span>Ask Mentor</span>
          </button>
        )}
      </div>
    </div>
  );
};
