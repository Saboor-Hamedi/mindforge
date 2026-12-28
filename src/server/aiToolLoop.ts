/**
 * @file src/server/aiToolLoop.ts
 * @description Bounded non-streaming OpenAI-compatible tool-execution loop used by
 * `/api/ai` so fallback requests have full workspace tool parity with `/api/ai/stream`.
 */
import { extractInlineToolCalls } from '../features/agent/inlineToolCalls.ts';

export interface NonStreamingToolExecutor {
  runTool: (name: string, args: Record<string, unknown>) => { detail: string; result: string };
  openAiToolDefs: readonly unknown[];
}

export async function runNonStreamingOpenAiWithTools(params: {
  endpoint: string;
  apiKey: string;
  provider: string;
  model: string;
  systemInstruction: string;
  modelMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
  toolExecutor: NonStreamingToolExecutor;
  fetchWithRetry: (url: string, init: RequestInit) => Promise<Response>;
  maxSteps?: number;
}): Promise<string> {
  const {
    endpoint,
    apiKey,
    provider,
    model,
    systemInstruction,
    modelMessages,
    toolExecutor,
    fetchWithRetry,
    maxSteps = 4,
  } = params;

  const convMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: systemInstruction },
    ...modelMessages,
  ];
  const seenCallSigs = new Set<string>();
  let lastVisible = '';

  for (let step = 0; step < maxSteps; step++) {
    const isFinalStep = step === maxSteps - 1;
    const upstream = await fetchWithRetry(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: false,
        messages: convMessages,
        ...(isFinalStep ? {} : { tools: toolExecutor.openAiToolDefs }),
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(`${provider} returned HTTP ${upstream.status}: ${errText.slice(0, 240)}`);
    }

    const json = (await upstream.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          reasoning_content?: string;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    const msg = json.choices?.[0]?.message;
    const rawContent = typeof msg?.content === 'string' ? msg.content : '';
    const extracted = extractInlineToolCalls(rawContent);
    if (extracted.visibleText) lastVisible = extracted.visibleText;

    const nativeCalls = Array.isArray(msg?.tool_calls)
      ? msg!.tool_calls
          .filter((tc) => typeof tc?.function?.name === 'string' && tc.function.name)
          .map((tc, idx) => ({
            id: tc.id || `call_${step}_${idx}`,
            name: tc.function!.name!,
            arguments: tc.function!.arguments || '{}',
          }))
      : [];

    if (nativeCalls.length > 0) {
      const novel = nativeCalls.filter((c) => !seenCallSigs.has(`${c.name}:${c.arguments}`));
      if (novel.length === 0) break;
      novel.forEach((c) => seenCallSigs.add(`${c.name}:${c.arguments}`));

      const assistantMsg: Record<string, unknown> = {
        role: 'assistant',
        content: extracted.visibleText || null,
        tool_calls: nativeCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.arguments },
        })),
      };
      if (msg?.reasoning_content) assistantMsg.reasoning_content = msg.reasoning_content;
      convMessages.push(assistantMsg);

      for (const call of nativeCalls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
        } catch {
          args = {};
        }
        const out = toolExecutor.runTool(call.name, args);
        convMessages.push({ role: 'tool', tool_call_id: call.id, content: out.result });
      }
      continue;
    }

    if (extracted.calls.length > 0 && !isFinalStep) {
      const novel = extracted.calls.filter(
        (c) => !seenCallSigs.has(`${c.name}:${JSON.stringify(c.args)}`)
      );
      if (novel.length === 0) break;
      novel.forEach((c) => seenCallSigs.add(`${c.name}:${JSON.stringify(c.args)}`));

      convMessages.push({
        role: 'assistant',
        content: extracted.visibleText || `Checking ${novel.map((c) => c.name).join(', ')}.`,
      });
      const results = novel.map((c) => {
        const out = toolExecutor.runTool(c.name, c.args);
        return `[${c.name} result]\n${out.result}`;
      });
      convMessages.push({
        role: 'user',
        content: `Tool results:\n\n${results.join('\n\n')}\n\nProvide your complete mentoring answer now without printing raw tool-call markup.`,
      });
      continue;
    }

    return extracted.visibleText || lastVisible;
  }

  return lastVisible;
}
