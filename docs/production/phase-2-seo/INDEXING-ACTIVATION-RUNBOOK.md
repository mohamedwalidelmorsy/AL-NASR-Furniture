# Indexing Activation Runbook (owner approval required)

**Current state:** production indexing **OFF**, at three gates:
1. Build: `NEXT_PUBLIC_ALLOW_INDEXING=false` gives `robots.txt` `Disallow: /` and meta `noindex`.
2. Worker: `ALLOW_INDEXING="false"` gives `X-Robots-Tag: noindex`.
3. Build guard: `CF_CONFIRM_INDEXING=yes` is required to build with indexing on.

New in Phase 2: the Worker only ever allows indexing on `CANONICAL_HOST=alnasrfurniture.com`. `workers.dev` stays noindex permanently.

Run on the owner's Mac with Node 22 (`export PATH=/opt/homebrew/opt/node@22/bin:$PATH`) and `npx wrangler login` done. Production deploy scripts refuse a dirty git tree.

## Owner approvals needed (record date and name)

| # | Decision | Approved? |
|---|---|---|
| A1 | Merge `seo/phase-2-technical-seo` into the production source branch `deployment/cloudflare-staging` | ☐ |
| A2 | Deploy that commit to production **with indexing still off** | ☐ |
| A3 | Content is ready to be indexed (AI-illustration labels stay; privacy page wording acceptable) | ☐ |
| A4 | Switch indexing **on** | ☐ |
| A5 | Add the Search Console TXT record in Cloudflare DNS | ☐ |
| A6 | (Optional) Enable GA4 with a real Measurement ID, after the privacy notice is updated | ☐ |

## 1. Merge (A1)
```bash
git fetch origin && git checkout deployment/cloudflare-staging && git merge --ff-only origin/seo/phase-2-technical-seo
```
If `--ff-only` refuses (new commits on the branch), merge normally, re-run the tests and review the diff. Never force-push.
```bash
npm ci --include=optional && npm run lint && npm run typecheck && npm test
```
```bash
git push origin deployment/cloudflare-staging
```

## 2. Deploy with indexing still OFF (A2)
```bash
npm run cf:deploy:production
```
```bash
SMOKE_MODE=production BASE_URL=https://alnasrfurniture.com SITE_URL=https://alnasrfurniture.com node cloudflare/shared/smoke-test.mjs
```
Spot checks:
```bash
curl -sI https://alnasrfurniture.com/en | grep -i x-robots-tag
```
```bash
curl -s https://alnasrfurniture.com/en/collections/bedrooms/soft-arc-bedroom-set | grep -o '"@type":"Product"' | head -1
```
Expected: `x-robots-tag: noindex…`, and `"@type":"Product"` present. Note the new version ID (`npx wrangler deployments list -c wrangler.production.jsonc`) for rollback.

## 3. Activate indexing (A3 + A4)
1. Edit `cloudflare/production/build.env`: `NEXT_PUBLIC_ALLOW_INDEXING=true`.
2. Edit `wrangler.production.jsonc`: `"ALLOW_INDEXING": "true"` (keep `"CANONICAL_HOST": "alnasrfurniture.com"`).
3. Optional and recommended: in the same file, set `"workers_dev": false`. The domain is live, so the `workers.dev` copy is not needed; it is noindex either way.
4. Commit (`feat(launch): enable search indexing`) and push.
5. Build and deploy with explicit confirmation:
   ```bash
   CF_CONFIRM_INDEXING=yes npm run cf:deploy:production
   ```
6. Verify:
   ```bash
   SMOKE_MODE=production EXPECT_INDEXING=true BASE_URL=https://alnasrfurniture.com SITE_URL=https://alnasrfurniture.com node cloudflare/shared/smoke-test.mjs
   ```
   ```bash
   curl -s https://alnasrfurniture.com/robots.txt
   ```
   ```bash
   curl -sI https://alnasrfurniture.com/en | grep -ci x-robots-tag
   ```
   ```bash
   curl -s https://alnasrfurniture.com/en | grep -o '<meta name="robots"[^>]*>'
   ```
   ```bash
   curl -sI https://al-nasr-furniture.alnasr-staging.workers.dev/en | grep -i x-robots-tag
   ```
   Expected:
   - `robots.txt` shows `Allow: /`, `Disallow: /api/` and `Sitemap: https://alnasrfurniture.com/sitemap.xml`.
   - The apex has **0** `X-Robots-Tag` headers.
   - The meta tag is `index, follow`.
   - `workers.dev` still has `noindex` (or is disabled).
7. Then do **Search Console Part B** (`GOOGLE-SEARCH-CONSOLE-SETUP.md`).

## 4. Rollback

| Situation | Action |
|---|---|
| Functional problem after any deploy | `npx wrangler rollback <previous-version-id> -c wrangler.production.jsonc` (versions are tagged with their git SHA) |
| Indexing must be switched off again | Revert the activation commit (`git revert <sha>`) and redeploy with `npm run cf:deploy:production`. All three gates are back to noindex. Pages already indexed disappear gradually; for urgent removal use Search Console → **Removals** |
| SEO code itself must be removed | Roll back to the pre-merge version (`32135a43`, tag `17e1b1c`, is the current production version) |

## 5. Not part of this runbook
DNS, nameserver, DNSSEC and Spacemail records (except the single additive GSC TXT record, A5); RFQ enablement; staging configuration; Cloudflare plan changes.
