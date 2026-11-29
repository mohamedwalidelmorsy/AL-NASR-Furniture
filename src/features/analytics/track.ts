import { analyticsConfigured, CONSENT_STORAGE_KEY } from './config';

/**
 * The only way the app sends analytics events. Guarantees:
 *  - no-op unless GA4 is configured AND the visitor accepted analytics AND gtag has loaded;
 *  - parameters are allow-listed (no names, e-mails, phone numbers, messages or free text can be sent);
 *  - duplicate events (same name + key within DEDUPE_MS, e.g. double clicks / re-renders) are dropped.
 */
export type AnalyticsEvent =
  | 'whatsapp_click' | 'phone_click' | 'view_item' | 'add_to_inquiry'
  | 'rfq_submit_attempt' | 'rfq_submit_failed' | 'generate_lead' | 'language_change' | 'page_view';

type Param = string | number | boolean;
const ALLOWED = new Set(['item_id', 'item_category', 'quantity', 'locale', 'from_locale', 'to_locale', 'link_location', 'failure_reason', 'lead_source', 'page_path', 'page_location', 'page_title', 'items_count']);

declare global { interface Window { gtag?: (...args: unknown[]) => void; dataLayer?: unknown[] } }

const DEDUPE_MS = 1500;
const recent = new Map<string, number>();

export function consentGranted(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(CONSENT_STORAGE_KEY) === 'granted'; } catch { return false; }
}

/** Remove anything that is not an allow-listed, short, non-contact value. Exported for tests. */
export function sanitize(params: Record<string, unknown>): Record<string, Param> {
  const out: Record<string, Param> = {};
  for (const [k, v] of Object.entries(params)) {
    if (!ALLOWED.has(k)) continue;
    if (typeof v === 'number' || typeof v === 'boolean') { out[k] = v; continue; }
    if (typeof v !== 'string') continue;
    const s = v.slice(0, 100);
    if (/@|\+?\d[\d\s-]{6,}/.test(s) && k !== 'page_location' && k !== 'page_path') continue; // e-mail / phone-like
    out[k] = s;
  }
  return out;
}

export function track(event: AnalyticsEvent, params: Record<string, unknown> = {}, dedupeKey = ''): boolean {
  if (!analyticsConfigured || typeof window === 'undefined' || !consentGranted() || typeof window.gtag !== 'function') return false;
  const key = `${event}|${dedupeKey}`;
  const now = Date.now();
  const last = recent.get(key);
  if (last !== undefined && now - last < DEDUPE_MS) return false;
  recent.set(key, now);
  window.gtag('event', event, sanitize(params));
  return true;
}

/** Test helper. */
export const __resetAnalyticsDedupe = () => recent.clear();
