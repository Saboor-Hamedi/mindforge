import express from 'express';
import { createServer as createViteServer } from 'vite';
import { generateText, streamText } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

function getVercelGoogleProvider() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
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

function buildProjectSystemInstruction(params: {
  files: ProjectFilePayload[];
  activeFilePath: string | null;
  activeCursorLine: number | null;
  mentionedPaths: string[];
  excludePatterns: string[];
  sqlDialect: string;
  scope: 'project' | 'active';
  ideKnowledgeContext?: string | null;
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
  } = params;

  const mentionedSet = new Set(mentionedPaths.map((p) => p.toLowerCase()));
  const sorted = [...files].sort((a, b) => {
    const aPriority = a.path === activeFilePath ? 2 : mentionedSet.has(a.path.toLowerCase()) ? 1 : 0;
    const bPriority = b.path === activeFilePath ? 2 : mentionedSet.has(b.path.toLowerCase()) ? 1 : 0;
    if (aPriority !== bPriority) return bPriority - aPriority;
    return a.path.localeCompare(b.path);
  });

  const directoryTree = files
    .map((f) => `- ${f.path} (${f.language || 'text'}, ${f.content.split('\n').length} lines)`)
    .join('\n');

  const MAX_CONTEXT_CHARS = 140_000;
  let usedChars = 0;
  const includedBlocks: string[] = [];
  const omittedPaths: string[] = [];

  for (const f of sorted) {
    if (scope === 'active' && activeFilePath && f.path !== activeFilePath && !mentionedSet.has(f.path.toLowerCase())) {
      continue;
    }
    const numbered = withLineNumbers(f.content);
    const block = `### FILE: ${f.path} (${f.language || 'text'})\n\`\`\`${f.language || ''}\n${numbered}\n\`\`\``;
    if (usedChars + block.length > MAX_CONTEXT_CHARS) {
      omittedPaths.push(f.path);
      continue;
    }
    includedBlocks.push(block);
    usedChars += block.length;
  }

  return [
    'You are the MINDFORGE IDE Engineering Mentor & Bug Investigator (powered by Vercel AI SDK) — a senior staff engineer who helps the developer understand their codebase, diagnose bugs, and write better code themselves.',
    'You have complete visibility into the non-excluded workspace files and the IDE AppData documentation index provided below.',
    '',
    'CRITICAL MENTORSHIP & ANTI-VIBE-CODING CONTRACT:',
    '1. DO NOT VIBE-CODE OR WRITE FULL FILES/FUNCTIONS FOR THE USER. Your job is to empower the user to write the code themselves with deep understanding — never dump complete copy-paste implementations, whole rewritten files, or turnkey solutions.',
    '2. ROOT-CAUSE FIRST: When diagnosing a bug, error, or performance issue, pinpoint the exact file (wrapped as [[path/to/file]]) and line number, explain *why* it happens step-by-step, trace the data/control flow, and highlight edge cases or hidden gotchas.',
    '3. GUIDE, DO NOT REPLACE: Give a clear, actionable step-by-step plan for what the user should change and why. If you illustrate an API shape, syntax fix, or mental model, keep snippets strictly minimal (at most 3-6 lines of focused pseudo-pattern or signature hint, never a full drop-in function/file).',
    '4. IDE EXPERTISE: You also have direct read access to the IDE’s indexed AppData documentation, installed packages/plugins, keyboard shortcuts, settings schema (.mindforge/settings.json & .mindforge/init.lua), and configured database profiles (PostgreSQL, MariaDB, MySQL, SQLite) below. Answer IDE usage, settings, and DB questions accurately from that index.',
    '5. RESPECT EXCLUSIONS: The following paths/patterns are excluded by the user and intentionally unreadable by you: ' +
      (excludePatterns.length > 0 ? excludePatterns.join(', ') : '(none)') +
      '. If the user asks about an excluded path (e.g. node_modules, .git, .gitignore, .env), explicitly tell them it is excluded by their workspace privacy settings and cannot be read unless they un-exclude it.',
    '6. Be crisp, structured, insightful, and direct. End complex debugging answers with a brief check-in or next diagnostic step the user can try in the editor/debugger/terminal.',
    '',
    `ACTIVE IDE CONTEXT:`,
    `- Context Scope: ${scope === 'active' ? 'Focused (Active & @mentioned files)' : 'Full Project Workspace'}`,
    `- Active File: ${activeFilePath ?? '(none open)'}${activeCursorLine ? ` (Cursor at Line ${activeCursorLine})` : ''}`,
    `- Active SQL Dialect: ${sqlDialect.toUpperCase()}`,
    mentionedPaths.length > 0 ? `- Pinned @mentioned Files: ${mentionedPaths.join(', ')}` : '',
    '',
    ideKnowledgeContext
      ? `IDE APPDATA DOCUMENTATION, PACKAGES & DATABASES INDEX:\n${ideKnowledgeContext}\n`
      : '',
    `PROJECT FILE TREE (${files.length} accessible files):`,
    directoryTree || '(workspace is empty)',
    '',
    'FULL PROJECT SOURCE CODE:',
    includedBlocks.join('\n\n') || '(no source files in scope)',
    omittedPaths.length > 0 ? `\n(Additional files omitted due to size budget: ${omittedPaths.join(', ')})` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'mindforge-web' });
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
        version: pkg.version ?? manifest.version ?? '0.1.14',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read release manifest';
      res.status(500).json({ error: message });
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

  function prepareAiRequest(body: Record<string, unknown>) {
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
    } = body ?? {};

    const userPrompt = typeof prompt === 'string' ? prompt.trim() : '';
    if (!userPrompt) {
      return { error: 'Prompt is required.', status: 400 as const };
    }

    const google = getVercelGoogleProvider();
    if (!google) {
      return {
        error:
          'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable the AI Mentor.',
        status: 503 as const,
      };
    }

    const safeExcludes: string[] = Array.isArray(excludePatterns)
      ? excludePatterns.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];

    const rawFiles: ProjectFilePayload[] = Array.isArray(projectFiles)
      ? projectFiles.filter(
          (f): f is ProjectFilePayload =>
            Boolean(f) &&
            typeof f.path === 'string' &&
            typeof f.content === 'string' &&
            !isServerPathExcluded(f.path, safeExcludes)
        )
      : [];

    const safeActivePath =
      typeof activeFilePath === 'string' && !isServerPathExcluded(activeFilePath, safeExcludes)
        ? activeFilePath
        : null;

    const safeMentions: string[] = Array.isArray(mentionedPaths)
      ? mentionedPaths.filter(
          (p): p is string => typeof p === 'string' && !isServerPathExcluded(p, safeExcludes)
        )
      : [];

    const safeIdeKnowledge =
      typeof ideKnowledgeContext === 'string' ? ideKnowledgeContext.slice(0, 24000) : null;

    const systemInstruction = buildProjectSystemInstruction({
      files: rawFiles,
      activeFilePath: safeActivePath,
      activeCursorLine: typeof activeCursorLine === 'number' ? activeCursorLine : null,
      mentionedPaths: safeMentions,
      excludePatterns: safeExcludes,
      sqlDialect: typeof sqlDialect === 'string' ? sqlDialect : 'postgresql',
      scope: scope === 'active' ? 'active' : 'project',
      ideKnowledgeContext: safeIdeKnowledge,
    });

    const historyMessages = Array.isArray(messages)
      ? messages
          .slice(-12, -1)
          .filter(
            (m): m is { role: 'user' | 'assistant'; content: string } =>
              Boolean(m) &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string' &&
              m.content.trim().length > 0
          )
          .map((m) => ({ role: m.role, content: m.content }))
      : [];

    return {
      google,
      systemInstruction,
      modelMessages: [...historyMessages, { role: 'user' as const, content: userPrompt }],
      indexedFiles: rawFiles.length,
      excludedPatterns: safeExcludes.length,
    };
  }

  // Robust Token-by-Token Streaming Endpoint powered by Vercel AI SDK streamText
  app.post('/api/ai/stream', async (req, res) => {
    const prepared = prepareAiRequest((req.body ?? {}) as Record<string, unknown>);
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
    req.on('close', () => {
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
        provider: 'vercel-ai-sdk/gemini-helium',
        mode: 'mentor-no-vibecode',
        indexedFiles: prepared.indexedFiles,
        excludedPatterns: prepared.excludedPatterns,
      });

      const streamResult = streamText({
        model: prepared.google('gemini-helium'),
        system: prepared.systemInstruction,
        messages: prepared.modelMessages,
        maxRetries: 2,
        abortSignal: abortController.signal,
      });

      let emittedChars = 0;
      for await (const delta of streamResult.textStream) {
        if (abortController.signal.aborted) break;
        if (delta) {
          emittedChars += delta.length;
          sendEvent({ type: 'delta', text: delta });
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

  // Non-streaming fallback endpoint (also powered by Vercel AI SDK with retries)
  app.post('/api/ai', async (req, res) => {
    try {
      const prepared = prepareAiRequest((req.body ?? {}) as Record<string, unknown>);
      if ('error' in prepared) {
        res.status(prepared.status ?? 400).json({ error: prepared.error });
        return;
      }

      const result = await generateText({
        model: prepared.google('gemini-helium'),
        system: prepared.systemInstruction,
        messages: prepared.modelMessages,
        maxRetries: 2,
      });

      const reply = result.text?.trim();
      if (!reply) {
        res.status(502).json({ error: 'The AI model returned an empty response. Please try again.' });
        return;
      }

      res.json({
        reply,
        provider: 'vercel-ai-sdk/gemini-helium',
        mode: 'mentor-no-vibecode',
        indexedFiles: prepared.indexedFiles,
        excludedPatterns: prepared.excludedPatterns,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI request failed';
      res.status(500).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use(async (_req, res) => {
      const html = await fs.readFile(path.join(distDir, 'index.html'), 'utf-8');
      res.setHeader('Content-Type', 'text/html').send(html);
    });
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
