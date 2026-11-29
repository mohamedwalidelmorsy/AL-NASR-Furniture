import type { Metadata } from 'next';
import { locales, type Locale } from '@/i18n/routing';
import { siteConfig } from '@/lib/site-config';

export const absoluteUrl = (path: string) => `${siteConfig.siteUrl}${path}`;

/** Social sharing image (1200×630 JPEG crop of the approved homepage hero). */
export const DEFAULT_OG_IMAGE = { path: '/og/alnasr-furniture-1200x630.jpg', width: 1200, height: 630 } as const;
const DEFAULT_OG_ALT: Record<Locale, string> = {
  en: 'AL NASR FURNITURE — Egyptian furniture for wholesale and export',
  ar: 'النصر للأثاث — أثاث مصري للجملة والتصدير',
};

/** Max meta description length shown by search engines before truncation (≈155–160 chars). */
export const DESCRIPTION_MAX = 158;

/** Collapse whitespace and shorten at a word boundary so snippets are not cut mid-word. */
export function clampDescription(text: string | null | undefined, max = DESCRIPTION_MAX): string | undefined {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return undefined;
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const atSpace = cut.lastIndexOf(' ');
  return `${(atSpace > max * 0.6 ? cut.slice(0, atSpace) : cut).replace(/[\s,;:—–-]+$/u, '')}…`;
}

export interface SeoImage { path: string; width?: number; height?: number; alt: string }

/** Robots directives. Indexing is a single build-time switch (NEXT_PUBLIC_ALLOW_INDEXING); utility pages pass noindex. */
export function robotsFor(noindex?: boolean): Metadata['robots'] {
  if (!siteConfig.allowIndexing || noindex) return { index: false, follow: !siteConfig.allowIndexing ? false : true };
  return { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } };
}

/** Per-page metadata: localized title/description, self-canonical, reciprocal AR/EN hreflang + x-default, OG/Twitter. */
export function pageMetadata(opts: {
  locale: Locale; path?: string; title: string; description?: string; noindex?: boolean; image?: SeoImage;
}): Metadata {
  const { locale, path = '', title, noindex } = opts;
  const brand = siteConfig.brand[locale];
  const full = `${title} — ${brand}`;
  const description = clampDescription(opts.description);
  const tail = path ? `/${path}` : '';
  const languages: Record<string, string> = Object.fromEntries(locales.map((l) => [l, absoluteUrl(`/${l}${tail}`)]));
  languages['x-default'] = absoluteUrl(`/en${tail}`);
  const url = absoluteUrl(`/${locale}${tail}`);
  const img = opts.image ?? { ...DEFAULT_OG_IMAGE, alt: DEFAULT_OG_ALT[locale] };
  const images = [{ url: absoluteUrl(img.path), ...(img.width ? { width: img.width } : {}), ...(img.height ? { height: img.height } : {}), alt: img.alt }];
  return {
    title: { absolute: full },
    description,
    alternates: { canonical: url, languages },
    openGraph: {
      title: full, description, url, siteName: brand, type: 'website', images,
      locale: locale === 'ar' ? 'ar_EG' : 'en_US', alternateLocale: locale === 'ar' ? 'en_US' : 'ar_EG',
    },
    twitter: { card: 'summary_large_image', title: full, description, images: images.map((i) => i.url) },
    robots: robotsFor(noindex),
  };
}

const ORG_ID = () => absoluteUrl('/#organization');
const SITE_ID = () => absoluteUrl('/#website');
const inLanguage = (l: Locale) => (l === 'ar' ? 'ar' : 'en');

/** schema.org Organization; contact details come from siteConfig (omitted when not configured). No address, logo,
 * ratings or certifications are emitted because none are verified. */
export function organizationJsonLd(locale: Locale) {
  const phones = siteConfig.phoneNumbers.map((n) => `+${n}`);
  const point = (contactType: string, email: string | null) => ({
    '@type': 'ContactPoint', contactType, availableLanguage: ['English', 'Arabic'],
    ...(phones.length ? { telephone: phones[0] } : {}), ...(email ? { email } : {}),
  });
  return {
    '@context': 'https://schema.org', '@type': 'Organization', '@id': ORG_ID(),
    name: siteConfig.brand.en, alternateName: [siteConfig.brand.ar, siteConfig.legalEntity.en, siteConfig.legalEntity.ar],
    url: absoluteUrl(`/${locale}`),
    ...(siteConfig.email ? { email: siteConfig.email } : {}),
    ...(phones.length ? { telephone: phones } : {}),
    ...(phones.length || siteConfig.email || siteConfig.exportEmail
      ? { contactPoint: [point('customer service', siteConfig.email), point('sales', siteConfig.exportEmail)] }
      : {}),
  };
}

/** schema.org WebSite (home page only). No SearchAction: the site has no search results page. */
export function websiteJsonLd(locale: Locale) {
  return {
    '@context': 'https://schema.org', '@type': 'WebSite', '@id': SITE_ID(),
    name: siteConfig.brand[locale], alternateName: siteConfig.brand[locale === 'ar' ? 'en' : 'ar'],
    url: absoluteUrl(`/${locale}`), inLanguage: ['en', 'ar'], publisher: { '@id': ORG_ID() },
  };
}

export interface Crumb { label: string; href?: string }

/** BreadcrumbList from on-page crumbs (internal hrefs are locale-prefixed paths). The last crumb is the page itself. */
export function breadcrumbJsonLd(crumbs: Crumb[], selfPath?: string) {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => {
      const item = c.href ?? (i === crumbs.length - 1 ? selfPath : undefined);
      return { '@type': 'ListItem', position: i + 1, name: c.label, ...(item ? { item: absoluteUrl(item) } : {}) };
    }),
  };
}

/** CollectionPage + ItemList for a category listing (names and URLs of the listed designs only). */
export function collectionJsonLd(opts: { locale: Locale; path: string; name: string; description?: string; items: { name: string; path: string }[] }) {
  return {
    '@context': 'https://schema.org', '@type': 'CollectionPage',
    name: opts.name, ...(opts.description ? { description: opts.description } : {}),
    url: absoluteUrl(opts.path), inLanguage: inLanguage(opts.locale), isPartOf: { '@id': SITE_ID() },
    mainEntity: {
      '@type': 'ItemList', numberOfItems: opts.items.length,
      itemListElement: opts.items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, url: absoluteUrl(it.path) })),
    },
  };
}

/** schema.org Product from real catalog data. Inquiry-based catalog: no Offer, price, availability, rating or review is
 * emitted (none exist). Google therefore treats it as not eligible for product rich results — expected and correct. */
export function productJsonLd(opts: { name: string; description: string; code: string; path: string; images: string[]; category: string; material?: string }) {
  return {
    '@context': 'https://schema.org', '@type': 'Product',
    name: opts.name, description: opts.description.replace(/\s+/g, ' ').trim(), sku: opts.code,
    url: absoluteUrl(opts.path), image: opts.images.map((p) => absoluteUrl(p)), category: opts.category,
    brand: { '@type': 'Brand', name: siteConfig.brand.en },
    ...(opts.material ? { material: opts.material } : {}),
  };
}
