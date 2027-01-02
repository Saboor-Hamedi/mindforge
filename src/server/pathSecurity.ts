/**
 * @file src/server/pathSecurity.ts
 * @description Filesystem confinement, symlink escape protection, glob exclusion matching,
 * Python executable validation, and redirect-safe remote fetch utilities.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type ConfinedPathResult =
  | { ok: true; path: string }
  | { ok: false; status: number; error: string };

export type SafeFetchResult =
  | { ok: true; status: number; contentType: string; buffer: Buffer }
  | { ok: false; status: number; error: string };

const BLOCKED_SYSTEM_PREFIXES =
  process.platform === 'win32'
    ? ['C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)']
    : ['/etc', '/proc', '/sys', '/dev', '/boot', '/bin', '/sbin', '/usr', '/lib', '/lib64', '/var/run', '/root'];

export function isBlockedSystemPath(absPath: string): boolean {
  const norm = process.platform === 'win32' ? absPath.toLowerCase() : absPath;
  if (norm === path.parse(norm).root) return true;
  for (const prefix of BLOCKED_SYSTEM_PREFIXES) {
    const pNorm = process.platform === 'win32' ? prefix.toLowerCase() : prefix;
    if (norm === pNorm || norm.startsWith(pNorm + path.sep)) return true;
  }
  return false;
}

export function isPathInsideRoot(candidate: string, root: string): boolean {
  const c = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const r = process.platform === 'win32' ? root.toLowerCase() : root;
  const withSep = r.endsWith(path.sep) ? r : r + path.sep;
  return c === r || c.startsWith(withSep);
}

export function isValidPythonBin(bin: string): boolean {
  if (!bin || bin.includes('\0')) return false;
  const base = path.basename(bin).toLowerCase();
  return /^python(\d+(\.\d+)*)?(\.exe)?$/.test(base) || /^py(\.exe)?$/.test(base);
}

function serverGlobToRegex(pattern: string): RegExp | null {
  const cleaned = pattern
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/^\*\*\//, '');
  if (!cleaned) return null;
  const escaped = cleaned.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regexStr = escaped
    .replace(/\\\*\\\*/g, '.*')
    .replace(/\\\*/g, '[^/]*')
    .replace(/\\\?/g, '[^/]');
  try {
    return new RegExp(`^${regexStr}$`, 'i');
  } catch {
    return null;
  }
}

export function isServerPathExcluded(rawPath: string, patterns: string[]): boolean {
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
    const re = serverGlobToRegex(stripped);
    if (!re) continue;
    if (!stripped.includes('/')) {
      if (segments.some((seg) => re.test(seg))) return true;
    } else {
      if (re.test(normalized)) return true;
      if (normalized.toLowerCase().startsWith(`${stripped.toLowerCase()}/`)) return true;
    }
  }
  return false;
}

export async function fetchWithSafeRedirects(
  initialUrl: string,
  allowedHostTest: (hostname: string) => boolean,
  maxBytes: number,
  timeoutMs = 20000,
  maxHops = 4
): Promise<SafeFetchResult> {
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
      if (buf.length > maxBytes) {
        return { ok: false, status: 413, error: 'Remote file exceeds allowed size limit.' };
      }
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
}

export function createPathSecurityGuard() {
  const registeredWorkspaceRoots = new Set<string>();

  const registerWorkspaceRoot = (dirPath: string | null | undefined) => {
    if (!dirPath) return;
    const trimmed = dirPath.trim();
    if (!trimmed || trimmed.includes('\0')) return;
    const resolved = path.resolve(trimmed);
    if (!isBlockedSystemPath(resolved)) {
      registeredWorkspaceRoots.add(resolved);
    }
  };

  const getAllowedBaseRoots = (): string[] => {
    const home = os.homedir();
    const roots = [
      path.resolve(process.cwd()),
      path.resolve(path.join(home, 'Documents', 'MindForgeProjects')),
      path.resolve(path.join(home, '.mindforge')),
      path.resolve(os.tmpdir()),
      ...registeredWorkspaceRoots,
    ];
    return Array.from(new Set(roots));
  };

  const resolveConfinedPath = async (
    rawPath: string,
    opts?: { allowRoot?: boolean; rootHint?: string; allowedRoots?: string[] }
  ): Promise<ConfinedPathResult> => {
    const trimmed = rawPath.trim();
    if (!trimmed || trimmed.includes('\0')) {
      return { ok: false, status: 400, error: 'A valid file path is required.' };
    }
    const baseRoots = opts?.allowedRoots ?? getAllowedBaseRoots();
    const hintResolved =
      opts?.rootHint && opts.rootHint.trim() && !opts.rootHint.includes('\0')
        ? path.resolve(opts.rootHint.trim())
        : null;
    const safeHint =
      hintResolved && baseRoots.some((r) => isPathInsideRoot(hintResolved, r))
        ? hintResolved
        : process.cwd();
    const resolved = path.isAbsolute(trimmed)
      ? path.resolve(trimmed)
      : path.resolve(safeHint, trimmed);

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

  return {
    registerWorkspaceRoot,
    getAllowedBaseRoots,
    resolveConfinedPath,
    isBlockedSystemPath,
    isPathInsideRoot,
    isValidPythonBin,
    isServerPathExcluded,
    fetchWithSafeRedirects,
  };
}
