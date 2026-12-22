# Adding a language (for example French)

Publish a language only when its translation is complete and reviewed by a person who knows the trade terms (Incoterms, specifications).

1. `src/i18n/routing.ts`: add the code to `locales` and an entry to `LOCALE_META` (native name, short code, direction, Open Graph locale, switch label). The header menu, `hreflang`, the sitemap alternates and Open Graph locales follow from these two.
2. `messages/<code>.json`: a full copy of `en.json`, same keys. `tests/content.test.ts` checks en/ar parity; extend it to the new file.
3. Data that is bilingual today needs the new key too: product and category names/descriptions in `src/data/catalog/`, `countries.json`, `site-config.ts` (tagline, legal name, addresses) and `seo-copy.ts`.
4. Search for places that branch on `'ar'`/`'en'` and check each: `grep -rnE "'ar'|'en'" src`.
5. `LangSwitch` in the footer toggles between two languages (`otherLocale`); replace it with a list when a third language ships.
6. The catalog automation (Sheets columns, `scripts/catalog-sync`) writes Arabic and English only. Decide how new-language product text is produced before launch.

Not built: showing the English page with a notice when one page is not translated yet. Until then a language ships complete or not at all.
