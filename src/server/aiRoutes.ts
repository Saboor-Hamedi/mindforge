/**
 * @file src/server/aiRoutes.ts
 * @description Express router for `/api/ai/stream` (SSE) and `/api/ai` (non-streaming fallback)
 * supporting Gemini, AI Studio, OpenAI, DeepSeek, and OpenCode.
 */
import express from 'express';
import { generateText, stepCountIs } from 'ai';
import { extractInlineToolCalls } from '../features/agent/inlineToolCalls.ts';
import { runNonStreamingOpenAiWithTools } from './aiToolLoop.ts';
import { fetchUpstreamWithRetry, prepareAiRequest } from './aiPromptAndTools.ts';
import { streamGoogleResponse, streamOpenAiCompatibleResponse } from './aiStreamHandlers.ts';

function readAgentHeaders(headers: express.Request['headers']) {
  const headerKey =
    typeof headers['x-agent-api-key'] === 'string'
      ? headers['x-agent-api-key']
      : typeof headers['x-gemini-api-key'] === 'string'
        ? headers['x-gemini-api-key']
        : undefined;
  const headerProvider =
    typeof headers['x-agent-provider'] === 'string' ? headers['x-agent-provider'] : undefined;
  return { headerKey, headerProvider };
}

export function createAiRouter() {
  const router = express.Router();

  router.post('/api/ai/stream', async (req, res) => {
    const { headerKey, headerProvider } = readAgentHeaders(req.headers);
    const prepared = await prepareAiRequest((req.body ?? {}) as Record<string, unknown>, headerKey, headerProvider);
    if ('error' in prepared) {
      res.status(prepared.status ?? 400).json({ error: prepared.error });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      sendEvent({
        type: 'meta',
        provider: `${prepared.creds.provider}/${prepared.creds.model}`,
        mode: 'mentor-no-vibecode',
        indexedFiles: prepared.indexedFiles,
        excludedPatterns: prepared.excludedPatterns,
      });

      let emittedChars = 0;
      const ctx = {
        prepared,
        signal: abortController.signal,
        sendEvent,
        addEmittedChars: (count: number) => {
          emittedChars += count;
        },
      };

      if (prepared.google) {
        await streamGoogleResponse(ctx);
      } else {
        await streamOpenAiCompatibleResponse(ctx);
      }

      if (!abortController.signal.aborted && emittedChars === 0) {
        sendEvent({
          type: 'error',
          error: 'The AI Mentor returned an empty stream. Please retry.',
        });
      } else {
        sendEvent({ type: 'done' });
      }
      res.end();
    } catch (err) {
      if (!abortController.signal.aborted) {
        const message = err instanceof Error ? err.message : 'AI Mentor stream failed';
        sendEvent({ type: 'error', error: message });
      }
      if (!res.writableEnded) res.end();
    }
  });

  router.post('/api/ai', async (req, res) => {
    try {
      const { headerKey, headerProvider } = readAgentHeaders(req.headers);
      const prepared = await prepareAiRequest((req.body ?? {}) as Record<string, unknown>, headerKey, headerProvider);
      if ('error' in prepared) {
        res.status(prepared.status ?? 400).json({ error: prepared.error });
        return;
      }

      let reply = '';
      if (prepared.google) {
        const result = await generateText({
          model: prepared.google(prepared.creds.model),
          system: prepared.systemInstruction,
          messages: prepared.modelMessages,
          tools: prepared.toolExecutor.makeVercelTools(() => {}),
          stopWhen: stepCountIs(4),
          maxRetries: 2,
        });
        reply = result.text?.trim() ?? '';
      } else {
        reply = await runNonStreamingOpenAiWithTools({
          endpoint: `${prepared.creds.baseUrl}/chat/completions`,
          apiKey: prepared.creds.apiKey,
          provider: prepared.creds.provider,
          model: prepared.creds.model,
          systemInstruction: prepared.systemInstruction,
          modelMessages: prepared.modelMessages,
          toolExecutor: prepared.toolExecutor,
          fetchWithRetry: (url, init) => fetchUpstreamWithRetry(url, init),
          maxSteps: 4,
        });
      }

      if (reply) {
        reply = extractInlineToolCalls(reply).visibleText;
      }

      if (!reply) {
        res.status(502).json({ error: 'The AI model returned an empty response. Please try again.' });
        return;
      }

      res.json({
        reply,
        provider: `${prepared.creds.provider}/${prepared.creds.model}`,
        mode: 'mentor-no-vibecode',
        indexedFiles: prepared.indexedFiles,
        excludedPatterns: prepared.excludedPatterns,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI request failed';
      res.status(500).json({ error: message });
    }
  });

  return router;
}
