/**
 * @file src/features/agent/inlineToolCalls.ts
 * @description Parses and filters tool-call markup that some OpenAI-compatible models emit
 * as plain assistant text (for example DeepSeek DSML / Anthropic-style XML tags or
 * `<tool_call>{...}</tool_call>` JSON blocks) instead of returning native `tool_calls`.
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

function tagInner(tag: string): string {
  return tag.replace(/^<\s*\/?/, '').replace(/\/?\s*>$/, '');
}

function isClosingTag(tag: string): boolean {
  return /^<\s*\//.test(tag);
}

function isToolCallTag(tag: string): boolean {
  const inner = tagInner(tag);
  return /｜DSML｜|function_calls|tool_calls?|tool▁calls?|\binvoke\b|\bparameter\b/i.test(inner);
}

function isWrapperOpenTag(tag: string): boolean {
  if (isClosingTag(tag)) return false;
  const inner = tagInner(tag);
  if (/\binvoke\b|\bparameter\b/i.test(inner)) return false;
  return /function_calls|tool_calls?|tool▁calls?|\bcalls\b|｜DSML｜/i.test(inner);
}

function closesBlock(tag: string, kind: 'wrapper' | 'invoke'): boolean {
  if (!isClosingTag(tag)) return false;
  const inner = tagInner(tag);
  if (kind === 'invoke') return /\binvoke\b/i.test(inner);
  if (/\binvoke\b|\bparameter\b/i.test(inner)) return false;
  return /function_calls|tool_calls?|tool▁calls?|\bcalls\b/i.test(inner);
}

/**
 * Streaming filter that suppresses tool-call markup from assistant text while buffering
 * it for later parsing. Handles tags split across arbitrary streaming chunks.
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
          out += pending;
          pending = '';
        }
        break;
      }
      const tag = pending.slice(0, gt + 1);
      if (isToolCallTag(tag)) {
        pending = pending.slice(gt + 1);
        if (!isClosingTag(tag)) {
          rawMarkup += tag;
          inBlock = isWrapperOpenTag(tag)
            ? 'wrapper'
            : /\binvoke\b/i.test(tagInner(tag))
              ? 'invoke'
              : 'wrapper';
        }
        // Ignore stray closing tags outside a block.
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
  const re = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = re.exec(tag);
  if (!match) return null;
  return (match[1] ?? match[2] ?? match[3] ?? '').trim() || null;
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

function parseJsonToolCalls(markup: string): InlineToolCall[] {
  const calls: InlineToolCall[] = [];
  const blockRe = /<[^>]*?\btool_call\b[^>]*>([\s\S]*?)<\/[^>]*?\btool_call\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(markup))) {
    const body = match[1]
      .replace(/<[^>]*?\bfunction\s*=\s*([^\s>]+)[^>]*>/gi, '{"name":"$1","arguments":')
      .trim();
    const jsonRe = /\{[\s\S]*\}/;
    const jsonMatch = jsonRe.exec(body);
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
  const fnRe = /<[^>]*?\bfunction\s*=\s*([^\s>]+)[^>]*>([\s\S]*?)<\/[^>]*?function\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = fnRe.exec(markup))) {
    const name = match[1].trim();
    if (!name) continue;
    const args: Record<string, unknown> = {};
    const paramRe = /<[^>]*?\bparameter\s*=\s*([^\s>]+)[^>]*>([\s\S]*?)<\/[^>]*?parameter\b[^>]*>/gi;
    let param: RegExpExecArray | null;
    while ((param = paramRe.exec(match[2]))) {
      args[param[1].trim()] = coerceParamValue(param[2]);
    }
    calls.push({ name, args });
  }
  return calls;
}

/**
 * Extracts tool invocations from raw text markup.
 */
export function parseInlineToolCalls(markup: string): InlineToolCall[] {
  if (!markup.trim()) return [];
  const calls: InlineToolCall[] = [];

  const invokeRe = /<[^>]*?\binvoke\b[^>]*>([\s\S]*?)<\/[^>]*?\binvoke\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = invokeRe.exec(markup))) {
    const full = match[0];
    const openTag = full.slice(0, full.indexOf('>') + 1);
    const name = readAttr(openTag, 'name');
    if (!name) continue;
    const args: Record<string, unknown> = {};
    const body = match[1];
    const paramRe = /<[^>]*?\bparameter\b[^>]*>([\s\S]*?)<\/[^>]*?\bparameter\b[^>]*>/gi;
    let param: RegExpExecArray | null;
    while ((param = paramRe.exec(body))) {
      const pFull = param[0];
      const pOpen = pFull.slice(0, pFull.indexOf('>') + 1);
      const key = readAttr(pOpen, 'name');
      if (!key) continue;
      args[key] = coerceParamValue(param[1]);
    }
    calls.push({ name, args });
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
