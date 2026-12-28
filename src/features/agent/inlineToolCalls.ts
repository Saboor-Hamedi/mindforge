/**
 * @file src/features/agent/inlineToolCalls.ts
 * @description Parses and filters tool-call markup that some OpenAI-compatible or
 * reasoning models emit as plain assistant text (for example DeepSeek DSML with
 * fullwidth or ASCII pipes, Anthropic-style XML tags, `<tool_call>{...}</tool_call>`,
 * self-closing tags, or truncated unclosed `<invoke>` blocks at EOF).
 */

export interface InlineToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface InlineToolCallFilter {
  /** Feed a streamed text chunk; returns the visible text that is safe to display. */
  push(chunk: string): string;
  /** Flush any buffered visible text once the stream ends. */
  finish(): string;
  /** Raw tool-call markup captured (and hidden) during the stream. */
  getRawMarkup(): string;
}

const DSML_MARKER_RE = /[｜|│▁]+\s*DSML\s*[｜|│▁]+/i;
const SPECIAL_TOKEN_RE = /<[｜|│▁]+tool[_\s▁]?calls?[_\s▁]?begin[｜|│▁]+>/i;

function tagInner(tag: string): string {
  return tag.replace(/^<\s*\/?/, '').replace(/\/?\s*>$/, '');
}

function isClosingTag(tag: string): boolean {
  return /^<\s*\//.test(tag);
}

function isSelfClosingTag(tag: string): boolean {
  return /\/\s*>$/.test(tag);
}

function isToolCallTag(tag: string): boolean {
  if (SPECIAL_TOKEN_RE.test(tag)) return true;
  const inner = tagInner(tag);
  return (
    DSML_MARKER_RE.test(inner) ||
    /\b(?:function_calls?|tool_calls?|tool▁calls?|invoke|parameter)\b/i.test(inner)
  );
}

function isWrapperOpenTag(tag: string): boolean {
  if (isClosingTag(tag)) return false;
  if (SPECIAL_TOKEN_RE.test(tag)) return true;
  const inner = tagInner(tag);
  if (/\binvoke\b|\bparameter\b/i.test(inner)) return false;
  return (
    DSML_MARKER_RE.test(inner) ||
    /\b(?:function_calls?|tool_calls?|tool▁calls?|calls)\b/i.test(inner)
  );
}

function closesBlock(tag: string, kind: 'wrapper' | 'invoke'): boolean {
  if (/<[｜|│▁]+tool[_\s▁]?calls?[_\s▁]?end[｜|│▁]+>/i.test(tag)) return true;
  if (!isClosingTag(tag)) return false;
  const inner = tagInner(tag);
  if (kind === 'invoke') return /\binvoke\b/i.test(inner);
  if (/\binvoke\b|\bparameter\b/i.test(inner)) return false;
  return (
    DSML_MARKER_RE.test(inner) ||
    /\b(?:function_calls?|tool_calls?|tool▁calls?|calls)\b/i.test(inner)
  );
}

/**
 * Streaming filter that suppresses tool-call markup from assistant text while buffering
 * it for later parsing. Handles tags split across arbitrary streaming chunks as well as
 * unclosed trailing blocks when a model stops early.
 */
