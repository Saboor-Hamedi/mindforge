/**
 * @file src/features/agent/directAgentClient.ts
 * @description Thin public facade for the browser/Tauri direct AI Agent client.
 * Delegates HTTP/SSE transport, Gemini streaming, and OpenAI-compatible streaming
 * to focused sibling modules (`directAgentHttp`, `directAgentGemini`, `directAgentOpenAi`).
 */
import {
  clearDirectDeltaFileCache,
  createDirectToolExecutor,
  normalizeDirectFiles,
  type DirectAgentPayload,
} from './directAgentTools';
import {
  buildSystemInstruction,
  type DirectAgentOptions,
  fetchWithRetry,
  friendlyProviderError,
} from './directAgentHttp';
import { runGemini } from './directAgentGemini';
import { runOpenAiCompatible } from './directAgentOpenAi';

export { clearDirectDeltaFileCache, fetchWithRetry, friendlyProviderError, normalizeDirectFiles };
export type { DirectAgentOptions, DirectAgentPayload };

/**
 * Runs the agent request directly from the webview when the local API server is absent.
 * Returns the accumulated assistant response text.
 */
export async function runDirectAgent(opts: DirectAgentOptions): Promise<string> {
  const files = normalizeDirectFiles(opts.payload);
  const systemInstruction = buildSystemInstruction(opts.payload, files);
  const toolExecutor = createDirectToolExecutor(opts.payload, files);
  const isGemini = opts.provider === 'gemini' || opts.provider === 'ai_studio';
  return isGemini
    ? runGemini(opts, systemInstruction, toolExecutor)
    : runOpenAiCompatible(opts, systemInstruction, toolExecutor);
}

export function isHtmlResponseText(text: string): boolean {
  const start = text.trimStart().slice(0, 200).toLowerCase();
  return start.startsWith('<!doctype') || start.startsWith('<html') || start.startsWith('<!--');
}
