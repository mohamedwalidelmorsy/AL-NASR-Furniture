# Owner feedback, December 2026: tracker (45 items)

Source: the consolidated requirements list dated 2026-12-22 plus the 43-note visual review, and the owner's answers on the last pages.
Branch: `feat/owner-feedback-45`, based on `main` at `e67bfc8` (the version in production on 2026-12-22).

Statuses: **DONE** (implemented and verified on the branch), **ALREADY DONE**, **PARTIAL**, **BLOCKED** (missing asset, source file, data or approval), **OWNER** (needs a business decision). Released to production on 2026-12-22 (PR 9, commit `efa231c`, Worker version `63ccec6b`): live smoke test 53/53, next catalog sync green. Rollback target: version `411d2dd3`, then revert the merge commit.

## Website (1–26)

| # | Item | Pri | Status | What was done / what is missing | Where | Evidence |
|---|------|-----|--------|--------------------------------|-------|----------|
| 1 | Quote form was closed | High | PARTIAL | Form is usable: it prepares a WhatsApp or e-mail message the buyer sends; nothing is posted to the server and it never says "received". Missing: real delivery, auto-reply, thank-you page (needs a mail provider account, secrets and DNS records) | `ContactView`, `features/rfq/compose.ts` | `tests/owner-feedback.test.tsx`, `e2e/rfq.spec.ts` |
| 2 | Approved logo | High | PARTIAL | Original monogram pixels from the company profile (not redrawn) in header, footer, icons, share image and Organization data; placeholder line deleted from both message files. Missing: vector SVG, a light version for dark backgrounds, 512 px icon | `Logo`, `public/brand/` | screenshots, unit test |
| 3 | Address and registrations | High | PARTIAL | Head office, workshops, map link, commercial and exporters register numbers in footer and contact page; "will be published" line removed. Tax card number not published: the owner has not answered question 10 and two company documents disagree on the number | `company-details.tsx` | screenshots, unit test |
| 4 | No real photography | High | BLOCKED | Needs 20–30 workshop photos and one real photo per model. AI disclosure stays | — | — |
| 5 | Text printed inside product images | High | BLOCKED | Needs one clean 4:3 image per model without printed text | — | — |
| 6 | About: partners sentence, empty photo box | High | PARTIAL | Both removed; workshops section added. No figures (unconfirmed) and no photos (none supplied) | `About` | screenshots |
| 7 | Privacy page empty | High | PARTIAL | Real bilingual notice describing the actual data flow; page is `noindex` and out of the sitemap. Missing: retention period and legal review | `Privacy` | `seo-phase2.test.ts` |
| 8 | Manufacturer or coordinator | High | DONE | Owner: the workshops are ours. Copy now says manufacturer and exporter; no workshop count is stated | `messages/*.json`, `seo-copy.ts` | unit test, screenshots |
| 9 | Language button hidden on mobile | High | DONE | Globe + code in the top bar at every width, 44×44, menu with native names, keeps the page; footer switch kept | `LangMenu`, `Header` | `e2e/responsive.spec.ts`, `language.spec.ts` |
| 10 | French, German, Italian | Med | PARTIAL | Locale registry and dropdown ready (`docs/ADDING-A-LANGUAGE.md`). No translations published; no "not translated yet" fallback notice | `i18n/routing.ts` | unit/e2e |
| 11 | Legal name | High | DONE | "Al Nasr Establishment for Import and Export" / «مؤسسة النصر للاستيراد والتصدير» | `site-config.ts`, messages | unit test |
| 12 | Tagline | Med | DONE | Under the logo, per language | `Logo` | screenshots |
| 13 | Product code differs from the print catalogue | High | PARTIAL | Label is "Model No. / رقم الموديل"; "Internal ref." gone. Only one pair is documented (PV-BR-05 = AN-BR-002). The rest need the printed catalogue; until then other products still show PV- codes | `model-numbers.json` | unit test |
| 14 | Category list and terms | Med | OWNER | Custom-manufacturing page now uses the same sofa/dining terms as the collections. One category list for site, profile and catalogue is undecided | messages | — |
| 15 | Model counts disagree | Med | DONE | Collections page shows the live total and says some designs sit in two categories; meta description count is computed. The "48 selected" note belongs to the catalogue download (item 18) | collections page | screenshots |
| 16 | MOQ, lead time, certificates | High | PARTIAL | "No fixed minimum; samples by prior arrangement" published. Lead-time range, certificates and reply-time promise need the owner | messages | — |
| 17 | Materials and samples | Med | DONE | Materials and samples line on every product page and in the sourcing FAQ | `DetailView`, messages | e2e |
| 18 | Catalogue and profile downloads | High | BLOCKED | Slot ready and hidden while empty (`src/data/downloads.json`): footer, contact page, mobile menu. Needs the two final PDFs in both languages | `downloads.tsx` | unit test |
| 19 | Second phone number | Med | OWNER | Unchanged. Confirm it answers on WhatsApp and who it is for, or remove it | — | — |
| 20 | Incoterms | High | DONE | FCA, CPT, CIP added next to EXW, FOB, CFR, CIF (page and form). EXW kept: review with the customs broker | `messages`, `rfq/schema.ts` | unit test |
| 21 | LCL, air, container capacities | Med | DONE | LCL and air added; capacity figures removed rather than restated | `Shipping` | screenshots |
| 22 | Favicon | Med | DONE | favicon.ico, 180 apple-touch, 192 PNG | `public/`, layout | `e2e/navigation.spec.ts` |
| 23 | DMARC missing | Med | BLOCKED | Needs DNS approval. Proposed TXT `_dmarc`: `v=DMARC1; p=none; rua=mailto:export@alnasrfurniture.com` (tighten to `quarantine` after two weeks). SPF and a `spacemail` DKIM record exist | DNS | `dig` |
| 24 | Wrong site name in Google | Med | PARTIAL | WebSite and Organization data carry both names, legal name, logo and address. Cause not confirmed. Needs Search Console sitemap/re-indexing and a Business Profile (owner accounts) | `seo.ts` | `seo-phase2.test.ts` |
| 25 | "Initial focus on GCC" | Med | DONE | Removed; "we work with businesses only" | messages | unit test |
| 26 | Pieces table with no data | High | PARTIAL | Placeholder row and category reference sizes removed. A real table needs per-model pieces, sizes, material, finish and packing; mattress sizes need confirmation | `DetailView` | e2e |

