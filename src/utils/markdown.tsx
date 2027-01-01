import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { resolveFileWikilink } from './workspace';
import { AgentCodeWrapper } from '../features/agent/AgentCodeWrapper';
import {
  AgentSuggestionCard,
  parseSuggestEditBlock,
  type SuggestionCardHandlers,
} from '../features/agent/AgentSuggestionCard';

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
          className="rounded-[4px] px-1.5 py-[1px] font-mono text-[0.86em]"
          style={{
            color: palette.highlight,
            backgroundColor: hexWithAlpha(palette.surface, 0.85),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      nodes.push(
        <strong key={`b_${keyIdx++}`} className="font-semibold" style={{ color: palette.text }}>
          {renderInlineTokens(token.slice(2, -2), { ...opts, wikilinkSet })}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={`s_${keyIdx++}`} style={{ color: palette.muted }}>
          {renderInlineTokens(token.slice(2, -2), { ...opts, wikilinkSet })}
        </del>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i_${keyIdx++}`} className="italic" style={{ color: palette.text }}>
          {renderInlineTokens(token.slice(1, -1), { ...opts, wikilinkSet })}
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

interface MarkdownRendererProps {
  content: string;
  palette: ThemePalette;
  files: FileWithPath[];
  onOpenWikilink?: (target: string) => void;
  onHoverWikilink?: (target: string | null, rect?: DOMRect, inComment?: boolean) => void;
  onToggleCheckbox?: (lineIndex: number) => void;
  onAskFollowUp?: (prompt: string) => void;
  suggestionHandlers?: SuggestionCardHandlers;
  fontSize?: number;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = React.memo(({
  content,
  palette,
  files,
  onOpenWikilink,
  onHoverWikilink,
  onToggleCheckbox,
  onAskFollowUp,
  suggestionHandlers,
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
      const body = codeLines.join('\n');
      if (isClosed && (lang.toLowerCase() === 'suggest-edit' || lang.toLowerCase() === 'suggestion')) {
        const parsedSuggestion = parseSuggestEditBlock(body);
        if (parsedSuggestion) {
          renderedBlocks.push(
            <AgentSuggestionCard
              key={`sug_${startIdx}`}
              suggestion={parsedSuggestion}
              palette={palette}
              onOpenWikilink={onOpenWikilink}
              onAskFollowUp={onAskFollowUp}
              handlers={suggestionHandlers}
            />
          );
          continue;
        }
      }
      renderedBlocks.push(
        <AgentCodeWrapper
          key={`code_${startIdx}`}
          lang={lang}
          code={body}
          palette={palette}
          files={files}
          hasWikilink={(target) => hasWikilink(target, files, wikilinkSet)}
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
      const scale = level === 1 ? 1.32 : level === 2 ? 1.15 : level === 3 ? 1.04 : 1;
      renderedBlocks.push(
        <div
          key={`h_${i}`}
          className="font-semibold tracking-tight leading-snug"
          style={{
            fontSize: `${Math.round(fontSize * scale * 10) / 10}px`,
            marginTop: level === 1 ? '0.25rem' : level === 2 ? '1.35rem' : '1.05rem',
            marginBottom: '0.5rem',
            color: palette.text,
            borderBottom: level === 1 ? `1px solid ${hexWithAlpha(palette.border, 0.4)}` : undefined,
            paddingBottom: level === 1 ? '0.4rem' : undefined,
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
        <ul key={`list_${startIdx}`} className="my-2.5 space-y-2 pl-0.5">
          {listItems.map((item) => (
            <li key={item.lineIndex} className="flex items-start gap-2.5 leading-[1.68]">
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
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^([-*+]|\d+\.)\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length === 0) {
      // Defensive guard so an unexpected line never triggers an infinite loop.
      paraLines.push(lines[i]);
      i++;
    }
      renderedBlocks.push(
        <p key={`p_${startIdx}`} className="my-2.5 leading-[1.7]" style={{ color: hexWithAlpha(palette.text, 0.94) }}>
          {renderInlineTokens(paraLines.join(' '), inlineOpts)}
        </p>
      );
    }
    return renderedBlocks;
  }, [content, palette, files, wikilinkSet, onOpenWikilink, onHoverWikilink, onToggleCheckbox, onAskFollowUp, fontSize]);

  return (
    <div className="mf-ligatures space-y-0.5" style={{ fontSize: `${fontSize}px` }}>
      {blocks}
    </div>
  );
});
MarkdownRenderer.displayName = 'MarkdownRenderer';
