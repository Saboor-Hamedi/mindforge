import express from 'express';
import { createServer as createViteServer } from 'vite';
import { generateText, jsonSchema, stepCountIs, streamText, tool } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn, ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import dns from 'node:dns/promises';

const execFileAsync = promisify(execFile);
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import {
  createInlineToolCallFilter,
  extractInlineToolCalls,
  parseInlineToolCalls,
} from './src/features/agent/inlineToolCalls.ts';
import {
  EXTRA_OPEN_AI_TOOL_DEFS,
  runExtraWorkspaceTool,
} from './src/features/agent/sharedAgentTools.ts';
import { createAgentSessionRouter } from './src/server/agentSessionRoutes.ts';
import { createLspRouter } from './src/server/lspRoutes.ts';
import { createProductionStaticRouter } from './src/server/staticHandler.ts';
import { searchBrainFts } from './scripts/agentDb.ts';
import {
  createApiRateLimiter,
  jsonBodyErrorHandler,
  securityHeadersMiddleware,
} from './src/server/securityHeaders.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

type ServerAgentProviderId = 'gemini' | 'ai_studio' | 'openai' | 'deepseek' | 'opencode';

interface ServerAgentProviderEntry {
  apiKey: string;
  model: string;
  baseUrl?: string;
}

interface ServerAgentConfig {
  activeProvider: ServerAgentProviderId;
  providers: Record<ServerAgentProviderId, ServerAgentProviderEntry>;
}

