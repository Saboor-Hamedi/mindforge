/**
 * @file src/features/agent/directAgentOpenAi.ts
 * @description Direct OpenAI-compatible SSE streaming runner (OpenAI, DeepSeek, OpenCode)
 * with DSML/XML inline tool recovery, reasoning_content echoing, loop guard, and synthesis pass.
 */
import { createInlineToolCallFilter, parseInlineToolCalls } from './inlineToolCalls';
import type { createDirectToolExecutor } from './directAgentTools';
import {
  buildHistory,
  type DirectAgentOptions,
  fetchWithRetry,
  friendlyProviderError,
  readSseData,
} from './directAgentHttp';

function parseToolArgs(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw || '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function runOpenAiCompatible(
  opts: DirectAgentOptions,
  systemInstruction: string,
  toolExecutor: ReturnType<typeof createDirectToolExecutor>
): Promise<string> {
  const { payload, model, signal, onDelta, onTool } = opts;
  const userPrompt = (typeof payload.prompt === 'string' ? payload.prompt : '').trim();
  const baseUrl = (opts.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/chat/completions`;
  const convMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: systemInstruction },
    ...buildHistory(payload),
    { role: 'user', content: userPrompt },
  ];
  let fullText = '';
  const maxSteps = 6;
  let ranAnyTool = false;
  let hasNativeToolHistory = false;
  let lastStepHadTools = false;
  let lastStepEmittedText = false;
  const seenCallSigs = new Set<string>();

  const emitChunk = (chunk: string) => {
    if (!chunk) return;
    fullText += chunk;
    onDelta(chunk);
  };

  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) break;
    const isFinalStep = step === maxSteps - 1;
    const upstream = await fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.apiKey}` },
        body: JSON.stringify({
          model,
          stream: true,
          messages: convMessages,
          ...(isFinalStep ? {} : { tools: toolExecutor.openAiToolDefs }),
        }),
        signal,
      },
      { provider: opts.provider, timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
    );

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(friendlyProviderError(opts.provider, upstream.status, errText));
    }

    const toolCalls = new Map<number, { id: string; name: string; arguments: string }>();
    const inlineFilter = createInlineToolCallFilter();
    let stepVisibleText = '';
    let stepReasoningText = '';
    let emittedSeparator = false;

    await readSseData(upstream.body, signal, (dataStr) => {
      try {
        const parsed = JSON.parse(dataStr) as {
          choices?: Array<{
            delta?: {
              content?: string;
              reasoning_content?: string;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
        };
        const d = parsed.choices?.[0]?.delta;
        if (typeof d?.reasoning_content === 'string' && d.reasoning_content) {
          stepReasoningText += d.reasoning_content;
        }
        if (d?.content) {
          const visible = inlineFilter.push(d.content);
          if (visible) {
            if (!emittedSeparator && fullText && !/\s$/.test(fullText) && !/^\s/.test(visible)) {
              emitChunk('\n\n');
            }
            emittedSeparator = true;
            stepVisibleText += visible;
            emitChunk(visible);
          }
        }
        if (Array.isArray(d?.tool_calls)) {
          for (const tc of d.tool_calls) {
            const idx = tc.index ?? 0;
            const cur = toolCalls.get(idx) ?? { id: tc.id || `call_${step}_${idx}`, name: '', arguments: '' };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name += tc.function.name;
            if (tc.function?.arguments) cur.arguments += tc.function.arguments;
            toolCalls.set(idx, cur);
          }
        }
      } catch {
        // skip non-JSON / heartbeat frames
      }
    });

    const tail = inlineFilter.finish();
    if (tail) {
      if (!emittedSeparator && fullText && !/\s$/.test(fullText) && !/^\s/.test(tail)) emitChunk('\n\n');
      stepVisibleText += tail;
      emitChunk(tail);
    }
    lastStepEmittedText = stepVisibleText.trim().length > 0;

    const inlineCalls = parseInlineToolCalls(inlineFilter.getRawMarkup());
    let nextIdx = 0;
    for (const existing of toolCalls.keys()) nextIdx = Math.max(nextIdx, existing + 1);
    for (const call of inlineCalls) {
      nextIdx += 1;
      toolCalls.set(nextIdx, {
        id: `call_${step}_inline_${nextIdx}`,
        name: call.name,
        arguments: JSON.stringify(call.args),
      });
    }

    if (toolCalls.size === 0) {
      lastStepHadTools = false;
      break;
    }

    const orderedCalls = Array.from(toolCalls.entries()).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    const novelCalls = orderedCalls.filter((c) => !seenCallSigs.has(`${c.name}:${c.arguments}`));
    if (novelCalls.length === 0) {
      lastStepHadTools = true;
      break;
    }
    for (const c of novelCalls) seenCallSigs.add(`${c.name}:${c.arguments}`);
    ranAnyTool = true;
    lastStepHadTools = true;

    if (inlineCalls.length > 0) {
      const cleanLead = stepVisibleText.trim() || `Checking ${novelCalls.map((c) => c.name).join(', ')}.`;
      const assistantMsg: Record<string, unknown> = { role: 'assistant', content: cleanLead };
      if (stepReasoningText) assistantMsg.reasoning_content = stepReasoningText;
      convMessages.push(assistantMsg);
      const results = await Promise.all(
        novelCalls.map(async (call) => {
          const out = await toolExecutor.runTool(call.name, parseToolArgs(call.arguments));
          onTool?.(out.detail);
          return `[${call.name} result]\n${out.result}`;
        })
      );
      convMessages.push({
        role: 'user',
        content:
          `Tool results:\n\n${results.join('\n\n')}\n\n` +
          'Now continue your explanation using these results. Give a complete, helpful mentoring answer (file paths, line numbers, minimal snippet, and next check). Never print raw DSML/XML tool-call markup.',
      });
      continue;
    }

    hasNativeToolHistory = true;
    const assistantToolMsg: Record<string, unknown> = {
      role: 'assistant',
      content: stepVisibleText.trim() || null,
      tool_calls: orderedCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.arguments },
      })),
    };
    if (stepReasoningText) assistantToolMsg.reasoning_content = stepReasoningText;
    convMessages.push(assistantToolMsg);

    const toolMsgs = await Promise.all(
      orderedCalls.map(async (call) => {
        const out = await toolExecutor.runTool(call.name, parseToolArgs(call.arguments));
        onTool?.(out.detail);
        return { role: 'tool', tool_call_id: call.id, content: out.result };
      })
    );
    convMessages.push(...toolMsgs);
  }

  if (!signal?.aborted && ranAnyTool && (lastStepHadTools || !lastStepEmittedText)) {
    convMessages.push({
      role: 'user',
      content:
        'Using all the tool results already gathered above, write your complete mentoring answer now. Do not call any more tools and never print DSML/XML markup.',
    });
    const synthBody: Record<string, unknown> = {
      model,
      stream: true,
      messages: convMessages,
      ...(hasNativeToolHistory ? { tools: toolExecutor.openAiToolDefs, tool_choice: 'none' } : {}),
    };
    let synthResp = await fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.apiKey}` },
        body: JSON.stringify(synthBody),
        signal,
      },
      { provider: opts.provider, timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
    );
    if (!synthResp.ok && hasNativeToolHistory) {
      synthResp = await fetchWithRetry(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.apiKey}` },
          body: JSON.stringify({ model, stream: true, messages: convMessages }),
          signal,
        },
        { provider: opts.provider, timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
      );
    }
    if (!synthResp.ok || !synthResp.body) {
      const errText = await synthResp.text().catch(() => '');
      if (fullText.trim().length < 80) {
        throw new Error(friendlyProviderError(opts.provider, synthResp.status, errText));
      }
    } else {
      const synthFilter = createInlineToolCallFilter();
      let needSep = Boolean(fullText && !/\s$/.test(fullText));
      await readSseData(synthResp.body, signal, (dataStr) => {
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const content = parsed.choices?.[0]?.delta?.content;
          if (!content) return;
          const visible = synthFilter.push(content);
          if (visible) {
            if (needSep && !/^\s/.test(visible)) emitChunk('\n\n');
            needSep = false;
            emitChunk(visible);
          }
        } catch {
          // ignore heartbeat
        }
      });
      const tail = synthFilter.finish();
      if (tail) {
        if (needSep && !/^\s/.test(tail)) emitChunk('\n\n');
        emitChunk(tail);
      }
    }
  }

  return fullText;
}
