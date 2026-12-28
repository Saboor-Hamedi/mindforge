/**
 * @file src/features/agent/agentConfig.ts
 * @description Multi-provider AI Agent configuration supporting OpenCode, DeepSeek,
 * OpenAI, Google AI Studio, and Gemini. Persists securely on disk in
 * `~/.mindforge/appData/app.json` via `/api/appdata/agent` with local fallback cache.
 * @calledBy
 *  - src/features/agent/AgentProviderSettings.tsx
 *  - src/components/RightInspector.tsx
 *  - src/components/SettingsStudio.tsx
 */

import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';

export type AgentProviderId = 'gemini' | 'ai_studio' | 'openai' | 'deepseek' | 'opencode';

export interface AgentProviderEntry {
  apiKey: string;
  model: string;
  baseUrl?: string;
}

export interface AgentConfigState {
  activeProvider: AgentProviderId;
  providers: Record<AgentProviderId, AgentProviderEntry>;
}

export interface AgentProviderMeta {
  id: AgentProviderId;
  label: string;
  shortLabel: string;
  keyPlaceholder: string;
  defaultModel: string;
  suggestedModels: string[];
  defaultBaseUrl?: string;
  supportsCustomBaseUrl?: boolean;
  keyUrlHint: string;
}

export const AGENT_PROVIDERS: AgentProviderMeta[] = [
  {
    id: 'gemini',
    label: 'Gemini',
    shortLabel: 'Gemini',
    keyPlaceholder: 'AIza...',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    keyUrlHint: 'Google Gemini API key',
  },
  {
    id: 'ai_studio',
    label: 'AI Studio',
    shortLabel: 'AI Studio',
    keyPlaceholder: 'AIza...',
    defaultModel: 'gemini-2.5-pro',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
    keyUrlHint: 'aistudio.google.com API key',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    shortLabel: 'OpenAI',
    keyPlaceholder: 'sk-...',
    defaultModel: 'gpt-4o',
    suggestedModels: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    defaultBaseUrl: 'https://api.openai.com/v1',
    supportsCustomBaseUrl: true,
    keyUrlHint: 'platform.openai.com API key',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    shortLabel: 'DeepSeek',
    keyPlaceholder: 'sk-...',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    supportsCustomBaseUrl: true,
    keyUrlHint: 'platform.deepseek.com API key',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    shortLabel: 'OpenCode',
    keyPlaceholder: 'sk-... or OpenCode key',
    defaultModel: 'claude-sonnet-4-5',
    suggestedModels: ['claude-sonnet-4-5', 'gpt-4o', 'deepseek-chat', 'qwen2.5-coder-32b'],
    defaultBaseUrl: 'https://opencode.ai/zen/v1',
    supportsCustomBaseUrl: true,
    keyUrlHint: 'OpenCode Zen or compatible endpoint key',
  },
];

const LOCAL_CACHE_KEY = 'mindforge_agent_config_v1';
const API_RETRY_COOLDOWN_MS = 30_000;
let agentApiPermanentlyDisabled = false;
let agentApiRetryAfter = 0;

function canProbeAgentApi(): boolean {
  return !agentApiPermanentlyDisabled && Date.now() >= agentApiRetryAfter;
}

function recordAgentApiFailure(res?: Response): void {
  if (res && (!isJsonResponse(res) || res.status === 404 || res.status === 405)) {
    agentApiPermanentlyDisabled = true;
    return;
  }
  agentApiRetryAfter = Date.now() + API_RETRY_COOLDOWN_MS;
}

function recordAgentApiSuccess(): void {
  agentApiPermanentlyDisabled = false;
  agentApiRetryAfter = 0;
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json');
}