const DEFAULT_SERVER_AGENT_CONFIG: ServerAgentConfig = {
  activeProvider: 'gemini',
  providers: {
    gemini: { apiKey: '', model: 'gemini-2.5-flash' },
    ai_studio: { apiKey: '', model: 'gemini-2.5-pro' },
    openai: { apiKey: '', model: 'gpt-4o', baseUrl: 'https://api.openai.com/v1' },
    deepseek: { apiKey: '', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1' },
    opencode: { apiKey: '', model: 'claude-sonnet-4-5', baseUrl: 'https://opencode.ai/zen/v1' },
  },
};

function getAppDataJsonPath(): string {
  return path.join(os.homedir(), '.mindforge', 'appData', 'app.json');
}

function getAppConfigJsonPath(): string {
  return path.join(os.homedir(), '.mindforge', 'appData', 'app_config.json');
}

async function readAppConfigJson(): Promise<Record<string, unknown>> {
  try {
    const raw = await fs.readFile(getAppConfigJsonPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function writeAppConfigJson(data: Record<string, unknown>): Promise<string> {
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

function normalizeServerAgentConfig(raw: unknown): ServerAgentConfig {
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

async function readAppDataJson(): Promise<Record<string, unknown>> {
  try {
    const raw = await fs.readFile(getAppDataJsonPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function writeAppDataJson(patch: Record<string, unknown>): Promise<string> {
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

function getEnvKeyForProvider(provider: ServerAgentProviderId): string {
  if (provider === 'gemini' || provider === 'ai_studio') return (process.env.GEMINI_API_KEY || '').trim();
  if (provider === 'openai') return (process.env.OPENAI_API_KEY || '').trim();
  if (provider === 'deepseek') return (process.env.DEEPSEEK_API_KEY || '').trim();
  if (provider === 'opencode') return (process.env.OPENCODE_API_KEY || '').trim();
  return '';
}

async function resolveProviderCredentials(opts: {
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

function getVercelGoogleProvider(overrideApiKey?: string) {
  const apiKey = (overrideApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return createGoogleGenerativeAI({ apiKey });
}

type ScanCategory = 'Headers' | 'Cookies' | 'Tls' | 'Disclosure' | 'Injection' | 'Outdated';
type ScanSeverity = 'Low' | 'Medium' | 'High';

interface Finding {
  category: ScanCategory;
  severity: ScanSeverity;
  title: string;
  description: string;
}

interface ScanResult {
  id: string;
  scannedAt: string;
  url: string;
  statusCode: number;
  responseTimeMs: number;
  tls: {
    protocol: string | null;
    cipher: string | null;
    issuer: string | null;
    expiry: string | null;
  } | null;
  serverHeader: string | null;
  pageSizeBytes: number;
  note: string | null;
  findings: Finding[];
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  const normalized = ip.toLowerCase();
  if (
    normalized === '::1' ||
    normalized === '::' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80') ||
    normalized.startsWith('::ffff:127.') ||
    normalized.startsWith('::ffff:10.') ||
    normalized.startsWith('::ffff:192.168.') ||
    normalized.startsWith('::ffff:169.254.')
  ) {
    return true;
  }
  return false;
}

async function validatePublicUrl(rawUrl: string): Promise<URL> {
  const withScheme =
    rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
      ? rawUrl
      : `https://${rawUrl}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Scanning local or internal hosts is blocked.');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Scanning private or loopback IP addresses is blocked.');
    }
  } else {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      throw new Error(`Could not resolve host ${host}`);
    }
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        throw new Error('Target resolves to a private or loopback IP address.');
      }
    }
  }
  return parsed;
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'MindForge-WebScan/0.1.14',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function runWebScan(
  rawUrl: string,
  opts: { full?: boolean; probeForms?: boolean; delayMs?: number; timeoutSecs?: number; note?: string | null }
): Promise<ScanResult> {
  const parsed = await validatePublicUrl(rawUrl);
  const url = parsed.toString();
  const isHttps = parsed.protocol === 'https:';
  const timeoutMs = Math.min(Math.max((opts.timeoutSecs ?? 10) * 1000, 2000), 20000);
  const delayMs = Math.min(Math.max(opts.delayMs ?? 150, 0), 1000);

  const started = Date.now();
  const resp = await fetchWithTimeout(url, timeoutMs);
  const bodyText = await resp.text();
  const responseTimeMs = Date.now() - started;

  const findings: Finding[] = [];
  const h = resp.headers;
  const serverHeader = h.get('server');

  // 1. Transport / TLS
  if (!isHttps) {
    findings.push({
      category: 'Tls',
      severity: 'High',
      title: 'Unencrypted HTTP Transport',
      description: 'Target was scanned over plaintext HTTP instead of HTTPS.',
    });
  }

  // 2. Security Headers (matches webscan/src/headers.rs)
  if (isHttps && !h.get('strict-transport-security')) {
    findings.push({
      category: 'Headers',
      severity: 'Medium',
      title: 'Missing Strict-Transport-Security (HSTS)',
      description: 'Add Strict-Transport-Security to enforce HTTPS on subsequent visits.',
    });
  }
  if (!h.get('content-security-policy')) {
    findings.push({
      category: 'Headers',
      severity: 'Medium',
      title: 'Missing Content-Security-Policy (CSP)',
      description: 'No Content-Security-Policy header found to mitigate XSS and data injection.',
    });
  }
  if (!h.get('x-frame-options') && !(h.get('content-security-policy') || '').includes('frame-ancestors')) {
    findings.push({
      category: 'Headers',
      severity: 'Medium',
      title: 'Missing Clickjacking Protection (X-Frame-Options)',
      description: 'Neither X-Frame-Options nor CSP frame-ancestors is configured.',
    });
  }
  if ((h.get('x-content-type-options') || '').toLowerCase() !== 'nosniff') {
    findings.push({
      category: 'Headers',
      severity: 'Low',
      title: 'Missing X-Content-Type-Options: nosniff',
      description: 'Browsers may MIME-sniff responses away from the declared Content-Type.',
    });
  }
  if (!h.get('referrer-policy')) {
    findings.push({
      category: 'Headers',
      severity: 'Low',
      title: 'Missing Referrer-Policy Header',
      description: 'Configure Referrer-Policy (e.g., strict-origin-when-cross-origin) to limit URL leakage.',
    });
  }
  if (!h.get('permissions-policy')) {
    findings.push({
      category: 'Headers',
      severity: 'Low',
      title: 'Missing Permissions-Policy Header',
      description: 'Permissions-Policy can restrict powerful browser APIs like camera, mic, and geolocation.',
    });
  }

  // 3. Cookies (matches webscan/src/cookies.rs)
  const setCookies = typeof h.getSetCookie === 'function' ? h.getSetCookie() : [];
  for (const rawCookie of setCookies) {
    const cookieName = rawCookie.split('=')[0]?.trim() || 'cookie';
    const lower = rawCookie.toLowerCase();
    if (isHttps && !lower.includes('secure')) {
      findings.push({
        category: 'Cookies',
        severity: 'Medium',
        title: `Cookie "${cookieName}" missing Secure flag`,
        description: 'Cookies transmitted over HTTPS should set the Secure attribute.',
      });
    }
    if (!lower.includes('httponly')) {
      findings.push({
        category: 'Cookies',
        severity: 'Low',
        title: `Cookie "${cookieName}" missing HttpOnly flag`,
        description: 'HttpOnly helps prevent client-side scripts from accessing sensitive cookies.',
      });
    }
    if (!lower.includes('samesite=')) {
      findings.push({
        category: 'Cookies',
        severity: 'Low',
        title: `Cookie "${cookieName}" missing SameSite attribute`,
        description: 'Set SameSite=Lax or SameSite=Strict to defend against CSRF.',
      });
    }
  }

  // 4. Outdated / Fingerprint checks
  const poweredBy = h.get('x-powered-by');
  if (poweredBy) {
    findings.push({
      category: 'Outdated',
      severity: 'Low',
      title: `X-Powered-By Header Exposed (${poweredBy})`,
      description: 'Remove X-Powered-By to avoid revealing backend framework version details.',
    });
  }
  if (serverHeader && /\d+\.\d+/.test(serverHeader)) {
    findings.push({
      category: 'Outdated',
      severity: 'Low',
      title: `Server Version Banner Disclosed (${serverHeader})`,
      description: 'Server header exposes software version numbers useful for fingerprinting.',
    });
  }
  const genMatch = bodyText.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i);
  if (genMatch) {
    findings.push({
      category: 'Outdated',
      severity: 'Low',
      title: `HTML Generator Meta Exposed (${genMatch[1]})`,
      description: 'Generator metadata discloses CMS or site builder details.',
    });
  }

  // 5. Optional --full passive/safe path disclosure probes
  if (opts.full) {
    const probes = [
      { path: '/.env', title: 'Exposed .env File', severity: 'High' as ScanSeverity, pattern: /^[A-Z0-9_]+=/m },
      { path: '/.git/HEAD', title: 'Exposed .git/HEAD Repository Metadata', severity: 'High' as ScanSeverity, pattern: /^ref:\s+refs\//m },
      { path: '/robots.txt', title: 'robots.txt Present (Informational)', severity: 'Low' as ScanSeverity, pattern: /user-agent:/i },
    ];
    for (const probe of probes) {
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
      try {
        const probeUrl = new URL(probe.path, parsed.origin).toString();
        const pResp = await fetchWithTimeout(probeUrl, Math.min(timeoutMs, 5000));
        if (pResp.status === 200) {
          const text = (await pResp.text()).slice(0, 2048);
          if (probe.pattern.test(text)) {
            findings.push({
              category: 'Disclosure',
              severity: probe.severity,
              title: probe.title,
              description: `Endpoint ${probe.path} returned HTTP 200 with recognizable content.`,
            });
          }
        }
      } catch {
        // Ignore unreachable probe paths
      }
    }

    if (opts.probeForms) {
      const formMatches = bodyText.match(/<form[\s\S]*?>/gi) || [];
      for (const tag of formMatches) {
        if (/action=["']http:\/\//i.test(tag)) {
          findings.push({
            category: 'Injection',
            severity: 'Medium',
            title: 'HTML Form Submits Over Plaintext HTTP',
            description: 'A discovered <form> element targets an unencrypted http:// action URL.',
          });
          break;
        }
      }
    }
  }

  return {
    id: `scan_${Date.now()}`,
    scannedAt: new Date().toISOString(),
    url,
    statusCode: resp.status,
    responseTimeMs,
    tls: isHttps
      ? {
          protocol: 'HTTPS / TLS',
          cipher: 'Negotiated by Node TLS',
          issuer: 'Verified Certificate Chain',
          expiry: null,
        }
      : null,
    serverHeader,
    pageSizeBytes: Buffer.byteLength(bodyText, 'utf8'),
    note: opts.note ?? null,
    findings,
  };
}

interface ProjectFilePayload {
  path: string;
  language?: string;
  content: string;
}

function serverGlobToRegex(pattern: string): RegExp {
  const cleaned = pattern
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/^\*\*\//, '');
  const escaped = cleaned.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regexStr = escaped
    .replace(/\\\*\\\*/g, '.*')
    .replace(/\\\*/g, '[^/]*')
    .replace(/\\\?/g, '[^/]');
  return new RegExp(`^${regexStr}$`, 'i');
}

function isServerPathExcluded(rawPath: string, patterns: string[]): boolean {
  if (!patterns.length) return false;
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!normalized) return false;
  const segments = normalized.split('/');
  for (const rawPattern of patterns) {
    const stripped = rawPattern
      .trim()
      .replace(/^\*\*\//, '')
      .replace(/\/\*\*$/, '')
      .replace(/^\/+/, '')
      .replace(/\/+$/, '');
    if (!stripped) continue;
    if (!stripped.includes('/')) {
      const re = serverGlobToRegex(stripped);
      if (segments.some((seg) => re.test(seg))) return true;
    } else {
      const re = serverGlobToRegex(stripped);
      if (re.test(normalized)) return true;
      if (normalized.toLowerCase().startsWith(`${stripped.toLowerCase()}/`)) return true;
    }
  }
  return false;
}

function withLineNumbers(content: string): string {
  return content
    .split('\n')
    .map((line, idx) => `${String(idx + 1).padStart(3, ' ')} | ${line}`)
    .join('\n');
}

function extractCompactOutline(content: string, language: string): string[] {
  const lines = content.split('\n');
  const lang = (language || '').toLowerCase();
  const out: string[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length && out.length < 80; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;
    if (lang === 'markdown' || lang === 'md') {
      if (t.startsWith('```')) inFence = !inFence;
      else if (!inFence && /^#{1,4}\s+/.test(t)) out.push(`L${i + 1}: ${t.slice(0, 72)}`);
    } else if (lang === 'python' || lang === 'py') {
      const m = line.match(/^(\s*)(class\s+[A-Za-z_]\w*|(?:async\s+)?def\s+[A-Za-z_]\w*\s*\([^)]*\))/);
      if (m) out.push(`L${i + 1}: ${m[1].length > 0 ? '  ' : ''}${m[2].slice(0, 76)}`);
    } else if (lang === 'sql') {
      const m = t.match(/^(CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|INDEX|FUNCTION)\s+(?:IF\s+NOT\s+EXISTS\s+)?[A-Za-z0-9_."`]+|WITH\s+[A-Za-z0-9_]+\s+AS\s*\(|ALTER\s+TABLE\s+[A-Za-z0-9_."`]+)/i);
      if (m) out.push(`L${i + 1}: ${m[1].slice(0, 76)}`);
    } else if (lang === 'rust' || lang === 'rs') {
      const m = t.match(/^((?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:fn|struct|enum|trait|impl)\s+[A-Za-z0-9_<>:]+)/);
      if (m) out.push(`L${i + 1}: ${m[1].slice(0, 76)}`);
    } else if (lang === 'lua') {
      const m = t.match(/^((?:local\s+)?function\s+[A-Za-z0-9_.:]+|vim\.keymap\.set\([^,]+,\s*["'][^"']+["'])/);
      if (m) out.push(`L${i + 1}: ${m[1].slice(0, 76)}`);
    } else {
      const m = t.match(/^(?:export\s+)?(?:default\s+)?((?:async\s+)?function\s+[A-Za-z_$][\w$]*|class\s+[A-Za-z_$][\w$]*|(?:interface|type|enum)\s+[A-Za-z_$][\w$]*|const\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)/);
      if (m) out.push(`L${i + 1}: ${m[1].slice(0, 76)}`);
    }
  }
  return out;
}

function runLightweightDiagnostics(content: string, language: string): string[] {
  const lines = content.split('\n');
  const lang = (language || '').toLowerCase();
  const issues: string[] = [];
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closers: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  for (let i = 0; i < lines.length && issues.length < 25; i++) {
    const ln = lines[i];
    const trimmed = ln.trim();
    if (/\b(TODO|FIXME|HACK|BUG)\b/.test(ln)) {
      issues.push(`L${i + 1} [note]: ${trimmed.slice(0, 90)}`);
    }
    if (lang === 'python' || lang === 'py') {
      if (/^\s*except\s*:\s*$/.test(ln)) issues.push(`L${i + 1} [warn]: bare except clause catches SystemExit/KeyboardInterrupt`);
      if (/def\s+\w+\([^)]*=\s*(\[\]|\{\})/.test(ln)) issues.push(`L${i + 1} [warn]: mutable default argument in function signature`);
      if (/^\t+ +|^ +\t+/.test(ln)) issues.push(`L${i + 1} [warn]: mixed tabs and spaces in indentation`);
      if (/^(?:if|elif|else|for|while|def|class|try|except|finally|with)\b.*[^:\s\\#]\s*$/.test(trimmed) && !trimmed.includes('#') && !trimmed.includes('(') && !trimmed.includes('[') && !trimmed.includes('{')) {
        issues.push(`L${i + 1} [syntax]: statement may be missing trailing ':'`);
      }
      if (/\beval\(|\bexec\(|\bpickle\.loads?\(/.test(ln)) issues.push(`L${i + 1} [warn]: dynamic execution or unsafe deserialization call`);
    } else if (lang === 'sql') {
      if (/^\s*(DELETE\s+FROM|UPDATE)\s+\S+(?![\s\S]*\bWHERE\b)/i.test(trimmed) && !/WHERE/i.test(content.slice(0, 4000))) {
        issues.push(`L${i + 1} [warn]: ${trimmed.split(/\s+/)[0].toUpperCase()} without visible WHERE clause`);
      }
      if (/SELECT\s+\*/i.test(trimmed)) issues.push(`L${i + 1} [note]: SELECT * — consider explicit columns`);
    } else if (lang === 'typescript' || lang === 'javascript' || lang === 'ts' || lang === 'js') {
      if (/\beval\(|new\s+Function\(|dangerouslySetInnerHTML/.test(ln)) {
        issues.push(`L${i + 1} [warn]: potentially unsafe dynamic code or HTML sink`);
      }
      if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(trimmed)) {
        issues.push(`L${i + 1} [note]: empty catch block swallows errors silently`);
      }
    }

    // Track basic delimiter balance outside comments/strings
    if (lang !== 'markdown' && lang !== 'md' && lang !== 'text') {
      let inStr: string | null = null;
      for (let c = 0; c < ln.length; c++) {
        const ch = ln[c];
        const prev = c > 0 ? ln[c - 1] : '';
        if (inStr) {
          if (ch === inStr && prev !== '\\') inStr = null;
          continue;
        }
        if ((lang === 'python' || lang === 'bash') && ch === '#') break;
        if ((lang === 'sql' || lang === 'lua') && ch === '-' && ln[c + 1] === '-') break;
        if (ch === '/' && ln[c + 1] === '/' && (lang === 'typescript' || lang === 'javascript' || lang === 'rust')) break;
        if (ch === '"' || ch === "'" || ch === '`') {
          inStr = ch;
          continue;
        }
        if (pairs[ch]) stack.push({ ch, line: i + 1 });
        else if (closers[ch]) {
          const top = stack[stack.length - 1];
          if (top && top.ch === closers[ch]) stack.pop();
          else if (issues.length < 25) issues.push(`L${i + 1} [syntax]: unmatched '${ch}'`);
        }
      }
    }
  }
  for (const rem of stack.slice(0, 3)) {
    if (issues.length < 25) issues.push(`L${rem.line} [syntax]: unclosed '${rem.ch}'`);
  }
  return issues;
}

function isIdeWorkflowQuestion(prompt: string): boolean {
  return /\b(mindforge|mf\s+ide|init\.lua|shortcut|keybind|keymap|theme|icon\s*pack|marketplace|neovim|nvim|mason|lsp|command\s*dock|split|tab|terminal|lunaline|dim|twilight|setting|exclusion|brain|session|fts|emmet|checkhealth)\b/i.test(
    prompt
  );
}

function buildProjectSystemInstruction(params: {
  files: ProjectFilePayload[];
  activeFilePath: string | null;
  activeCursorLine: number | null;
  mentionedPaths: string[];
  excludePatterns: string[];
  sqlDialect: string;
  scope: 'project' | 'active';
  ideKnowledgeContext?: string | null;
  learnerContext?: string | null;
}): string {
  const {
    files,
    activeFilePath,
    activeCursorLine,
    mentionedPaths,
    excludePatterns,
    sqlDialect,
    scope,
    ideKnowledgeContext,
    learnerContext,
  } = params;

  const compactTree = files
    .slice(0, 45)
    .map((f) => `${f.path} (${f.content.split('\n').length}L)`)
    .join(', ');

  return [
    'You are the MINDFORGE Engineering Mentor — a calm, concise coding teacher and bug investigator.',
    'Tools: `get_file_outline`, `get_file_slice_around`, `get_symbol_usages`, `get_file_diagnostics`, `read_file`, `search_files`, `get_active_excerpt`, `list_files`, `search_brain`.',
    'Token discipline: start with `get_file_outline` or `get_file_slice_around` or `get_file_diagnostics` before reading larger chunks with `read_file`.',
    '',
    'MENTORING RULES:',
    '1. Teach, do not auto-rewrite: when the user asks to update or fix a file (e.g., updating a Python script), NEVER write out the entire replacement file unless they explicitly ask for the full file. Instead: (a) state what needs to change & why in 1–2 lines, (b) point to exact [[path/to/file]] + line numbers, (c) show only the minimal focused snippet (typically 3–12 lines) they can type/adapt themselves, and (d) end with one brief check/test step or hint so they truly learn.',
    '2. For IDE usage, shortcuts, themes, LSP, or settings questions, call `search_brain` and give the exact shortcut, `:command`, and minimal `init.lua` snippet. Do NOT cite internal IDE source files unless asked.',
    '3. Respect exclusions: ' + (excludePatterns.length > 0 ? excludePatterns.join(', ') : '(none)') + '.',
    '4. Be crisp, encouraging, and low-token.',
    '',
    `CONTEXT: scope=${scope === 'active' ? 'active+mentions' : 'workspace'} | active=${activeFilePath ?? '(none)'}${activeCursorLine ? `:L${activeCursorLine}` : ''} | sql=${sqlDialect.toUpperCase()}${mentionedPaths.length > 0 ? ` | pinned=${mentionedPaths.join(', ')}` : ''}`,
    ideKnowledgeContext ? `\nIDE DOCS:\n${ideKnowledgeContext.slice(0, 2800)}` : '',
    `\nFILES (${files.length}${files.length > 45 ? ', first 45 — use list_files' : ''}): ${compactTree || '(empty)'}`,
    learnerContext ? `Learner profile:\n${learnerContext.slice(0, 600)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function createWorkspaceToolExecutor(params: {
  files: ProjectFilePayload[];
  activeFilePath: string | null;
  activeCursorLine: number | null;
}) {
  const { files, activeFilePath, activeCursorLine } = params;

  const findFile = (rawPath: string) => {
    const norm = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    return (
      files.find((f) => f.path.toLowerCase() === norm) ??
      files.find((f) => f.path.toLowerCase().endsWith(`/${norm}`)) ??
      files.find((f) => f.path.toLowerCase().includes(norm))
    );
  };

  const runTool = (name: string, args: Record<string, unknown>): { detail: string; result: string } => {
    if (name === 'list_files') {
      const dir = typeof args.dir === 'string' ? args.dir.trim().replace(/\\/g, '/').toLowerCase() : '';
      const matched = files
        .filter((f) => !dir || f.path.toLowerCase().includes(dir))
        .slice(0, 80)
        .map((f) => `${f.path} (${f.language || 'text'}, ${f.content.split('\n').length} lines)`);
      return {
        detail: dir ? `Listing ${dir}` : `Listing ${matched.length} files`,
        result: matched.length ? matched.join('\n') : 'No matching files.',
      };
    }

    if (name === 'read_file') {
      const reqPath = typeof args.path === 'string' ? args.path : '';
      const found = findFile(reqPath);
      if (!found) {
        return { detail: `read_file(${reqPath})`, result: `File not found or excluded: ${reqPath}` };
      }
      const allLines = found.content.split('\n');
      const start = Math.max(1, Number(args.startLine) || 1);
      const maxEnd = Math.min(allLines.length, start + 139);
      const end = Math.min(maxEnd, Math.max(start, Number(args.endLine) || Math.min(allLines.length, start + 79)));
      const slice = allLines
        .slice(start - 1, end)
        .map((ln, idx) => `${String(start + idx).padStart(3, ' ')} | ${ln}`)
        .join('\n');
      return {
        detail: `Reading ${found.path} (L${start}-${end})`,
        result: `FILE: ${found.path} (lines ${start}-${end} of ${allLines.length})\n${slice}`,
      };
    }

    if (name === 'search_files') {
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
      if (!q) return { detail: 'search_files', result: 'Query is required.' };
      const hits: string[] = [];
      for (const f of files) {
        if (pathFilter && !f.path.toLowerCase().includes(pathFilter)) continue;
        const fLines = f.content.split('\n');
        for (let i = 0; i < fLines.length; i++) {
          if (fLines[i].toLowerCase().includes(q)) {
            hits.push(`${f.path}:${i + 1}: ${fLines[i].trim().slice(0, 120)}`);
            if (hits.length >= 20) break;
          }
        }
        if (hits.length >= 20) break;
      }
      return {
        detail: `Searching "${q}"`,
        result: hits.length ? hits.join('\n') : `No matches for "${q}".`,
      };
    }

    if (name === 'get_active_excerpt') {
      if (!activeFilePath) {
        return { detail: 'Reading active file', result: 'No active file is currently open.' };
      }
      const found = findFile(activeFilePath);
      if (!found) return { detail: 'Reading active file', result: `Active file unavailable: ${activeFilePath}` };
      const radius = Math.max(10, Math.min(60, Number(args.radius) || 35));
      const center = activeCursorLine || 1;
      const allLines = found.content.split('\n');
      const start = Math.max(1, center - radius);
      const end = Math.min(allLines.length, center + radius);
      const slice = allLines
        .slice(start - 1, end)
        .map((ln, idx) => `${String(start + idx).padStart(3, ' ')} | ${ln}`)
        .join('\n');
      return {
        detail: `Reading ${found.path} around L${center}`,
        result: `ACTIVE FILE: ${found.path} (cursor L${center}, showing L${start}-${end} of ${allLines.length})\n${slice}`,
      };
    }

    if (name === 'get_file_outline') {
      const reqPath = typeof args.path === 'string' ? args.path : '';
      const found = findFile(reqPath);
      if (!found) {
        return { detail: `Outline ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
      }
      const totalLines = found.content.split('\n').length;
      const outline = extractCompactOutline(found.content, found.language || '');
      return {
        detail: `Outline ${found.path}`,
        result: outline.length
          ? `OUTLINE: ${found.path} (${totalLines} lines)\n${outline.join('\n')}`
          : `OUTLINE: ${found.path} (${totalLines} lines) — no top-level symbols detected; use get_file_slice_around or read_file.`,
      };
    }

    if (name === 'get_file_slice_around') {
      const reqPath = typeof args.path === 'string' ? args.path : '';
      const found = findFile(reqPath);
      if (!found) {
        return { detail: `Slice ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
      }
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      const allLines = found.content.split('\n');
      const radius = Math.max(8, Math.min(50, Number(args.radius) || 20));
      let center = Number(args.line) || 0;
      if (!center && query) {
        const asLine = Number(query);
        if (Number.isInteger(asLine) && asLine >= 1 && asLine <= allLines.length) {
          center = asLine;
        } else {
          const qLow = query.toLowerCase();
          const hitIdx = allLines.findIndex((ln) => ln.toLowerCase().includes(qLow));
          if (hitIdx >= 0) center = hitIdx + 1;
        }
      }
      if (!center) {
        return {
          detail: `Slice ${found.path} ("${query}")`,
          result: `"${query}" not found in ${found.path} (${allLines.length} lines). Try get_file_outline first.`,
        };
      }
      const start = Math.max(1, center - radius);
      const end = Math.min(allLines.length, center + radius);
      const slice = allLines
        .slice(start - 1, end)
        .map((ln, idx) => `${String(start + idx).padStart(3, ' ')} | ${ln}`)
        .join('\n');
      return {
        detail: `Slice ${found.path} L${start}-${end}`,
        result: `FILE: ${found.path} (around L${center}, showing L${start}-${end} of ${allLines.length})\n${slice}`,
      };
    }

    if (name === 'get_symbol_usages') {
      const symbol = typeof args.symbol === 'string' ? args.symbol.trim() : '';
      const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
      if (!symbol) return { detail: 'Symbol usages', result: 'symbol is required.' };
      const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`\\b${escaped}\\b`);
      const defs: string[] = [];
      const refs: string[] = [];
      const defRe = new RegExp(
        `^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:def|class|function|interface|type|enum|const|let|var|CREATE\\s+TABLE|fn|struct)\\s+${escaped}\\b`
      );
      for (const f of files) {
        if (pathFilter && !f.path.toLowerCase().includes(pathFilter)) continue;
        const lines = f.content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          const ln = lines[i];
          if (!re.test(ln)) continue;
          const entry = `${f.path}:${i + 1}: ${ln.trim().slice(0, 110)}`;
          if (defRe.test(ln) && defs.length < 6) defs.push(`[def] ${entry}`);
          else if (refs.length < 16) refs.push(`[ref] ${entry}`);
          if (defs.length >= 6 && refs.length >= 16) break;
        }
        if (defs.length >= 6 && refs.length >= 16) break;
      }
      const combined = [...defs, ...refs];
      return {
        detail: `Usages of ${symbol}`,
        result: combined.length ? combined.join('\n') : `No exact word usages found for "${symbol}".`,
      };
    }

    if (name === 'get_file_diagnostics') {
      const reqPath = typeof args.path === 'string' ? args.path : activeFilePath || '';
      const found = findFile(reqPath);
      if (!found) {
        return { detail: `Diagnose ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
      }
      const issues = runLightweightDiagnostics(found.content, found.language || '');
      return {
        detail: `Diagnostics ${found.path}`,
        result: issues.length
          ? `DIAGNOSTICS: ${found.path} (${issues.length} item${issues.length === 1 ? '' : 's'})\n${issues.join('\n')}`
          : `DIAGNOSTICS: ${found.path} — no quick static issues detected.`,
      };
    }

    if (name === 'search_brain') {
      const q = typeof args.query === 'string' ? args.query.trim() : '';
      if (!q) return { detail: 'search_brain', result: 'Query is required.' };
      const limit = Math.max(1, Math.min(6, Number(args.limit) || 3));
      const hits = searchBrainFts(q, limit);
      if (hits.length === 0) {
        return { detail: `Searching /brain "${q}"`, result: `No /brain documentation matches for "${q}".` };
      }
      return {
        detail: `Searching /brain "${q}"`,
        result: hits
          .map((h) => `### ${h.title} (${h.relPath})\n${h.snippet || h.content.slice(0, 650)}`)
          .join('\n\n'),
      };
    }

    const extra = runExtraWorkspaceTool(files, name, args);
    if (extra) return extra;

    return { detail: name, result: `Unknown tool: ${name}` };
  };

  const openAiToolDefs = [
    {
      type: 'function',
      function: {
        name: 'get_file_outline',
        description: 'Return compact list of functions, classes, headings, or SQL tables with line numbers (lowest-token way to inspect a file).',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Relative workspace file path' } },
          required: ['path'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_file_slice_around',
        description: 'Jump directly to a function name, keyword, or line number in a file and return a tight window around it.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Relative workspace file path' },
            query: { type: 'string', description: 'Function/symbol name, keyword, or 1-based line number' },
            radius: { type: 'number', description: 'Lines above/below match (default 20, max 50)' },
          },
          required: ['path', 'query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_symbol_usages',
        description: 'Find definitions and references of an exact identifier across the workspace (compact, max 22 hits).',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string', description: 'Exact identifier name' },
            pathFilter: { type: 'string', description: 'Optional path filter' },
          },
          required: ['symbol'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_file_diagnostics',
        description: 'Run fast static checks (syntax balance, common Python/JS/SQL pitfalls, TODO/FIXME notes) on a file without reading the whole file.',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string', description: 'File path (defaults to active file)' } },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'list_files',
        description: 'List accessible workspace file paths and line counts.',
        parameters: {
          type: 'object',
          properties: { dir: { type: 'string', description: 'Optional path substring filter' } },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'read_file',
        description: 'Read a line slice of a workspace file (max 140 lines per call).',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Relative workspace file path' },
            startLine: { type: 'number', description: '1-based start line (default 1)' },
            endLine: { type: 'number', description: '1-based end line (default startLine+79)' },
          },
          required: ['path'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'search_files',
        description: 'Search across workspace files for a keyword or symbol (max 20 hits).',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search text' },
            pathFilter: { type: 'string', description: 'Optional file path filter' },
          },
          required: ['query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_active_excerpt',
        description: 'Read lines around the user cursor in the currently open file.',
        parameters: {
          type: 'object',
          properties: { radius: { type: 'number', description: 'Lines above/below cursor (default 35)' } },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'search_brain',
        description:
          'Full-text (SQLite FTS5) search over MF IDE /brain documentation (init.lua, Neovim commands, Mason LSP, shortcuts, splits, databases, sessions).',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Keywords to search in /brain docs' },
            limit: { type: 'number', description: 'Max doc excerpts to return (default 3)' },
          },
          required: ['query'],
        },
      },
    },
    ...EXTRA_OPEN_AI_TOOL_DEFS,
  ];

  const makeVercelTools = (onToolCall?: (name: string, detail: string) => void) => ({
    get_file_outline: tool({
      description: 'Compact list of classes, functions, headings, or SQL tables with line numbers (lowest-token inspection).',
      inputSchema: jsonSchema<{ path: string }>({
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      }),
      execute: async (args) => {
        const out = runTool('get_file_outline', args as Record<string, unknown>);
        onToolCall?.('get_file_outline', out.detail);
        return out.result;
      },
    }),
    get_file_slice_around: tool({
      description: 'Read a tight line window around a function, symbol, keyword, or line number in a file.',
      inputSchema: jsonSchema<{ path: string; query: string; radius?: number }>({
        type: 'object',
        properties: {
          path: { type: 'string' },
          query: { type: 'string' },
          radius: { type: 'number' },
        },
        required: ['path', 'query'],
      }),
      execute: async (args) => {
        const out = runTool('get_file_slice_around', args as Record<string, unknown>);
        onToolCall?.('get_file_slice_around', out.detail);
        return out.result;
      },
    }),
    get_symbol_usages: tool({
      description: 'Find definitions and references of an exact identifier across the workspace.',
      inputSchema: jsonSchema<{ symbol: string; pathFilter?: string }>({
        type: 'object',
        properties: {
          symbol: { type: 'string' },
          pathFilter: { type: 'string' },
        },
        required: ['symbol'],
      }),
      execute: async (args) => {
        const out = runTool('get_symbol_usages', args as Record<string, unknown>);
        onToolCall?.('get_symbol_usages', out.detail);
        return out.result;
      },
    }),
    get_file_diagnostics: tool({
      description: 'Quick static scan for syntax balance, common Python/JS/SQL bugs, and TODO/FIXME notes.',
      inputSchema: jsonSchema<{ path?: string }>({
        type: 'object',
        properties: { path: { type: 'string' } },
      }),
      execute: async (args) => {
        const out = runTool('get_file_diagnostics', args as Record<string, unknown>);
        onToolCall?.('get_file_diagnostics', out.detail);
        return out.result;
      },
    }),
    list_files: tool({
      description: 'List accessible workspace file paths and line counts.',
      inputSchema: jsonSchema<{ dir?: string }>({
        type: 'object',
        properties: { dir: { type: 'string' } },
      }),
      execute: async (args) => {
        const out = runTool('list_files', args as Record<string, unknown>);
        onToolCall?.('list_files', out.detail);
        return out.result;
      },
    }),
    read_file: tool({
      description: 'Read a specific line slice of a workspace file (max 140 lines).',
      inputSchema: jsonSchema<{ path: string; startLine?: number; endLine?: number }>({
        type: 'object',
        properties: {
          path: { type: 'string' },
          startLine: { type: 'number' },
          endLine: { type: 'number' },
        },
        required: ['path'],
      }),
      execute: async (args) => {
        const out = runTool('read_file', args as Record<string, unknown>);
        onToolCall?.('read_file', out.detail);
        return out.result;
      },
    }),
    search_files: tool({
      description: 'Search workspace files for matching lines (max 20 hits).',
      inputSchema: jsonSchema<{ query: string; pathFilter?: string }>({
        type: 'object',
        properties: {
          query: { type: 'string' },
          pathFilter: { type: 'string' },
        },
        required: ['query'],
      }),
      execute: async (args) => {
        const out = runTool('search_files', args as Record<string, unknown>);
        onToolCall?.('search_files', out.detail);
        return out.result;
      },
    }),
    get_active_excerpt: tool({
      description: 'Read lines around the cursor in the currently open file.',
      inputSchema: jsonSchema<{ radius?: number }>({
        type: 'object',
        properties: { radius: { type: 'number' } },
      }),
      execute: async (args) => {
        const out = runTool('get_active_excerpt', args as Record<string, unknown>);
        onToolCall?.('get_active_excerpt', out.detail);
        return out.result;
      },
    }),
    search_brain: tool({
      description:
        'Full-text (SQLite FTS5) search over MF IDE /brain documentation covering every IDE feature, setting, Neovim command, Mason LSP, shortcut, and workflow.',
      inputSchema: jsonSchema<{ query: string; limit?: number }>({
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: 'number' },
        },
        required: ['query'],
      }),
      execute: async (args) => {
        try {
          const out = runTool('search_brain', args as Record<string, unknown>);
          onToolCall?.('search_brain', out.detail);
          return out.result;
        } catch (err) {
          return `Tool error: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),
    get_file_imports: tool({
      description: 'List imports, requires, exports, and reverse dependents for a file across the workspace.',
      inputSchema: jsonSchema<{ path: string }>({
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      }),
      execute: async (args) => {
        try {
          const out = runTool('get_file_imports', args as Record<string, unknown>);
          onToolCall?.('get_file_imports', out.detail);
          return out.result;
        } catch (err) {
          return `Tool error: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),
    find_todos_and_hotspots: tool({
      description: 'Scan workspace files for TODO/FIXME/HACK/BUG notes, large files, empty catches, bare except clauses, SELECT *, and unsafe dynamic sinks.',
      inputSchema: jsonSchema<{ pathFilter?: string }>({
        type: 'object',
        properties: { pathFilter: { type: 'string' } },
      }),
      execute: async (args) => {
        try {
          const out = runTool('find_todos_and_hotspots', args as Record<string, unknown>);
          onToolCall?.('find_todos_and_hotspots', out.detail);
          return out.result;
        } catch (err) {
          return `Tool error: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),
    get_sql_schema_summary: tool({
      description: 'Summarize SQL CREATE TABLE / VIEW / INDEX definitions across workspace SQL files.',
      inputSchema: jsonSchema<{ pathFilter?: string }>({
        type: 'object',
        properties: { pathFilter: { type: 'string' } },
      }),
      execute: async (args) => {
        try {
          const out = runTool('get_sql_schema_summary', args as Record<string, unknown>);
          onToolCall?.('get_sql_schema_summary', out.detail);
          return out.result;
        } catch (err) {
          return `Tool error: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),
    compare_files: tool({
      description: 'Compare two workspace files line-by-line and return compact added/removed hunks.',
      inputSchema: jsonSchema<{ pathA: string; pathB: string }>({
        type: 'object',
        properties: {
          pathA: { type: 'string' },
          pathB: { type: 'string' },
        },
        required: ['pathA', 'pathB'],
      }),
      execute: async (args) => {
        try {
          const out = runTool('compare_files', args as Record<string, unknown>);
          onToolCall?.('compare_files', out.detail);
          return out.result;
        } catch (err) {
          return `Tool error: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),
    suggest_code_change: tool({
      description: 'Format a structured, non-destructive code suggestion block (with file, line range, rationale, before, after) rendered as an interactive diff card.',
      inputSchema: jsonSchema<{
        file: string;
        startLine?: number;
        endLine?: number;
        title: string;
        rationale: string;
        before?: string;
        after: string;
        language?: string;
      }>({
        type: 'object',
        properties: {
          file: { type: 'string' },
          startLine: { type: 'number' },
          endLine: { type: 'number' },
          title: { type: 'string' },
          rationale: { type: 'string' },
          before: { type: 'string' },
          after: { type: 'string' },
          language: { type: 'string' },
        },
        required: ['file', 'title', 'rationale', 'after'],
      }),
      execute: async (args) => {
        try {
          const out = runTool('suggest_code_change', args as Record<string, unknown>);
          onToolCall?.('suggest_code_change', out.detail);
          return out.result;
        } catch (err) {
          return `Tool error: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),
  });

  return { runTool, openAiToolDefs, makeVercelTools };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware());
  app.use('/api', createApiRateLimiter());
  app.use(express.json({ limit: '4mb' }));
  app.use(jsonBodyErrorHandler);

  // Bounded in-memory cache so clients sending delta projectFiles only transmit modified contents
  const deltaFileCache = new Map<string, { content: string; language: string; hash: string; touchedAt: number }>();
  const MAX_DELTA_CACHE_ENTRIES = 400;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'mindforge-web' });
  });

  // Real Local Filesystem Workspace Endpoints
  const FS_SKIP_DIRS = new Set(['node_modules', '.git', 'target', 'dist', '.next', '__pycache__', '.venv']);

  async function scanDirRecursive(
    root: string,
    current: string,
    out: Array<{ path: string; name: string; isDir: boolean; content: string | null }>,
    maxEntries = 500
  ) {
    if (out.length >= maxEntries) return;
    const items = await fs.readdir(current, { withFileTypes: true });
    for (const item of items) {
      if (out.length >= maxEntries) break;
      const full = path.join(current, item.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (item.isDirectory()) {
        if (FS_SKIP_DIRS.has(item.name)) continue;
        out.push({ path: rel, name: item.name, isDir: true, content: null });
        await scanDirRecursive(root, full, out, maxEntries);
      } else if (item.isFile()) {
        try {
          const stat = await fs.stat(full);
          const lowerName = item.name.toLowerCase();
          const isBinaryOrLock =
            lowerName === 'package-lock.json' ||
            lowerName === 'cargo.lock' ||
            lowerName === 'pnpm-lock.yaml' ||
            lowerName === 'yarn.lock' ||
            /\.(png|jpe?g|gif|ico|icns|webp|bmp|woff2?|ttf|otf|pdf|zip|gz|tar|7z|exe|dll|so|dylib|rlib|wasm|sqlite|db|map|mp3|mp4|wav|avi)$/i.test(
              lowerName
            );
          if (!isBinaryOrLock && stat.size <= 256 * 1024) {
            const rawContent = await fs.readFile(full, 'utf-8');
            const content = rawContent.includes('\r') ? rawContent.replace(/\r\n?/g, '\n') : rawContent;
            out.push({ path: rel, name: item.name, isDir: false, content });
          } else {
            out.push({ path: rel, name: item.name, isDir: false, content: null });
          }
        } catch {
          out.push({ path: rel, name: item.name, isDir: false, content: null });
        }
      }
    }
  }

  app.get('/api/fs/info', (_req, res) => {
    const homeDir = os.homedir();
    const defaultProjectsDir = path.join(homeDir, 'Documents', 'MindForgeProjects');
    res.json({ homeDir, defaultProjectsDir, cwd: process.cwd() });
  });

  app.post('/api/fs/pick-folder', async (_req, res) => {
    try {
      if (process.platform === 'win32') {
        const script = [
          'Add-Type -AssemblyName System.Windows.Forms',
          '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
          "$dlg.Description = 'Choose a project folder for MindForge IDE'",
          '$dlg.ShowNewFolderButton = $true',
          'if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }',
        ].join('; ');
        const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-STA', '-Command', script], {
          timeout: 120000,
        });
        res.json({ path: stdout.trim() || null });
        return;
      }
      if (process.platform === 'darwin') {
        const { stdout } = await execFileAsync('osascript', [
          '-e',
          'POSIX path of (choose folder with prompt "Choose a project folder for MindForge IDE")',
        ]);
        res.json({ path: stdout.trim() || null });
        return;
      }
      const { stdout } = await execFileAsync('zenity', ['--file-selection', '--directory']);
      res.json({ path: stdout.trim() || null });
    } catch {
      res.json({ path: null });
    }
  });

  // Path confinement helpers to prevent arbitrary filesystem reads/writes outside allowed workspace roots
  const BLOCKED_SYSTEM_PREFIXES =
    process.platform === 'win32'
      ? ['C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)']
      : ['/etc', '/proc', '/sys', '/dev', '/boot', '/bin', '/sbin', '/usr', '/lib', '/lib64', '/var/run', '/root'];

  const getAllowedBaseRoots = (extraRoot?: string): string[] => {
    const home = os.homedir();
    const roots = [
      path.resolve(process.cwd()),
      path.resolve(path.join(home, 'Documents', 'MindForgeProjects')),
      path.resolve(path.join(home, '.mindforge')),
      path.resolve(os.tmpdir()),
    ];
    if (extraRoot && extraRoot.trim() && !extraRoot.includes('\0')) {
      const resolvedExtra = path.resolve(extraRoot.trim());
      if (!isBlockedSystemPath(resolvedExtra)) {
        roots.unshift(resolvedExtra);
      }
    }
    return Array.from(new Set(roots));
  };

  const isBlockedSystemPath = (absPath: string): boolean => {
    const norm = process.platform === 'win32' ? absPath.toLowerCase() : absPath;
    if (norm === path.parse(norm).root) return true;
    for (const prefix of BLOCKED_SYSTEM_PREFIXES) {
      const pNorm = process.platform === 'win32' ? prefix.toLowerCase() : prefix;
      if (norm === pNorm || norm.startsWith(pNorm + path.sep)) return true;
    }
    return false;
  };

  const isPathInsideRoot = (candidate: string, root: string): boolean => {
    const c = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
    const r = process.platform === 'win32' ? root.toLowerCase() : root;
    const withSep = r.endsWith(path.sep) ? r : r + path.sep;
    return c === r || c.startsWith(withSep);
  };

  const resolveConfinedPath = async (
    rawPath: string,
    opts?: { allowRoot?: boolean; rootHint?: string; allowedRoots?: string[] }
  ): Promise<{ ok: true; path: string } | { ok: false; status: number; error: string }> => {
    const trimmed = rawPath.trim();
    if (!trimmed || trimmed.includes('\0')) {
      return { ok: false, status: 400, error: 'A valid file path is required.' };
    }
    const baseRoots = opts?.allowedRoots ?? getAllowedBaseRoots(opts?.rootHint);
    const resolved = path.isAbsolute(trimmed)
      ? path.resolve(trimmed)
      : path.resolve(opts?.rootHint ? path.resolve(opts.rootHint) : process.cwd(), trimmed);

    if (isBlockedSystemPath(resolved)) {
      return { ok: false, status: 403, error: 'Access to protected system folders is blocked.' };
    }
    const matchedRoot = baseRoots.find((r) => isPathInsideRoot(resolved, r));
    if (!matchedRoot) {
      return { ok: false, status: 403, error: 'Path is outside allowed workspace directories.' };
    }
    if (!opts?.allowRoot && resolved === matchedRoot) {
      return { ok: false, status: 403, error: 'Refusing destructive action on a root directory.' };
    }

    // Resolve symlinks on target (or nearest existing parent) to block symlink escapes
    let checkTarget = resolved;
    for (let i = 0; i < 8; i++) {
      try {
        const real = await fs.realpath(checkTarget);
        const realRoot = await fs.realpath(matchedRoot).catch(() => matchedRoot);
        if (isBlockedSystemPath(real) || !isPathInsideRoot(real, realRoot)) {
          return { ok: false, status: 403, error: 'Symlink target resolves outside allowed directories.' };
        }
        break;
      } catch {
        const parent = path.dirname(checkTarget);
        if (parent === checkTarget) break;
        checkTarget = parent;
      }
    }

    return { ok: true, path: resolved };
  };

  const isValidPythonBin = (bin: string): boolean => {
    if (!bin || bin.includes('\0')) return false;
    const base = path.basename(bin).toLowerCase();
    return /^python(\d+(\.\d+)*)?(\.exe)?$/.test(base) || /^py(\.exe)?$/.test(base);
  };

  const fetchWithSafeRedirects = async (
    initialUrl: string,
    allowedHostTest: (hostname: string) => boolean,
    maxBytes: number,
    timeoutMs = 20000,
    maxHops = 4
  ): Promise<{ ok: true; status: number; contentType: string; buffer: Buffer } | { ok: false; status: number; error: string }> => {
    let current = initialUrl;
    for (let hop = 0; hop <= maxHops; hop++) {
      let parsed: URL;
      try {
        parsed = new URL(current);
      } catch {
        return { ok: false, status: 400, error: 'Invalid URL.' };
      }
      if (parsed.protocol !== 'https:' || !allowedHostTest(parsed.hostname.toLowerCase())) {
        return { ok: false, status: 403, error: `Blocked request host: ${parsed.hostname}` };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      let resp: Response;
      try {
        resp = await fetch(parsed.toString(), { redirect: 'manual', signal: ctrl.signal });
      } finally {
        clearTimeout(timer);
      }
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc || hop === maxHops) {
          return { ok: false, status: 502, error: 'Too many or invalid redirects.' };
        }
        current = new URL(loc, parsed).toString();
        continue;
      }
      const cl = Number(resp.headers.get('content-length') || 0);
      if (cl > maxBytes) {
        return { ok: false, status: 413, error: 'Remote file exceeds allowed size limit.' };
      }
      if (!resp.ok) {
        return { ok: false, status: resp.status, error: `Upstream HTTP ${resp.status}` };
      }
      const reader = resp.body?.getReader();
      if (!reader) {
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length > maxBytes) return { ok: false, status: 413, error: 'Remote file exceeds allowed size limit.' };
        return {
          ok: true,
          status: resp.status,
          contentType: resp.headers.get('content-type') || 'application/octet-stream',
          buffer: buf,
        };
      }
      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, status: 413, error: 'Remote file exceeds allowed size limit.' };
        }
        chunks.push(Buffer.from(value));
      }
      return {
        ok: true,
        status: resp.status,
        contentType: resp.headers.get('content-type') || 'application/octet-stream',
        buffer: Buffer.concat(chunks),
      };
    }
    return { ok: false, status: 502, error: 'Redirect limit reached.' };
  };

  app.post('/api/fs/read-dir', async (req, res) => {
    try {
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : '';
      const check = await resolveConfinedPath(rawRoot, { allowRoot: true, rootHint: rawRoot });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      const rootPath = check.path;
      await fs.mkdir(rootPath, { recursive: true });
      const entries: Array<{ path: string; name: string; isDir: boolean; content: string | null }> = [];
      await scanDirRecursive(rootPath, rootPath, entries, 2000);
      res.json({ entries });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed reading directory' });
    }
  });

  app.post('/api/fs/read-file', async (req, res) => {
    try {
      const rawPath = typeof req.body?.filePath === 'string' ? req.body.filePath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : '';
      if (!rawPath || rawPath.includes('\0')) {
        res.status(400).json({ error: 'Valid filePath is required' });
        return;
      }
      const rootDir = rawRoot ? path.resolve(rawRoot) : path.resolve(process.cwd());
      const resolved = path.isAbsolute(rawPath)
        ? path.resolve(rawPath)
        : path.resolve(rootDir, rawPath);
      const relCheck = path.relative(rootDir, resolved);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        res.status(403).json({ error: 'Access outside workspace root is denied' });
        return;
      }
      const stat = await fs.stat(resolved);
      if (!stat.isFile()) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      if (stat.size > 512 * 1024) {
        res.status(413).json({ error: 'File exceeds 512 KB limit' });
        return;
      }
      const content = await fs.readFile(resolved, 'utf-8');
      res.json({ path: resolved, content });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Failed reading file' });
    }
  });

  const RAW_IMAGE_MIME: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.icns': 'image/icns',
    '.bmp': 'image/bmp',
    '.avif': 'image/avif',
  };

  app.get('/api/fs/raw', async (req, res) => {
    try {
      const rawRel = typeof req.query.path === 'string' ? req.query.path.trim() : '';
      const rawRoot = typeof req.query.root === 'string' ? req.query.root.trim() : '';
      if (!rawRel) {
        res.status(400).json({ error: 'path is required' });
        return;
      }
      const cleanRel = rawRel.replace(/\\/g, '/').replace(/^\/+/, '');
      if (cleanRel.includes('\0') || cleanRel.split('/').includes('..')) {
        res.status(400).json({ error: 'Invalid path' });
        return;
      }
      const ext = path.extname(cleanRel).toLowerCase();
      const mime = RAW_IMAGE_MIME[ext];
      if (!mime) {
        res.status(415).json({ error: 'Unsupported media type' });
        return;
      }
      const candidateRoots = rawRoot
        ? [path.resolve(rawRoot), path.resolve(process.cwd())]
        : [path.resolve(process.cwd())];

      let resolvedFile: string | null = null;
      for (const root of candidateRoots) {
        const target = path.resolve(root, cleanRel);
        const relCheck = path.relative(root, target);
        if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) continue;
        const ok = await fs.stat(target).then((s) => s.isFile()).catch(() => false);
        if (ok) {
          resolvedFile = target;
          break;
        }
      }
      // Also support public/<rel> fallback if file lives under /public
      if (!resolvedFile && !cleanRel.startsWith('public/')) {
        const pubRoot = path.resolve(process.cwd(), 'public');
        const pubTarget = path.resolve(pubRoot, cleanRel);
        const relCheck = path.relative(pubRoot, pubTarget);
        if (!relCheck.startsWith('..') && !path.isAbsolute(relCheck)) {
          const ok = await fs.stat(pubTarget).then((s) => s.isFile()).catch(() => false);
          if (ok) resolvedFile = pubTarget;
        }
      }

      if (!resolvedFile) {
        res.status(404).json({ error: 'Image not found' });
        return;
      }
      const buf = await fs.readFile(resolvedFile);
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=30');
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed reading image' });
    }
  });

  app.post('/api/fs/write-file', async (req, res) => {
    try {
      const rawPath = typeof req.body?.filePath === 'string' ? req.body.filePath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      const check = await resolveConfinedPath(rawPath, { rootHint: rawRoot });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      await fs.mkdir(path.dirname(check.path), { recursive: true });
      await fs.writeFile(check.path, content, 'utf-8');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed writing file' });
    }
  });

  app.post('/api/fs/mkdir', async (req, res) => {
    try {
      const rawPath = typeof req.body?.dirPath === 'string' ? req.body.dirPath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const check = await resolveConfinedPath(rawPath, { rootHint: rawRoot });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      await fs.mkdir(check.path, { recursive: true });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed creating directory' });
    }
  });

  app.post('/api/fs/rename', async (req, res) => {
    try {
      const fromRaw = typeof req.body?.fromPath === 'string' ? req.body.fromPath.trim() : '';
      const toRaw = typeof req.body?.toPath === 'string' ? req.body.toPath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const [fromCheck, toCheck] = await Promise.all([
        resolveConfinedPath(fromRaw, { rootHint: rawRoot }),
        resolveConfinedPath(toRaw, { rootHint: rawRoot }),
      ]);
      if (!fromCheck.ok) {
        res.status(fromCheck.status).json({ error: fromCheck.error });
        return;
      }
      if (!toCheck.ok) {
        res.status(toCheck.status).json({ error: toCheck.error });
        return;
      }
      await fs.mkdir(path.dirname(toCheck.path), { recursive: true });
      await fs.rename(fromCheck.path, toCheck.path);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed renaming path' });
    }
  });

  app.post('/api/fs/delete', async (req, res) => {
    try {
      const rawPath = typeof req.body?.targetPath === 'string' ? req.body.targetPath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const check = await resolveConfinedPath(rawPath, { rootHint: rawRoot, allowRoot: false });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      await fs.rm(check.path, { recursive: true, force: true });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed deleting path' });
    }
  });

  // Real Conda / venv / system Python Environment Detection & Runner
  const findPyExeInDir = async (dir: string): Promise<string | null> => {
    const candidates =
      process.platform === 'win32'
        ? [path.join(dir, 'python.exe'), path.join(dir, 'Scripts', 'python.exe')]
        : [path.join(dir, 'bin', 'python3'), path.join(dir, 'bin', 'python')];
    for (const c of candidates) {
      try {
        await fs.access(c);
        return c;
      } catch {
        // continue
      }
    }
    return null;
  };

  const probePyVer = async (exe: string): Promise<string | null> => {
    try {
      const { stdout, stderr } = await execFileAsync(exe, ['--version'], { timeout: 4000 });
      return (stdout || stderr).trim() || null;
    } catch {
      return null;
    }
  };

  // ── Persistent High-Speed Bash Terminal Session Engine ───────────────────────────
  interface PendingTermTask {
    token: string;
    command: string;
    startedAt: number;
    onData: (stream: 'stdout' | 'stderr', chunk: string) => void;
    onDone: (info: { exitCode: number; cwd: string; gitBranch: string; elapsedMs: number }) => void;
    timer: ReturnType<typeof setTimeout>;
  }

  interface PersistentShellSession {
    id: string;
    proc: ChildProcess;
    cwd: string;
    shellPath: string;
    shellLabel: string;
    profileLoaded: boolean;
    profileFiles: string[];
    stdoutBuf: string;
    active: PendingTermTask | null;
    queue: PendingTermTask[];
    lastUsed: number;
    alive: boolean;
  }

  const persistentShells = new Map<string, PersistentShellSession>();
  let cachedBashInfo: { path: string; label: string; isWindowsGitBash: boolean } | null = null;
  let cachedOhMyPosh: boolean | null = null;

  const detectBashShell = async (): Promise<{ path: string; label: string; isWindowsGitBash: boolean }> => {
    if (cachedBashInfo) return cachedBashInfo;
    if (process.platform === 'win32') {
      const candidates = [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
        path.join(process.env.USERPROFILE || '', 'scoop', 'apps', 'git', 'current', 'bin', 'bash.exe'),
      ];
      for (const c of candidates) {
        if (!c) continue;
        const ok = await fs.access(c).then(() => true).catch(() => false);
        if (ok) {
          cachedBashInfo = { path: c, label: 'MINGW64', isWindowsGitBash: true };
          return cachedBashInfo;
        }
      }
      try {
        const { stdout } = await execFileAsync('where', ['bash.exe'], { timeout: 2000 });
        const found = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        if (found) {
          cachedBashInfo = { path: found, label: 'bash', isWindowsGitBash: found.toLowerCase().includes('git') };
          return cachedBashInfo;
        }
      } catch {
        // fallback below
      }
      cachedBashInfo = { path: 'cmd.exe', label: 'cmd', isWindowsGitBash: false };
      return cachedBashInfo;
    }

    const unixCandidates = process.platform === 'darwin'
      ? ['/opt/homebrew/bin/bash', '/usr/local/bin/bash', '/bin/bash', '/bin/zsh', '/bin/sh']
      : ['/usr/bin/bash', '/bin/bash', '/bin/sh'];
    for (const c of unixCandidates) {
      const ok = await fs.access(c).then(() => true).catch(() => false);
      if (ok) {
        const label = path.basename(c);
        cachedBashInfo = { path: c, label, isWindowsGitBash: false };
        return cachedBashInfo;
      }
    }
    cachedBashInfo = { path: '/bin/sh', label: 'sh', isWindowsGitBash: false };
    return cachedBashInfo;
  };

  const detectProfileFiles = async (): Promise<string[]> => {
    const homeDir = os.homedir();
    const candidates = ['.bash_profile', '.bashrc', '.profile'];
    const found: string[] = [];
    for (const name of candidates) {
      const full = path.join(homeDir, name);
      const ok = await fs.access(full).then(() => true).catch(() => false);
      if (ok) found.push(full);
    }
    return found;
  };

  // Sub-millisecond .git/HEAD reader — avoids spawning a `git` subprocess on every terminal command!
  const readGitBranchFast = (startDir: string): string => {
    try {
      let dir = startDir;
      for (let i = 0; i < 8; i++) {
        const headPath = path.join(dir, '.git', 'HEAD');
        if (fsSync.existsSync(headPath)) {
          const raw = fsSync.readFileSync(headPath, 'utf8').trim();
          if (raw.startsWith('ref: refs/heads/')) {
            return raw.slice('ref: refs/heads/'.length).trim();
          }
          if (/^[0-9a-f]{7,40}$/i.test(raw)) {
            return raw.slice(0, 7);
          }
          return '';
        }
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    } catch {
      // ignore missing/unreadable git metadata
    }
    return '';
  };

  const flushShellQueue = (session: PersistentShellSession) => {
    if (!session.alive || session.active || session.queue.length === 0) return;
    const task = session.queue.shift()!;
    session.active = task;
    session.lastUsed = Date.now();
    // Ultra-fast sentinel wrapper: zero subshell forks (git branch is read directly from .git/HEAD in Node!)
    const sentinel = `__MF_END_${task.token}__`;
    const wrapped =
      `{\n${task.command}\n}\n` +
      `__mf_ec=$?\n` +
      `printf '\\n${sentinel}:%d:%s\\n' "$__mf_ec" "$PWD"\n`;
    try {
      session.proc.stdin?.write(wrapped);
    } catch {
      clearTimeout(task.timer);
      session.active = null;
      task.onDone({ exitCode: 1, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - task.startedAt });
      flushShellQueue(session);
    }
  };

  const getOrCreateShellSession = async (
    sessionId: string,
    requestedCwd?: string
  ): Promise<PersistentShellSession> => {
    const existing = persistentShells.get(sessionId);
    if (existing && existing.alive && !existing.proc.killed) {
      existing.lastUsed = Date.now();
      return existing;
    }
    if (existing) {
      try { existing.proc.kill(); } catch { /* ignore */ }
      persistentShells.delete(sessionId);
    }

    const shellInfo = await detectBashShell();
    const profileFiles = await detectProfileFiles();
    let startCwd = process.cwd();
    if (requestedCwd && requestedCwd.trim()) {
      const ok = await fs.access(requestedCwd.trim()).then(() => true).catch(() => false);
      if (ok) startCwd = requestedCwd.trim();
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TERM: 'xterm-256color',
      CLICOLOR: '1',
      FORCE_COLOR: '1',
      PYTHONUNBUFFERED: '1',
      GIT_PAGER: 'cat',
      PAGER: 'cat',
      HISTSIZE: '2000',
      ...(shellInfo.isWindowsGitBash ? { MSYSTEM: 'MINGW64' } : {}),
    };

    // Launch a single long-lived shell with profile sourced ONCE on startup for instant subsequent commands
    const lowerShellPath = shellInfo.path.toLowerCase();
    const isBashShell = lowerShellPath.includes('bash');
    const isZshShell = lowerShellPath.includes('zsh');
    const shellArgs = isBashShell
      ? ['--noprofile', '--norc']
      : isZshShell
        ? ['-f']
        : [];
    const proc = spawn(shellInfo.path, shellArgs, {
      cwd: startCwd,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });

    const session: PersistentShellSession = {
      id: sessionId,
      proc,
      cwd: startCwd,
      shellPath: shellInfo.path,
      shellLabel: shellInfo.label,
      profileLoaded: profileFiles.length > 0,
      profileFiles,
      stdoutBuf: '',
      active: null,
      queue: [],
      lastUsed: Date.now(),
      alive: true,
    };

    proc.on('error', () => {
      session.alive = false;
      if (session.active) {
        const t = session.active;
        session.active = null;
        clearTimeout(t.timer);
        t.onDone({ exitCode: 127, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - t.startedAt });
      }
      while (session.queue.length > 0) {
        const q = session.queue.shift()!;
        clearTimeout(q.timer);
        q.onDone({ exitCode: 127, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - q.startedAt });
      }
      persistentShells.delete(sessionId);
    });

    // Instant non-blocking shell init: skip slow interactive .bashrc hooks (nvm/conda/prompt) that stall first command
    if (isBashShell) {
      const initCmds = [
        'shopt -s expand_aliases 2>/dev/null || true',
        'export LS_COLORS="${LS_COLORS:-di=1;34:ln=1;36:so=1;35:pi=33:ex=1;32}"',
        "alias ls='ls --color=auto' 2>/dev/null || true",
        "alias grep='grep --color=auto' 2>/dev/null || true",
        "alias ll='ls -la --color=auto' 2>/dev/null || true",
        "alias la='ls -A --color=auto' 2>/dev/null || true",
      ].join('\n') + '\n';
      try {
        proc.stdin?.write(initCmds);
      } catch {
        // ignore init failure
      }
    }

    proc.stdout?.on('data', (chunk: Buffer) => {
      const task = session.active;
      if (!task) return;
      const text = chunk.toString('utf8');
      session.stdoutBuf += text;
      const sentinel = `__MF_END_${task.token}__`;
      const marker = `${sentinel}:`;
      const idx = session.stdoutBuf.indexOf(marker);
      if (idx === -1) {
        // Immediately flush all output except a possible split sentinel marker at the tail
        const prefixIdx = session.stdoutBuf.lastIndexOf('__MF_');
        if (prefixIdx === -1) {
          // Handle tiny trailing partial prefix like "__M"
          let hold = 0;
          for (const tail of ['__MF', '__M', '__', '_']) {
            if (session.stdoutBuf.endsWith(tail)) {
              hold = tail.length;
              break;
            }
          }
          const safeLen = session.stdoutBuf.length - hold;
          if (safeLen > 0) {
            const emit = session.stdoutBuf.slice(0, safeLen);
            session.stdoutBuf = session.stdoutBuf.slice(safeLen);
            task.onData('stdout', emit);
          }
        } else if (prefixIdx > 0) {
          const emit = session.stdoutBuf.slice(0, prefixIdx);
          session.stdoutBuf = session.stdoutBuf.slice(prefixIdx);
          task.onData('stdout', emit);
        }
        return;
      }

      // Wait for trailing newline completing sentinel payload
      const endLineIdx = session.stdoutBuf.indexOf('\n', idx);
      if (endLineIdx === -1) return;

      const beforeRaw = session.stdoutBuf.slice(0, idx);
      const beforeClean = beforeRaw.endsWith('\n') ? beforeRaw.slice(0, -1) : beforeRaw;
      if (beforeClean) {
        task.onData('stdout', beforeClean);
      }
      const metaLine = session.stdoutBuf.slice(idx + marker.length, endLineIdx).trim();
      session.stdoutBuf = session.stdoutBuf.slice(endLineIdx + 1);

      const firstColon = metaLine.indexOf(':');
      const exitCode = firstColon >= 0 ? Number(metaLine.slice(0, firstColon)) || 0 : 0;
      const nextCwd =
        firstColon >= 0 ? metaLine.slice(firstColon + 1).trim() || session.cwd : session.cwd;
      session.cwd = nextCwd;
      const gitBranch = readGitBranchFast(nextCwd);

      clearTimeout(task.timer);
      session.active = null;
      task.onDone({ exitCode, cwd: nextCwd, gitBranch, elapsedMs: Date.now() - task.startedAt });
      flushShellQueue(session);
    });

    proc.stderr?.on('data', (chunk: Buffer) => {
      const task = session.active;
      if (!task) return;
      task.onData('stderr', chunk.toString('utf8'));
    });

    proc.on('exit', () => {
      session.alive = false;
      if (session.active) {
        const t = session.active;
        session.active = null;
        clearTimeout(t.timer);
        t.onDone({ exitCode: 130, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - t.startedAt });
      }
      while (session.queue.length > 0) {
        const q = session.queue.shift()!;
        clearTimeout(q.timer);
        q.onDone({ exitCode: 130, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - q.startedAt });
      }
      persistentShells.delete(sessionId);
    });

    persistentShells.set(sessionId, session);
    return session;
  };

  // Prune idle terminal sessions every 5 minutes (sessions unused > 45 minutes)
  setInterval(() => {
    const cutoff = Date.now() - 45 * 60 * 1000;
    for (const [id, sess] of persistentShells) {
      if (!sess.active && sess.lastUsed < cutoff) {
        try { sess.proc.kill(); } catch { /* ignore */ }
        persistentShells.delete(id);
      }
    }
  }, 5 * 60 * 1000).unref?.();

  app.get('/api/terminal/profile', async (req, res) => {
    const requestedCwd =
      typeof req.query.cwd === 'string' && req.query.cwd.trim() ? req.query.cwd.trim() : process.cwd();
    const user = (() => {
      try {
        return os.userInfo().username || 'user';
      } catch {
        return 'user';
      }
    })();
    const host = os.hostname() || 'localhost';
    const homeDir = os.homedir();
    const bashrcPath = path.join(homeDir, '.bashrc');
    const [shellInfo, profileFiles] = await Promise.all([detectBashShell(), detectProfileFiles()]);
    const bashrcExists = profileFiles.length > 0;

    const gitBranch = readGitBranchFast(requestedCwd);

    if (cachedOhMyPosh === null) {
      try {
        const finder = process.platform === 'win32' ? 'where' : 'which';
        await execFileAsync(finder, ['oh-my-posh'], { timeout: 1200 });
        cachedOhMyPosh = true;
      } catch {
        cachedOhMyPosh = false;
      }
    }

    res.json({
      ok: true,
      user,
      host,
      homeDir,
      bashrcPath,
      bashrcExists,
      profileFiles,
      shellPath: shellInfo.path,
      gitBranch,
      shellLabel: shellInfo.label,
      ohMyPosh: cachedOhMyPosh,
      cwd: requestedCwd,
    });
  });

  // Real-time SSE streaming execution inside a persistent Bash session (sub-10ms latency!)
  app.post('/api/terminal/exec-stream', async (req, res) => {
    const command = typeof req.body?.command === 'string' ? req.body.command : '';
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_main';
    const requestedCwd =
      typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : undefined;

    if (!command.trim()) {
      res.status(400).json({ ok: false, error: 'No command provided.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.socket?.setNoDelay?.(true);
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const session = await getOrCreateShellSession(sessionId, requestedCwd);
    const token = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const task: PendingTermTask = {
      token,
      command,
      startedAt: Date.now(),
      onData: (stream, chunk) => {
        sendEvent('data', { stream, chunk });
      },
      onDone: (info) => {
        sendEvent('done', info);
        if (!res.writableEnded) res.end();
      },
      timer: setTimeout(() => {
        if (session.active === task) {
          session.active = null;
          try { session.proc.kill('SIGINT'); } catch { /* ignore */ }
          sendEvent('data', { stream: 'stderr', chunk: '\n[Timed out after 120s — process interrupted]\n' });
          sendEvent('done', { exitCode: 124, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - task.startedAt });
          if (!res.writableEnded) res.end();
          flushShellQueue(session);
        }
      }, 120_000),
    };

    res.on('close', () => {
      if (!res.writableEnded && session.active === task) {
        clearTimeout(task.timer);
      }
    });

    session.queue.push(task);
    flushShellQueue(session);
  });

  // Interrupt active command (Ctrl+C) without killing workspace state; recycles shell if needed
  app.post('/api/terminal/interrupt', async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_main';
    const session = persistentShells.get(sessionId);
    if (!session) {
      res.json({ ok: true, interrupted: false });
      return;
    }
    const prevCwd = session.cwd;
    const hadActive = Boolean(session.active);
    if (session.active) {
      clearTimeout(session.active.timer);
      const t = session.active;
      session.active = null;
      t.onDone({ exitCode: 130, cwd: prevCwd, gitBranch: '', elapsedMs: Date.now() - t.startedAt });
    }
    while (session.queue.length > 0) {
      const q = session.queue.shift()!;
      clearTimeout(q.timer);
      q.onDone({ exitCode: 130, cwd: prevCwd, gitBranch: '', elapsedMs: Date.now() - q.startedAt });
    }
    try {
      session.proc.kill('SIGKILL');
    } catch {
      // ignore
    }
    persistentShells.delete(sessionId);
    res.json({ ok: true, interrupted: hadActive, cwd: prevCwd });
  });

  // Dispose a closed session's background Bash process
  app.post('/api/terminal/close', (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : '';
    const session = sessionId ? persistentShells.get(sessionId) : undefined;
    if (session) {
      session.alive = false;
      try { session.proc.kill('SIGTERM'); } catch { /* ignore */ }
      persistentShells.delete(sessionId);
    }
    res.json({ ok: true });
  });

  // Resolve a target path (e.g. `mind .` or `mind ./project`) against the session's live cwd
  app.post('/api/terminal/resolve-path', async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_main';
    const rawTarget = typeof req.body?.target === 'string' ? req.body.target.trim() : '.';
    if (!rawTarget || rawTarget.includes('\0')) {
      res.status(400).json({ ok: false, error: 'Invalid path' });
      return;
    }
    const session = persistentShells.get(sessionId);
    const baseCwd =
      session?.cwd ||
      (typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : process.cwd());

    const expanded = rawTarget.startsWith('~/')
      ? path.join(os.homedir(), rawTarget.slice(2))
      : rawTarget === '~'
        ? os.homedir()
        : rawTarget;
    const resolved = path.resolve(baseCwd, expanded);

    try {
      const stat = await fs.stat(resolved);
      if (!stat.isDirectory()) {
        res.status(400).json({ ok: false, error: `Not a directory: ${resolved}` });
        return;
      }
      res.json({ ok: true, path: resolved });
    } catch {
      res.status(404).json({ ok: false, error: `Directory not found: ${resolved}` });
    }
  });

  // Real-time filesystem Tab completion inside the session's live cwd
  app.post('/api/terminal/complete', async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_main';
    const partial = typeof req.body?.partial === 'string' ? req.body.partial : '';
    const session = persistentShells.get(sessionId);
    const baseCwd = session?.cwd || (typeof req.body?.cwd === 'string' ? req.body.cwd : process.cwd());

    try {
      const normalized = partial.replace(/\\/g, '/');
      const lastSlash = normalized.lastIndexOf('/');
      const dirPart = lastSlash >= 0 ? normalized.slice(0, lastSlash + 1) : '';
      const prefix = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
      const targetDir = dirPart.startsWith('~/')
        ? path.join(os.homedir(), dirPart.slice(2))
        : dirPart === '~'
          ? os.homedir()
          : path.isAbsolute(dirPart)
            ? dirPart
            : path.resolve(baseCwd, dirPart || '.');

      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      const lowPrefix = prefix.toLowerCase();
      const matches = entries
        .filter((e) => e.name.toLowerCase().startsWith(lowPrefix) && (prefix.startsWith('.') || !e.name.startsWith('.')))
        .slice(0, 24)
        .map((e) => ({
          value: `${dirPart}${e.name}${e.isDirectory() ? '/' : ''}`,
          isDir: e.isDirectory(),
          name: e.name,
        }))
        .sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)));

      res.json({ ok: true, matches, cwd: baseCwd });
    } catch {
      res.json({ ok: true, matches: [], cwd: baseCwd });
    }
  });

  // Backwards-compatible buffered exec endpoint (uses persistent session for fast responses!)
  app.post('/api/terminal/exec', async (req, res) => {
    const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_default_exec';
    const requestedCwd =
      typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : process.cwd();
    if (!command) {
      res.status(400).json({ ok: false, exitCode: 1, stdout: '', stderr: 'No command provided.' });
      return;
    }

    try {
      const session = await getOrCreateShellSession(sessionId, requestedCwd);
      let stdout = '';
      let stderr = '';
      const token = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

      const task: PendingTermTask = {
        token,
        command,
        startedAt: Date.now(),
        onData: (stream, chunk) => {
          if (stream === 'stdout') stdout += chunk;
          else stderr += chunk;
        },
        onDone: (info) => {
          if (res.writableEnded) return;
          res.json({
            ok: info.exitCode === 0,
            exitCode: info.exitCode,
            stdout,
            stderr,
            cwd: info.cwd,
            gitBranch: info.gitBranch,
            elapsedMs: info.elapsedMs,
          });
        },
        timer: setTimeout(() => {
          if (session.active === task) {
            session.active = null;
            try { session.proc.kill('SIGINT'); } catch { /* ignore */ }
            if (!res.writableEnded) {
              res.json({
                ok: false,
                exitCode: 124,
                stdout,
                stderr: stderr || 'Command timed out after 30s.',
              });
            }
            flushShellQueue(session);
          }
        }, 30_000),
      };

      session.queue.push(task);
      flushShellQueue(session);
    } catch (err) {
      res.json({
        ok: false,
        exitCode: 1,
        stdout: '',
        stderr: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/python/envs', async (req, res) => {
    const workspaceRoot = typeof req.body?.workspaceRoot === 'string' ? req.body.workspaceRoot.trim() : '';
    const envs: Array<{ id: string; name: string; kind: 'conda' | 'venv' | 'system'; path: string; version: string | null }> = [];
    const seen = new Set<string>();
    const pushEnv = async (name: string, kind: 'conda' | 'venv' | 'system', exe: string) => {
      const key = exe.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const version = await probePyVer(exe);
      envs.push({ id: `${kind}:${name}`, name, kind, path: exe, version });
    };

    if (workspaceRoot) {
      for (const folder of ['.venv', 'venv', 'env']) {
        const exe = await findPyExeInDir(path.join(workspaceRoot, folder));
        if (exe) await pushEnv(folder, 'venv', exe);
      }
    }

    if (process.env.CONDA_PREFIX) {
      const exe = await findPyExeInDir(process.env.CONDA_PREFIX);
      if (exe) await pushEnv(path.basename(process.env.CONDA_PREFIX) || 'conda-active', 'conda', exe);
    }

    const home = os.homedir();
    const condaRoots = [
      path.join(home, 'anaconda3'),
      path.join(home, 'miniconda3'),
      path.join(home, 'miniforge3'),
      path.join(home, 'mambaforge'),
      ...(process.platform === 'win32'
        ? ['C:\\ProgramData\\anaconda3', 'C:\\ProgramData\\miniconda3', 'C:\\Anaconda3', 'C:\\Miniconda3']
        : []),
    ];
    for (const root of condaRoots) {
      const baseExe = await findPyExeInDir(root);
      if (baseExe) await pushEnv('base', 'conda', baseExe);
      try {
        const subdirs = await fs.readdir(path.join(root, 'envs'), { withFileTypes: true });
        for (const d of subdirs) {
          if (!d.isDirectory()) continue;
          const exe = await findPyExeInDir(path.join(root, 'envs', d.name));
          if (exe) await pushEnv(d.name, 'conda', exe);
        }
      } catch {
        // ignore missing envs dir
      }
    }

    for (const bin of process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']) {
      const ver = await probePyVer(bin);
      if (ver) {
        await pushEnv(bin, 'system', bin);
        break;
      }
    }

    res.json({ envs });
  });

  // Track active long-running Python / FastAPI / Uvicorn processes so Stop kills the whole tree cleanly
  const activePythonProcs = new Map<string, ChildProcess>();

  const killProcessTree = (proc: ChildProcess) => {
    const pid = proc.pid;
    if (!pid) return;
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } else {
        proc.kill('SIGTERM');
        setTimeout(() => {
          try {
            if (!proc.killed) proc.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, 800);
      }
    } catch {
      try {
        proc.kill();
      } catch {
        // ignore
      }
    }
  };

  app.post('/api/python/stream', async (req, res) => {
    const pythonPath =
      typeof req.body?.pythonPath === 'string' && req.body.pythonPath.trim()
        ? req.body.pythonPath.trim()
        : process.platform === 'win32'
          ? 'python'
          : 'python3';
    if (!isValidPythonBin(pythonPath)) {
      res.status(400).json({ ok: false, error: 'Only valid Python executables are allowed.' });
      return;
    }
    const rawScriptPath = typeof req.body?.scriptPath === 'string' ? req.body.scriptPath.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const cwd =
      typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : undefined;
    const runId =
      typeof req.body?.runId === 'string' && req.body.runId.trim()
        ? req.body.runId.trim()
        : `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    let scriptPath = '';
    if (rawScriptPath) {
      const scriptCheck = await resolveConfinedPath(rawScriptPath, { rootHint: cwd });
      if (!scriptCheck.ok) {
        res.status(scriptCheck.status).json({ ok: false, error: scriptCheck.error });
        return;
      }
      scriptPath = scriptCheck.path;
    }

    const args = scriptPath ? ['-u', scriptPath] : code ? ['-u', '-c', code] : [];
    if (args.length === 0) {
      res.status(400).json({ ok: false, error: 'No scriptPath or code provided.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const proc = spawn(pythonPath, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
      },
    });
    activePythonProcs.set(runId, proc);
    sendEvent({ type: 'start', runId, pid: proc.pid ?? null });

    let ended = false;
    let stoppedByUser = false;

    const finish = (exitCode: number | null) => {
      if (ended) return;
      ended = true;
      activePythonProcs.delete(runId);
      sendEvent({
        type: 'exit',
        runId,
        exitCode: typeof exitCode === 'number' ? exitCode : stoppedByUser ? 130 : 1,
        stopped: stoppedByUser,
      });
      if (!res.writableEnded) res.end();
    };

    proc.stdout?.on('data', (chunk: Buffer) => {
      sendEvent({ type: 'stdout', runId, text: chunk.toString('utf8') });
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      sendEvent({ type: 'stderr', runId, text: chunk.toString('utf8') });
    });
    proc.on('error', (err) => {
      sendEvent({ type: 'stderr', runId, text: `Failed to start Python: ${err.message}\n` });
      finish(1);
    });
    proc.on('close', (code) => {
      finish(code);
    });

    res.on('close', () => {
      if (!res.writableEnded && !ended) {
        stoppedByUser = true;
        killProcessTree(proc);
      }
    });
  });

  app.post('/api/python/stop', (req, res) => {
    const runId = typeof req.body?.runId === 'string' ? req.body.runId.trim() : '';
    let killed = 0;
    if (runId) {
      const proc = activePythonProcs.get(runId);
      if (proc) {
        killProcessTree(proc);
        activePythonProcs.delete(runId);
        killed++;
      }
    } else {
      for (const [id, proc] of activePythonProcs.entries()) {
        killProcessTree(proc);
        activePythonProcs.delete(id);
        killed++;
      }
    }
    res.json({ ok: true, killed });
  });

  app.post('/api/python/run', async (req, res) => {
    const pythonPath =
      typeof req.body?.pythonPath === 'string' && req.body.pythonPath.trim()
        ? req.body.pythonPath.trim()
        : process.platform === 'win32'
          ? 'python'
          : 'python3';
    if (!isValidPythonBin(pythonPath)) {
      res.status(400).json({ ok: false, exitCode: 1, stdout: '', stderr: 'Only valid Python executables are allowed.' });
      return;
    }
    const rawScriptPath = typeof req.body?.scriptPath === 'string' ? req.body.scriptPath.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const cwd = typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : undefined;

    let scriptPath = '';
    if (rawScriptPath) {
      const scriptCheck = await resolveConfinedPath(rawScriptPath, { rootHint: cwd });
      if (!scriptCheck.ok) {
        res.status(scriptCheck.status).json({ ok: false, exitCode: 1, stdout: '', stderr: scriptCheck.error });
        return;
      }
      scriptPath = scriptCheck.path;
    }

    const args = scriptPath ? [scriptPath] : code ? ['-c', code] : [];
    if (args.length === 0) {
      res.status(400).json({ ok: false, exitCode: 1, stdout: '', stderr: 'No scriptPath or code provided.' });
      return;
    }

    try {
      const { stdout, stderr } = await execFileAsync(pythonPath, args, {
        cwd,
        timeout: 60000,
        maxBuffer: 4 * 1024 * 1024,
      });
      res.json({ ok: true, exitCode: 0, stdout: stdout ?? '', stderr: stderr ?? '' });
    } catch (err) {
      const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
      res.json({
        ok: false,
        exitCode: typeof e.code === 'number' ? e.code : 1,
        stdout: e.stdout ?? '',
        stderr: e.stderr || e.message || String(err),
      });
    }
  });

  app.get('/api/release', async (_req, res) => {
    try {
      const [pkgRaw, manifestRaw] = await Promise.all([
        fs.readFile(path.resolve(__dirname, 'package.json'), 'utf-8'),
        fs.readFile(path.resolve(__dirname, 'release-manifest.json'), 'utf-8').catch(() => '{}'),
      ]);
      const pkg = JSON.parse(pkgRaw) as { version?: string };
      const manifest = JSON.parse(manifestRaw) as Record<string, unknown>;
      res.json({
        ...manifest,
        version: pkg.version ?? manifest.version ?? '1.2.3',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read release manifest';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/changelog', async (_req, res) => {
    try {
      const brainPath = path.resolve(__dirname, 'brain', 'changelog.md');
      const rootPath = path.resolve(__dirname, 'CHANGELOG.md');
      const md = await fs
        .readFile(brainPath, 'utf-8')
        .catch(() => fs.readFile(rootPath, 'utf-8').catch(() => '# MF IDE Release Notes\n'));
      res.type('text/markdown; charset=utf-8').send(md);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read changelog';
      res.status(500).json({ error: message });
    }
  });

  // Strictly allowlisted proxy for Open VSX Registry API & .vsix downloads (free theme marketplace)
  app.get('/api/openvsx/proxy', async (req, res) => {
    try {
      const target = String(req.query.url ?? '').trim();
      const result = await fetchWithSafeRedirects(
        target,
        (h) =>
          h === 'open-vsx.org' ||
          h.endsWith('.open-vsx.org') ||
          h === 'openvsxorg.blob.core.windows.net',
        25 * 1024 * 1024,
        20000
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(result.status).type(result.contentType).send(result.buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Open VSX proxy request failed';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/scan', async (req, res) => {
    try {
      const { url, full, probeForms, delayMs, timeoutSecs, note } = req.body ?? {};
      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'URL is required.' });
        return;
      }
      const result = await runWebScan(url.trim(), {
        full: Boolean(full),
        probeForms: Boolean(probeForms),
        delayMs: typeof delayMs === 'number' ? delayMs : 150,
        timeoutSecs: typeof timeoutSecs === 'number' ? timeoutSecs : 10,
        note: typeof note === 'string' && note.trim() ? note.trim() : null,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Scan failed';
      res.status(400).json({ error: message });
    }
  });

  // Mason log & :checkhealth endpoints for web dev mode
  app.get('/api/lsp/log', async (_req, res) => {
    const logPath = path.join(os.homedir(), '.mindforge', 'lsp', 'mason.log');
    try {
      const text = await fs.readFile(logPath, 'utf8');
      res.json({ ok: true, content: text, path: logPath });
    } catch {
      res.json({
        ok: true,
        content: `# Mason Log (${logPath})\n(No Mason installs logged yet — run :MasonInstall <package>)\n`,
        path: logPath,
      });
    }
  });

  app.get('/api/health/check', async (_req, res) => {
    const cfgPath = getAppConfigJsonPath();
    const lspRoot = path.join(os.homedir(), '.mindforge', 'lsp');
    let cfgExists = false;
    try {
      await fs.access(cfgPath);
      cfgExists = true;
    } catch {
      cfgExists = false;
    }
    const lines = [
      '==============================================================================',
      'MF IDE: :checkhealth',
      '==============================================================================',
      '',
      'mindforge: runtime & storage',
      `- OK OS / Node: ${process.platform} (${process.arch}) · Node ${process.version}`,
      `- ${cfgExists ? 'OK' : 'WARNING'} AppData config: ${cfgPath}`,
      '',
      `mason: LSP root (${lspRoot})`,
    ];
    try {
      const entries = await fs.readdir(lspRoot, { withFileTypes: true });
      const dirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
      if (dirs.length === 0) {
        lines.push('- WARNING No Mason packages installed yet. Run :MasonInstall html-lsp css-lsp emmet-language-server prettier');
      } else {
        for (const d of dirs) lines.push(`- OK ${d} -> ${path.join(lspRoot, d)}`);
      }
    } catch {
      lines.push('- WARNING No Mason packages installed yet. Run :MasonInstall html-lsp css-lsp emmet-language-server prettier');
    }
    res.json({ ok: true, content: `${lines.join('\n')}\n` });
  });

  // Download & launch GitHub Release update installer (~/.mindforge/updates/)
  const ALLOWED_UPDATE_EXTS = new Set(['.dmg', '.exe', '.msi', '.appimage', '.deb', '.rpm', '.pkg', '.zip']);
  const isAllowedUpdateHost = (h: string) =>
    h === 'github.com' ||
    h === 'api.github.com' ||
    h === 'objects.githubusercontent.com' ||
    h === 'release-assets.githubusercontent.com';

  app.post('/api/update/download', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { url?: string; filename?: string };
      const url = typeof body.url === 'string' ? body.url.trim() : '';
      if (!url || !/^https:\/\//i.test(url)) {
        return res.status(400).json({ error: 'Valid https download URL required' });
      }
      const rawName = typeof body.filename === 'string' && body.filename.trim() ? body.filename.trim() : 'MF-IDE-update';
      const safeName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
      const updatesDir = path.resolve(os.homedir(), '.mindforge', 'updates');
      await fs.mkdir(updatesDir, { recursive: true });
      const destPath = path.resolve(updatesDir, safeName);
      if (!isPathInsideRoot(destPath, updatesDir) || destPath === updatesDir) {
        return res.status(400).json({ error: 'Invalid installer filename.' });
      }

      const dl = await fetchWithSafeRedirects(url, isAllowedUpdateHost, 250 * 1024 * 1024, 60000);
      if (!dl.ok) {
        return res.status(dl.status >= 400 ? dl.status : 502).json({ error: dl.error });
      }
      if (dl.buffer.length < 1024) {
        return res.status(502).json({ error: 'Downloaded installer was empty or invalid' });
      }
      await fs.writeFile(destPath, dl.buffer);
      res.json({ ok: true, path: destPath, sizeBytes: dl.buffer.length });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Update download failed' });
    }
  });

  app.post('/api/update/launch', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { path?: string };
      const rawInstaller = typeof body.path === 'string' ? body.path.trim() : '';
      const updatesDir = path.resolve(os.homedir(), '.mindforge', 'updates');
      const check = await resolveConfinedPath(rawInstaller, {
        allowedRoots: [updatesDir],
        allowRoot: false,
      });
      if (!check.ok) {
        return res.status(403).json({ error: 'Only verified installers inside the updates folder can be launched.' });
      }
      const ext = path.extname(check.path).toLowerCase();
      if (!ALLOWED_UPDATE_EXTS.has(ext)) {
        return res.status(400).json({ error: 'Unsupported installer file type.' });
      }
      await fs.access(check.path);
      const child =
        process.platform === 'win32'
          ? spawn('cmd', ['/C', 'start', '', check.path], { detached: true, stdio: 'ignore', windowsHide: true })
          : process.platform === 'darwin'
            ? spawn('open', [check.path], { detached: true, stdio: 'ignore' })
            : spawn('xdg-open', [check.path], { detached: true, stdio: 'ignore' });
      child.unref();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to launch installer' });
    }
  });

  // AppData persistence for full IDE configuration & workspace state (~/.mindforge/appData/app_config.json)
  app.get('/api/appdata/config', async (_req, res) => {
    try {
      const config = await readAppConfigJson();
      res.json({ ok: true, config, path: getAppConfigJsonPath() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read app_config.json' });
    }
  });

  app.post('/api/appdata/config', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { config?: Record<string, unknown>; patch?: Record<string, unknown> };
      let next: Record<string, unknown>;
      if (body.config && typeof body.config === 'object') {
        next = body.config;
      } else if (body.patch && typeof body.patch === 'object') {
        const existing = await readAppConfigJson();
        next = { ...existing, ...body.patch };
      } else {
        return res.status(400).json({ error: 'Expected { config } or { patch } object' });
      }
      const savedPath = await writeAppConfigJson(next);
      res.json({ ok: true, path: savedPath });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to write app_config.json' });
    }
  });

  // Dedicated File History storage (~/.mindforge/appData/history/snapshots.json) — never bloats app_config.json
  const getHistoryJsonPath = () => path.join(os.homedir(), '.mindforge', 'appData', 'history', 'snapshots.json');
  app.get('/api/appdata/history', async (_req, res) => {
    try {
      const p = getHistoryJsonPath();
      const raw = await fs.readFile(p, 'utf8').catch(() => '{}');
      res.json({ ok: true, history: JSON.parse(raw), path: p });
    } catch {
      res.json({ ok: true, history: {}, path: getHistoryJsonPath() });
    }
  });

  app.post('/api/appdata/history', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { history?: Record<string, unknown> };
      const p = getHistoryJsonPath();
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, JSON.stringify(body.history ?? {}), 'utf8');
      res.json({ ok: true, path: p });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to write file history' });
    }
  });

  // AppData persistence for multi-provider AI Agent settings (~/.mindforge/appData/app.json)
  app.get('/api/appdata/agent', async (_req, res) => {
    try {
      const appData = await readAppDataJson();
      res.json({
        agent: normalizeServerAgentConfig(appData.agent),
        path: getAppDataJsonPath(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read app.json' });
    }
  });

  app.post('/api/appdata/agent', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { agent?: unknown };
      const normalized = normalizeServerAgentConfig(body.agent);
      const savedPath = await writeAppDataJson({ agent: normalized });
      res.json({ ok: true, agent: normalized, path: savedPath });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to write app.json' });
    }
  });

  async function prepareAiRequest(
    body: Record<string, unknown>,
    headerApiKey?: string,
    headerProvider?: string
  ) {
    const {
      prompt,
      messages,
      projectFiles,
      activeFilePath,
      activeCursorLine,
      mentionedPaths,
      excludePatterns,
      sqlDialect,
      scope,
      ideKnowledgeContext,
      learnerContext,
      workspaceKey,
    } = body ?? {};

    const userPrompt = typeof prompt === 'string' ? prompt.trim() : '';
    if (!userPrompt) {
      return { error: 'Prompt is required.', status: 400 as const };
    }

    const creds = await resolveProviderCredentials({
      provider: body?.provider ?? headerProvider,
      apiKey: headerApiKey,
      model: body?.model,
      baseUrl: body?.baseUrl,
    });
    if (!creds.apiKey) {
      return {
        error: `No API key configured for ${creds.provider}. Add it in Settings → AI Agent (saved in ~/.mindforge/appData/app.json) or via the Key button in the Agent panel.`,
        status: 503 as const,
      };
    }

    const google =
      creds.provider === 'gemini' || creds.provider === 'ai_studio'
        ? getVercelGoogleProvider(creds.apiKey)
        : null;

    const safeExcludes: string[] = Array.isArray(excludePatterns)
      ? excludePatterns.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];

    // Hydrate delta projectFiles from bounded workspace-scoped cache when client omits unchanged contents
    const cacheScope =
      typeof workspaceKey === 'string' && workspaceKey.trim()
        ? workspaceKey.trim().slice(0, 64)
        : 'default';
    const rawFiles: ProjectFilePayload[] = [];
    if (Array.isArray(projectFiles)) {
      const now = Date.now();
      for (const f of projectFiles) {
        if (!f || typeof f !== 'object') continue;
        const entry = f as { path?: unknown; language?: unknown; content?: unknown; hash?: unknown };
        if (typeof entry.path !== 'string' || isServerPathExcluded(entry.path, safeExcludes)) continue;
        const lang = typeof entry.language === 'string' ? entry.language : 'text';
        const hash = typeof entry.hash === 'string' ? entry.hash : '';
        const cacheKey = `${cacheScope}\0${entry.path}`;
        if (typeof entry.content === 'string') {
          deltaFileCache.set(cacheKey, { content: entry.content, language: lang, hash, touchedAt: now });
          rawFiles.push({ path: entry.path, language: lang, content: entry.content });
        } else {
          const cached = deltaFileCache.get(cacheKey);
          if (cached && (!hash || cached.hash === hash)) {
            cached.touchedAt = now;
            rawFiles.push({ path: entry.path, language: cached.language, content: cached.content });
          }
        }
      }
      if (deltaFileCache.size > MAX_DELTA_CACHE_ENTRIES) {
        const sorted = Array.from(deltaFileCache.entries()).sort((a, b) => a[1].touchedAt - b[1].touchedAt);
        const dropCount = deltaFileCache.size - MAX_DELTA_CACHE_ENTRIES;
        for (let i = 0; i < dropCount; i++) {
          deltaFileCache.delete(sorted[i][0]);
        }
      }
    }

    const safeActivePath =
      typeof activeFilePath === 'string' && !isServerPathExcluded(activeFilePath, safeExcludes)
        ? activeFilePath
        : null;

    const safeMentions: string[] = Array.isArray(mentionedPaths)
      ? mentionedPaths.filter(
          (p): p is string => typeof p === 'string' && !isServerPathExcluded(p, safeExcludes)
        )
      : [];

    // Token-efficient context loading: only inject /brain docs automatically when the question is about IDE usage;
    // for coding questions, keep input tokens lean and let the model call `search_brain` on demand.
    let safeIdeKnowledge: string | null = null;
    const includeIdeDocs = isIdeWorkflowQuestion(userPrompt) || Boolean(typeof ideKnowledgeContext === 'string' && ideKnowledgeContext.trim());
    if (includeIdeDocs) {
      const brainHits = searchBrainFts(userPrompt, 2);
      const brainContextBlock = brainHits
        .map((h) => `### [${h.relPath}] ${h.title}\n${h.content.slice(0, 900)}`)
        .join('\n\n');
      const combined = [
        typeof ideKnowledgeContext === 'string' ? ideKnowledgeContext.slice(0, 1800) : '',
        brainContextBlock,
      ]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 2800);
      safeIdeKnowledge = combined || null;
    }

    const systemInstruction = buildProjectSystemInstruction({
      files: rawFiles,
      activeFilePath: safeActivePath,
      activeCursorLine: typeof activeCursorLine === 'number' ? activeCursorLine : null,
      mentionedPaths: safeMentions,
      excludePatterns: safeExcludes,
      sqlDialect: typeof sqlDialect === 'string' ? sqlDialect : 'postgresql',
      scope: scope === 'active' ? 'active' : 'project',
      ideKnowledgeContext: safeIdeKnowledge,
      learnerContext: typeof learnerContext === 'string' ? learnerContext.slice(0, 600) : null,
    });

    const toolExecutor = createWorkspaceToolExecutor({
      files: rawFiles,
      activeFilePath: safeActivePath,
      activeCursorLine: typeof activeCursorLine === 'number' ? activeCursorLine : null,
    });

    const historyMessages = Array.isArray(messages)
      ? messages
          .slice(-7, -1)
          .filter(
            (m): m is { role: 'user' | 'assistant'; content: string } =>
              Boolean(m) &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string' &&
              m.content.trim().length > 0
          )
          .map((m) => ({
            role: m.role,
            content: m.content.slice(0, m.role === 'assistant' ? 800 : 1000),
          }))
      : [];

    return {
      creds,
      google,
      toolExecutor,
      systemInstruction,
      modelMessages: [...historyMessages, { role: 'user' as const, content: userPrompt }],
      indexedFiles: rawFiles.length,
      excludedPatterns: safeExcludes.length,
    };
  }

  const UPSTREAM_TIMEOUT_MS = 45_000;
  const UPSTREAM_RETRY_STATUSES = new Set([408, 429, 502, 503, 504]);

  async function fetchUpstreamWithRetry(
    url: string,
    init: RequestInit,
    callerSignal?: AbortSignal,
    maxRetries = 2
  ): Promise<Response> {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (callerSignal?.aborted) throw new Error('Request aborted');
      const attemptController = new AbortController();
      let timedOut = false;
      const onAbort = () => attemptController.abort();
      callerSignal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => {
        timedOut = true;
        attemptController.abort();
      }, UPSTREAM_TIMEOUT_MS);
      try {
        const resp = await fetch(url, { ...init, signal: attemptController.signal });
        if (resp.ok || !UPSTREAM_RETRY_STATUSES.has(resp.status) || attempt === maxRetries) {
          return resp;
        }
        const retryAfter = Number(resp.headers.get('retry-after') || '');
        const delayMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(8000, retryAfter * 1000)
            : 450 * 2 ** attempt;
        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(() => {
            callerSignal?.removeEventListener('abort', onWaitAbort);
            resolve();
          }, delayMs);
          const onWaitAbort = () => {
            clearTimeout(t);
            reject(new Error('Request aborted'));
          };
          callerSignal?.addEventListener('abort', onWaitAbort, { once: true });
        });
      } catch (err) {
        if (callerSignal?.aborted) throw err;
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 450 * 2 ** attempt));
          continue;
        }
        if (timedOut) {
          throw new Error(`Upstream AI provider timed out after ${Math.round(UPSTREAM_TIMEOUT_MS / 1000)}s. Please retry.`);
        }
        throw err;
      } finally {
        clearTimeout(timer);
        callerSignal?.removeEventListener('abort', onAbort);
      }
    }
    throw new Error('Upstream AI request failed after retries.');
  }

  // Robust Token-by-Token Streaming Endpoint supporting Gemini, AI Studio, OpenAI, DeepSeek, and OpenCode
  app.post('/api/ai/stream', async (req, res) => {
    const headerKey =
      typeof req.headers['x-agent-api-key'] === 'string'
        ? req.headers['x-agent-api-key']
        : typeof req.headers['x-gemini-api-key'] === 'string'
          ? req.headers['x-gemini-api-key']
          : undefined;
    const headerProvider =
      typeof req.headers['x-agent-provider'] === 'string' ? req.headers['x-agent-provider'] : undefined;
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

      if (prepared.google) {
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
          abortSignal: abortController.signal,
          onError({ error }) {
            googleErr = error instanceof Error ? error : new Error(String(error));
          },
        });

        const googleInlineFilter = createInlineToolCallFilter();
        let googleVisible = '';
        let stepText = '';
        for await (const part of streamResult.fullStream) {
          if (abortController.signal.aborted) break;
          if (part.type === 'start-step') {
            stepText = '';
          } else if (part.type === 'text-delta' && part.text) {
            const visible = googleInlineFilter.push(part.text);
            if (visible) {
              if (googleVisible && !/\s$/.test(googleVisible) && !/^\s/.test(visible) && stepText.length === 0) {
                googleVisible += '\n\n';
                emittedChars += 2;
                sendEvent({ type: 'delta', text: '\n\n' });
              }
              stepText += visible;
              googleVisible += visible;
              emittedChars += visible.length;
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
          emittedChars += googleTail.length;
          sendEvent({ type: 'delta', text: googleTail });
          googleLastStepHadText = true;
        }

        // If Gemini emitted inline DSML/XML tool markup as plain text, execute those tools and synthesize.
        const googleInlineCalls = parseInlineToolCalls(googleInlineFilter.getRawMarkup());
        const needsSynthesis =
          !abortController.signal.aborted &&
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
            abortSignal: abortController.signal,
            onError({ error }) {
              googleErr = error instanceof Error ? error : new Error(String(error));
            },
          });
          let needSep = Boolean(googleVisible && !/\s$/.test(googleVisible));
          const followFilter = createInlineToolCallFilter();
          for await (const part of followUp.fullStream) {
            if (abortController.signal.aborted) break;
            if (part.type === 'text-delta' && part.text) {
              const visible = followFilter.push(part.text);
              if (visible) {
                if (needSep && !/^\s/.test(visible)) {
                  sendEvent({ type: 'delta', text: '\n\n' });
                  emittedChars += 2;
                }
                needSep = false;
                emittedChars += visible.length;
                sendEvent({ type: 'delta', text: visible });
              }
            } else if (part.type === 'error') {
              googleErr = part.error instanceof Error ? part.error : new Error(String(part.error));
            }
          }
          const followTail = followFilter.finish();
          if (followTail) {
            emittedChars += followTail.length;
            sendEvent({ type: 'delta', text: followTail });
          }
        }

        // Never swallow mid-stream errors even if a lead-in line was already emitted.
        if (googleErr) throw googleErr;
      } else {
        // OpenAI-compatible multi-step tool loop + streaming for OpenAI, DeepSeek, and OpenCode
        // Includes DSML/XML inline tool-call filtering & execution, reasoning_content echoing,
        // EOF SSE buffer flushing, duplicate-call loop guard, and post-tool synthesis fallback.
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
          emittedChars += text.length;
          lastEmittedTail = text.slice(-4);
          sendEvent({ type: 'delta', text });
        };

        for (let step = 0; step < 6; step++) {
          if (abortController.signal.aborted) break;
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
            abortController.signal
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
            if (done || abortController.signal.aborted) break;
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

          // Parse DSML/XML/JSON inline tool calls emitted as plain assistant text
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
            // Keep only clean prose in assistant history so models don't echo/halt on raw DSML tags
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
        if (!abortController.signal.aborted && ranAnyTool && (lastStepHadTools || !lastStepEmittedText)) {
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
            abortController.signal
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
              abortController.signal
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
              if (done || abortController.signal.aborted) break;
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
          } else if (!abortController.signal.aborted && !synthResp.ok) {
            const errText = await synthResp.text().catch(() => '');
            throw new Error(
              `${prepared.creds.provider} synthesis step failed (HTTP ${synthResp.status})${errText ? `: ${errText.slice(0, 200)}` : ''}`
            );
          }
        }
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

  // Non-streaming fallback endpoint supporting all 5 providers
  app.post('/api/ai', async (req, res) => {
    try {
      const headerKey =
        typeof req.headers['x-agent-api-key'] === 'string'
          ? req.headers['x-agent-api-key']
          : typeof req.headers['x-gemini-api-key'] === 'string'
            ? req.headers['x-gemini-api-key']
            : undefined;
      const headerProvider =
        typeof req.headers['x-agent-provider'] === 'string' ? req.headers['x-agent-provider'] : undefined;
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
        const endpoint = `${prepared.creds.baseUrl}/chat/completions`;
        const upstream = await fetchUpstreamWithRetry(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${prepared.creds.apiKey}`,
          },
          body: JSON.stringify({
            model: prepared.creds.model,
            stream: false,
            messages: [
              { role: 'system', content: prepared.systemInstruction },
              ...prepared.modelMessages,
            ],
          }),
        });
        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => '');
          throw new Error(`${prepared.creds.provider} returned HTTP ${upstream.status}: ${errText.slice(0, 240)}`);
        }
        const json = (await upstream.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        reply = json.choices?.[0]?.message?.content?.trim() ?? '';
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

  // Real Database Connection Test & Query Endpoints (PostgreSQL, MariaDB, MySQL, SQLite)
  interface DbConnPayload {
    id?: string;
    name?: string;
    dialect: 'postgresql' | 'mariadb' | 'mysql' | 'sqlite';
    host?: string;
    port?: number;
    database?: string;
    username?: string;
    password?: string;
    sslMode?: 'disable' | 'prefer' | 'require' | 'verify-full';
    filePath?: string;
    timeoutMs?: number;
    readOnly?: boolean;
  }

  function formatAsciiTable(columns: string[], rows: Array<Record<string, unknown>>): string {
    if (columns.length === 0) return '(0 rows)';
    const widths = columns.map((col) =>
      Math.min(
        40,
        Math.max(col.length, ...rows.slice(0, 50).map((r) => String(r[col] ?? 'NULL').length))
      )
    );
    const sep = '+' + widths.map((w) => '-'.repeat(w + 2)).join('+') + '+';
    const fmtRow = (vals: string[]) =>
      '|' +
      vals
        .map((v, i) => {
          const s = v.length > widths[i] ? v.slice(0, widths[i] - 1) + '…' : v;
          return ` ${s.padEnd(widths[i])} `;
        })
        .join('|') +
      '|';
    const lines = [sep, fmtRow(columns), sep];
    for (const r of rows.slice(0, 50)) {
      lines.push(fmtRow(columns.map((c) => (r[c] === null || r[c] === undefined ? 'NULL' : String(r[c])))));
    }
    lines.push(sep);
    if (rows.length > 50) lines.push(`... (${rows.length - 50} more rows shown in SQL Results grid)`);
    return lines.join('\n');
  }

  app.post('/api/db/test', async (req, res) => {
    const conn = (req.body?.connection ?? req.body) as DbConnPayload | undefined;
    if (!conn || !conn.dialect) {
      res.status(400).json({ ok: false, message: 'Database connection configuration is required.' });
      return;
    }

    const started = Date.now();
    const timeoutMs = Math.max(1500, Math.min(30000, Number(conn.timeoutMs) || 8000));

    try {
      if (conn.dialect === 'postgresql') {
        const { Client } = await import('pg');
        const ssl =
          conn.sslMode === 'disable'
            ? false
            : conn.sslMode === 'require' || conn.sslMode === 'verify-full'
              ? { rejectUnauthorized: conn.sslMode === 'verify-full' }
              : undefined;
        const client = new Client({
          host: conn.host || '127.0.0.1',
          port: Number(conn.port) || 5432,
          database: conn.database || 'postgres',
          user: conn.username || 'postgres',
          password: conn.password || undefined,
          ssl,
          connectionTimeoutMillis: timeoutMs,
        });
        await client.connect();
        try {
          const verRes = await client.query<{ version: string }>('SELECT version()');
          const tblRes = await client.query<{ table_name: string }>(
            `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name LIMIT 200`
          );
          const pkRes = await client.query<{ table_name: string; column_name: string }>(
            `SELECT kcu.table_name, kcu.column_name
             FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
             WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public'`
          ).catch(() => ({ rows: [] as Array<{ table_name: string; column_name: string }> }));
          const fkRes = await client.query<{
            from_table: string;
            from_column: string;
            to_table: string;
            to_column: string;
            constraint_name: string;
          }>(
            `SELECT kcu.table_name AS from_table,
                    kcu.column_name AS from_column,
                    ccu.table_name AS to_table,
                    ccu.column_name AS to_column,
                    tc.constraint_name
             FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
             JOIN information_schema.constraint_column_usage ccu
               ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
             WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`
          ).catch(() => ({ rows: [] as Array<{ from_table: string; from_column: string; to_table: string; to_column: string; constraint_name: string }> }));
          const pkSet = new Set(pkRes.rows.map((r) => `${r.table_name}.${r.column_name}`.toLowerCase()));
          const fkMap = new Map<string, Array<{ fromTable: string; fromColumn: string; toTable: string; toColumn: string; constraintName?: string }>>();
          const fkColSet = new Set<string>();
          for (const fk of fkRes.rows) {
            fkColSet.add(`${fk.from_table}.${fk.from_column}`.toLowerCase());
            const list = fkMap.get(fk.from_table) ?? [];
            list.push({
              fromTable: fk.from_table,
              fromColumn: fk.from_column,
              toTable: fk.to_table,
              toColumn: fk.to_column,
              constraintName: fk.constraint_name,
            });
            fkMap.set(fk.from_table, list);
          }
          const tables: Array<{
            name: string;
            columns: Array<{ name: string; type: string; isPrimaryKey?: boolean; isForeignKey?: boolean }>;
            foreignKeys: Array<{ fromTable: string; fromColumn: string; toTable: string; toColumn: string; constraintName?: string }>;
          }> = [];
          for (const row of tblRes.rows.slice(0, 40)) {
            const colRes = await client.query<{ column_name: string; data_type: string }>(
              `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
              [row.table_name]
            );
            tables.push({
              name: row.table_name,
              columns: colRes.rows.map((c) => ({
                name: c.column_name,
                type: c.data_type.toUpperCase(),
                isPrimaryKey: pkSet.has(`${row.table_name}.${c.column_name}`.toLowerCase()),
                isForeignKey: fkColSet.has(`${row.table_name}.${c.column_name}`.toLowerCase()),
              })),
              foreignKeys: fkMap.get(row.table_name) ?? [],
            });
          }
          const latencyMs = Date.now() - started;
          const banner = (verRes.rows[0]?.version ?? 'PostgreSQL').split(',')[0];
          res.json({
            ok: true,
            latencyMs,
            banner,
            tables,
            tableCount: tblRes.rows.length,
            message: `Connected to ${banner} (${conn.host}:${conn.port}/${conn.database}) · ${tblRes.rows.length} tables · ${latencyMs}ms`,
          });
        } finally {
          await client.end().catch(() => {});
        }
        return;
      }

      if (conn.dialect === 'mysql' || conn.dialect === 'mariadb') {
        const mysql = await import('mysql2/promise');
        const connection = await mysql.createConnection({
          host: conn.host || '127.0.0.1',
          port: Number(conn.port) || 3306,
          database: conn.database || undefined,
          user: conn.username || 'root',
          password: conn.password || undefined,
          connectTimeout: timeoutMs,
          ssl: conn.sslMode === 'require' || conn.sslMode === 'verify-full' ? { rejectUnauthorized: conn.sslMode === 'verify-full' } : undefined,
        });
        try {
          const [verRows] = await connection.query('SELECT VERSION() AS version');
          const verArr = Array.isArray(verRows) ? (verRows as Array<{ version?: string }>) : [];
          const rawVer = verArr[0]?.version ?? (conn.dialect === 'mariadb' ? 'MariaDB' : 'MySQL');
          const banner = rawVer.toLowerCase().includes('mariadb') ? `MariaDB ${rawVer}` : `MySQL ${rawVer}`;
          const [tblRows] = await connection.query('SHOW TABLES');
          const tblArr = Array.isArray(tblRows) ? (tblRows as Array<Record<string, string>>) : [];
          const tableNames = tblArr.map((r) => Object.values(r)[0]).filter(Boolean);
          const fkMap = new Map<string, Array<{ fromTable: string; fromColumn: string; toTable: string; toColumn: string; constraintName?: string }>>();
          const fkColSet = new Set<string>();
          if (conn.database) {
            try {
              const [fkRows] = await connection.query(
                `SELECT TABLE_NAME AS from_table, COLUMN_NAME AS from_column, REFERENCED_TABLE_NAME AS to_table, REFERENCED_COLUMN_NAME AS to_column, CONSTRAINT_NAME AS constraint_name
                 FROM information_schema.KEY_COLUMN_USAGE
                 WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL`,
                [conn.database]
              );
              const fkArr = Array.isArray(fkRows)
                ? (fkRows as Array<{ from_table: string; from_column: string; to_table: string; to_column: string; constraint_name: string }>)
                : [];
              for (const fk of fkArr) {
                fkColSet.add(`${fk.from_table}.${fk.from_column}`.toLowerCase());
                const list = fkMap.get(fk.from_table) ?? [];
                list.push({
                  fromTable: fk.from_table,
                  fromColumn: fk.from_column,
                  toTable: fk.to_table,
                  toColumn: fk.to_column,
                  constraintName: fk.constraint_name,
                });
                fkMap.set(fk.from_table, list);
              }
            } catch {
              // ignore if information_schema restricted
            }
          }
          const tables: Array<{
            name: string;
            columns: Array<{ name: string; type: string; isPrimaryKey?: boolean; isForeignKey?: boolean }>;
            foreignKeys: Array<{ fromTable: string; fromColumn: string; toTable: string; toColumn: string; constraintName?: string }>;
          }> = [];
          for (const tName of tableNames.slice(0, 40)) {
            const [colRows] = await connection.query(`DESCRIBE \`${tName.replace(/`/g, '``')}\``);
            const colArr = Array.isArray(colRows) ? (colRows as Array<{ Field: string; Type: string; Key?: string }>) : [];
            tables.push({
              name: tName,
              columns: colArr.map((c) => ({
                name: c.Field,
                type: String(c.Type).toUpperCase(),
                isPrimaryKey: c.Key === 'PRI',
                isForeignKey: fkColSet.has(`${tName}.${c.Field}`.toLowerCase()),
              })),
              foreignKeys: fkMap.get(tName) ?? [],
            });
          }
          const latencyMs = Date.now() - started;
          res.json({
            ok: true,
            latencyMs,
            banner,
            tables,
            tableCount: tableNames.length,
            message: `Connected to ${banner} (${conn.host}:${conn.port}/${conn.database}) · ${tableNames.length} tables · ${latencyMs}ms`,
          });
        } finally {
          await connection.end().catch(() => {});
        }
        return;
      }

      if (conn.dialect === 'sqlite') {
        const { DatabaseSync } = await import('node:sqlite');
        const rawPath = (conn.filePath || conn.database || ':memory:').trim();
        const resolvedPath =
          rawPath === ':memory:'
            ? ':memory:'
            : path.isAbsolute(rawPath)
              ? rawPath
              : path.resolve(__dirname, rawPath);
        if (resolvedPath !== ':memory:') {
          await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
        }
        const db = new DatabaseSync(resolvedPath);
        try {
          const verRow = db.prepare('SELECT sqlite_version() AS version').get() as { version?: string } | undefined;
          const tblRows = db
            .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
            .all() as Array<{ name: string }>;
          const tables = tblRows.slice(0, 40).map((t) => {
            const safeName = t.name.replace(/"/g, '""');
            const cols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{
              name: string;
              type: string;
              pk?: number;
            }>;
            const fks = db.prepare(`PRAGMA foreign_key_list("${safeName}")`).all() as Array<{
              table: string;
              from: string;
              to: string;
            }>;
            const fkColSet = new Set(fks.map((fk) => fk.from.toLowerCase()));
            return {
              name: t.name,
              columns: cols.map((c) => ({
                name: c.name,
                type: (c.type || 'ANY').toUpperCase(),
                isPrimaryKey: Number(c.pk) > 0,
                isForeignKey: fkColSet.has(c.name.toLowerCase()),
              })),
              foreignKeys: fks.map((fk) => ({
                fromTable: t.name,
                fromColumn: fk.from,
                toTable: fk.table,
                toColumn: fk.to,
              })),
            };
          });
          const latencyMs = Date.now() - started;
          const banner = `SQLite ${verRow?.version ?? '3'}`;
          res.json({
            ok: true,
            latencyMs,
            banner,
            tables,
            tableCount: tblRows.length,
            message: `Connected to ${banner} (${resolvedPath}) · ${tblRows.length} tables · ${latencyMs}ms`,
          });
        } finally {
          db.close();
        }
        return;
      }

      res.status(400).json({ ok: false, message: `Unsupported dialect: ${conn.dialect}` });
    } catch (err) {
      const latencyMs = Date.now() - started;
      const message = err instanceof Error ? err.message : String(err);
      res.json({
        ok: false,
        latencyMs,
        banner: null,
        tables: [],
        tableCount: 0,
        message: `Connection failed (${conn.dialect}): ${message}`,
      });
    }
  });

  app.post('/api/db/query', async (req, res) => {
    const conn = req.body?.connection as DbConnPayload | undefined;
    const rawSql = typeof req.body?.sql === 'string' ? req.body.sql.trim() : '';
    const autoLimit = typeof req.body?.autoLimit === 'number' ? req.body.autoLimit : 250;

    if (!conn || !conn.dialect || !rawSql) {
      res.status(400).json({ ok: false, output: 'Database connection and SQL query are required.', resultSets: [], rowCount: 0, elapsedMs: 0, dialect: conn?.dialect ?? 'postgresql' });
      return;
    }

    if (conn.readOnly && /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|GRANT|REVOKE)\b/i.test(rawSql)) {
      res.json({
        ok: false,
        dialect: conn.dialect,
        elapsedMs: 0,
        output: 'Blocked: this connection is marked Read-Only.',
        rowCount: 0,
        resultSets: [],
      });
      return;
    }

    const started = Date.now();
    const timeoutMs = Math.max(1500, Math.min(30000, Number(conn.timeoutMs) || 8000));
    const statements = rawSql
      .split(/;\s*(?=\n|$)/)
      .map((s: string) => s.trim())
      .filter(Boolean);

    try {
      const resultSets: Array<{
        title: string;
        statement: string;
        columns: string[];
        rows: Array<Record<string, unknown>>;
        rowCount: number;
      }> = [];
      const outputChunks: string[] = [];

      if (conn.dialect === 'postgresql') {
        const { Client } = await import('pg');
        const ssl =
          conn.sslMode === 'disable'
            ? false
            : conn.sslMode === 'require' || conn.sslMode === 'verify-full'
              ? { rejectUnauthorized: conn.sslMode === 'verify-full' }
              : undefined;
        const client = new Client({
          host: conn.host || '127.0.0.1',
          port: Number(conn.port) || 5432,
          database: conn.database || 'postgres',
          user: conn.username || 'postgres',
          password: conn.password || undefined,
          ssl,
          connectionTimeoutMillis: timeoutMs,
        });
        await client.connect();
        try {
          for (let i = 0; i < statements.length; i++) {
            const stmt = statements[i];
            const r = await client.query(stmt);
            const rows = (r.rows ?? []).slice(0, autoLimit) as Array<Record<string, unknown>>;
            const columns = r.fields?.map((f: { name: string }) => f.name) ?? (rows[0] ? Object.keys(rows[0]) : []);
            if (columns.length > 0) {
              resultSets.push({
                title: `Query ${i + 1}`,
                statement: stmt,
                columns,
                rows,
                rowCount: r.rowCount ?? rows.length,
              });
              outputChunks.push(formatAsciiTable(columns, rows));
            } else {
              outputChunks.push(`${r.command || 'OK'} (${r.rowCount ?? 0} rows affected)`);
            }
          }
        } finally {
          await client.end().catch(() => {});
        }
      } else if (conn.dialect === 'mysql' || conn.dialect === 'mariadb') {
        const mysql = await import('mysql2/promise');
        const connection = await mysql.createConnection({
          host: conn.host || '127.0.0.1',
          port: Number(conn.port) || 3306,
          database: conn.database || undefined,
          user: conn.username || 'root',
          password: conn.password || undefined,
          connectTimeout: timeoutMs,
          ssl: conn.sslMode === 'require' || conn.sslMode === 'verify-full' ? { rejectUnauthorized: conn.sslMode === 'verify-full' } : undefined,
        });
        try {
          for (let i = 0; i < statements.length; i++) {
            const stmt = statements[i];
            const [rawRows, fields] = await connection.query(stmt);
            if (Array.isArray(rawRows)) {
              const rows = (rawRows as Array<Record<string, unknown>>).slice(0, autoLimit);
              const columns = Array.isArray(fields)
                ? fields.map((f: { name?: string }) => f.name ?? '')
                : rows[0]
                  ? Object.keys(rows[0])
                  : [];
              resultSets.push({
                title: `Query ${i + 1}`,
                statement: stmt,
                columns,
                rows,
                rowCount: rawRows.length,
              });
              outputChunks.push(formatAsciiTable(columns, rows));
            } else {
              const info = rawRows as { affectedRows?: number };
              outputChunks.push(`OK (${info.affectedRows ?? 0} rows affected)`);
            }
          }
        } finally {
          await connection.end().catch(() => {});
        }
      } else if (conn.dialect === 'sqlite') {
        const { DatabaseSync } = await import('node:sqlite');
        const rawPath = (conn.filePath || conn.database || ':memory:').trim();
        const resolvedPath =
          rawPath === ':memory:'
            ? ':memory:'
            : path.isAbsolute(rawPath)
              ? rawPath
              : path.resolve(__dirname, rawPath);
        if (resolvedPath !== ':memory:') {
          await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
        }
        const db = new DatabaseSync(resolvedPath);
        try {
          for (let i = 0; i < statements.length; i++) {
            const stmt = statements[i];
            const prepared = db.prepare(stmt);
            const isRead = /^\s*(SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(stmt);
            if (isRead) {
              const allRows = prepared.all() as Array<Record<string, unknown>>;
              const rows = allRows.slice(0, autoLimit);
              const columns = rows[0] ? Object.keys(rows[0]) : [];
              resultSets.push({
                title: `Query ${i + 1}`,
                statement: stmt,
                columns,
                rows,
                rowCount: allRows.length,
              });
              outputChunks.push(formatAsciiTable(columns, rows));
            } else {
              const info = prepared.run();
              outputChunks.push(`OK (${info.changes ?? 0} rows affected)`);
            }
          }
        } finally {
          db.close();
        }
      }

      const totalRows = resultSets.reduce((sum, s) => sum + s.rows.length, 0);
      res.json({
        ok: true,
        dialect: conn.dialect,
        elapsedMs: Date.now() - started,
        output: outputChunks.join('\n\n') || 'Query completed.',
        rowCount: totalRows,
        resultSets,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.json({
        ok: false,
        dialect: conn.dialect,
        elapsedMs: Date.now() - started,
        output: `SQL Error (${conn.dialect}): ${message}`,
        rowCount: 0,
        resultSets: [],
      });
    }
  });

  // ── Modular routers: SQLite FTS5 Agent Sessions, `/brain` search & Mason LSP Bridge ───────
  app.use(createAgentSessionRouter(path.join(__dirname, 'brain')));
  app.use(createLspRouter());

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(await createProductionStaticRouter(distDir));
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`MINDFORGE web server running at http://${HOST}:${PORT}`);
  });
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the existing server or set PORT=<port>.`);
    } else {
      console.error('Server listen error:', err.message);
    }
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
