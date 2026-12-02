import type { D1Database } from './env'

/** Cloudflare sets this header; a browser cannot choose it. */
export function clientIp(request: Request): string {
  // Local `wrangler dev` reports every request as loopback. Treat that as no
  // client IP so test traffic is not throttled under one shared key; hosted
  // requests always carry the real CF-Connecting-IP.
  const host = new URL(request.url).hostname
  if (host === '127.0.0.1' || host === 'localhost' || host === '0.0.0.0' || host === '[::1]' || host === '::1') return ''
  return (request.headers.get('CF-Connecting-IP') ?? '').trim().slice(0, 64)
}

export interface RateLimitResult {
  allowed: boolean
  retryAt: string | null
}

/**
 * Fixed-window limiter backed by D1. The upsert is one statement so parallel
 * requests cannot all read the same count and slip through together.
 */
export async function consumeRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  // Cloudflare always supplies CF-Connecting-IP. If it is absent (local dev or
  // a proxy stripping it), skip IP limits rather than throttling everyone
  // under one empty key; username limits below still apply.
  if (!key.trim()) return { allowed: true, retryAt: null }
  const stamp = new Date().toISOString()
  const reset = new Date(Date.now() + windowMs).toISOString()
  try {
    const row = await db
      .prepare(
        `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET
           count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
           reset_at = CASE WHEN rate_limits.reset_at <= ? THEN excluded.reset_at ELSE rate_limits.reset_at END
         RETURNING count, reset_at`,
      )
      .bind(key.slice(0, 200), reset, stamp, stamp)
      .first<{ count: number; reset_at: string }>()
    if (!row) return { allowed: true, retryAt: null }
    return { allowed: row.count <= limit, retryAt: row.reset_at }
  } catch {
    // A limiter outage must not take authentication down. Cloudflare's own
    // edge still absorbs volumetric abuse; this is the application-level net.
    return { allowed: true, retryAt: null }
  }
}

export async function clearRateLimit(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key.slice(0, 200)).run()
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' https: wss: https://cloudflareinsights.com",
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://freebuff.com https://*.freebuff.com https://*.freebuff.page https://*.style.dev",
  'upgrade-insecure-requests',
].join('; ')

/** Headers for both the Worker API and the static SPA it serves. */
export function withSecurityHeaders(response: Response, url: URL): Response {
  const headers = new Headers(response.headers)
  headers.set('Content-Security-Policy', CSP)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(self)')
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('X-Permitted-Cross-Domain-Policies', 'none')
  headers.set('X-Robots-Tag', 'noindex, nofollow')
  if (url.protocol === 'https:') headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