export function createInlineToolCallFilter(): InlineToolCallFilter {
  let pending = '';
  let rawMarkup = '';
  let inBlock: 'wrapper' | 'invoke' | null = null;

  const consume = (chunk: string, final: boolean): string => {
    pending += chunk;
    let out = '';

    while (pending.length > 0) {
      if (inBlock) {
        const lt = pending.indexOf('<');
        if (lt === -1) {
          rawMarkup += pending;
          pending = '';
          break;
        }
        if (lt > 0) {
          rawMarkup += pending.slice(0, lt);
          pending = pending.slice(lt);
        }
        const gt = pending.indexOf('>');
        if (gt === -1) {
          if (final) {
            rawMarkup += pending;
            pending = '';
          }
          break;
        }
        const tag = pending.slice(0, gt + 1);
        pending = pending.slice(gt + 1);
        rawMarkup += tag;
        if (closesBlock(tag, inBlock)) {
          inBlock = null;
        }
        continue;
      }

      const lt = pending.indexOf('<');
      if (lt === -1) {
        out += pending;
        pending = '';
        break;
      }
      if (lt > 0) {
        out += pending.slice(0, lt);
        pending = pending.slice(lt);
      }
      const gt = pending.indexOf('>');
      if (gt === -1) {
        if (final) {
          // Suppress incomplete trailing DSML/tool-call tags even without a closing '>'.
          if (DSML_MARKER_RE.test(pending) || /^<\s*\/?\s*(?:function_calls?|tool_calls?|invoke|parameter)\b/i.test(pending)) {
            rawMarkup += pending;
          } else {
            out += pending;
          }
          pending = '';
        }
        break;
      }
      const tag = pending.slice(0, gt + 1);
      if (isToolCallTag(tag)) {
        pending = pending.slice(gt + 1);
        if (!isClosingTag(tag)) {
          rawMarkup += tag;
          if (isSelfClosingTag(tag)) {
            // Self-closing invoke/wrapper tags are complete on their own.
            continue;
          }
          inBlock = isWrapperOpenTag(tag)
            ? 'wrapper'
            : /\binvoke\b/i.test(tagInner(tag))
              ? 'invoke'
              : 'wrapper';
        }
        continue;
      }

      // Ordinary text / HTML tag: emit '<' and rescan the rest normally.
      out += '<';
      pending = pending.slice(1);
    }

    return out;
  };

  return {
    push(chunk) {
      return consume(chunk, false);
    },
    finish() {
      const out = consume('', true);
      if (inBlock) {
        if (pending) rawMarkup += pending;
        inBlock = null;
        pending = '';
      }
      return out;
    },
    getRawMarkup() {
      return rawMarkup;
    },
  };
}

