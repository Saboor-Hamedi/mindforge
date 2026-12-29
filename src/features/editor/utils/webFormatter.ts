/**
 * @file src/features/editor/utils/webFormatter.ts
 * @description Fast, zero-dependency built-in formatters for HTML, CSS, and JSON
 * so Alt+Shift+F / :format always works instantaneously even before Prettier is installed.
 */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

export function formatHtml(raw: string, tabSize = 2): string {
  const indentUnit = ' '.repeat(Math.max(1, Math.min(8, tabSize)));
  const src = raw.trim();
  if (!src) return raw;

  // Tokenize into tags, comments/doctypes, and text chunks
  const tokens = src.match(/(<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+)/gi) ?? [];
  const out: string[] = [];
  let depth = 0;

  for (const tok of tokens) {
    const trimmed = tok.trim();
    if (!trimmed) continue;

    if (/^<!--/.test(trimmed) || /^<!DOCTYPE/i.test(trimmed)) {
      out.push(`${indentUnit.repeat(depth)}${trimmed}`);
      continue;
    }

    if (/^<\//.test(trimmed)) {
      depth = Math.max(0, depth - 1);
      out.push(`${indentUnit.repeat(depth)}${trimmed}`);
      continue;
    }

    const openMatch = trimmed.match(/^<([a-zA-Z][a-zA-Z0-9-]*)\b/);
    if (openMatch) {
      const tag = openMatch[1].toLowerCase();
      const isSelfClosing = /\/>$/.test(trimmed) || VOID_TAGS.has(tag);
      out.push(`${indentUnit.repeat(depth)}${trimmed}`);
      if (!isSelfClosing) depth++;
      continue;
    }

    // Text node
    out.push(`${indentUnit.repeat(depth)}${trimmed.replace(/\s+/g, ' ')}`);
  }

  return out.join('\n') + '\n';
}

export function formatCss(raw: string, tabSize = 2): string {
  const indentUnit = ' '.repeat(Math.max(1, Math.min(8, tabSize)));
  const src = raw.trim();
  if (!src) return raw;

  const lines: string[] = [];
  let depth = 0;
  let buf = '';

  const flush = () => {
    const t = buf.trim();
    if (t) lines.push(`${indentUnit.repeat(depth)}${t}`);
    buf = '';
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') {
      const sel = buf.trim().replace(/\s+/g, ' ');
      lines.push(`${indentUnit.repeat(depth)}${sel} {`);
      buf = '';
      depth++;
    } else if (ch === '}') {
      flush();
      depth = Math.max(0, depth - 1);
      lines.push(`${indentUnit.repeat(depth)}}`);
      if (depth === 0) lines.push('');
    } else if (ch === ';') {
      const decl = `${buf.trim()};`;
      lines.push(`${indentUnit.repeat(depth)}${decl}`);
      buf = '';
    } else {
      buf += ch;
    }
  }
  flush();

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

export function formatJson(raw: string, tabSize = 2): string {
  try {
    return `${JSON.stringify(JSON.parse(raw), null, Math.max(1, Math.min(8, tabSize)))}\n`;
  } catch {
    return raw;
  }
}
