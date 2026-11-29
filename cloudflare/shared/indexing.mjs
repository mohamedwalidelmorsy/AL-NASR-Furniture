/**
 * Worker-level indexing gate (second gate next to the build-time NEXT_PUBLIC_ALLOW_INDEXING).
 * Indexable only when ALLOW_INDEXING === "true" AND the request host is exactly CANONICAL_HOST.
 * Any other host (e.g. al-nasr-furniture.<sub>.workers.dev) always stays noindex, so it can never become
 * duplicate content of alnasrfurniture.com. Missing CANONICAL_HOST ⇒ never indexable (fail-safe).
 */
export const NOINDEX = 'noindex, nofollow, noarchive';

export function isIndexableRequest(env, url) {
  if (!env || env.ALLOW_INDEXING !== 'true' || !env.CANONICAL_HOST) return false;
  let host;
  try { host = new URL(url).hostname; } catch { return false; }
  return host === env.CANONICAL_HOST;
}
