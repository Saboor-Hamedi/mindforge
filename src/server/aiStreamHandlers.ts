/**
 * @file src/server/aiStreamHandlers.ts
 * @description Streaming handlers for Google Gemini (Vercel AI SDK) and OpenAI-compatible
 * providers (OpenAI, DeepSeek, OpenCode), including DSML/XML inline tool recovery,
 * loop guards, EOF SSE buffer flushing, and post-tool synthesis passes.
 */
import { stepCountIs, streamText } from 'ai';
import {
  createInlineToolCallFilter,
  parseInlineToolCalls,
} from '../features/agent/inlineToolCalls.ts';
import { fetchUpstreamWithRetry, type prepareAiRequest } from './aiPromptAndTools.ts';

type PreparedAi = Exclude<Awaited<ReturnType<typeof prepareAiRequest>>, { error: string }>;

export interface StreamContext {
  prepared: PreparedAi;
  signal: AbortSignal;
  sendEvent: (payload: Record<string, unknown>) => void;
  addEmittedChars: (count: number) => void;
}

export async function streamGoogleResponse({
  prepared,
  signal,
  sendEvent,
  addEmittedChars,
}: StreamContext): Promise<void> {
  if (!prepared.google) return;
  let googleErr: Error | null = null;
  let googleSawTools = false;
  let googleLastStepHadText = false;
  const toolResultsSummary: string[] = [];

  const streamResult = streamText({
    model: prepared.google(prepared.creds.model),
    system: prepared.systemInstruction,
    messages: prepared.modelMessages,
    tools: prepared.toolExecutor.makeVercelTools((name, detail) => {
      googleSawTools = true;
      sendEvent({ type: 'tool', name, detail });
    }),
    stopWhen: stepCountIs(6),
    maxRetries: 2,
    abortSignal: signal,
    onError({ error }) {
      googleErr = error instanceof Error ? error : new Error(String(error));
    },
  });

  const googleInlineFilter = createInlineToolCallFilter();
  let googleVisible = '';
  let stepText = '';
  for await (const part of streamResult.fullStream) {
    if (signal.aborted) break;
    if (part.type === 'start-step') {
      stepText = '';
    } else if (part.type === 'text-delta' && part.text) {
      const visible = googleInlineFilter.push(part.text);
      if (visible) {
        if (googleVisible && !/\s$/.test(googleVisible) && !/^\s/.test(visible) && stepText.length === 0) {
          googleVisible += '\n\n';
          addEmittedChars(2);
          sendEvent({ type: 'delta', text: '\n\n' });
        }
        stepText += visible;
        googleVisible += visible;
        addEmittedChars(visible.length);
        sendEvent({ type: 'delta', text: visible });
      }
    } else if (part.type === 'tool-result') {
      googleSawTools = true;
      const outStr = typeof part.output === 'string' ? part.output : JSON.stringify(part.output ?? '');
      toolResultsSummary.push(`[${part.toolName} result]\n${outStr.slice(0, 1400)}`);
    } else if (part.type === 'tool-error') {
      googleSawTools = true;
      const errStr = part.error instanceof Error ? part.error.message : String(part.error);
      toolResultsSummary.push(`[${part.toolName} error]\n${errStr}`);
    } else if (part.type === 'error') {
      googleErr = part.error instanceof Error ? part.error : new Error(String(part.error));
    } else if (part.type === 'finish-step') {
      googleLastStepHadText = stepText.trim().length > 0;
    }
  }
  const googleTail = googleInlineFilter.finish();
  if (googleTail) {
    stepText += googleTail;
    googleVisible += googleTail;
    addEmittedChars(googleTail.length);
    sendEvent({ type: 'delta', text: googleTail });
    googleLastStepHadText = true;
  }

  // If Gemini emitted inline DSML/XML tool markup as plain text, execute those tools and synthesize.
  const googleInlineCalls = parseInlineToolCalls(googleInlineFilter.getRawMarkup());
  const needsSynthesis =
    !signal.aborted &&
    !googleErr &&
    (googleInlineCalls.length > 0 || (googleSawTools && !googleLastStepHadText && toolResultsSummary.length > 0));

  if (needsSynthesis) {
    const toolResults: string[] = [...toolResultsSummary];
    for (const ic of googleInlineCalls) {
      const out = prepared.toolExecutor.runTool(ic.name, ic.args);
      sendEvent({ type: 'tool', name: ic.name, detail: out.detail });
      toolResults.push(`[${ic.name} result]\n${out.result}`);
    }
    const followUp = streamText({
      model: prepared.google(prepared.creds.model),
      system: prepared.systemInstruction,
      messages: [
        ...prepared.modelMessages,
        { role: 'assistant' as const, content: googleVisible.trim() || 'Checking project files.' },
        {
          role: 'user' as const,
          content:
            `Tool results:\n\n${toolResults.join('\n\n')}\n\n` +
            'Write your complete mentoring answer now using these results. Never print raw DSML/XML tool-call markup.',
        },
      ],
      maxRetries: 2,
      abortSignal: signal,
      onError({ error }) {
        googleErr = error instanceof Error ? error : new Error(String(error));
      },
    });
    let needSep = Boolean(googleVisible && !/\s$/.test(googleVisible));
    const followFilter = createInlineToolCallFilter();
    for await (const part of followUp.fullStream) {
      if (signal.aborted) break;
      if (part.type === 'text-delta' && part.text) {
        const visible = followFilter.push(part.text);
        if (visible) {
          if (needSep && !/^\s/.test(visible)) {
            sendEvent({ type: 'delta', text: '\n\n' });
            addEmittedChars(2);
          }
          needSep = false;
          addEmittedChars(visible.length);
          sendEvent({ type: 'delta', text: visible });
        }
      } else if (part.type === 'error') {
        googleErr = part.error instanceof Error ? part.error : new Error(String(part.error));
      }
    }
    const followTail = followFilter.finish();
    if (followTail) {
      addEmittedChars(followTail.length);
      sendEvent({ type: 'delta', text: followTail });
    }
  }

  if (googleErr) throw googleErr;
}

