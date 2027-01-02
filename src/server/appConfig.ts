/**
 * @file src/server/appConfig.ts
 * @description Server-side app configuration, appData JSON persistence, and AI provider
 * credential resolution shared across system and AI routes.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createGoogleGenerativeAI } from '@ai-sdk/google';

export type ServerAgentProviderId = 'gemini' | 'ai_studio' | 'openai' | 'deepseek' | 'opencode';

export interface ServerAgentProviderEntry {
  apiKey: string;
  model: string;
  baseUrl?: string;
}

export interface ServerAgentConfig {
  activeProvider: ServerAgentProviderId;
  providers: Record<ServerAgentProviderId, ServerAgentProviderEntry>;
}

export const DEFAULT_SERVER_AGENT_CONFIG: ServerAgentConfig = {
  activeProvider: 'gemini',
  providers: {
    gemini: { apiKey: '', model: 'gemini-2.5-flash' },
    ai_studio: { apiKey: '', model: 'gemini-2.5-pro' },
    openai: { apiKey: '', model: 'gpt-4o', baseUrl: 'https://api.openai.com/v1' },
    deepseek: { apiKey: '', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1' },
    opencode: { apiKey: '', model: 'claude-sonnet-4-5', baseUrl: 'https://opencode.ai/zen/v1' },
  },
};

export function getAppDataJsonPath(): string {
  return path.join(os.homedir(), '.mindforge', 'appData', 'app.json');
}

export function getAppConfigJsonPath(): string {
  return path.join(os.homedir(), '.mindforge', 'appData', 'app_config.json');
}

export async function readAppConfigJson(): Promise<Record<string, unknown>> {
  try {
    const raw = await fs.readFile(getAppConfigJsonPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function writeAppConfigJson(data: Record<string, unknown>): Promise<string> {
  const filePath = getAppConfigJsonPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  const payload = `${JSON.stringify(data, null, 2)}\n`;
  await fs.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
  try {
    await fs.rename(tmpPath, filePath);
  } catch {
    await fs.writeFile(filePath, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.unlink(tmpPath).catch(() => {});
  }
  return filePath;
}

export function normalizeServerAgentConfig(raw: unknown): ServerAgentConfig {
  const valid: ServerAgentProviderId[] = ['gemini', 'ai_studio', 'openai', 'deepseek', 'opencode'];
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<ServerAgentConfig>;
  const activeProvider: ServerAgentProviderId =
    obj.activeProvider && valid.includes(obj.activeProvider) ? obj.activeProvider : 'gemini';
  const providers = { ...DEFAULT_SERVER_AGENT_CONFIG.providers };
  if (obj.providers && typeof obj.providers === 'object') {
    for (const id of valid) {
      const e = obj.providers[id];
      if (!e || typeof e !== 'object') continue;
      providers[id] = {
        apiKey: typeof e.apiKey === 'string' ? e.apiKey.trim() : '',
        model:
          typeof e.model === 'string' && e.model.trim()
            ? e.model.trim()
            : DEFAULT_SERVER_AGENT_CONFIG.providers[id].model,
        baseUrl:
          typeof e.baseUrl === 'string' && e.baseUrl.trim()
            ? e.baseUrl.trim()
            : DEFAULT_SERVER_AGENT_CONFIG.providers[id].baseUrl,
      };
    }
  }
  return { activeProvider, providers };
}

export async function readAppDataJson(): Promise<Record<string, unknown>> {
  try {
    const raw = await fs.readFile(getAppDataJsonPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function writeAppDataJson(patch: Record<string, unknown>): Promise<string> {
  const filePath = getAppDataJsonPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const existing = await readAppDataJson();
  const next = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await fs.writeFile(filePath, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  return filePath;
}

export function getEnvKeyForProvider(provider: ServerAgentProviderId): string {
  if (provider === 'gemini' || provider === 'ai_studio') return (process.env.GEMINI_API_KEY || '').trim();
  if (provider === 'openai') return (process.env.OPENAI_API_KEY || '').trim();
  if (provider === 'deepseek') return (process.env.DEEPSEEK_API_KEY || '').trim();
  if (provider === 'opencode') return (process.env.OPENCODE_API_KEY || '').trim();
  return '';
}

export async function resolveProviderCredentials(opts: {
  provider?: unknown;
  apiKey?: string;
  model?: unknown;
  baseUrl?: unknown;
}): Promise<{
  provider: ServerAgentProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
}> {
  const appData = await readAppDataJson();
  const saved = normalizeServerAgentConfig(appData.agent);
  const valid: ServerAgentProviderId[] = ['gemini', 'ai_studio', 'openai', 'deepseek', 'opencode'];
  const provider: ServerAgentProviderId =
    typeof opts.provider === 'string' && valid.includes(opts.provider as ServerAgentProviderId)
      ? (opts.provider as ServerAgentProviderId)
      : saved.activeProvider;
  const entry = saved.providers[provider] ?? DEFAULT_SERVER_AGENT_CONFIG.providers[provider];
  const apiKey = (opts.apiKey || entry.apiKey || getEnvKeyForProvider(provider) || '').trim();
  const model =
    typeof opts.model === 'string' && opts.model.trim() ? opts.model.trim() : entry.model;
  const baseUrl =
    typeof opts.baseUrl === 'string' && opts.baseUrl.trim()
      ? opts.baseUrl.trim().replace(/\/+$/, '')
      : (entry.baseUrl || DEFAULT_SERVER_AGENT_CONFIG.providers[provider].baseUrl || '').replace(/\/+$/, '');
  return { provider, apiKey, model, baseUrl };
}

export function getVercelGoogleProvider(overrideApiKey?: string) {
  const apiKey = (overrideApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return createGoogleGenerativeAI({ apiKey });
}
