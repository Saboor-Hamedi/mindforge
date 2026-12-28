/**
 * @file src/features/agent/AgentCodeWrapper.tsx
 * @description Clean, separated code wrapper component for Agent responses and Markdown previews.
 * Features a quiet metadata header (language + line count), line-wrap toggle, optional
 * tabular line numbers, Insert-at-cursor, and Copy actions.
 */
import React, { useMemo, useState } from 'react';
import { Check, Copy, CornerDownLeft, Hash, WrapText } from 'lucide-react';
import type { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getTokenColor, tokenizeDocument } from '../../utils/syntaxHighlighter';

function mapFenceLang(lang: string) {
  const l = lang.toLowerCase();
  if (l === 'ts' || l === 'tsx' || l === 'typescript') return 'typescript' as const;
  if (l === 'js' || l === 'jsx' || l === 'javascript') return 'javascript' as const;
  if (l === 'py' || l === 'python') return 'python' as const;
  if (l === 'css' || l === 'tailwind') return 'css' as const;
  if (l === 'lua') return 'lua' as const;
  if (l === 'sql') return 'sql' as const;
  if (l === 'rs' || l === 'rust') return 'rust' as const;
  if (l === 'html') return 'html' as const;
  if (l === 'json') return 'json' as const;
  if (l === 'sh' || l === 'bash' || l === 'shell' || l === 'zsh') return 'bash' as const;
  return 'text' as const;
}

export interface AgentCodeWrapperProps {
  lang: string;
  code: string;
  palette: ThemePalette;
  files?: FileWithPath[];
  hasWikilink?: (target: string) => boolean;
  onOpenWikilink?: (target: string) => void;
  /** True while the closing ``` fence has not yet arrived during streaming. */
  isStreamingOpen?: boolean;
  /** Optional display title override (e.g., file path + line range). */
  title?: string;
}

export const AgentCodeWrapper: React.FC<AgentCodeWrapperProps> = React.memo(
  ({ lang, code, palette, hasWikilink, onOpenWikilink, isStreamingOpen, title }) => {
    const [copied, setCopied] = useState(false);
    const [inserted, setInserted] = useState(false);
    const [wrapped, setWrapped] = useState(false);
    const [showLines, setShowLines] = useState(() => code.split('\n').length >= 4);

    const lines = useMemo(() => code.split('\n'), [code]);
    const lineCount = lines.length;

    // Skip expensive full-document tokenization while a fenced block is still actively streaming.
    const tokenized = useMemo(() => {
      if (isStreamingOpen) return null;
      return tokenizeDocument(code, mapFenceLang(lang), true);
    }, [code, lang, isStreamingOpen]);

    const displayLang = (lang || 'code').toLowerCase();

    return (
      <div
        className="my-4 overflow-hidden rounded-lg"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.52),
          border: `1px solid ${hexWithAlpha(palette.border, 0.58)}`,
        }}
      >
        <div
          className="flex items-center justify-between gap-2 px-3 py-1.5"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.65),
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            color: palette.muted,
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5 font-mono text-[10.5px]">
            <span className="truncate font-medium" style={{ color: hexWithAlpha(palette.text, 0.78) }}>
              {title || displayLang}
            </span>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span className="shrink-0 tabular-nums opacity-75">
              {lineCount} {lineCount === 1 ? 'line' : 'lines'}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setWrapped((v) => !v)}
              data-tooltip={wrapped ? 'Disable line wrap' : 'Wrap long lines'}
              data-tooltip-pos="top"
              aria-label="Toggle line wrap"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{
                color: wrapped ? palette.accent : palette.muted,
                backgroundColor: wrapped ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
              }}
            >
              <WrapText className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setShowLines((v) => !v)}
              data-tooltip={showLines ? 'Hide line numbers' : 'Show line numbers'}
              data-tooltip-pos="top"
              aria-label="Toggle line numbers"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{
                color: showLines ? palette.accent : palette.muted,
                backgroundColor: showLines ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
              }}
            >
              <Hash className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('mindforge:insert-snippet', { detail: { code, lang: displayLang } })
                );
                setInserted(true);
                window.setTimeout(() => setInserted(false), 1400);
              }}
              data-tooltip={inserted ? 'Inserted' : 'Insert at cursor'}
              data-tooltip-pos="top"
              className="flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{
                color: inserted ? palette.accent : palette.muted,
                fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
              }}
            >
              {inserted ? <Check className="h-3 w-3" /> : <CornerDownLeft className="h-3 w-3" />}
              <span className="hidden sm:inline">{inserted ? 'Inserted' : 'Insert'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(code);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1400);
              }}
              data-tooltip={copied ? 'Copied' : 'Copy snippet'}
              data-tooltip-pos="top"
              className="flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{
                color: copied ? palette.accent : palette.muted,
                fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
              }}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        <pre
          className={`mf-ligatures m-0 px-3.5 py-3 font-mono text-[12px] leading-[1.65] ${
            wrapped ? 'whitespace-pre-wrap break-words' : 'overflow-x-auto whitespace-pre'
          }`}
          style={{ color: palette.text }}
        >
          {tokenized
            ? tokenized.map((lineTokens, idx) => (
                <div key={idx} className="flex min-h-[1.4em] items-start gap-3">
                  {showLines && (
                    <span
                      className="w-6 shrink-0 select-none text-right font-mono text-[10.5px] leading-[1.85] tabular-nums opacity-40"
                      style={{ color: palette.muted }}
                    >
                      {idx + 1}
                    </span>
                  )}
                  <span className={wrapped ? 'min-w-0 flex-1 whitespace-pre-wrap break-words' : 'min-w-0 flex-1'}>
                    {lineTokens.length > 0 ? (
                      lineTokens.map((tok, ti) =>
                        tok.kind === 'comment-wikilink' && tok.wikiTarget ? (
                          <button
                            key={ti}
                            type="button"
                            onClick={() => onOpenWikilink?.(tok.wikiTarget!)}
                            className="inline cursor-pointer underline underline-offset-2"
                            style={{
                              color: hasWikilink?.(tok.wikiTarget) ? palette.accent : palette.muted,
                            }}
                          >
                            {tok.value}
                          </button>
                        ) : (
                          <span
                            key={ti}
                            className={tok.kind === 'comment' ? 'italic' : undefined}
                            style={{ color: getTokenColor(tok.kind, palette) }}
                          >
                            {tok.value}
                          </span>
                        )
                      )
                    ) : (
                      '\u200b'
                    )}
                  </span>
                </div>
              ))
            : lines.map((line, idx) => (
                <div key={idx} className="flex min-h-[1.4em] items-start gap-3">
                  {showLines && (
                    <span
                      className="w-6 shrink-0 select-none text-right font-mono text-[10.5px] leading-[1.85] tabular-nums opacity-40"
                      style={{ color: palette.muted }}
                    >
                      {idx + 1}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">{line || '\u200b'}</span>
                </div>
              ))}
        </pre>
      </div>
    );
  }
);

AgentCodeWrapper.displayName = 'AgentCodeWrapper';
