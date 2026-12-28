/**
 * @file src/features/agent/directAgentGemini.ts
 * @description Direct Gemini REST streaming runner with schema sanitization, thoughtSignature
 * preservation, duplicate-call loop guard, inline DSML recovery, and synthesis pass.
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

export function toGeminiSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  const obj = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'additionalProperties' || key === '$schema' || key === 'default') continue;
    if (key === 'type' && typeof value === 'string') {
      out[key] = value.toUpperCase();
    } else if (key === 'properties' && value && typeof value === 'object') {
      const props: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) props[k] = toGeminiSchema(v);
      out[key] = props;
    } else {
      out[key] = toGeminiSchema(value);
    }
  }
  return out;
}

export async function runGemini(
  opts: DirectAgentOptions,
  systemInstruction: string,
  toolExecutor: ReturnType<typeof createDirectToolExecutor>
): Promise<string> {
  const { payload, apiKey, model, signal, onDelta, onTool } = opts;
  const userPrompt = (typeof payload.prompt === 'string' ? payload.prompt : '').trim();
  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [
    ...buildHistory(payload).map((m) => ({
      role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: userPrompt }] },
  ];
  const functionDeclarations = toolExecutor.openAiToolDefs.map((d) => ({
    name: d.function.name,
    description: d.function.description,
    parameters: toGeminiSchema(d.function.parameters),
  }));
  let fullText = '';
  const maxSteps = 6;
  let ranAnyTool = false;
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
    const upstream = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          ...(step < maxSteps - 1 ? { tools: [{ functionDeclarations }] } : {}),
        }),
        signal,
      },
      { provider: 'Google Gemini', timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
    );

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(friendlyProviderError('Google Gemini', upstream.status, errText));
    }

    const functionCalls: Array<{ name: string; args: Record<string, unknown>; thoughtSignature?: string }> = [];
    const inlineFilter = createInlineToolCallFilter();
    let stepVisibleText = '';
    let needSep = Boolean(fullText && !/\s$/.test(fullText));
    let streamErr: Error | null = null;

    await readSseData(upstream.body, signal, (dataStr) => {
      try {
        const parsed = JSON.parse(dataStr) as {
          error?: { message?: string; code?: number; status?: string };
          candidates?: Array<{
            content?: {
              parts?: Array<{
                text?: string;
                thoughtSignature?: string;
                functionCall?: { name?: string; args?: Record<string, unknown> };
              }>;
            };
          }>;
        };
        if (parsed.error?.message) {
          streamErr = new Error(
            friendlyProviderError('Google Gemini', parsed.error.code || 500, parsed.error.message)
          );
          return;
        }
        const parts = parsed.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          if (typeof part.text === 'string' && part.text) {
            const visible = inlineFilter.push(part.text);
            if (visible) {
              if (needSep && !/^\s/.test(visible)) emitChunk('\n\n');
              needSep = false;
              stepVisibleText += visible;
              emitChunk(visible);
            }
          }
          if (part.functionCall?.name) {
            functionCalls.push({
              name: part.functionCall.name,
              args: part.functionCall.args ?? {},
              ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
            });
          }
        }
      } catch {
        // skip malformed frames
      }
    });
    if (streamErr) throw streamErr;

    const tail = inlineFilter.finish();
    if (tail) {
      if (needSep && !/^\s/.test(tail)) emitChunk('\n\n');
      stepVisibleText += tail;
      emitChunk(tail);
    }
    lastStepEmittedText = stepVisibleText.trim().length > 0;

    const inlineCalls = parseInlineToolCalls(inlineFilter.getRawMarkup());
    for (const call of inlineCalls) functionCalls.push({ name: call.name, args: call.args });

    if (functionCalls.length === 0) {
      lastStepHadTools = false;
      break;
    }

    const novelCalls = functionCalls.filter((c) => !seenCallSigs.has(`${c.name}:${JSON.stringify(c.args)}`));
    if (novelCalls.length === 0) {
      lastStepHadTools = true;
      break;
    }
    for (const c of novelCalls) seenCallSigs.add(`${c.name}:${JSON.stringify(c.args)}`);
    ranAnyTool = true;
    lastStepHadTools = true;

    if (inlineCalls.length > 0) {
      const cleanLead = stepVisibleText.trim() || `Checking ${novelCalls.map((c) => c.name).join(', ')}.`;
      contents.push({ role: 'model', parts: [{ text: cleanLead }] });
      const responseParts = await Promise.all(
        novelCalls.map(async (call) => {
          const out = await toolExecutor.runTool(call.name, call.args);
          onTool?.(out.detail);
          return {
            text: `[${call.name} result]\n${out.result}\n\nNow write a complete mentoring answer using these results. Never print raw DSML/XML tool-call markup.`,
          };
        })
      );
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    contents.push({
      role: 'model',
      parts: functionCalls.map((c) => ({
        functionCall: { name: c.name, args: c.args },
        ...(c.thoughtSignature ? { thoughtSignature: c.thoughtSignature } : {}),
      })),
    });
    const responseParts = await Promise.all(
      functionCalls.map(async (call) => {
        const out = await toolExecutor.runTool(call.name, call.args);
        onTool?.(out.detail);
        return { functionResponse: { name: call.name, response: { result: out.result } } };
      })
    );
    contents.push({ role: 'user', parts: responseParts });
  }

  if (!signal?.aborted && ranAnyTool && (lastStepHadTools || !lastStepEmittedText)) {
    contents.push({
      role: 'user',
      parts: [{ text: 'Using the tool results above, write your complete mentoring answer now without calling more tools.' }],
    });
    const synthResp = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: systemInstruction }] }, contents }),
        signal,
      },
      { provider: 'Google Gemini', timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
    );
    if (!synthResp.ok || !synthResp.body) {
      const errText = await synthResp.text().catch(() => '');
      if (fullText.trim().length < 80) {
        throw new Error(friendlyProviderError('Google Gemini', synthResp.status, errText));
      }
    } else {
      const synthFilter = createInlineToolCallFilter();
      let needSep = Boolean(fullText && !/\s$/.test(fullText));
      await readSseData(synthResp.body, signal, (dataStr) => {
        try {
          const parsed = JSON.parse(dataStr) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          for (const part of parsed.candidates?.[0]?.content?.parts ?? []) {
            if (!part.text) continue;
            const visible = synthFilter.push(part.text);
            if (visible) {
              if (needSep && !/^\s/.test(visible)) emitChunk('\n\n');
              needSep = false;
              emitChunk(visible);
            }
          }
        } catch {
          // ignore malformed frames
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
