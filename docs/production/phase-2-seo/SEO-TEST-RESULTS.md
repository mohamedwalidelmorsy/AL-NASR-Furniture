# Phase 2 — Test Results

**Date:** 2026-11-29 · **Environment:** cloud workspace, Node 22.23.5, Next 16.4.5, OpenNext Cloudflare (pinned), Chromium 1243 · Branch `seo/phase-2-technical-seo`

| # | Check | Result | Notes |
|---|---|---|---|
| 1 | `npm run lint` | ✅ pass | 0 errors, 0 warnings |
| 2 | `npm run typecheck` | ✅ pass | |
| 3 | `npm test` (Vitest) | ✅ **134/134** in 15 files | includes 13 new tests in `tests/seo-phase2.test.ts` |
| 4 | Production build (`next build`, production values) | ✅ 194/194 pages | |
| 5 | OpenNext production build (`npm run cf:build:production`) | ✅ | marker `production`, route cache 194 files |
| 6 | Production dry run (`npm run cf:check:production`) | ✅ | 8,984 KiB / 1,667 KiB gzip; bindings unchanged + `CANONICAL_HOST`; `ALLOW_INDEXING="false"` |
| 6b | Production smoke test on the production Worker bundle in local workerd (`SMOKE_MODE=production`, `SITE_URL=https://alnasrfurniture.com`) | ✅ **52/52** | 182 sitemap pages, all prerender-cache HIT, noindex while indexing is off, `X-Robots-Tag` present |
| 7 | Playwright e2e, desktop + mobile (Pixel 7) | ✅ **243 passed, 0 failed, 9 skipped** (by design) | run with the sandbox's Chromium (repo pins a newer Playwright build that isn't installed here); no repo change |
| 8 | Sitemap validation | ✅ | 182 canonical URLs (2 × 91); each with en/ar/x-default; no inquiry, archived, merged, `/api` or `workers.dev` URL; the 194 distinct product image URLs (shared by the sitemap and Product data) all return HTTP 200 |
| 9 | Canonical + hreflang (184 pages) | ✅ | 0 non-self canonicals, 0 foreign origins, 0 reciprocity errors |
| 10 | Structured data (350 JSON-LD blocks) | ✅ 0 errors | parsed; types Organization, WebSite, BreadcrumbList, CollectionPage, Product. No offer, price, rating or review. All URLs on the canonical origin |
| 11 | Internal links | ✅ | 0 broken, 0 redirect hops, 0 orphans |
| 12 | Indexing configuration | ✅ | <ul><li>Indexing-off production build: `robots.txt` `Disallow: /`; meta `noindex, nofollow`.</li><li>Worker gate unit-tested: canonical host only; `workers.dev`, `www` and a missing `CANONICAL_HOST` are never indexable.</li></ul> |
| 13 | Mobile layout | ✅ | responsive e2e (all pages, no horizontal overflow, touch targets ≥ 44 px); consent bar inside the viewport on Pixel 7 (screenshot) |
| 14 | GA4 consent flow (local build with a test-format ID, not committed) | ✅ | <ul><li>0 Google requests before consent, desktop and mobile.</li><li>Accept: 1 script request, then `page_view` and `whatsapp_click` with location only.</li><li>The choice persists after reload.</li><li>Decline: 0 requests, no `gtag`.</li></ul> |
| 15 | `generate_lead` only after a real 2xx | ✅ unit test | the 503, network-error and 2xx cases were each tested |
| 16 | PII in analytics | ✅ unit + browser | allow-listed parameters; e-mail- and phone-like values dropped; no number in events |
| 17 | WhatsApp / telephone links | ✅ | present on all 184 pages; e2e contact tests pass |
| 18 | RFQ stays disabled | ✅ | production `NEXT_PUBLIC_RFQ_ENABLED=false` unchanged; RFQ e2e (`503 not_configured`, no fake success) pass |
| 19 | Products and images unchanged | ✅ | `git diff` touches no catalog JSON, no `public/images` or `public/assets` file |
| 20 | Staging protection | ✅ unchanged | no staging file modified |
| 21 | Performance regression (Lighthouse mobile, 4 pages × 2) | ✅ no regression | see the implementation report; CLS 0, Accessibility 100 |

## Known issues, not caused by this branch

| Issue | Evidence |
|---|---|
| e2e "every `<img>` loads" can fail on a **cold** local image cache (images still encoding when checked) | Reproduced twice on the untouched production commit `17e1b1c` with a cold cache; passes when warm; passed in the final full run. Local `next start` (sharp) only; production uses Cloudflare Images |
| OpenNext cache step warns "no such Durable Object class exported" | Same warning on `17e1b1c`; the deployed entry exports `RfqRateLimiter` |

## Not tested (no claim made)

- Live Cloudflare edge behaviour of this branch: not deployed, by instruction.
- Google Rich Results Test and URL Inspection: Google tools; listed in `GOOGLE-SEARCH-CONSOLE-SETUP.md` for Claude Extension.
- Core Web Vitals field data (CrUX): none exists until there is real traffic.
- Real GA4 data collection: no Measurement ID yet.
