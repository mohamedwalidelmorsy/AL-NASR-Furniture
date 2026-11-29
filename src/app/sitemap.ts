import type { MetadataRoute } from 'next';
import { locales } from '@/i18n/routing';
import { activeProducts, categories, categoryById, galleryFor } from '@/lib/catalog';
import { absoluteUrl } from '@/lib/seo';

/**
 * Canonical, indexable URLs only (production origin from NEXT_PUBLIC_SITE_URL): one entry per locale, each with
 * reciprocal en/ar alternates and x-default (= English, matching the pages' hreflang). Excluded on purpose:
 * /{locale}/inquiry (noindex utility page), archived and merged products, /api/*, and any staging/workers.dev host.
 * Product entries list their gallery images (image sitemap extension) so the furniture photos can be discovered.
 */
const STATIC = ['', 'collections', 'about', 'sourcing-export', 'shipping-payment', 'custom-manufacturing', 'contact', 'privacy'];

export default function sitemap(): MetadataRoute.Sitemap {
  const entry = (p: string, images?: (l: (typeof locales)[number]) => string[]) =>
    locales.map((l) => {
      const at = (x: string) => absoluteUrl(`/${x}${p ? `/${p}` : ''}`);
      const imgs = images?.(l) ?? [];
      return {
        url: at(l),
        alternates: { languages: { ...Object.fromEntries(locales.map((x) => [x, at(x)])), 'x-default': at('en') } },
        ...(imgs.length ? { images: imgs.map((i) => absoluteUrl(i)) } : {}),
      };
    });
  return [
    ...STATIC.flatMap((p) => entry(p)),
    ...categories.flatMap((c) => entry(`collections/${c.slug}`)),
    ...activeProducts().flatMap((p) => {
      const c = categoryById(p.categoryId);
      return c ? entry(`collections/${c.slug}/${p.slug}`, (l) => galleryFor(p, l).map((i) => i.full)) : [];
    }),
  ];
}
