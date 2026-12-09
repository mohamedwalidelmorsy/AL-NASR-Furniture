/**
 * HTTP helper for the catalog sync: per-request timeout, retries with exponential backoff + jitter for transient
 * failures (network errors, 408/429/5xx, Google "rateLimitExceeded"/"userRateLimitExceeded" 403s), Retry-After
 * support, and typed errors so callers can tell "credentials are invalid" (never retried) from "service is busy".
 * Node built-ins only (runs before `npm ci`).
 */

export class SyncError extends Error {
  /** @param {string} code machine-readable reason (auth, rate_limit, not_found, http, network, timeout, validation, locked, safety) */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SyncError';
    this.code = code;
    this.details = details;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Google answers some quota errors with 403 + reason rateLimitExceeded / userRateLimitExceeded: those are transient. */
function isRateLimit403(body) {
  const reasons = JSON.stringify(body?.error?.errors ?? body?.error?.details ?? body?.error ?? '');
  return /rateLimitExceeded|userRateLimitExceeded|RATE_LIMIT_EXCEEDED|quotaExceeded/i.test(reasons);
}

function retryAfterMs(res) {
  const h = res?.headers?.get?.('retry-after');
  if (!h) return null;
  const s = Number(h);
  if (Number.isFinite(s)) return Math.min(s * 1000, 60_000);
  const t = Date.parse(h);
  return Number.isFinite(t) ? Math.min(Math.max(t - Date.now(), 0), 60_000) : null;
}

/**
 * fetch with timeout + retries. Returns the Response for 2xx; throws SyncError otherwise.
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number, retries?: number, baseDelayMs?: number, label?: string, fetchImpl?: typeof fetch, sleepImpl?: (ms:number)=>Promise<void>, onRetry?: (info:object)=>void }} opts
 */
export async function request(url, opts = {}) {
  const { timeoutMs = 30_000, retries = 5, baseDelayMs = 500, label = 'request', fetchImpl = fetch, sleepImpl = sleep, onRetry, ...init } = opts;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res;
    try {
      res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      lastErr = new SyncError(timedOut ? 'timeout' : 'network', `${label}: ${timedOut ? `timed out after ${timeoutMs} ms` : `network error (${e?.cause?.code ?? e?.message ?? e})`}`);
      if (attempt === retries) break;
      const wait = backoff(attempt, baseDelayMs);
      onRetry?.({ label, attempt: attempt + 1, waitMs: wait, reason: lastErr.code });
      await sleepImpl(wait);
      continue;
    }
    if (res.ok) return res;
    let body = null;
    const text = await res.text().catch(() => '');
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    const msg = body?.error?.message ?? body?.errors?.[0]?.message ?? text.slice(0, 300);
    const transient = res.status === 408 || res.status === 429 || res.status >= 500 || (res.status === 403 && isRateLimit403(body));
    if (!transient) {
      const code = res.status === 401 ? 'auth' : res.status === 403 ? 'forbidden' : res.status === 404 ? 'not_found' : 'http';
      throw new SyncError(code, `${label}: HTTP ${res.status} ${msg}`.trim(), { status: res.status });
    }
    lastErr = new SyncError(res.status === 429 || res.status === 403 ? 'rate_limit' : 'http', `${label}: HTTP ${res.status} ${msg}`.trim(), { status: res.status });
    if (attempt === retries) break;
    const wait = retryAfterMs(res) ?? backoff(attempt, baseDelayMs);
    onRetry?.({ label, attempt: attempt + 1, waitMs: wait, reason: lastErr.code, status: res.status });
    await sleepImpl(wait);
  }
  throw lastErr;
}

/** Exponential backoff with full jitter, capped at 32 s. */
export function backoff(attempt, baseDelayMs = 500) {
  const cap = Math.min(32_000, baseDelayMs * 2 ** attempt);
  return Math.round(cap / 2 + Math.random() * (cap / 2));
}

export async function requestJson(url, opts = {}) {
  const res = await request(url, opts);
  const text = await res.text();
  return text ? JSON.parse(text) : {};
}