function readAttr(tag: string, attr: string): string | null {
  const re = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|[“”]([^“”]*)[“”]|([^\\s>/]+))`, 'i');
  const match = re.exec(tag);
  if (!match) return null;
  return (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').trim() || null;
}

function coerceParamValue(raw: string): unknown {
  const value = raw.trim();
  if (!value) return '';
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (
    (value.startsWith('{') && value.endsWith('}')) ||
    (value.startsWith('[') && value.endsWith(']')) ||
    (value.startsWith('"') && value.endsWith('"'))
  ) {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }
  return value;
}

function asArgsObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as Record<string, unknown>;
}

function parseInvokeParams(body: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const paramRe = /<[^>]*?\bparameter\b[^>]*>([\s\S]*?)<\/[^>]*?\bparameter\b[^>]*>/gi;
  let param: RegExpExecArray | null;
  while ((param = paramRe.exec(body))) {
    const pFull = param[0];
    const pOpen = pFull.slice(0, pFull.indexOf('>') + 1);
    const key = readAttr(pOpen, 'name');
    if (!key) continue;
    args[key] = coerceParamValue(param[1]);
  }

  // Also capture self-closing `<parameter name="path" value="src/a.py" />` tags.
  const selfClosingRe = /<[^>]*?\bparameter\b[^>]*\/\s*>/gi;
  while ((param = selfClosingRe.exec(body))) {
    const key = readAttr(param[0], 'name');
    if (!key || key in args) continue;
    const val = readAttr(param[0], 'value');
    if (val !== null) args[key] = coerceParamValue(val);
  }

  return args;
}

function parseJsonToolCalls(markup: string): InlineToolCall[] {
  const calls: InlineToolCall[] = [];
  const blockRe = /<[^>]*?\btool_call\b[^>]*>([\s\S]*?)(?:<\/[^>]*?\btool_call\b[^>]*>|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(markup))) {
    const body = match[1]
      .replace(/<[^>]*?\bfunction\s*=\s*([^\s>]+)[^>]*>/gi, '{"name":"$1","arguments":')
      .trim();
    const jsonMatch = /\{[\s\S]*\}/.exec(body);
    if (!jsonMatch) continue;
    try {
      const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      const name =
        (typeof parsed.name === 'string' && parsed.name) ||
        (typeof parsed.function === 'string' && parsed.function) ||
        (typeof parsed.tool === 'string' && parsed.tool) ||
        null;
      if (!name) continue;
      const rawArgs =
        parsed.arguments ?? parsed.args ?? parsed.parameters ?? parsed.input ?? {};
      let args: Record<string, unknown>;
      if (typeof rawArgs === 'string') {
        try {
          args = asArgsObject(JSON.parse(rawArgs) as unknown);
        } catch {
          args = {};
        }
      } else {
        args = asArgsObject(rawArgs);
      }
      calls.push({ name, args });
    } catch {
      // ignore malformed JSON blocks
    }
  }
  return calls;
}

function parseFunctionEqualsCalls(markup: string): InlineToolCall[] {
  const calls: InlineToolCall[] = [];
  const fnRe = /<[^>]*?\bfunction\s*=\s*([^\s>]+)[^>]*>([\s\S]*?)(?:<\/[^>]*?function\b[^>]*>|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = fnRe.exec(markup))) {
    const name = match[1].trim().replace(/^["']|["']$/g, '');
    if (!name) continue;
    const args: Record<string, unknown> = {};
    const paramRe = /<[^>]*?\bparameter\s*=\s*([^\s>]+)[^>]*>([\s\S]*?)(?:<\/[^>]*?parameter\b[^>]*>|$)/gi;
    let param: RegExpExecArray | null;
    while ((param = paramRe.exec(match[2]))) {
      const key = param[1].trim().replace(/^["']|["']$/g, '');
      if (key) args[key] = coerceParamValue(param[2]);
    }
    calls.push({ name, args });
  }
  return calls;
}

/**
 * Extracts tool invocations from raw text markup, including closed, self-closing,
 * and unclosed trailing `<invoke>` blocks emitted before a premature stop.
 */
export function parseInlineToolCalls(markup: string): InlineToolCall[] {
  if (!markup.trim()) return [];
  const calls: InlineToolCall[] = [];

  // 1. Closed `<invoke name="...">...</invoke>` blocks.
  const invokeRe = /<[^>]*?\binvoke\b[^>]*>([\s\S]*?)<\/[^>]*?\binvoke\b[^>]*>/gi;
  let lastClosedEnd = 0;
  let match: RegExpExecArray | null;
  while ((match = invokeRe.exec(markup))) {
    lastClosedEnd = match.index + match[0].length;
    const full = match[0];
    const openTag = full.slice(0, full.indexOf('>') + 1);
    const name = readAttr(openTag, 'name');
    if (!name) continue;
    calls.push({ name, args: parseInvokeParams(match[1]) });
  }

  // 2. Self-closing `<invoke name="..." />` blocks.
  const remainder = markup.slice(lastClosedEnd);
  if (calls.length === 0) {
    const selfInvokeRe = /<[^>]*?\binvoke\b[^>]*\/\s*>/gi;
    while ((match = selfInvokeRe.exec(markup))) {
      const name = readAttr(match[0], 'name');
      if (name) calls.push({ name, args: {} });
    }
  }

  // 3. Unclosed trailing `<invoke name="...">...` when a model stopped early mid-markup.
  if (remainder.trim()) {
    const openInvokeRe = /<(?![\s]*\/)[^>]*?\binvoke\b[^>]*>/gi;
    const opens: Array<{ tag: string; start: number; end: number }> = [];
    while ((match = openInvokeRe.exec(remainder))) {
      if (isSelfClosingTag(match[0])) continue;
      opens.push({ tag: match[0], start: match.index, end: match.index + match[0].length });
    }
    for (let i = 0; i < opens.length; i++) {
      const cur = opens[i];
      const nextStart = i + 1 < opens.length ? opens[i + 1].start : remainder.length;
      const name = readAttr(cur.tag, 'name');
      if (!name) continue;
      const body = remainder.slice(cur.end, nextStart);
      calls.push({ name, args: parseInvokeParams(body) });
    }
  }

  if (calls.length === 0) calls.push(...parseFunctionEqualsCalls(markup));
  if (calls.length === 0) calls.push(...parseJsonToolCalls(markup));
  return calls;
}

/**
 * Removes tool-call markup from a complete string and returns both the clean visible text
 * and any parsed inline tool calls.
 */
export function extractInlineToolCalls(text: string): {
  visibleText: string;
  calls: InlineToolCall[];
} {
  const filter = createInlineToolCallFilter();
  let visible = filter.push(text);
  visible += filter.finish();
  return {
    visibleText: visible.replace(/[ \t]+\n/g, '\n').trim(),
    calls: parseInlineToolCalls(filter.getRawMarkup()),
  };
}
