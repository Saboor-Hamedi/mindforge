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
import { Check, CheckCircle2, Clock, Copy, Sparkles, Terminal, XCircle } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { extractMissingPythonPackage, getPlainEnglishErrorHint } from '../learn/errorHints';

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
  onExecuteCommand,
  onToast,
}) => {
  const [copied, setCopied] = useState(false);

  const lines = entry.text.split('\n');
  const parsedHeader = lines.length > 0 ? parseRunHeader(lines[0]) : null;
  const bodyLines = parsedHeader ? lines.slice(1) : lines;
  const bodyText = bodyLines.join('\n');

  const hint = entry.kind === 'error' ? getPlainEnglishErrorHint(entry.text) : null;
  const missingPkg = entry.kind === 'error' ? extractMissingPythonPackage(entry.text) : null;

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    const toCopy = parsedHeader ? bodyText || entry.text : entry.text;
    void navigator.clipboard?.writeText(toCopy);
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
      <div
        className="group my-2 overflow-hidden rounded-lg"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.45),
          border: `1px solid ${hexWithAlpha(parsedHeader.ok ? palette.border : '#FB7185', parsedHeader.ok ? 0.55 : 0.4)}`,
          borderLeft: `3px solid ${statusColor}`,
        }}
      >
        {/* Structured Run Header */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.5),
            borderBottom: bodyLines.length > 0 ? `1px solid ${hexWithAlpha(palette.border, 0.32)}` : undefined,
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            {parsedHeader.ok ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: statusColor }} />
            ) : (
              <XCircle className="h-3.5 w-3.5 shrink-0" style={{ color: statusColor }} />
            )}

            <span
              className="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none"
              style={{
                backgroundColor: hexWithAlpha(envAccent, 0.14),
                color: envAccent,
                border: `1px solid ${hexWithAlpha(envAccent, 0.28)}`,
              }}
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

          <div className="flex shrink-0 items-center gap-1.5">
            {parsedHeader.extraMeta && (
              <span className="font-sans text-[10px]" style={{ color: palette.muted }}>
                {parsedHeader.extraMeta}
              </span>
            )}
            {parsedHeader.duration && (
              <span
                className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums"
                style={{ color: palette.muted }}
              >
                <Clock className="h-2.5 w-2.5 opacity-70" />
                {parsedHeader.duration}
              </span>
            )}
            {parsedHeader.exitCode !== null && (
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums"
                style={{
                  backgroundColor: hexWithAlpha(statusColor, 0.14),
                  color: statusColor,
                }}
              >
                exit {parsedHeader.exitCode}
              </span>
            )}
            <button
              type="button"
              onClick={handleCopy}
              title="Copy output"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-80 hover:!opacity-100 hover:bg-white/5"
              style={{ color: copied ? '#34D399' : palette.muted }}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            </button>
            {!parsedHeader.ok && onAskMentorAboutError && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAskMentorAboutError(entry.text);
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-sans text-[10px] font-medium transition-opacity hover:opacity-100"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.16),
                  color: palette.accent,
                }}
                title="Ask Engineering Mentor to diagnose this error"
              >
                <Sparkles className="h-2.5 w-2.5" />
                <span>Ask Mentor</span>
              </button>
            )}
          </div>
        </div>

        {/* Stdout / Stderr Body */}
        {bodyLines.length > 0 && (
          <div
            className="px-3 py-2 text-[12px] leading-relaxed whitespace-pre-wrap break-words"
            style={{ color: parsedHeader.ok ? palette.text : '#FCA5A5' }}
          >
            {bodyLines.map((ln, idx) => (
              <div key={idx} className="min-h-[1.25em]">
                {renderClickableLine(ln)}
              </div>
            ))}
          </div>
        )}

        {/* Friendly Error Hint + 1-Click pip install */}
        {hint && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 font-sans text-[11px]"
            style={{
              backgroundColor: hexWithAlpha('#F59E0B', 0.09),
              borderTop: `1px solid ${hexWithAlpha('#F59E0B', 0.22)}`,
              color: palette.text,
            }}
          >
            <span className="min-w-0 flex-1">{hint}</span>
            {missingPkg && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onExecuteCommand(`pip install ${missingPkg}`);
                  onToast(`Installing ${missingPkg}…`);
                }}
                className="shrink-0 cursor-pointer rounded px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-opacity hover:opacity-100"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.2),
                  color: palette.accent,
                }}
              >
                pip install {missingPkg}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Interactive Command Echo ($ ...)
  if (entry.kind === 'command') {
    const cmdText = entry.text.startsWith('$ ') ? entry.text.slice(2) : entry.text;
    return (
      <div className="mt-2 mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold">
        <Terminal className="h-3 w-3 shrink-0 opacity-70" style={{ color: palette.accent }} />
        <span style={{ color: palette.accent }}>{cmdText}</span>
      </div>
    );
  }

  // Standard Shell / Info / Error Output
  return (
    <div className="group mb-1.5 space-y-1">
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
        <div className="min-w-0 flex-1">
          {lines.map((line, i) => (
            <div key={i}>{renderClickableLine(line)}</div>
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
            <Sparkles className="h-3 w-3" />
            <span>Ask Mentor</span>
          </button>
        )}
      </div>
      {hint && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md px-2.5 py-1.5 font-sans text-[11px]"
          style={{
            backgroundColor: hexWithAlpha('#F59E0B', 0.1),
            border: `1px solid ${hexWithAlpha('#F59E0B', 0.28)}`,
            color: palette.text,
          }}
        >
          <span className="min-w-0 flex-1">{hint}</span>
          {missingPkg && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onExecuteCommand(`pip install ${missingPkg}`);
                onToast(`Installing ${missingPkg}…`);
              }}
              className="shrink-0 cursor-pointer rounded px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-opacity hover:opacity-100"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.2),
                color: palette.accent,
              }}
            >
              pip install {missingPkg}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
