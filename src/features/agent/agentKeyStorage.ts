/**
 * @file src/features/agent/agentKeyStorage.ts
 * @description Local-only storage for the user's Gemini API key used by the AI Agent.
 * Stored strictly in localStorage (never in .mindforge/settings.json) so secrets
 * are never accidentally committed to Git.
 * @calledBy
 *  - src/components/RightInspector.tsx
 *  - src/components/SettingsStudio.tsx
 */

const AGENT_API_KEY_STORAGE = 'mindforge_agent_api_key_v1';

export function loadAgentApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(AGENT_API_KEY_STORAGE) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveAgentApiKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    const cleaned = key.trim();
    if (!cleaned) {
      window.localStorage.removeItem(AGENT_API_KEY_STORAGE);
    } else {
      window.localStorage.setItem(AGENT_API_KEY_STORAGE, cleaned);
    }
  } catch {
    // ignore storage quota errors
  }
}
