/**
 * @file src/features/editor/components/EditorHoverCard.tsx
 * @description Crisp, VS Code-grade floating hover card for JSDoc/TSDoc, Python docstrings,
 * Rustdoc, JSON schema keys, workspace file imports, and native LSP hover responses.
 * Supports syntax-highlighted signatures, structured @param/@returns/@example sections,
 * mouse-into-card pinning, and one-click Go to Definition / Open File navigation.
 */
import React from 'react';
import { AlertTriangle, ArrowUpRight, X } from 'lucide-react';
import type { CodeLanguage, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { getTokenColor, tokenizeDocument } from '../../../utils/syntaxHighlighter';
import type { RichHoverInfo } from '../utils/symbolHoverDocs';

export interface LspHoverCardState {
  text: string;
  serverId?: string;
  rich?: RichHoverInfo;
  left: number;
  top: number;
}

interface EditorHoverCardProps {
  card: LspHoverCardState;
  palette: ThemePalette;
  defaultLanguage: string;
  onClose: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onJumpToTarget?: (targetFileId: string, targetOffset: number, line1Based: number) => void;
}

function parseMarkdownHoverSegments(
  raw: string
): Array<{ kind: 'code' | 'text'; lang?: string; content: string }> {
  const segments: Array<{ kind: 'code' | 'text'; lang?: string; content: string }> = [];
  const fenceRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      const prose = raw.slice(lastIdx, match.index).trim();
      if (prose) segments.push({ kind: 'text', content: prose });
    }
    const code = match[2].trim();
    if (code) segments.push({ kind: 'code', lang: match[1] || undefined, content: code });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < raw.length) {
    const tail = raw.slice(lastIdx).trim();
    if (tail) segments.push({ kind: 'text', content: tail });
  }
  return segments.length > 0 ? segments : [{ kind: 'code', content: raw.trim() }];
}

