/**
 * @file src/server/webScan.ts
 * @description SSRF-guarded passive HTTP/TLS/header/cookie security scanner used by systemRoutes.
 */
import dns from 'node:dns/promises';
import net from 'node:net';

export type ScanCategory = 'Headers' | 'Cookies' | 'Tls' | 'Disclosure' | 'Injection' | 'Outdated';
export type ScanSeverity = 'Low' | 'Medium' | 'High';

export interface Finding {
  category: ScanCategory;
  severity: ScanSeverity;
  title: string;
  description: string;
}

export interface ScanResult {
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

export function isPrivateIp(ip: string): boolean {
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

export async function validatePublicUrl(rawUrl: string): Promise<URL> {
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

export async function runWebScan(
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