## Company profile, catalogue, e-mail signature (27–45)

No editable source files were supplied, so none of these files was changed. Details in `docs/PRINT-AND-SIGNATURE-CHECKLIST.md`.

| # | Item | Status |
|---|------|--------|
| 27–32 | Arabic profile fonts, layout, sizes, logo, numerals | BLOCKED (design source) |
| 33 | No FOB port named | ALREADY DONE (owner: ports are flexible, name none) |
| 34 | Named contact person | OWNER (no names on the website; print undecided) |
| 35 | «حرفيًا» wording | BLOCKED (design source) |
| 36 | «خشب مصمت» | BLOCKED (design source; website already uses it) |
| 37 | Founding year beside "20 years" | BLOCKED (design source; website already says over 20 years) |
| 38 | Inspection sentence ("before packing") | OWNER |
| 39 | "Any piece" and hotels promise | PARTIAL (website wording is conditional; profile needs source) |
| 40 | Unverified production figures | OWNER (website publishes none) |
| 41 | Profile cover image disclosure | BLOCKED (design source) |
| 42 | "The range" lists eight, catalogue covers four | BLOCKED (design source + owner choice) |
| 43 | No sizes in the catalogue | BLOCKED (data + design source) |
| 44–45 | E-mail signature | BLOCKED (live signature not to be changed; draft text in the checklist) |

## Acceptance checks still open

- Cloudflare injects its cookieless Web Analytics beacon for browser requests (plain `curl` does not see it); the privacy notice must mention it.
- Page source still contains `PV-` model codes until the printed catalogue is mapped (item 13).
- Real-phone check on iPhone and Android, Lighthouse on the deployed build, and a real e-mail delivery test (item 1).
