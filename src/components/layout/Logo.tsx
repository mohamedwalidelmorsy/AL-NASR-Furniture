import { siteConfig } from '@/lib/site-config';
import { dirOf, type Locale } from '@/i18n/routing';

/**
 * Brand lock-up: the company monogram (extracted from its own profile document, background removed — not redrawn),
 * the Latin wordmark and the tagline in the page language. Replace monogram.png with the vector logo when supplied.
 */
export function Logo({ lang, tone = 'dark', large = false }: { lang: Locale; tone?: 'dark' | 'light'; large?: boolean }) {
  const light = tone === 'light';
  return (
    <span dir="ltr" style={{ display: 'flex', alignItems: 'center', gap: large ? 12 : 8, lineHeight: 1, fontFamily: 'var(--font-manrope),sans-serif' }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny static asset; not worth an image-transform quota */}
      <img src="/brand/monogram.png" alt="" width={150} height={120} className={large ? 'logo-mark logo-mark-lg' : 'logo-mark'} />
      <span style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <span data-keep-ls="" style={{ fontSize: large ? 22 : 18, fontWeight: 700, letterSpacing: '.2em', color: light ? '#FAF9F6' : '#252525' }}>AL NASR</span>{' '}
        <span data-keep-ls="" style={{ fontSize: large ? 10.5 : 9.5, fontWeight: 600, letterSpacing: '.54em', color: light ? '#A58B64' : '#584838' }}>FURNITURE</span>{' '}
        <span lang={lang} dir={dirOf(lang)} style={{ fontSize: lang === 'ar' ? (large ? 14 : 11) : large ? 11.5 : 9, fontWeight: 500, color: light ? '#CFC8BD' : '#625C54', whiteSpace: 'nowrap', fontFamily: lang === 'ar' ? 'var(--font-plex-ar),sans-serif' : undefined, alignSelf: 'flex-start' }}>
          {siteConfig.tagline[lang]}
        </span>
      </span>
    </span>
  );
}