export async function streamOpenAiCompatibleResponse({
  prepared,
  signal,
  sendEvent,
  addEmittedChars,
}: StreamContext): Promise<void> {
  const endpoint = `${prepared.creds.baseUrl}/chat/completions`;
  const convMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: prepared.systemInstruction },
    ...prepared.modelMessages,
  ];
  let ranAnyTool = false;
  let hasNativeToolHistory = false;
  let lastStepHadTools = false;
  let lastStepEmittedText = false;
  let lastEmittedTail = '';
  const seenCallSigs = new Set<string>();

  const emitDelta = (text: string) => {
    if (!text) return;
    addEmittedChars(text.length);
    lastEmittedTail = text.slice(-4);
    sendEvent({ type: 'delta', text });
  };

  for (let step = 0; step < 6; step++) {
    if (signal.aborted) break;
    const isFinalStep = step === 5;
    const upstream = await fetchUpstreamWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${prepared.creds.apiKey}`,
        },
        body: JSON.stringify({
          model: prepared.creds.model,
          stream: true,
          messages: convMessages,
          ...(isFinalStep ? {} : { tools: prepared.toolExecutor.openAiToolDefs }),
        }),
      },
      signal
    );

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(
        `${prepared.creds.provider} returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 240)}` : ''}`
      );
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const toolCalls = new Map<number, { id: string; name: string; arguments: string }>();
    const inlineFilter = createInlineToolCallFilter();
    let stepVisibleText = '';
    let stepReasoningText = '';
    let emittedSeparator = false;

    const processSseLine = (rawLine: string) => {
      const trimmed = rawLine.trim();
      if (!trimmed.startsWith('data:')) return;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') return;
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
            if (!emittedSeparator && lastEmittedTail && !/\s$/.test(lastEmittedTail) && !/^\s/.test(visible)) {
              emitDelta('\n\n');
            }
            emittedSeparator = true;
            stepVisibleText += visible;
            emitDelta(visible);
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
        // skip non-JSON SSE heartbeat frames
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done || signal.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.replace(/\r\n/g, '\n').split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) processSseLine(rawLine);
    }
    buffer += decoder.decode();
    if (buffer.trim()) processSseLine(buffer);

    const stepTail = inlineFilter.finish();
    if (stepTail) {
      if (!emittedSeparator && lastEmittedTail && !/\s$/.test(lastEmittedTail) && !/^\s/.test(stepTail)) {
        emitDelta('\n\n');
      }
      stepVisibleText += stepTail;
      emitDelta(stepTail);
    }

    lastStepEmittedText = stepVisibleText.trim().length > 0;

    const inlineCalls = parseInlineToolCalls(inlineFilter.getRawMarkup());
    let nextIdx = 0;
    for (const existingIdx of toolCalls.keys()) nextIdx = Math.max(nextIdx, existingIdx + 1);
    for (const ic of inlineCalls) {
      nextIdx += 1;
      toolCalls.set(nextIdx, {
        id: `call_${step}_inline_${nextIdx}`,
        name: ic.name,
        arguments: JSON.stringify(ic.args),
      });
    }

    if (toolCalls.size === 0) {
      lastStepHadTools = false;
      break;
    }

    const orderedCalls = Array.from(toolCalls.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);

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
      const toolResults: string[] = [];
      for (const call of novelCalls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }
        const out = prepared.toolExecutor.runTool(call.name, parsedArgs);
        sendEvent({ type: 'tool', name: call.name, detail: out.detail });
        toolResults.push(`[${call.name} result]\n${out.result}`);
      }
      convMessages.push({
        role: 'user',
        content:
          `Tool results:\n\n${toolResults.join('\n\n')}\n\n` +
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

    for (const call of orderedCalls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      const out = prepared.toolExecutor.runTool(call.name, parsedArgs);
      sendEvent({ type: 'tool', name: call.name, detail: out.detail });
      convMessages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: out.result,
      });
    }
  }

  // Force one final synthesis pass if tools ran but the follow-up ended without visible prose.
  if (!signal.aborted && ranAnyTool && (lastStepHadTools || !lastStepEmittedText)) {
    convMessages.push({
      role: 'user',
      content:
        'Using all the tool results already gathered above, write your complete mentoring answer now. Do not call any more tools and never print DSML/XML markup.',
    });
    let synthResp = await fetchUpstreamWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${prepared.creds.apiKey}`,
        },
        body: JSON.stringify({
          model: prepared.creds.model,
          stream: true,
          messages: convMessages,
          ...(hasNativeToolHistory
            ? { tools: prepared.toolExecutor.openAiToolDefs, tool_choice: 'none' }
            : {}),
        }),
      },
      signal
    );
    if (!synthResp.ok && hasNativeToolHistory) {
      synthResp = await fetchUpstreamWithRetry(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${prepared.creds.apiKey}`,
          },
          body: JSON.stringify({
            model: prepared.creds.model,
            stream: true,
            messages: convMessages,
          }),
        },
        signal
      );
    }
    if (synthResp.ok && synthResp.body) {
      const reader = synthResp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const synthFilter = createInlineToolCallFilter();
      let needSep = Boolean(lastEmittedTail && !/\s$/.test(lastEmittedTail));
      const handleLine = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed.startsWith('data:')) return;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') return;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const content = parsed.choices?.[0]?.delta?.content;
          if (!content) return;
          const visible = synthFilter.push(content);
          if (visible) {
            if (needSep && !/^\s/.test(visible)) emitDelta('\n\n');
            needSep = false;
            emitDelta(visible);
          }
        } catch {
          // ignore heartbeat
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.replace(/\r\n/g, '\n').split('\n');
        buffer = lines.pop() ?? '';
        for (const l of lines) handleLine(l);
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);
      const tail = synthFilter.finish();
      if (tail) {
        if (needSep && !/^\s/.test(tail)) emitDelta('\n\n');
        emitDelta(tail);
      }
    } else if (!signal.aborted && !synthResp.ok) {
      const errText = await synthResp.text().catch(() => '');
      throw new Error(
        `${prepared.creds.provider} synthesis step failed (HTTP ${synthResp.status})${errText ? `: ${errText.slice(0, 200)}` : ''}`
      );
    }
  }
}
