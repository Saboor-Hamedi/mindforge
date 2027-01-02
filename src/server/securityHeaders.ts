/**
 * @file src/server/securityHeaders.ts
 * @description Express security headers (iFrame-compatible CSP without X-Frame-Options),
 * sliding-window API rate limiter, and safe payload-too-large / JSON error guard.
 */
import type { Request, Response, NextFunction, RequestHandler, ErrorRequestHandler } from 'express';

/**
 * Adds baseline security headers compatible with Vite dev mode and embedded preview iframes.
 * Deliberately omits X-Frame-Options so the AI Studio preview frame works seamlessly.
 */
export function securityHeadersMiddleware(): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https: asset: http://asset.localhost https://asset.localhost",
        "connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost asset: http://asset.localhost https://asset.localhost ws: wss: https: http://127.0.0.1:* http://localhost:*",
        "frame-src 'self' blob: data:",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')
    );
    next();
  };
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', 'tauri.localhost']);

/**
 * Blocks cross-site browser requests to `/api/*` while allowing same-origin requests
 * (including reverse-proxied preview hosts), loopback desktop origins, and non-browser
 * clients that omit the `Origin` header.
 */
export function createApiOriginGuard(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const rawOrigin = req.get('origin');
    if (!rawOrigin || rawOrigin === 'null') {
      next();
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(rawOrigin);
    } catch {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const originHost = parsed.host.toLowerCase();
    const originHostname = parsed.hostname.toLowerCase();
    const forwardedHost = (req.get('x-forwarded-host') || '').split(',')[0].trim().toLowerCase();
    const hostHeader = (req.get('host') || '').trim().toLowerCase();

    if (
      (forwardedHost && originHost === forwardedHost) ||
      (hostHeader && originHost === hostHeader) ||
      LOOPBACK_HOSTS.has(originHostname)
    ) {
      next();
      return;
    }

    res.status(403).json({ error: 'Cross-origin API request blocked.' });
  };
}

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight in-memory sliding-window rate limiter for /api/* routes.
 * Limits abusive bursts without adding external dependencies or slowing local IDE workflows.
 */
export function createApiRateLimiter(opts?: {
  windowMs?: number;
  maxRequests?: number;
  maxAiRequests?: number;
}): RequestHandler {
  const windowMs = opts?.windowMs ?? 60_000;
  const maxRequests = opts?.maxRequests ?? 240;
  const maxAiRequests = opts?.maxAiRequests ?? 45;
  const generalBuckets = new Map<string, RateBucket>();
  const aiBuckets = new Map<string, RateBucket>();

  // Periodically prune expired buckets so memory stays bounded
  const pruneTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of generalBuckets) {
      if (v.resetAt <= now) generalBuckets.delete(k);
    }
    for (const [k, v] of aiBuckets) {
      if (v.resetAt <= now) aiBuckets.delete(k);
    }
  }, Math.max(windowMs, 60_000));
  if (typeof pruneTimer.unref === 'function') pruneTimer.unref();

  const checkBucket = (
    map: Map<string, RateBucket>,
    key: string,
    limit: number
  ): { allowed: boolean; retryAfterSec: number; remaining: number } => {
    const now = Date.now();
    const existing = map.get(key);
    if (!existing || existing.resetAt <= now) {
      map.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSec: 0, remaining: limit - 1 };
    }
    existing.count += 1;
    if (existing.count > limit) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
        remaining: 0,
      };
    }
    return { allowed: true, retryAfterSec: 0, remaining: limit - existing.count };
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'local';
    const isAi = req.path === '/ai' || req.path.startsWith('/ai/');
    const result = isAi
      ? checkBucket(aiBuckets, `ai:${ip}`, maxAiRequests)
      : checkBucket(generalBuckets, `api:${ip}`, maxRequests);

    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please slow down and try again shortly.',
      });
      return;
    }
    next();
  };
}

/**
 * Friendly error handler for oversized JSON payloads or malformed JSON bodies.
 */
export const jsonBodyErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (!err) return next();
  if ((err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({
      error: 'Request payload is too large. Send changed files only or narrow context scope.',
    });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  next(err);
};