export function createDefaultAgentConfig(): AgentConfigState {
  return {
    activeProvider: 'gemini',
    providers: {
      gemini: { apiKey: '', model: 'gemini-2.5-flash' },
      ai_studio: { apiKey: '', model: 'gemini-2.5-pro' },
      openai: { apiKey: '', model: 'gpt-4o', baseUrl: 'https://api.openai.com/v1' },
      deepseek: { apiKey: '', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1' },
      opencode: { apiKey: '', model: 'claude-sonnet-4-5', baseUrl: 'https://opencode.ai/zen/v1' },
    },
  };
}

export function normalizeAgentConfig(raw: unknown): AgentConfigState {
  const def = createDefaultAgentConfig();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<AgentConfigState>;
  const validIds = new Set<AgentProviderId>(['gemini', 'ai_studio', 'openai', 'deepseek', 'opencode']);
  const activeProvider: AgentProviderId =
    obj.activeProvider && validIds.has(obj.activeProvider) ? obj.activeProvider : def.activeProvider;

  const providers = { ...def.providers };
  if (obj.providers && typeof obj.providers === 'object') {
    for (const id of validIds) {
      const entry = obj.providers[id];
      if (!entry || typeof entry !== 'object') continue;
      providers[id] = {
        apiKey: typeof entry.apiKey === 'string' ? entry.apiKey.trim() : '',
        model: typeof entry.model === 'string' && entry.model.trim() ? entry.model.trim() : def.providers[id].model,
        baseUrl:
          typeof entry.baseUrl === 'string' && entry.baseUrl.trim()
            ? entry.baseUrl.trim()
            : def.providers[id].baseUrl,
      };
    }
  }
  return { activeProvider, providers };
}

/** Safely masks an API key for display or diagnostics without revealing the secret. */
export function redactApiKey(apiKey: string): string {
  const k = apiKey.trim();
  if (!k) return '';
  if (k.length <= 8) return '••••';
  return `${k.slice(0, 4)}…${k.slice(-4)}`;
}

type TauriInvokeFn = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

function getTauriInvoke(): TauriInvokeFn | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { __TAURI__?: { core?: { invoke?: TauriInvokeFn } } };
  return typeof w.__TAURI__?.core?.invoke === 'function' ? w.__TAURI__.core.invoke : null;
}

const KEYCHAIN_SERVICE = 'dev.mindforge.ide.agent';

async function saveKeyToOsKeychain(provider: AgentProviderId, apiKey: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    await invoke('secret_set', { service: KEYCHAIN_SERVICE, key: provider, value: apiKey });
    return true;
  } catch {
    return false;
  }
}

async function deleteKeyFromOsKeychain(provider: AgentProviderId): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    await invoke('secret_delete', { service: KEYCHAIN_SERVICE, key: provider });
    return true;
  } catch {
    try {
      await invoke('secret_set', { service: KEYCHAIN_SERVICE, key: provider, value: '' });
      return true;
    } catch {
      return false;
    }
  }
}

async function readKeyFromOsKeychain(provider: AgentProviderId): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const val = await invoke<string | null>('secret_get', { service: KEYCHAIN_SERVICE, key: provider });
    return typeof val === 'string' && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

async function hydrateConfigWithKeychain(
  cfg: AgentConfigState
): Promise<{ config: AgentConfigState; usedKeychain: boolean }> {
  if (!getTauriInvoke()) return { config: cfg, usedKeychain: false };
  const ids: AgentProviderId[] = ['gemini', 'ai_studio', 'openai', 'deepseek', 'opencode'];
  const entries = await Promise.all(ids.map(async (id) => [id, await readKeyFromOsKeychain(id)] as const));
  const providers = { ...cfg.providers };
  let usedKeychain = false;
  for (const [id, secret] of entries) {
    if (secret) {
      providers[id] = { ...providers[id], apiKey: secret };
      usedKeychain = true;
    }
  }
  return { config: { ...cfg, providers }, usedKeychain };
}

export function loadCachedAgentConfig(): AgentConfigState {
  const cached = getAppConfig<unknown>(LOCAL_CACHE_KEY, null);
  if (!cached) return createDefaultAgentConfig();
  return normalizeAgentConfig(cached);
}

