import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeProducts, archivedProducts, categories, mergedProducts } from '@/lib/catalog';
// @ts-expect-error — plain ESM helper shared with the production Worker
import { isIndexableRequest } from '../cloudflare/shared/indexing.mjs';

const SITE = 'https://alnasrfurniture.com';

/** Re-import modules with a given public env (siteConfig reads NEXT_PUBLIC_* at import time). */
async function withEnv<T>(env: Record<string, string | undefined>, load: () => Promise<T>): Promise<T> {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) { if (v === undefined) vi.stubEnv(k, ''); else vi.stubEnv(k, v); }
  return load();
}
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('clampDescription', () => {
  it('keeps short text, collapses whitespace, cuts long text at a word boundary ≤ 158 chars', async () => {
    const { clampDescription } = await import('@/lib/seo');
    expect(clampDescription('  a   b ')).toBe('a b');
    const long = 'word '.repeat(80);
    const out = clampDescription(long)!;
    expect(out.length).toBeLessThanOrEqual(158);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/\s…$/);
    expect(clampDescription('')).toBeUndefined();
  });
});

describe('pageMetadata (indexing ON build)', () => {
  it('self canonical, reciprocal hreflang + x-default, absolute OG image, index robots', async () => {
    const { pageMetadata } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE, NEXT_PUBLIC_ALLOW_INDEXING: 'true' }, () => import('@/lib/seo'));
    const ar = pageMetadata({ locale: 'ar', path: 'collections/bedrooms', title: 'x', description: 'y' });
    expect(ar.alternates?.canonical).toBe(`${SITE}/ar/collections/bedrooms`);
    expect(ar.alternates?.languages).toEqual({ en: `${SITE}/en/collections/bedrooms`, ar: `${SITE}/ar/collections/bedrooms`, 'x-default': `${SITE}/en/collections/bedrooms` });
    const og = ar.openGraph as { images: { url: string }[]; locale: string };
    expect(og.images[0].url).toBe(`${SITE}/og/alnasr-furniture-brand-1200x630.jpg`);
    expect(og.locale).toBe('ar_EG');
    expect(ar.robots).toMatchObject({ index: true, follow: true });
    const util = pageMetadata({ locale: 'en', path: 'inquiry', title: 'x', noindex: true });
    expect(util.robots).toMatchObject({ index: false, follow: true });
  });
  it('indexing OFF build: every page is noindex,nofollow', async () => {
    const { pageMetadata } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE, NEXT_PUBLIC_ALLOW_INDEXING: 'false' }, () => import('@/lib/seo'));
    expect(pageMetadata({ locale: 'en', title: 'x' }).robots).toEqual({ index: false, follow: false });
  });
});

describe('brand discovery', () => {
  it('puts the localized brand first on home pages while keeping URL signals unchanged', async () => {
    const { pageMetadata } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE, NEXT_PUBLIC_ALLOW_INDEXING: 'true' }, () => import('@/lib/seo'));
    const en = pageMetadata({ locale: 'en', title: 'Egyptian Furniture Supplier & Exporter', brandFirst: true });
    const ar = pageMetadata({ locale: 'ar', title: 'مورد ومصدّر الأثاث المصري بالجملة', brandFirst: true });
    expect(en.title).toEqual({ absolute: 'AL NASR FURNITURE — Egyptian Furniture Supplier & Exporter' });
    expect(ar.title).toEqual({ absolute: 'النصر للأثاث — مورد ومصدّر الأثاث المصري بالجملة' });
    expect(en.alternates?.canonical).toBe(`${SITE}/en`);
    expect(ar.alternates?.canonical).toBe(`${SITE}/ar`);
    expect(ar.openGraph?.siteName).toBe('AL NASR FURNITURE');
    expect(pageMetadata({ locale: 'en', path: 'about', title: 'About' }).title).toEqual({ absolute: 'About — AL NASR FURNITURE' });
  });
  it('uses one domain-level identity for both languages', async () => {
    const { organizationJsonLd, websiteJsonLd } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE }, () => import('@/lib/seo'));
    const org = organizationJsonLd();
    expect(org).toMatchObject({ '@id': `${SITE}/#organization`, url: `${SITE}/`, name: 'AL NASR FURNITURE' });
    expect(websiteJsonLd()).toMatchObject({ '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'AL NASR FURNITURE', alternateName: 'النصر للأثاث', publisher: { '@id': org['@id'] } });
  });
});

