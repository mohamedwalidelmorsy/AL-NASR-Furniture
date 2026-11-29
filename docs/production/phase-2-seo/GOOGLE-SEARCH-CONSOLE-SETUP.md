# Google Search Console — Setup Plan

**Status:** prepared, **nothing created.**
- No verification token exists yet, and none is invented here.
- No DNS record has been added.
- No indexing request may be sent while production indexing is off.

## 1. Decisions

| Item | Recommendation | Why |
|---|---|---|
| Property type | **Domain property** `alnasrfurniture.com` | Covers `https://`, apex and `www` (and any future subdomain) in one property. `www` → apex 301 is already live |
| Verification | **DNS TXT record** at the root (`@`) in **Cloudflare DNS** (the zone is active on Cloudflare) | The only method for Domain properties. No code change and no meta tag |
| Sitemap URL | `https://alnasrfurniture.com/sitemap.xml` | Canonical origin; 182 URLs with en/ar/x-default alternates and product image entries |
| Second property (optional) | none | Not needed: the Domain property covers everything |

### DNS safety (Spacemail)

- The verification TXT record is an **additional** `TXT @` record. It does **not** replace or edit the existing SPF record `v=spf1 include:spf.spacemail.com ~all`.
- Multiple TXT records on `@` are normal.
- Do not touch the MX records, `spacemail._domainkey`, `_dmarc` or `_autodiscover`.
- DNSSEC stays as-is (pending, per Phase 1).

## 2. Browser checklist for Claude Extension (owner approval needed at the marked steps)

**Part A — Verify (can be done before indexing is on):**
1. Open https://search.google.com/search-console, signed in with the business Google account.
2. Choose **Add property → Domain**, enter `alnasrfurniture.com` and click Continue.
3. Copy the exact `google-site-verification=…` TXT value shown. **Never type or guess a value.**
4. **[Owner approval: DNS change]** Open the Cloudflare dashboard → `alnasrfurniture.com` → **DNS → Records → Add record**:
   - Type `TXT`; Name `@`; Content = the copied value; TTL Auto.
   - Do not proxy (TXT records can't be proxied).
   - Save, and **do not edit any other record**.
5. Back in Search Console, click **Verify**. If it fails, wait 5–30 minutes and retry. Never delete the record afterwards, or the property becomes unverified.
6. Screenshot the verified state for the record.

**Part B — After the indexing activation runbook has been completed (indexing ON in production):**

7. Go to **Sitemaps** → submit `sitemap.xml` → expect "Success" and 182 discovered URLs.
8. **URL Inspection → Test live URL → Request indexing** for the priority pages, both languages:
   1. `https://alnasrfurniture.com/en` and `/ar`
   2. `/en/collections` and `/ar/collections`
   3. The 7 categories × 2: `/{en,ar}/collections/` + `bedrooms`, `kids-bedrooms`, `dressing-rooms`, `corner-sofas`, `living-rooms`, `china-cabinets`, `dining-rooms`
   4. `/{en,ar}/sourcing-export`, `/{en,ar}/shipping-payment`, `/{en,ar}/custom-manufacturing`, `/{en,ar}/about`, `/{en,ar}/contact`

   Product pages are discovered through the sitemap; don't request them one by one (daily quota).
9. Check that the live test shows "URL is available to Google", indexing allowed, the user-declared canonical equal to the URL, and alternates detected.
10. Run **Rich Results Test** (https://search.google.com/test/rich-results) on `/en`, `/en/collections/bedrooms` and one product URL. Expected:
    - Breadcrumbs valid.
    - Product detected but **not eligible for product rich results**, because Google requires `offers`, `review` or `aggregateRating`. This is correct and intentional for an inquiry-only catalog; do not add fake offers.
11. After 7–14 days: check **Pages** (indexed vs excluded) and **Enhancements → Breadcrumbs**. Report "Duplicate without user-selected canonical" or "Alternate page with proper canonical" counts. EN/AR pairs should **not** show as duplicates.

## 3. Expected Search Console notes (not errors to "fix")

- **Product snippets: "Either offers, review, or aggregateRating should be specified".** Expected; see above.
- **`/en/inquiry`, `/ar/inquiry`: "Excluded by noindex tag".** Intended.
- **Archived product URLs: "Excluded by noindex".** Intended.
