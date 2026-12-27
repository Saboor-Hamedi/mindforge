/**
 * @file src/features/terminal/ansiRenderer.tsx
 * @description Fast, zero-dependency ANSI SGR escape code renderer for real Bash output
 * (supports standard/bright 16 colors, 256-color palette, bold, dim, italic, underline,
 * inverse, and resets) while preserving clickable file:line links inside output lines.
 */
import React from 'react';

const ANSI_16: string[] = [
  '#1F242D', // 0 black
  '#F87171', // 1 red
  '#4ADE80', // 2 green
  '#FBBF24', // 3 yellow
  '#60A5FA', // 4 blue
  '#C084FC', // 5 magenta
  '#22D3EE', // 6 cyan
  '#D4D9E3', // 7 white
  '#64748B', // 8 bright black
  '#FB7185', // 9 bright red
  '#86EFAC', // 10 bright green
  '#FDE047', // 11 bright yellow
  '#93C5FD', // 12 bright blue
  '#D8B4FE', // 13 bright magenta
  '#67E8F9', // 14 bright cyan
  '#F8FAFC', // 15 bright white
];

function ansi256ToHex(n: number): string {
  if (n < 16) return ANSI_16[n] ?? '#D4D9E3';
  if (n < 232) {
    const idx = n - 16;
    const r = Math.floor(idx / 36);
    const g = Math.floor((idx % 36) / 6);
    const b = idx % 6;
    const map = [0, 95, 135, 175, 215, 255];
    return `rgb(${map[r]}, ${map[g]}, ${map[b]})`;
  }
  const gray = 8 + (n - 232) * 10;
  return `rgb(${gray}, ${gray}, ${gray})`;
}

interface AnsiStyleState {
  fg: string | null;
  bg: string | null;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
}

const DEFAULT_STATE: AnsiStyleState = {
  fg: null,
  bg: null,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  inverse: false,
};

const ANSI_SPLIT_RE = /\x1b\[([0-9;]*)([A-Za-z])/g;
const STRIP_NON_SGR_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]|\r/g;

export function stripAnsiCodes(raw: string): string {
  return raw.replace(STRIP_NON_SGR_RE, '');
}

function applyCodes(prev: AnsiStyleState, codes: number[]): AnsiStyleState {
  const next: AnsiStyleState = { ...prev };
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i];
    if (c === 0) {
      return { ...DEFAULT_STATE };
    } else if (c === 1) next.bold = true;
    else if (c === 2) next.dim = true;
    else if (c === 3) next.italic = true;
    else if (c === 4) next.underline = true;
    else if (c === 7) next.inverse = true;
    else if (c === 22) {
      next.bold = false;
      next.dim = false;
    } else if (c === 23) next.italic = false;
    else if (c === 24) next.underline = false;
    else if (c === 27) next.inverse = false;
    else if (c >= 30 && c <= 37) next.fg = ANSI_16[c - 30];
    else if (c === 38) {
      if (codes[i + 1] === 5 && typeof codes[i + 2] === 'number') {
        next.fg = ansi256ToHex(codes[i + 2]);
        i += 2;
      } else if (codes[i + 1] === 2 && i + 4 < codes.length) {
        next.fg = `rgb(${codes[i + 2]}, ${codes[i + 3]}, ${codes[i + 4]})`;
        i += 4;
      }
    } else if (c === 39) next.fg = null;
    else if (c >= 40 && c <= 47) next.bg = ANSI_16[c - 40];
    else if (c === 48) {
      if (codes[i + 1] === 5 && typeof codes[i + 2] === 'number') {
        next.bg = ansi256ToHex(codes[i + 2]);
        i += 2;
      } else if (codes[i + 1] === 2 && i + 4 < codes.length) {
        next.bg = `rgb(${codes[i + 2]}, ${codes[i + 3]}, ${codes[i + 4]})`;
        i += 4;
      }
    } else if (c === 49) next.bg = null;
    else if (c >= 90 && c <= 97) next.fg = ANSI_16[8 + (c - 90)];
    else if (c >= 100 && c <= 107) next.bg = ANSI_16[8 + (c - 100)];
  }
  return next;
}

function hasAnyStyle(s: AnsiStyleState): boolean {
  return Boolean(s.fg || s.bg || s.bold || s.dim || s.italic || s.underline || s.inverse);
}

/**
 * Renders a single terminal line containing optional ANSI escape codes into React nodes.
 * Fast path: returns `renderPlain(line)` directly if no `\x1b` is present.
 */
export function renderAnsiLine(
  rawLine: string,
  renderPlain: (text: string) => React.ReactNode
): React.ReactNode {
  if (!rawLine.includes('\x1b')) {
    return renderPlain(rawLine);
  }

  // Remove OSC title sequences and carriage returns before SGR parsing
  const cleaned = rawLine.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\r/g, '');
  const parts: React.ReactNode[] = [];
  let style: AnsiStyleState = { ...DEFAULT_STATE };
  let lastIdx = 0;
  let keyIdx = 0;
  ANSI_SPLIT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = ANSI_SPLIT_RE.exec(cleaned)) !== null) {
    if (match.index > lastIdx) {
      const chunk = cleaned.slice(lastIdx, match.index);
      if (hasAnyStyle(style)) {
        parts.push(
          <span
            key={keyIdx++}
            style={{
              color: style.inverse ? '#0B0E14' : (style.fg ?? undefined),
              backgroundColor: style.inverse ? (style.fg ?? '#D4D9E3') : (style.bg ?? undefined),
              fontWeight: style.bold ? 600 : undefined,
              opacity: style.dim ? 0.65 : undefined,
              fontStyle: style.italic ? 'italic' : undefined,
              textDecoration: style.underline ? 'underline' : undefined,
            }}
          >
            {renderPlain(chunk)}
          </span>
        );
      } else {
        parts.push(<React.Fragment key={keyIdx++}>{renderPlain(chunk)}</React.Fragment>);
      }
    }
    if (match[2] === 'm') {
      const codes = match[1] ? match[1].split(';').map((n) => Number(n) || 0) : [0];
      style = applyCodes(style, codes);
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < cleaned.length) {
    const tail = cleaned.slice(lastIdx);
    if (hasAnyStyle(style)) {
      parts.push(
        <span
          key={keyIdx++}
          style={{
            color: style.inverse ? '#0B0E14' : (style.fg ?? undefined),
            backgroundColor: style.inverse ? (style.fg ?? '#D4D9E3') : (style.bg ?? undefined),
            fontWeight: style.bold ? 600 : undefined,
            opacity: style.dim ? 0.65 : undefined,
            fontStyle: style.italic ? 'italic' : undefined,
            textDecoration: style.underline ? 'underline' : undefined,
          }}
        >
          {renderPlain(tail)}
        </span>
      );
    } else {
      parts.push(<React.Fragment key={keyIdx++}>{renderPlain(tail)}</React.Fragment>);
    }
  }

  return parts.length > 0 ? parts : '';
}
