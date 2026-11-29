import type { MetadataRoute } from 'next';
import { absoluteUrl } from '@/lib/seo';
import { siteConfig } from '@/lib/site-config';

/**
 * Until the owner approves indexing (NEXT_PUBLIC_ALLOW_INDEXING=true) everything is disallowed.
 * When indexing is on, only the API is disallowed. Utility pages such as /{locale}/inquiry stay crawlable on purpose
 * so search engines can read their `noindex` (a robots.txt block would hide that directive).
 */
export default function robots(): MetadataRoute.Robots {
  if (!siteConfig.allowIndexing) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/'] },
    sitemap: absoluteUrl('/sitemap.xml'),
  };
}
