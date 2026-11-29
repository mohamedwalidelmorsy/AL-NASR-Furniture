# Phase 2 — Technical SEO Audit (baseline)

**Date:** 2026-11-29 · **Auditor:** Claude (cloud session) · **Branch audited:** `deployment/cloudflare-staging` @ `17e1b1c`

## 1. Baseline: what is live, and where it comes from

| Item | Verified value | How it was verified |
|---|---|---|
| Production Worker | `al-nasr-furniture`, active version `32135a43` (100 %), tag `17e1b1c`, deployed 2026-11-26 11:25 UTC | Cloudflare API (read-only) |
| Production source | GitHub `deployment/cloudflare-staging` @ `17e1b1c` = the commit deployed | API tag = branch tip |
| `main` | `f4352c9` (protected, older; **not** the production source) | `git ls-remote` |
| Staging Worker | `al-nasr-furniture-staging`, version `51bc65c9` (`505f06c`), Basic Auth | Cloudflare API |
| Zone | `alnasrfurniture.com` active on Cloudflare | Cloudflare API |
| Canonical origin | `https://alnasrfurniture.com` (apex); `www` → 301 → apex | live `curl` |
| Indexing | blocked at three levels: `robots.txt` `Disallow: /`, `<meta name="robots" content="noindex, nofollow">`, `X-Robots-Tag: noindex, nofollow, noarchive` | live `curl` |
| `workers.dev` duplicate | `al-nasr-furniture.alnasr-staging.workers.dev` serves the full site, HTTP 200 (currently noindex) | live `curl` |
| Analytics | none (no gtag, GTM, GA, Plausible, etc.) | code search |
| RFQ | online submission off (`NEXT_PUBLIC_RFQ_ENABLED=false`) | `cloudflare/production/build.env` |

**Not checked:** the owner's MacBook (`~/Desktop/al-nasr-furniture`) was not reachable from this session, so local uncommitted work there could not be checked. All work was done on a fresh GitHub checkout; the Mac is untouched.

## 2. Method

1. Production build of `17e1b1c` with production values and `NEXT_PUBLIC_ALLOW_INDEXING=true`, so the audit sees what Google would see after activation.
2. Crawled with a purpose-built crawler (cheerio):
   - every sitemap URL, plus `/en/inquiry` and `/ar/inquiry`;
   - every internal link discovered on those pages;
   - 404 / soft-404 probes.
3. Lighthouse 12.8 (mobile, simulated throttling) on 4 representative pages, 2 runs each.
4. Live spot checks of production headers and redirects.

**Scope:**
- 184 pages crawled: 182 sitemap URLs (2 locales × (8 static + 7 categories + 76 designs)) plus 2 inquiry pages.
- 152 product pages (2 × 76), 14 category pages, 16 static pages, 2 utility pages.
- Internal links: 0 broken, 0 redirect hops, 0 orphan sitemap pages.

## 3. What was already correct

- HTTP 200 on all 184 pages. Unknown URLs return a real 404 (`/en/does-not-exist`, unknown product, unknown category, `/favicon.ico`), so there are no soft 404s.
- **Canonicals:** self-referencing on all pages, on the production origin.
- **hreflang:** en ↔ ar reciprocal on all pages, with `x-default` → `/en`.
- **`lang`/`dir`:** correct on all pages (`ar`/`rtl`, `en`/`ltr`).
- **Headings:** exactly one H1 per page and no heading-level skips.
- **Titles and descriptions:** no duplicates and none missing.
- **Images:** every `<img>` has `alt` and `width`/`height`. CLS was 0 on every Lighthouse run. Hero and product main images use `priority`.
- **Server rendering:** all metadata and content are server-rendered (SSG). Accessibility scored 100 in all Lighthouse runs.
- **No stray references:** no staging, workers.dev or localhost references in any page.
- **Contact links:** WhatsApp and `tel:` links present on all 184 pages.

## 4. Findings

| ID | Severity | Finding | Evidence | Status |
|---|---|---|---|---|
| H1 | **High** | No `og:image` on any page; shares on WhatsApp, Facebook and LinkedIn show no picture | 184/184 pages without `og:image` | **Fixed** |
| H2 | **High** | Product pages had only BreadcrumbList; no Product data. No WebSite schema | JSON-LD types: Organization, BreadcrumbList only | **Fixed** |
| H3 | **High** | After indexing is switched on, the production `workers.dev` host would become indexable duplicate content (the Worker's noindex gate did not look at the host) | live 200 on workers.dev; `ALLOW_INDEXING` applied to every host | **Fixed** (canonical-host gate) |
| H4 | **High** | Image-transformation headroom: 423 source images × 11 widths = **4,653** possible unique transforms per month, against a Cloudflare Images Free cap of 5,000. Past the cap, **new** sizes fail with error 9422 (broken images) | `next.config.ts` widths | **Fixed** (9 widths, max ≈ 3,807) |
| H5 | **High** (at activation) | Contradictory directives: the indexing-on `robots.txt` would block `/en/inquiry` and `/ar/inquiry`, so Google could never read their `noindex` (the URLs could still be indexed from links) | `src/app/robots.ts` | **Fixed** |
| M1 | Medium | 110 meta descriptions over 160 characters, truncated mid-word in results (product descriptions 216–334 characters) | crawl | **Fixed** (word-boundary clamp ≤ 158) |
| M2 | Medium | Category and collection meta descriptions were generic ("Modern and classic designs to suit different tastes.", 48–52 characters); 13 descriptions under 70 characters | crawl | **Fixed** (localized B2B copy) |
| M3 | Medium | 30 pages without any structured data (static pages, collections, categories) | crawl | **Fixed** (only the 2 noindex inquiry pages remain without it) |
| M4 | Medium | Sitemap had no `x-default` alternates and no image entries | `sitemap.ts` | **Fixed** |
| M5 | Medium | Home title 71 characters; titles did not state the B2B offer | crawl | **Fixed** (58 characters) |
| M6 | Medium | No favicon (`/favicon.ico` 404; Lighthouse console error). Google shows a generic icon in results | Lighthouse | **Open — owner decision** (needs final logo; the logo is provisional) |
| M7 | Medium | No analytics, so organic acquisition cannot be measured | code search | **Prepared** (GA4, consent-aware, off until a real ID is set) |
| L1 | Low | 35 titles over 60 characters, almost all product titles (name + code + brand). Google truncates by pixel width and often rewrites these | crawl | Accepted (no keyword truncation risk) |
| L2 | Low | `/fr` → 307 `/en/fr` → 404 (two hops for a nonexistent locale) | probe | Accepted (harmless) |
| L3 | Low | No `lastmod` in the sitemap | `sitemap.ts` | Accepted on purpose: a build-time date on every URL would be inaccurate |
| L4 | Low | Gallery thumbnails use `alt=""` inside buttons that carry an `aria-label` | crawl | Correct accessibility pattern; no change |
| L5 | Low | Pre-existing: OpenNext cache-population step warns "no such Durable Object class exported" | build log of `17e1b1c` and of this branch | Not SEO; the deployed entry exports the class |
| — | Info | Lighthouse "invalid canonical" in local runs | canonical points to `alnasrfurniture.com` while the test host is `localhost` | Test artifact, not a site defect |

**Critical findings: none.** Production is correctly non-indexable and functionally sound.

**Totals:** 0 Critical, 5 High, 7 Medium, 5 Low.
- **Resolved:** 10 (H1–H5, M1–M5).
- **Prepared:** 1 (M7).
- **Open owner decisions:** 1 (M6).
