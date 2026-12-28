import React, { useMemo, useState } from 'react';
import { Check, Copy, CornerDownLeft } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { resolveFileWikilink } from './workspace';
import { getTokenColor, tokenizeDocument } from './syntaxHighlighter';

interface InlineRenderOptions {
  palette: ThemePalette;
  files: FileWithPath[];
  wikilinkSet: Set<string>;
  onOpenWikilink?: (target: string) => void;
  onHoverWikilink?: (target: string | null, rect?: DOMRect, inComment?: boolean) => void;
}

const wikilinkSetCache = new WeakMap<FileWithPath[], Set<string>>();

/** Builds and caches a normalized lowercase lookup set of file names/paths for O(1) wikilink checks. */
function getWikilinkSet(files: FileWithPath[]): Set<string> {
  const cached = wikilinkSetCache.get(files);
  if (cached) return cached;
  const set = new Set<string>();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const pathLower = f.path.toLowerCase();
    const nameLower = f.name.toLowerCase();
    set.add(pathLower);
    set.add(nameLower);
    if (pathLower.endsWith('.md')) set.add(pathLower.slice(0, -3));
    if (nameLower.endsWith('.md')) set.add(nameLower.slice(0, -3));
  }
  wikilinkSetCache.set(files, set);
  return set;
}

function hasWikilink(target: string, files: FileWithPath[], wikilinkSet: Set<string>): boolean {
  const norm = target.trim().toLowerCase().replace(/^\/+/, '');
  if (!norm) return false;
  if (wikilinkSet.has(norm)) return true;
  if (norm.endsWith('.md') && wikilinkSet.has(norm.slice(0, -3))) return true;
  return Boolean(resolveFileWikilink(target, files));
}