function renderInlineCodeProse(text: string, palette: ThemePalette): React.ReactNode {
  const parts = text.split(/(`[^`\n]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-[3px] px-1 py-[0.5px] font-mono text-[10.5px]"
          style={{
            backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.1),
            color: palette.highlight,
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function HighlightedCodeBlock({
  code,
  lang,
  palette,
}: {
  code: string;
  lang: string;
  palette: ThemePalette;
}) {
  const lines = React.useMemo(() => tokenizeDocument(code, lang as CodeLanguage, true), [code, lang]);
  return (
    <pre
      className="m-0 overflow-x-auto whitespace-pre-wrap break-words rounded-[5px] px-2.5 py-2 font-mono text-[11px] leading-[1.48]"
      style={{
        backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.78 : 0.68),
        border: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
        color: palette.text,
      }}
    >
      <code>
        {lines.map((lineTokens, lIdx) => (
          <React.Fragment key={lIdx}>
            {lineTokens.map((tok, tIdx) => (
              <span key={tIdx} style={{ color: getTokenColor(tok.kind, palette) }}>
                {tok.value}
              </span>
            ))}
            {lIdx < lines.length - 1 ? '\n' : ''}
          </React.Fragment>
        ))}
      </code>
    </pre>
  );
}

export const EditorHoverCard: React.FC<EditorHoverCardProps> = React.memo(({
  card,
  palette,
  defaultLanguage,
  onClose,
  onMouseEnter,
  onMouseLeave,
  onJumpToTarget,
}) => {
  const cardRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onMouseDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousedown', onMouseDown, true);
    };
  }, [onClose]);

  const rich = card.rich;
  const sigLang = rich?.signatureLang || defaultLanguage || 'typescript';

  return (
    <div
      ref={cardRef}
      data-lsp-hover-card="true"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="mf-tooltip-pop absolute z-35 flex max-h-[320px] w-[420px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-[8px] text-[11.5px] leading-relaxed"
      style={{
        left: `${card.left}px`,
        top: `${card.top}px`,
        backgroundColor: palette.sidebarBg,
        border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
        boxShadow: palette.isLight
          ? '0 14px 34px rgba(15, 23, 42, 0.16)'
          : '0 18px 44px rgba(0, 0, 0, 0.58)',
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Header row — quiet unboxed metadata + close affordance */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-[10.5px]"
        style={{
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
          backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.45 : 0.3),
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5" style={{ color: palette.muted }}>
          <span className="truncate font-mono text-[10.5px] font-medium" style={{ color: palette.accent }}>
            {rich ? rich.kind : 'hover'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate font-mono text-[10.5px]">
            {card.serverId || rich?.serverId || 'LSP'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-4.5 w-4.5 shrink-0 cursor-pointer items-center justify-center rounded opacity-60 transition-opacity hover:opacity-100"
          style={{ color: palette.muted }}
          aria-label="Close hover"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      {/* Scrollable documentation body */}
      <div className="mf-no-scrollbar min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5">
        {rich ? (
          <>
            <HighlightedCodeBlock code={rich.signature} lang={sigLang} palette={palette} />

            {rich.deprecated && (
              <div
                className="flex items-start gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11px]"
                style={{
                  backgroundColor: hexWithAlpha('#F59E0B', 0.12),
                  border: `1px solid ${hexWithAlpha('#F59E0B', 0.32)}`,
                  color: '#FBBF24',
                }}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="break-words">
                  <strong className="font-semibold">Deprecated:</strong> {rich.deprecated}
                </span>
              </div>
            )}

            {rich.summary && (
              <p
                className="whitespace-pre-wrap break-words text-[11.5px] leading-[1.52]"
                style={{ color: hexWithAlpha(palette.text, 0.9) }}
              >
                {renderInlineCodeProse(rich.summary, palette)}
              </p>
            )}

            {rich.params && rich.params.length > 0 && (
              <div
                className="space-y-1 pt-1.5"
                style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
              >
                <div className="text-[10.5px] font-semibold" style={{ color: palette.muted }}>
                  Parameters
                </div>
                <div className="space-y-1">
                  {rich.params.map((p, idx) => (
                    <div key={`${p.name}_${idx}`} className="flex items-baseline gap-1.5 text-[11px] leading-snug">
                      <code className="shrink-0 font-mono font-semibold" style={{ color: palette.accent }}>
                        {p.name}
                      </code>
                      {p.type && (
                        <code className="shrink-0 font-mono text-[10px]" style={{ color: palette.highlight }}>
                          {p.type}
                        </code>
                      )}
                      {p.description && (
                        <span className="min-w-0 break-words" style={{ color: hexWithAlpha(palette.text, 0.82) }}>
                          — {renderInlineCodeProse(p.description, palette)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rich.returns && (
              <div
                className="pt-1.5 text-[11px] leading-snug"
                style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
              >
                <span className="font-semibold" style={{ color: palette.muted }}>
                  Returns:{' '}
                </span>
                <span style={{ color: hexWithAlpha(palette.text, 0.88) }}>
                  {renderInlineCodeProse(rich.returns, palette)}
                </span>
              </div>
            )}

            {rich.example && (
              <div
                className="space-y-1 pt-1.5"
                style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
              >
                <div className="text-[10.5px] font-semibold" style={{ color: palette.muted }}>
                  Example
                </div>
                <HighlightedCodeBlock code={rich.example} lang={sigLang} palette={palette} />
              </div>
            )}

            {rich.tags && rich.tags.length > 0 && (
              <div
                className="space-y-1 pt-1.5 text-[11px]"
                style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
              >
                {rich.tags.map((t, idx) => (
                  <div key={`${t.tag}_${idx}`} className="flex items-baseline gap-1.5 leading-snug">
                    <span className="shrink-0 font-mono text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      {t.tag}
                    </span>
                    <span className="min-w-0 break-words" style={{ color: hexWithAlpha(palette.text, 0.84) }}>
                      {t.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-2">
            {parseMarkdownHoverSegments(card.text).map((seg, i) =>
              seg.kind === 'code' ? (
                <HighlightedCodeBlock
                  key={i}
                  code={seg.content}
                  lang={seg.lang || defaultLanguage || 'typescript'}
                  palette={palette}
                />
              ) : (
                <p
                  key={i}
                  className="whitespace-pre-wrap break-words text-[11.5px] leading-[1.52]"
                  style={{ color: hexWithAlpha(palette.text, 0.88) }}
                >
                  {renderInlineCodeProse(seg.content, palette)}
                </p>
              )
            )}
          </div>
        )}
      </div>

      {/* Footer source path & Go-to-Definition / Open File action */}
      {rich?.sourcePath && (
        <div
          className="flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-[10.5px]"
          style={{
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.45 : 0.28),
          }}
        >
          <span className="min-w-0 truncate font-mono tabular-nums" style={{ color: palette.muted }}>
            {rich.sourcePath}
            {rich.sourceLine ? `:${rich.sourceLine}` : ''}
          </span>
          {rich.targetFileId && onJumpToTarget && (
            <button
              type="button"
              onClick={() => {
                onJumpToTarget(rich.targetFileId!, rich.targetOffset ?? 0, rich.sourceLine ?? 1);
                onClose();
              }}
              className="flex shrink-0 cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: palette.accent }}
            >
              <span>{rich.kind === 'file' ? 'Open file' : 'Go to definition'}</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});
