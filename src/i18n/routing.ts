import { defineRouting } from 'next-intl/routing';

/** Published languages: each has a complete `messages/<code>.json`, routes, sitemap entries and hreflang. */
export const locales = ['en', 'ar'] as const;
export type Locale = (typeof locales)[number];

/**
 * Display data for every language the site can switch to. To publish a planned one (fr, de, it), follow
 * docs/ADDING-A-LANGUAGE.md: add its code to `locales`, move its entry here and supply reviewed translations.
 */
export const LOCALE_META: Record<Locale, { nativeName: string; short: string; dir: 'ltr' | 'rtl'; ogLocale: string; switchLabel: string }> = {
  en: { nativeName: 'English', short: 'EN', dir: 'ltr', ogLocale: 'en_US', switchLabel: 'Switch to English' },
  ar: { nativeName: 'العربية', short: 'AR', dir: 'rtl', ogLocale: 'ar_EG', switchLabel: 'التبديل إلى العربية' },
};

export const routing = defineRouting({
  locales,
  defaultLocale: 'en',
  localePrefix: 'always',
});

export const isLocale = (v: string | undefined | null): v is Locale => !!v && (locales as readonly string[]).includes(v);
export const otherLocale = (l: Locale): Locale => (l === 'ar' ? 'en' : 'ar');
export const dirOf = (l: Locale): 'rtl' | 'ltr' => LOCALE_META[l].dir;