export function cacheAgentConfigLocally(cfg: AgentConfigState, stripKeys = false): void {
  if (!stripKeys) {
    setAppConfig(LOCAL_CACHE_KEY, cfg);
    return;
  }
  const providers = { ...cfg.providers };
  (Object.keys(providers) as AgentProviderId[]).forEach((id) => {
    providers[id] = { ...providers[id], apiKey: '' };
  });
  setAppConfig(LOCAL_CACHE_KEY, { ...cfg, providers });
}

export async function fetchAgentConfigFromAppData(): Promise<{
  config: AgentConfigState;
  appJsonPath: string;
}> {
  const fallbackHydrated = await hydrateConfigWithKeychain(loadCachedAgentConfig());
  const fallback = fallbackHydrated.config;
  if (!canProbeAgentApi()) {
    return { config: fallback, appJsonPath: getTauriInvoke() ? 'OS Keychain' : 'Local App Cache' };
  }
  try {
    const res = await fetch('/api/appdata/agent');
    if (!res.ok || !isJsonResponse(res)) {
      recordAgentApiFailure(res);
      return { config: fallback, appJsonPath: getTauriInvoke() ? 'OS Keychain' : 'Local App Cache' };
    }
    recordAgentApiSuccess();
    const data = (await res.json()) as { agent?: unknown; path?: string };
    const { config: normalized, usedKeychain } = await hydrateConfigWithKeychain(
      normalizeAgentConfig(data.agent)
    );
    cacheAgentConfigLocally(normalized, usedKeychain);
    return {
      config: normalized,
      appJsonPath: data.path || '~/.mindforge/appData/app.json',
    };
  } catch {
    recordAgentApiFailure();
    return { config: fallback, appJsonPath: getTauriInvoke() ? 'OS Keychain' : 'Local App Cache' };
  }
}

export async function saveAgentConfigToAppData(
  cfg: AgentConfigState
): Promise<{ ok: boolean; appJsonPath: string; error?: string }> {
  const normalized = normalizeAgentConfig(cfg);
  const ids: AgentProviderId[] = ['gemini', 'ai_studio', 'openai', 'deepseek', 'opencode'];
  const nonEmptyIds = ids.filter((id) => Boolean(normalized.providers[id].apiKey));
  const emptyIds = ids.filter((id) => !normalized.providers[id].apiKey);
  const [setResults] = await Promise.all([
    Promise.all(nonEmptyIds.map((id) => saveKeyToOsKeychain(id, normalized.providers[id].apiKey))),
    Promise.all(emptyIds.map((id) => deleteKeyFromOsKeychain(id))),
  ]);
  const storedInKeychain = nonEmptyIds.length > 0 && setResults.every(Boolean);
  cacheAgentConfigLocally(normalized, storedInKeychain);
  const fallbackLabel = storedInKeychain ? 'OS Keychain' : 'Local App Cache';
  if (!canProbeAgentApi()) {
    return { ok: true, appJsonPath: fallbackLabel };
  }
  try {
    const res = await fetch('/api/appdata/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent: normalized }),
    });
    if (!isJsonResponse(res) || res.status === 404 || res.status === 405) {
      recordAgentApiFailure(res);
      return { ok: true, appJsonPath: fallbackLabel };
    }
    const data = (await res.json().catch(() => ({}))) as { path?: string; error?: string };
    if (!res.ok) {
      if (res.status >= 500) recordAgentApiFailure(res);
      return {
        ok: false,
        appJsonPath: data.path || '~/.mindforge/appData/app.json',
        error: data.error || `HTTP ${res.status}`,
      };
    }
    recordAgentApiSuccess();
    return { ok: true, appJsonPath: data.path || '~/.mindforge/appData/app.json' };
  } catch (err) {
    recordAgentApiFailure();
    return {
      ok: true,
      appJsonPath: fallbackLabel,
      error: err instanceof Error ? err.message : undefined,
    };
  }
}

export function getProviderMeta(id: AgentProviderId): AgentProviderMeta {
  return AGENT_PROVIDERS.find((p) => p.id === id) ?? AGENT_PROVIDERS[0];
}
