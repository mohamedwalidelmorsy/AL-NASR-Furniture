'use client';

import { useEffect, useSyncExternalStore } from 'react';
import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { GA_MEASUREMENT_ID, CONSENT_STORAGE_KEY, type ConsentChoice } from './config';
import { track } from './track';
import type { Locale } from '@/i18n/routing';

/**
 * Consent-aware GA4 (basic consent mode). Rendered by the layout only when a real Measurement ID is configured.
 *  - Before a choice: a small bilingual consent bar; Google's script is NOT loaded and nothing is sent.
 *  - "Decline": nothing is loaded, ever (until the visitor clears the choice).
 *  - "Accept": gtag.js loads with ad features and Google signals off; page views are sent on every client navigation.
 * Contact clicks are captured by one delegated listener (WhatsApp and tel: links anywhere on the page); events carry
 * only the link location type — never the number itself.
 */
const COPY: Record<Locale, { text: string; accept: string; decline: string; label: string }> = {
  en: { label: 'Analytics consent', text: 'We use Google Analytics to understand which pages and designs are useful. No ads, no personal details.', accept: 'Accept', decline: 'Decline' },
  ar: { label: 'الموافقة على التحليلات', text: 'نستخدم Google Analytics لمعرفة الصفحات والتصميمات المفيدة للزوار. بدون إعلانات وبدون بيانات شخصية.', accept: 'موافق', decline: 'رفض' },
};

const readChoice = (): ConsentChoice | null => {
  try { const v = window.localStorage.getItem(CONSENT_STORAGE_KEY); return v === 'granted' || v === 'denied' ? v : null; } catch { return null; }
};

// Consent choice as an external store: 'unknown' on the server and before hydration, then localStorage.
const consentListeners = new Set<() => void>();
let memoryChoice: ConsentChoice | null = null; // fallback when storage is blocked
const consentStore = {
  subscribe(cb: () => void) { consentListeners.add(cb); window.addEventListener('storage', cb); return () => { consentListeners.delete(cb); window.removeEventListener('storage', cb); }; },
  get: (): ConsentChoice | null => readChoice() ?? memoryChoice,
  server: (): 'unknown' => 'unknown',
  set(c: ConsentChoice) {
    try { window.localStorage.setItem(CONSENT_STORAGE_KEY, c); } catch { memoryChoice = c; }
    consentListeners.forEach((l) => l());
  },
};

/** Where on the page a contact link sits — a coarse, non-identifying location label. */
const linkLocation = (el: Element): string => {
  if (el instanceof HTMLElement && getComputedStyle(el).position === 'fixed') return 'floating_button';
  if (el.closest('header')) return 'header';
  if (el.closest('footer')) return 'footer';
  return 'page_body';
};

export function Analytics({ locale }: { locale: Locale }) {
  const choice = useSyncExternalStore<ConsentChoice | null | 'unknown'>(consentStore.subscribe, consentStore.get, consentStore.server);
  const pathname = usePathname();

  // gtag queue + config (once). Events queue in dataLayer until gtag.js has loaded, so nothing is lost or duplicated.
  useEffect(() => {
    if (choice !== 'granted' || !GA_MEASUREMENT_ID || typeof window.gtag === 'function') return;
    window.dataLayer = window.dataLayer || [];
    // eslint-disable-next-line prefer-rest-params
    window.gtag = function gtag() { window.dataLayer!.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
    window.gtag('config', GA_MEASUREMENT_ID, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
  }, [choice]);

  // Page views (manual, so client-side navigations are counted once each).
  useEffect(() => {
    if (choice !== 'granted') return;
    const t = window.setTimeout(() => {
      track('page_view', { page_path: pathname, page_location: window.location.origin + pathname, page_title: document.title, locale }, pathname);
    }, 0);
    return () => window.clearTimeout(t);
  }, [choice, pathname, locale]);

  // Delegated contact-click tracking.
  useEffect(() => {
    if (choice !== 'granted') return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a) return;
      const href = a.getAttribute('href') ?? '';
      const where = linkLocation(a);
      if (/^https:\/\/wa\.me\//.test(href)) track('whatsapp_click', { link_location: where, locale, page_path: pathname }, `${where}|${pathname}`);
      else if (href.startsWith('tel:')) track('phone_click', { link_location: where, locale, page_path: pathname }, `${where}|${pathname}`);
    };
    document.addEventListener('click', onClick, { capture: true });
    return () => document.removeEventListener('click', onClick, { capture: true });
  }, [choice, locale, pathname]);

  if (!GA_MEASUREMENT_ID) return null;

  const decide = (c: ConsentChoice) => consentStore.set(c);
  const t = COPY[locale];

  return (
    <>
      {choice === 'granted' && (
        <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`} strategy="afterInteractive" />
      )}
      {choice === null && (
        <div role="region" aria-label={t.label} data-testid="analytics-consent"
          style={{ position: 'fixed', insetInline: 12, bottom: 12, zIndex: 60, maxWidth: 560, marginInline: 'auto', padding: '14px 16px', background: '#fff', border: '1px solid #D8D2C9', borderRadius: 10, boxShadow: '0 6px 24px rgba(37,37,37,.12)', display: 'flex', flexWrap: 'wrap', gap: '10px 16px', alignItems: 'center', fontSize: 14, color: '#252525' }}>
          <p style={{ margin: 0, flex: '1 1 260px' }}>{t.text}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => decide('denied')} style={{ minHeight: 40, padding: '0 14px', border: '1px solid #D8D2C9', borderRadius: 6, background: '#fff', cursor: 'pointer', fontWeight: 600 }}>{t.decline}</button>
            <button type="button" onClick={() => decide('granted')} style={{ minHeight: 40, padding: '0 14px', border: 0, borderRadius: 6, background: '#584838', color: '#fff', cursor: 'pointer', fontWeight: 600 }}>{t.accept}</button>
          </div>
        </div>
      )}
    </>
  );
}
