/**
 * @file tests/production-smoke.test.ts
 * @description Automated production hardening smoke tests covering:
 *  - directAgentClient retry/backoff, AbortSignal honoring, and friendly errors
 *  - agentConfig API key redaction
 *  - Express production static router JSON 404 on unknown `/api/*` + cached SPA HTML
 *  - inlineToolCalls DSML stripping
 *  - terminal scrollback bounding
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { fetchWithRetry, friendlyProviderError } from '../src/features/agent/directAgentClient';
import { redactApiKey } from '../src/features/agent/agentConfig';
import { extractInlineToolCalls } from '../src/features/agent/inlineToolCalls';
import { createProductionStaticRouter } from '../src/server/staticHandler';
import { appendScrollback, MAX_SCROLLBACK_ENTRIES } from '../src/features/terminal/terminalHelpers';

test('fetchWithRetry retries transient 429/503 responses and succeeds', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    if (calls === 1) return new Response('rate limited', { status: 429 });
    if (calls === 2) return new Response('bad gateway', { status: 503 });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const resp = await fetchWithRetry(
      'https://example.invalid/v1/chat',
      { method: 'POST' },
      { provider: 'TestLLM', timeoutMs: 2000, maxRetries: 2 }
    );
    assert.equal(resp.status, 200);
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchWithRetry honors AbortSignal without retrying', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response('unavailable', { status: 503 });
  }) as typeof fetch;

  try {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () =>
        fetchWithRetry(
          'https://example.invalid/v1/chat',
          { method: 'POST', signal: controller.signal },
          { provider: 'TestLLM', timeoutMs: 2000, maxRetries: 2 }
        ),
      (err: unknown) => err instanceof Error && err.name === 'AbortError'
    );
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchWithRetry surfaces clear network/CORS error hint', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;

  try {
    await assert.rejects(
      () =>
        fetchWithRetry(
          'https://example.invalid/v1/chat',
          { method: 'POST' },
          { provider: 'OpenAI', timeoutMs: 2000, maxRetries: 0 }
        ),
      /CORS|network/i
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('friendlyProviderError returns actionable hints for 401, 429, and 5xx', () => {
  const auth = friendlyProviderError('DeepSeek', 401, 'invalid key');
  assert.match(auth, /API key/i);
  assert.match(auth, /401/);

  const rate = friendlyProviderError('Gemini', 429, 'quota exceeded');
  assert.match(rate, /rate-limited/i);

  const server = friendlyProviderError('OpenAI', 503, 'overloaded');
  assert.match(server, /temporarily unavailable/i);
});

test('redactApiKey safely masks short and standard API keys', () => {
  assert.equal(redactApiKey(''), '');
  assert.equal(redactApiKey('short'), '••••');
  assert.equal(redactApiKey('sk-1234567890abcdef'), 'sk-1…cdef');
});

test('extractInlineToolCalls strips DSML markup cleanly from visible text', () => {
  const raw = [
    'Let me inspect your helper first.',
    '<｜｜DSML｜｜ calls>',
    '<｜｜DSML｜｜ invoke name="read_file">',
    '<｜｜DSML｜｜ parameter name="path" string="true">src/helper.py</｜｜DSML｜｜ parameter>',
    '</｜｜DSML｜｜ invoke>',
    '</｜｜DSML｜｜ calls>',
  ].join('\n');

  const result = extractInlineToolCalls(raw);
  assert.equal(result.visibleText, 'Let me inspect your helper first.');
  assert.equal(result.visibleText.includes('DSML'), false);
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0]?.name, 'read_file');
});

test('appendScrollback caps entries strictly at MAX_SCROLLBACK_ENTRIES', () => {
  const initial = Array.from({ length: MAX_SCROLLBACK_ENTRIES + 50 }, (_, i) => ({
    id: `e_${i}`,
    kind: 'output' as const,
    text: `line ${i}`,
  }));
  const trimmed = appendScrollback([], initial);
  assert.equal(trimmed.length, MAX_SCROLLBACK_ENTRIES);
  assert.equal(trimmed[0]?.text, 'line 50');
  assert.equal(trimmed[trimmed.length - 1]?.text, `line ${MAX_SCROLLBACK_ENTRIES + 49}`);
});

test('createProductionStaticRouter returns JSON 404 for unknown /api/* and cached SPA HTML otherwise', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mf-static-smoke-'));
  await fs.writeFile(path.join(tmpDir, 'index.html'), '<!doctype html><html><body>MindForge</body></html>');

  const app = express();
  app.use(await createProductionStaticRouter(tmpDir));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const apiRes = await fetch(`${baseUrl}/api/nonexistent/route`);
    assert.equal(apiRes.status, 404);
    assert.match(apiRes.headers.get('content-type') || '', /application\/json/i);
    const body = (await apiRes.json()) as { error?: string };
    assert.match(body.error || '', /\/api\/nonexistent\/route/);

    const spaRes = await fetch(`${baseUrl}/workspace/settings`);
    assert.equal(spaRes.status, 200);
    assert.match(spaRes.headers.get('content-type') || '', /text\/html/i);
    assert.match(await spaRes.text(), /MindForge/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