describe('robots.txt', () => {
  it('blocks everything until indexing is approved', async () => {
    const { default: robots } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE, NEXT_PUBLIC_ALLOW_INDEXING: 'false' }, () => import('@/app/robots'));
    expect(robots()).toEqual({ rules: { userAgent: '*', disallow: '/' } });
  });
  it('when approved: allows the site, blocks only /api/, points to the canonical sitemap', async () => {
    const { default: robots } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE, NEXT_PUBLIC_ALLOW_INDEXING: 'true' }, () => import('@/app/robots'));
    expect(robots()).toEqual({ rules: { userAgent: '*', allow: '/', disallow: ['/api/'] }, sitemap: `${SITE}/sitemap.xml` });
  });
});

describe('sitemap.xml', () => {
  it('lists only canonical, indexable URLs for both locales with reciprocal alternates, x-default and product images', async () => {
    const { default: sitemap } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE }, () => import('@/app/sitemap'));
    const sm = sitemap();
    const urls = sm.map((e) => e.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every((u) => u.startsWith(`${SITE}/en`) || u.startsWith(`${SITE}/ar`))).toBe(true);
    expect(urls.some((u) => /workers\.dev|localhost|\/api\/|\/inquiry/.test(u))).toBe(false);
    for (const p of [...archivedProducts(), ...mergedProducts()]) expect(urls.some((u) => u.endsWith(`/${p.slug}`) && !activeProducts().some((a) => a.slug === p.slug))).toBe(false);
    expect(urls.length).toBe(2 * (7 + categories.length + activeProducts().length));
    expect(urls.some((u) => u.endsWith('/privacy'))).toBe(false); // noindex until the owner approves the wording
    for (const e of sm) {
      const l = e.alternates!.languages as Record<string, string>;
      expect(Object.keys(l).sort()).toEqual(['ar', 'en', 'x-default']);
      expect(l['x-default']).toBe(l.en);
      expect([l.en, l.ar]).toContain(e.url);
    }
    const product = sm.find((e) => e.url.includes('/collections/') && e.url.split('/').length === 7)!;
    expect(product.images?.length).toBeGreaterThan(0);
    expect(product.images!.every((i) => i.startsWith(`${SITE}/`))).toBe(true);
  });
});

describe('structured data', () => {
  it('Product JSON-LD uses real catalog fields and never invents offers, prices, ratings or reviews', async () => {
    const { productJsonLd } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE }, () => import('@/lib/seo'));
    const d = productJsonLd({ name: 'N', description: 'D', code: 'PV-BR-01', path: '/en/collections/bedrooms/x', images: ['/a.webp'], category: 'Bedroom Sets' });
    expect(d).toMatchObject({ '@type': 'Product', sku: 'PV-BR-01', url: `${SITE}/en/collections/bedrooms/x`, image: [`${SITE}/a.webp`] });
    for (const k of ['offers', 'aggregateRating', 'review', 'price', 'availability', 'gtin']) expect(d).not.toHaveProperty(k);
  });
  it('Organization carries only owner-supplied identity: legal name, head office, monogram — no ratings or certifications', async () => {
    const { organizationJsonLd } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE }, () => import('@/lib/seo'));
    const o = organizationJsonLd();
    expect(o).toMatchObject({
      legalName: 'Al Nasr Establishment for Import and Export', logo: `${SITE}/icon-192.png`,
      address: { streetAddress: '4 Ahmed Abu Mansour St, Kafr Essam', addressLocality: 'Tanta', addressCountry: 'EG' },
    });
    for (const k of ['aggregateRating', 'award', 'hasCredential', 'numberOfEmployees', 'foundingDate', 'taxID']) expect(o).not.toHaveProperty(k);
  });
  it('BreadcrumbList gives the last crumb the page URL', async () => {
    const { breadcrumbJsonLd } = await withEnv({ NEXT_PUBLIC_SITE_URL: SITE }, () => import('@/lib/seo'));
    const b = breadcrumbJsonLd([{ label: 'Home', href: '/en' }, { label: 'About' }], '/en/about');
    expect(b.itemListElement[1]).toEqual({ '@type': 'ListItem', position: 2, name: 'About', item: `${SITE}/en/about` });
  });
});

