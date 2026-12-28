import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { clearDirectDeltaFileCache, normalizeDirectFiles } from '../src/features/agent/directAgentTools';
import {
  createAgentSessionApi,
  deleteAgentSessionApi,
  fetchAgentSessions,
  loadAgentSessionApi,
  patchAgentSessionApi,
  resetAgentSessionsApiCache,
  saveAgentMessageApi,
} from '../src/features/agent/agentSessionsClient';

describe('Production Agent Fallbacks (Delta Cache & Packaged Sessions)', () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const store = new Map<string, string>();

  beforeEach(() => {
    clearDirectDeltaFileCache();
    resetAgentSessionsApiCache();
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: originalLocalStorage,
    });
  });

  it('restores omitted unchanged background files from the direct-mode delta cache', () => {
    const first = normalizeDirectFiles({
      projectFiles: [
        { path: 'src/helper.py', language: 'python', content: 'def add(a, b):\n    return a + b\n' },
        { path: 'src/main.py', language: 'python', content: 'print(1)\n' },
      ],
    });
    assert.equal(first.length, 2);

    const followUp = normalizeDirectFiles({
      projectFiles: [
        // Omitted content simulates unchanged large background file delta payload
        { path: 'src/helper.py', language: 'python' },
        { path: 'src/main.py', language: 'python', content: 'print(2)\n' },
      ],
    });
    assert.equal(followUp.length, 2);
    assert.equal(followUp[0].content, 'def add(a, b):\n    return a + b\n');
    assert.equal(followUp[1].content, 'print(2)\n');
  });

  it('falls back to localStorage cleanly when /api/agent/sessions returns SPA index.html', async () => {
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }) as typeof fetch;

    const initial = await fetchAgentSessions();
    assert.deepEqual(initial, []);
    // After detecting HTML once, subsequent operations skip dead API fetches immediately.
    const created = await createAgentSessionApi({ provider: 'deepseek', model: 'deepseek-chat' });
    assert.ok(created?.id);
    assert.equal(fetchCalls, 1);

    const saved = await saveAgentMessageApi(created!.id, {
      role: 'user',
      content: 'Help me debug helper.py update logic',
    });
    assert.equal(saved, true);

    const loaded = await loadAgentSessionApi(created!.id);
    assert.equal(loaded?.messages.length, 1);
    assert.match(loaded!.session.title, /debug helper\.py/i);

    const searched = await fetchAgentSessions('helper.py');
    assert.equal(searched.length, 1);
    assert.ok(searched[0].matchSnippet);

    const pinned = await patchAgentSessionApi(created!.id, { pinned: true });
    assert.equal(pinned?.pinned, true);

    const deleted = await deleteAgentSessionApi(created!.id);
    assert.equal(deleted, true);
    assert.equal((await fetchAgentSessions()).length, 0);
  });
});