export function renderInlineTokens(
  text: string,
  opts: Omit<InlineRenderOptions, 'wikilinkSet'> & { wikilinkSet?: Set<string> }
): React.ReactNode[] {
  const { palette, files, onOpenWikilink, onHoverWikilink } = opts;
  const wikilinkSet = opts.wikilinkSet ?? getWikilinkSet(files);
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(\[\[[^\[\]\n]+?\]\]|`[^`\n]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|~~[^~\n]+?~~|\*[^*\n]+?\*|\[[^\]\n]+?\]\([^)\n]+?\))/g;

  let lastIndex = 0;
  let m: RegExpExecArray | null;
  let keyIdx = 0;

  while ((m = tokenRegex.exec(text)) !== null) {
    if (m.index > lastIndex) {
      nodes.push(<React.Fragment key={`t_${keyIdx++}`}>{text.slice(lastIndex, m.index)}</React.Fragment>);
    }
    const token = m[0];

    if (token.startsWith('[[') && token.endsWith(']]')) {
      const inner = token.slice(2, -2);
      const pipe = inner.indexOf('|');
      const target = (pipe >= 0 ? inner.slice(0, pipe) : inner).trim();
      const label = (pipe >= 0 ? inner.slice(pipe + 1) : inner).trim();
      const exists = hasWikilink(target, files, wikilinkSet);
      nodes.push(
        <button
          key={`w_${keyIdx++}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenWikilink?.(target);
          }}
          onMouseEnter={(e) => onHoverWikilink?.(target, e.currentTarget.getBoundingClientRect(), false)}
          onMouseLeave={() => onHoverWikilink?.(null)}
          className="inline cursor-pointer rounded px-0.5 transition-opacity hover:opacity-85"
          style={{
            color: exists ? palette.accent : palette.muted,
            textDecoration: 'underline',
            textDecorationStyle: exists ? 'solid' : 'dashed',
            textDecorationColor: exists ? palette.accent : hexWithAlpha(palette.muted, 0.55),
            textUnderlineOffset: '3px',
            backgroundColor: exists ? hexWithAlpha(palette.accent, 0.1) : 'transparent',
          }}
        >
          [[{label}]]
        </button>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c_${keyIdx++}`}
          className="font-mono text-[0.94em]"
          style={{
            color: palette.highlight,
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      nodes.push(
        <strong key={`b_${keyIdx++}`} className="font-semibold" style={{ color: palette.accent }}>
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={`s_${keyIdx++}`} style={{ color: palette.muted }}>
          {token.slice(2, -2)}
        </del>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i_${keyIdx++}`} className="italic" style={{ color: palette.text }}>
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const lm = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (lm) {
        const href = /^https?:\/\//i.test(lm[2]) ? lm[2] : '#';
        nodes.push(
          <a
            key={`a_${keyIdx++}`}
            href={href}
            target={href !== '#' ? '_blank' : undefined}
            rel="noreferrer"
            className="underline underline-offset-2"
            style={{ color: palette.highlight }}
            onClick={(e) => {
              if (href === '#') e.preventDefault();
            }}
          >
            {lm[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = m.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(<React.Fragment key={`t_${keyIdx++}`}>{text.slice(lastIndex)}</React.Fragment>);
  }
  return nodes;
}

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
  if (l === 'sh' || l === 'bash') return 'bash' as const;
  return 'text' as const;
}

const CodeBlockCard: React.FC<{
  lang: string;
  code: string;
  palette: ThemePalette;
  files: FileWithPath[];
  wikilinkSet: Set<string>;
  onOpenWikilink?: (target: string) => void;
  /** True while the closing ``` fence has not yet arrived during streaming. */
  isStreamingOpen?: boolean;
}> = React.memo(({ lang, code, palette, files, wikilinkSet, onOpenWikilink, isStreamingOpen }) => {
  const [copied, setCopied] = useState(false);
  const [inserted, setInserted] = useState(false);
  // Skip expensive full-document tokenization while a fenced block is still actively streaming.
  const tokenized = useMemo(() => {
    if (isStreamingOpen) return null;
    return tokenizeDocument(code, mapFenceLang(lang), true);
  }, [code, lang, isStreamingOpen]);

  return (
    <div
      className="my-3 overflow-hidden rounded-lg"
      style={{
        backgroundColor: hexWithAlpha(palette.surface, 0.78),
      }}
    >
      <div
        className="flex items-center justify-between px-3 py-1.5 text-[11px] tracking-wide"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.35),
          color: palette.muted,
        }}
      >
        <span>{lang || 'code'}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Insert snippet at cursor"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('mindforge:insert-snippet', { detail: { code, lang } })
              );
              setInserted(true);
              setTimeout(() => setInserted(false), 1400);
            }}
            className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-opacity hover:opacity-100"
            style={{ color: inserted ? palette.accent : palette.muted }}
          >
            {inserted ? <Check className="h-3 w-3" /> : <CornerDownLeft className="h-3 w-3" />}
            {inserted ? 'Inserted' : 'Insert'}
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
            className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-opacity hover:opacity-100"
            style={{ color: copied ? palette.accent : palette.muted }}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      <pre className="mf-ligatures m-0 overflow-x-auto px-3.5 py-3 text-[12.5px] leading-relaxed" style={{ color: palette.text }}>
        {tokenized
          ? tokenized.map((lineTokens, idx) => (
              <div key={idx} className="min-h-[1.35em]">
                {lineTokens.map((tok, ti) =>
                  tok.kind === 'comment-wikilink' && tok.wikiTarget ? (
                    <button
                      key={ti}
                      type="button"
                      onClick={() => onOpenWikilink?.(tok.wikiTarget!)}
                      className="inline cursor-pointer underline underline-offset-2"
                      style={{
                        color: hasWikilink(tok.wikiTarget, files, wikilinkSet) ? palette.accent : palette.muted,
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
                )}
              </div>
            ))
          : code}
      </pre>
    </div>
  );
});
CodeBlockCard.displayName = 'CodeBlockCard';

interface MarkdownRendererProps {
  content: string;
  palette: ThemePalette;
  files: FileWithPath[];
  onOpenWikilink?: (target: string) => void;
  onHoverWikilink?: (target: string | null, rect?: DOMRect, inComment?: boolean) => void;
  onToggleCheckbox?: (lineIndex: number) => void;
  fontSize?: number;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = React.memo(({
  content,
  palette,
  files,
  onOpenWikilink,
  onHoverWikilink,
  onToggleCheckbox,
  fontSize = 14,
}) => {
  const wikilinkSet = useMemo(() => getWikilinkSet(files), [files]);

  const blocks = useMemo(() => {
    const lines = content.split('\n');
    const renderedBlocks: React.ReactNode[] = [];
    const inlineOpts: InlineRenderOptions = { palette, files, wikilinkSet, onOpenWikilink, onHoverWikilink };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      const startIdx = i;
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      const isClosed = i < lines.length;
      if (isClosed) i++;
      renderedBlocks.push(
        <CodeBlockCard
          key={`code_${startIdx}`}
          lang={lang}
          code={codeLines.join('\n')}
          palette={palette}
          files={files}
          wikilinkSet={wikilinkSet}
          onOpenWikilink={onOpenWikilink}
          isStreamingOpen={!isClosed}
        />
      );
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      renderedBlocks.push(
        <hr
          key={`hr_${i}`}
          className="my-4 border-0"
          style={{ height: 1, backgroundColor: hexWithAlpha(palette.border, 0.8) }}
        />
      );
      i++;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const scale = level === 1 ? 1.45 : level === 2 ? 1.2 : level === 3 ? 1.08 : 1.02;
      renderedBlocks.push(
        <div
          key={`h_${i}`}
          className="font-semibold tracking-tight"
          style={{
            fontSize: `${Math.round(fontSize * scale)}px`,
            marginTop: level === 1 ? '0.2rem' : '1.15rem',
            marginBottom: '0.45rem',
            color: level <= 2 ? palette.text : palette.accent,
            borderBottom: level === 1 ? `1px solid ${hexWithAlpha(palette.border, 0.45)}` : undefined,
            paddingBottom: level === 1 ? '0.35rem' : undefined,
          }}
        >
          {renderInlineTokens(headingMatch[2], inlineOpts)}
        </div>
      );
      i++;
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
      const startIdx = i;
      const parseRow = (r: string) =>
        r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
      const headers = parseRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      renderedBlocks.push(
        <div
          key={`tbl_${startIdx}`}
          className="my-3 overflow-x-auto rounded-md"
          style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.8)}` }}
        >
          <table className="w-full border-collapse text-left text-[0.92em]">
            <thead>
              <tr style={{ backgroundColor: palette.surface }}>
                {headers.map((h, ci) => (
                  <th
                    key={ci}
                    className="px-3 py-2 font-semibold"
                    style={{ color: palette.accent, borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}
                  >
                    {renderInlineTokens(h, inlineOpts)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} style={{ borderTop: ri > 0 ? `1px solid ${hexWithAlpha(palette.border, 0.45)}` : undefined }}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-1.5" style={{ color: palette.text }}>
                      {renderInlineTokens(cell, inlineOpts)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (trimmed.startsWith('>')) {
      const startIdx = i;
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      renderedBlocks.push(
        <blockquote
          key={`q_${startIdx}`}
          className="my-3 rounded-md px-4 py-2.5 leading-relaxed"
          style={{
            border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
            backgroundColor: hexWithAlpha(palette.surface, 0.72),
            color: palette.text,
          }}
        >
          {quoteLines.map((ql, qi) => (
            <div key={qi}>{renderInlineTokens(ql, inlineOpts)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    if (/^([-*+]|\d+\.)\s+/.test(trimmed)) {
      const startIdx = i;
      const listItems: Array<{ lineIndex: number; text: string; task: boolean | null; ordered: string | null }> = [];
      while (i < lines.length && /^([-*+]|\d+\.)\s+/.test(lines[i].trim())) {
        const t = lines[i].trim();
        const taskMatch = t.match(/^[-*+]\s+\[([ xX])\]\s+(.*)$/);
        const orderedMatch = t.match(/^(\d+\.)\s+(.*)$/);
        if (taskMatch) listItems.push({ lineIndex: i, text: taskMatch[2], task: taskMatch[1].toLowerCase() === 'x', ordered: null });
        else if (orderedMatch) listItems.push({ lineIndex: i, text: orderedMatch[2], task: null, ordered: orderedMatch[1] });
        else listItems.push({ lineIndex: i, text: t.replace(/^[-*+]\s+/, ''), task: null, ordered: null });
        i++;
      }
      renderedBlocks.push(
        <ul key={`list_${startIdx}`} className="my-2 space-y-1.5 pl-1">
          {listItems.map((item) => (
            <li key={item.lineIndex} className="flex items-start gap-2.5 leading-relaxed">
              {item.task !== null ? (
                <button
                  type="button"
                  onClick={() => onToggleCheckbox?.(item.lineIndex)}
                  className="mt-1 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border text-[10px] transition-colors"
                  style={{
                    borderColor: item.task ? palette.accent : hexWithAlpha(palette.muted, 0.7),
                    backgroundColor: item.task ? palette.accent : 'transparent',
                    color: palette.bg,
                  }}
                >
                  {item.task ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                </button>
              ) : (
                <span className="mt-0.5 shrink-0 select-none" style={{ color: palette.accent }}>
                  {item.ordered ?? '•'}
                </span>
              )}
              <span className={item.task ? 'line-through opacity-65' : ''} style={{ color: palette.text }}>
                {renderInlineTokens(item.text, inlineOpts)}
              </span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    const startIdx = i;
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^([-*+]|\d+\.)\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i++;
    }
      renderedBlocks.push(
        <p key={`p_${startIdx}`} className="my-2 leading-relaxed" style={{ color: palette.text }}>
          {renderInlineTokens(paraLines.join(' '), inlineOpts)}
        </p>
      );
    }
    return renderedBlocks;
  }, [content, palette, files, wikilinkSet, onOpenWikilink, onHoverWikilink, onToggleCheckbox, fontSize]);

  return (
    <div className="mf-ligatures" style={{ fontSize: `${fontSize}px` }}>
      {blocks}
    </div>
  );
});
MarkdownRenderer.displayName = 'MarkdownRenderer';