describe('Worker indexing gate (canonical host only)', () => {
  const env = { ALLOW_INDEXING: 'true', CANONICAL_HOST: 'alnasrfurniture.com' };
  it('indexable only on the canonical host when ALLOW_INDEXING=true', () => {
    expect(isIndexableRequest(env, 'https://alnasrfurniture.com/en')).toBe(true);
    expect(isIndexableRequest(env, 'https://al-nasr-furniture.alnasr-staging.workers.dev/en')).toBe(false);
    expect(isIndexableRequest(env, 'https://www.alnasrfurniture.com/en')).toBe(false);
    expect(isIndexableRequest({ ...env, ALLOW_INDEXING: 'false' }, 'https://alnasrfurniture.com/en')).toBe(false);
    expect(isIndexableRequest({ ALLOW_INDEXING: 'true' }, 'https://alnasrfurniture.com/en')).toBe(false);
  });
});

describe('analytics (GA4)', () => {
  beforeEach(() => { window.localStorage.clear(); delete window.gtag; });

  it('is completely off without a real Measurement ID', async () => {
    const cfg = await withEnv({ NEXT_PUBLIC_GA_MEASUREMENT_ID: 'G-PLACEHOLDER-XYZ' }, () => import('@/features/analytics/config'));
    expect(cfg.analyticsConfigured).toBe(false);
    const { track } = await import('@/features/analytics/track');
    window.localStorage.setItem('alnasr.consent.analytics.v1', 'granted');
    window.gtag = vi.fn();
    expect(track('phone_click', { link_location: 'header' })).toBe(false);
    expect(window.gtag).not.toHaveBeenCalled();
  });

  it('sends nothing without consent; strips PII and unknown keys; de-duplicates', async () => {
    const { track, sanitize } = await withEnv({ NEXT_PUBLIC_GA_MEASUREMENT_ID: 'G-ABC123DEF4' }, () => import('@/features/analytics/track'));
    window.gtag = vi.fn();
    expect(track('whatsapp_click', { link_location: 'footer' })).toBe(false); // no consent yet
    window.localStorage.setItem('alnasr.consent.analytics.v1', 'granted');
    expect(track('whatsapp_click', { link_location: 'footer' }, 'k')).toBe(true);
    expect(track('whatsapp_click', { link_location: 'footer' }, 'k')).toBe(false); // duplicate
    expect(sanitize({ item_id: 'PV-BR-01', email: 'a@b.c', name: 'X', link_location: '+20 107 005 1752', quantity: 3 })).toEqual({ item_id: 'PV-BR-01', quantity: 3 });
  });

  it('generate_lead fires ONLY after a real 2xx RFQ response', async () => {
    const mod = await withEnv({ NEXT_PUBLIC_GA_MEASUREMENT_ID: 'G-ABC123DEF4' }, () => import('@/features/rfq/client'));
    window.localStorage.setItem('alnasr.consent.analytics.v1', 'granted');
    const gtag = vi.fn(); window.gtag = gtag;
    const payload = { items: [{ collection_id: 'x', code: 'C', quantity: 1, unit: 'set' }], locale: 'en' } as never;
    const names = () => gtag.mock.calls.map((c) => c[1]);

    await expect(mod.submitRfq(payload, async () => Response.json({ error: 'not_configured' }, { status: 503 }))).rejects.toThrow();
    expect(names()).toContain('rfq_submit_failed');
    expect(names()).not.toContain('generate_lead');

    await expect(mod.submitRfq(payload, async () => { throw new TypeError('offline'); })).rejects.toThrow();
    expect(names()).not.toContain('generate_lead');

    await mod.submitRfq(payload, async () => Response.json({ reference: 'RFQ-1' }, { status: 200 }));
    expect(names()).toContain('generate_lead');
    expect(JSON.stringify(gtag.mock.calls)).not.toMatch(/@|\+20/);
  });
});
