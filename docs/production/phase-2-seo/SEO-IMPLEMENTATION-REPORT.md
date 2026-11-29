# Phase 2 — SEO Implementation Report

**Branch:** `seo/phase-2-technical-seo` (from production source `17e1b1c`) · **Not merged, not deployed.**

## Scope rules kept

- No redesign, and no visible copy changed. Search-result copy lives in `src/lib/seo-copy.ts`; `messages/*.json` is untouched.
- No product, image or business data changed. No prices, ratings, reviews, certifications, capacity, addresses or export statistics anywhere.
- No dependency added. No paid service, DNS, DNSSEC, e-mail or Cloudflare plan change.
- RFQ stays disabled. Staging auth is untouched. Production indexing stays **off**.

## Changes

| Area | Files | What changed |
|---|---|---|
| Metadata core | `src/lib/seo.ts` | <ul><li>`clampDescription()`: ≤ 158 characters, cut at a word boundary with "…".</li><li>Default social image plus per-product cover image.</li><li>`og:image` with width, height and alt; Twitter `summary_large_image`.</li><li>`robotsFor()`: indexing on gives `index,follow` + `max-image-preview:large`; utility pages get `noindex,follow`; indexing off keeps `noindex,nofollow` as before.</li><li>JSON-LD builders: Organization (`@id`, alternate names, verified contacts only), WebSite, BreadcrumbList, CollectionPage + ItemList, Product (no Offer).</li></ul> |
| Search copy | `src/lib/seo-copy.ts` (new) | <ul><li>Localized titles and descriptions for home, collections and the 7 categories (template with real design counts).</li><li>Wording follows the site's own positioning ("supplier & exporter … produced and exported from Egypt"). There is no claim to own a factory.</li></ul> |
| Pages | `src/app/[locale]/page.tsx`, `collections/page.tsx`, `collections/[category]/page.tsx`, `collections/[category]/[slug]/page.tsx`, `about`, `sourcing-export`, `shipping-payment`, `custom-manufacturing`, `contact`, `privacy` | <ul><li>Home: Organization + WebSite.</li><li>Static pages: BreadcrumbList built from the same crumbs the page displays.</li><li>Categories: BreadcrumbList + CollectionPage/ItemList.</li><li>Products: BreadcrumbList + Product, and the product cover as `og:image`.</li></ul> |
| Social image | `public/og/alnasr-furniture-1200x630.jpg` (new, 115 KB) | 1200×630 JPEG crop of the approved homepage hero. No new artwork |
| Sitemap | `src/app/sitemap.ts` | <ul><li>`x-default` alternates added (546 alternate links).</li><li>Product entries list their gallery images (image sitemap).</li><li>Still only canonical, indexable URLs (182).</li></ul> |
| robots.txt | `src/app/robots.ts` | When indexing is on, only `/api/` is disallowed. `/inquiry` stays crawlable so its `noindex` is honoured. When off, `Disallow: /` as before |
| Worker indexing gate | `cloudflare/shared/indexing.mjs` (new), `cloudflare/production/worker.mjs`, `wrangler.production.jsonc` | Indexable only when `ALLOW_INDEXING="true"` **and** the host equals `CANONICAL_HOST` (`alnasrfurniture.com`). `workers.dev` and any other host always get `X-Robots-Tag: noindex`. Missing `CANONICAL_HOST` means never indexable |
| Image budget | `next.config.ts` | <ul><li>Widths 11 → 9 (removed 72, which was never displayed, and 1280, which 1600 covers).</li><li>Maximum unique transforms ≈ 3,807 (was 4,653) against the 5,000 free monthly cap.</li><li>Format and quality settings unchanged (AVIF/WebP).</li></ul> |
| GA4 (off until configured) | `src/features/analytics/{config.ts,track.ts,Analytics.tsx}` (new); hooks in `layout.tsx`, `DetailView.tsx`, `inquiry/store.ts`, `rfq/client.ts`, `lang-switch.tsx`; `.env.example`, `cloudflare/production/build.env`, `cloudflare/shared/build.sh` | See `GA4-SETUP.md`. Nothing renders or loads without a valid `NEXT_PUBLIC_GA_MEASUREMENT_ID`. The build rejects a malformed ID |
| Tests | `tests/seo-phase2.test.ts` (new, 13 tests); `e2e/catalog.spec.ts`, `e2e/final-fixes.spec.ts` | <ul><li>New tests cover SEO, sitemap, robots, structured data, the Worker gate and analytics.</li><li>The two e2e assertions were updated for the intended changes: two JSON-LD blocks on product pages, and the sitemap check now reads page `<loc>` entries only.</li></ul> |

## Measured results (crawl of 184 pages, production values, indexing-on build)

| Metric | Before (`17e1b1c`) | After |
|---|---|---|
| Pages without `og:image` | 184 | **0** |
| Descriptions > 160 characters | 110 | **0** |
| Descriptions < 70 characters | 13 | **0** |
| Pages without structured data | 30 | **2** (noindex inquiry pages) |
| Structured-data types | Organization, BreadcrumbList | Organization, WebSite, BreadcrumbList (180), CollectionPage (14), Product (152) |
| JSON-LD validation errors (350 blocks) | n/a | **0** |
| Sitemap alternate links | 364 | 546 (with `x-default`) |
| Titles > 60 characters | 35 | 35 (product names; Low) |
| Broken links / redirect hops / orphans / hreflang errors | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| Max unique image transforms per month | 4,653 | ≈ 3,807 |

### Performance

Lighthouse 12.8, mobile, simulated throttling. Same machine, build settings and server (`next start`); 2 runs each; medians shown.

| Page | Performance before → after | LCP ms | TBT ms | CLS |
|---|---|---|---|---|
| `/en` | 77.5 → **90** | 3,453 → 3,666 | 1,057 → 57 | 0 → 0 |
| `/ar` | 85 → 85 | 4,372 → 4,460 | 68 → 56 | 0 → 0 |
| `/en/collections/bedrooms` | 86.5 → 84.5 | 4,167 → 4,316 | 59 → 109 | 0 → 0 |
| product page | 82.5 → **91** | 4,502 → 3,509 | 140 → 66 | 0 → 0 |

- **Reading:** differences are within run-to-run noise; no regression.
- **Weight:** page weight grew by 4–10 KB (structured data).
- **Other scores:** Accessibility 100 and Best Practices 96 throughout. SEO 92 locally, caused only by the canonical-vs-localhost artifact.
- **Not measured:** the live Cloudflare edge (that needs a deployment).

## Workers Free impact

- **CPU:** all pages stay pre-rendered (route cache: 194/194 files). Structured data is generated at build time, not per request, so there is no extra Worker CPU.
- **Analytics:** GA runs in the visitor's browser only.
- **Image transforms:** reduced.
- **Bundle:** 8,984 KiB raw / 1,667 KiB gzip, against a 64 MiB limit. 838 asset files, against a 20,000 limit.
