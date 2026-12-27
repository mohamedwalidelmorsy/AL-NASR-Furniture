import { siteConfig } from '@/lib/site-config';
import type { Locale } from '@/i18n/routing';

export function Logo({ lang, tone = 'dark', large = false }: { lang: Locale; tone?: 'dark' | 'light'; large?: boolean }) {
  return (
    <span className={tone === 'light' ? 'logo-on-dark' : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized transparent WebP shared by header and footer */}
      <img
        src="/brand/al-nasr-gold.webp"
        alt={`${siteConfig.brand[lang]} — ${siteConfig.tagline[lang]}`}
        width={512}
        height={448}
        className={large ? 'logo-mark logo-mark-lg' : 'logo-mark'}
      />
    </span>
  );
}
