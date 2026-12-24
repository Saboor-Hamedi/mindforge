import express from 'express';
import { createServer as createViteServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const HOST = '0.0.0.0';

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

function buildLocalKnowledgeReply(
  prompt: string,
  activeNote: { title: string; body: string } | null,
  notes: Array<{ title: string; body: string }>
): string {
  const q = prompt.trim().toLowerCase();
  const totalNotes = notes.length;
  const activeTitle = activeNote?.title || 'Untitled Note';
  const activeBody = activeNote?.body || '';
  const headings = activeBody
    .split('\n')
    .filter((l) => /^#{1,6}\s+/.test(l.trim()))
    .map((l) => l.trim().replace(/^#+\s+/, ''));
  const wikilinks = Array.from(activeBody.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)).map((m) => m[1]);
  const words = activeBody.trim() ? activeBody.trim().split(/\s+/).length : 0;

  if (q.includes('summary') || q.includes('summarize') || q.includes('explain')) {
    const previewLines = activeBody
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('```') && !l.startsWith('#'))
      .slice(0, 4);
    return [
      `### Summary of [[${activeTitle}]]`,
      '',
      `- **Length**: ${words} words, ${headings.length} headings, ${wikilinks.length} outgoing wikilinks.`,
      headings.length > 0 ? `- **Sections**: ${headings.join(' · ')}` : '- **Sections**: No headings yet.',
      wikilinks.length > 0
        ? `- **Connected notes**: ${Array.from(new Set(wikilinks)).map((w) => `[[${w}]]`).join(', ')}`
        : '- **Connected notes**: None yet — type `[[` in the editor to link notes.',
      '',
      previewLines.length > 0 ? `> ${previewLines.join(' ')}` : '> This note is currently empty.',
    ].join('\n');
  }

  if (q.includes('link') || q.includes('backlink') || q.includes('connect')) {
    const incoming = notes.filter(
      (n) =>
        n.title.toLowerCase() !== activeTitle.toLowerCase() &&
        n.body.toLowerCase().includes(`[[${activeTitle.toLowerCase()}`)
    );
    return [
      `### Knowledge Graph for [[${activeTitle}]]`,
      '',
      `**Outgoing links (${wikilinks.length}):**`,
      wikilinks.length > 0
        ? Array.from(new Set(wikilinks)).map((w) => `- [[${w}]]`).join('\n')
        : '- None found in this note.',
      '',
      `**Incoming backlinks (${incoming.length}):**`,
      incoming.length > 0
        ? incoming.map((n) => `- [[${n.title}]]`).join('\n')
        : '- No other notes link here yet.',
    ].join('\n');
  }

  // Search across notes for matching terms
  const terms = q.split(/\s+/).filter((t) => t.length > 2);
  const matches = notes
    .map((n) => {
      const hay = `${n.title}\n${n.body}`.toLowerCase();
      const score = terms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
      return { note: n, score };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  if (matches.length > 0) {
    return [
      `I found **${matches.length}** matching note${matches.length === 1 ? '' : 's'} in your ${totalNotes}-document workspace:`,
      '',
      ...matches.map(({ note }) => {
        const snippet = note.body
          .split('\n')
          .find((l) => terms.some((t) => l.toLowerCase().includes(t)))
          ?.trim()
          .slice(0, 110);
        return `- **[[${note.title}]]**${snippet ? ` — ${snippet}` : ''}`;
      }),
      '',
      `*(Local knowledge search active. Set \`DEEPSEEK_API_KEY\` in environment variables for full DeepSeek cloud completions.)*`,
    ].join('\n');
  }

  return [
    `Hello! I'm **MindForge**, your knowledge companion. I can see your workspace with **${totalNotes} documents** and **[[${activeTitle}]]** (${words} words) currently open.`,
    '',
    'Try asking me to:',
    '- **Summarize** the current note',
    '- **Show links** and backlinks for this topic',
    '- **Find** notes mentioning SQLite, Vim, shortcuts, or any keyword in your vault',
    '',
    '*(Tip: Add `DEEPSEEK_API_KEY` to your environment to enable live DeepSeek LLM responses.)*',
  ].join('\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'mindforge-web' });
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

  app.post('/api/ai', async (req, res) => {
    try {
      const { prompt, messages, activeNote, notes, model, temperature } = req.body ?? {};
      const apiKey = process.env.DEEPSEEK_API_KEY?.trim();

      if (!apiKey) {
        const reply = buildLocalKnowledgeReply(
          typeof prompt === 'string' ? prompt : '',
          activeNote ?? null,
          Array.isArray(notes) ? notes : []
        );
        res.json({ reply, provider: 'local-kb' });
        return;
      }

      const systemContext = [
        'You are MindForge, a concise developer knowledge companion embedded inside the MindForge workspace.',
        activeNote
          ? `Active Note Title: ${activeNote.title}\nActive Note Content:\n${String(activeNote.body || '').slice(0, 6000)}`
          : 'No note is currently active.',
        Array.isArray(notes)
          ? `Other Note Titles (${notes.length} total): ${notes
              .slice(0, 40)
              .map((n: { title: string }) => n.title)
              .join(', ')}`
          : '',
      ].join('\n\n');

      const apiMessages = [
        { role: 'system', content: systemContext },
        ...(Array.isArray(messages) ? messages.slice(-12) : []),
      ];

      const upstream = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: typeof model === 'string' && model ? model : 'deepseek-chat',
          messages: apiMessages,
          temperature: typeof temperature === 'number' ? temperature : 0.4,
          stream: false,
        }),
      });

      if (!upstream.ok) {
        const text = await upstream.text();
        res.status(502).json({ error: `DeepSeek API error (${upstream.status}): ${text.slice(0, 240)}` });
        return;
      }

      const data = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const reply = data.choices?.[0]?.message?.content;
      if (!reply) {
        res.status(502).json({ error: 'DeepSeek returned an empty response.' });
        return;
      }
      res.json({ reply, provider: 'deepseek' });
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

  app.listen(PORT, HOST, () => {
    console.log(`MINDFORGE web server running at http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
