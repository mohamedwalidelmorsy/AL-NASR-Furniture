# Catalog automation — technical guide

Owner-facing guide (Arabic): [OWNER-GUIDE-AR.md](OWNER-GUIDE-AR.md) · Rollback: [ROLLBACK.md](ROLLBACK.md) · Cost: [COST.md](COST.md)
Design rationale: [../plans/catalog-automation/AL-NASR-CATALOG-AUTOMATION-PLAN.md](../plans/catalog-automation/AL-NASR-CATALOG-AUTOMATION-PLAN.md)

## 1. Architecture

```
Owner ──edits──▶ Google Sheet "المنتجات"      Owner ──uploads──▶ Drive folder "الكتالوج"/…/"BR-20 …"/01.jpg
                    │  (Sheets v4)                                   │  (Drive v3, read-only)
                    └───────────────┬────────────────────────────────┘
                                    ▼
  Cloudflare Worker al-nasr-catalog-cron (Cron Trigger */15) ──workflow_dispatch──┐
          GitHub Actions  .github/workflows/catalog-sync.yml   ◀┘ (+ GitHub schedule as backup, + manual dispatch)
          keyless Google auth (Workload Identity Federation → service account token, 1 h)
                                    │
     plan ─▶ deploy guard ─▶ apply (sharp → WebP 640/1400) ─▶ validate + lint + typecheck + vitest
                                    │
                  commit + push to main (src/data/catalog, public/images/catalog, data/catalog-sync)
                                    │
     build.sh (OpenNext + route cache) ─▶ wrangler deploy --tag <sha> ─▶ smoke test ─▶ rollback on failure
                                    │
                    finalize: statuses, messages, URLs, dashboard → back to the sheet
```

- **Storage**: images ship as Worker static assets (`public/images/catalog/<category>/<slug>/<sha12>-{640,1400}.webp`).
  No R2, no database, no paid services.
- **Source of truth**: the sheet for content/lifecycle, Drive for images, git (`main`) for what is published.
  The live site is always a build of a commit on `main` (Worker version tag = short SHA).

## 2. Code map

| Path | Role |
|---|---|
| `scripts/catalog-sync/cli.mjs` | Commands: `plan`, `apply`, `finalize`, `validate`, `setup-sheet`, `deploy-guard`, `release-lock`, `export-rows` |
| `lib/model.mjs` | Pure planner: rows + Drive index + renditions → next catalog, per-row results, image jobs, safety gates |
| `lib/sheet-schema.mjs` | Workbook contract (tabs, 23 columns A–W, statuses, parsers). Changing `COLUMNS` changes the contract |
| `lib/sheet-setup.mjs`, `lib/instructions.mjs` | Idempotent workbook layout: RTL, dropdowns, checkboxes, protections, colours, instructions tab |
| `lib/google.mjs` | Drive/Sheets REST client (no SDK), BFS Drive walk; any listing error aborts the run |
| `lib/http.mjs` | Timeouts, retries with full-jitter backoff (cap 32 s), Retry-After, Google 403 rate-limit detection |
| `lib/images.mjs` | Magic-byte MIME check, size/dimension limits, decode check, EXIF auto-rotate, WebP q82, no upscaling, metadata stripped, dHash, GC |
| `lib/validate.mjs` | Catalog gate: unique ids/codes/routes, files exist, covers, redirects, launch-URL baseline, asset count < 18,000 |
| `lib/lock.mjs` | Lease lock in the hidden `_system` tab (50 min) |
| `lib/log.mjs` | JSON logs with secret redaction |
| `migrate.mjs` | One-time 2026-12 migration: sort re-index ×10 (listing order verified unchanged), manifest seed, URL baseline |
| `data/catalog-sync/manifest.json` | Renditions keyed `productId:sha256` (re-use, no churn), recorded image failures |
| `data/catalog-sync/url-baseline.json` | Product URLs at launch; each must keep resolving unless the owner hid the product |
| `tests/catalog-sync/*.test.mjs` | Planner, lifecycle, gates, retries, lock, Drive walk, image pipeline, validation |
| `tests/helpers/provenance.ts` | Provenance-aware assertions: deviations from the approved catalog need `sync.fields` provenance |

## 3. Identity and lifecycle

- A product is identified by its **code** (`BR-20` → id `pv-br-20`, public code `PV-BR-20`). Drive file/folder ids
  are never identity: images are keyed by SHA-256 (MD5 fallback), so re-uploads and moves cause no churn.
- A product folder is any Drive folder under the roots whose name **starts** with a known code
  (`BR KB DG CO LR CC DR` + number). Existing products without a code folder keep their published gallery.
- Slugs come from the English name on creation and are then frozen. A category change adds `previousRoutes`
  (308 redirect); moving back removes it.

| Sheet status | Catalog effect |
|---|---|
| `DRAFT` | Validated only. On an already-active product: hidden (`status: draft`, 404) |
| `READY_TO_PUBLISH` | Create / update / republish when valid; becomes `PUBLISHED` after a successful deploy; invalid → `ERROR` |
| `PUBLISHED` | Edits apply automatically; an invalid edit keeps the live version (status stays `PUBLISHED`) |
| `UNPUBLISHED` | `status: draft` (404, not listed, not in sitemap) |
| `ARCHIVED` | `status: archived` + `archived{}` (200 archived page, noindex) |
| `ERROR` | Set by the sync; retried automatically every run until the row is valid |

Records changed by the sync carry `sync: { by: 'catalog-sheet', createdAt?, updatedAt, fields[] }`.

## 4. Safety gates (any gate → nothing changes)

1. Header row must match the contract exactly.
2. The sheet must contain ≥ 90 % of known product codes (protects against deleted rows / wrong tab).
3. More than max(3, 10 %) active products leaving the site in one run → blocked unless `allow_bulk_changes`.
4. Drive listing must complete (no partial listings); duplicate code folders, duplicate codes, cross-product images → row errors.
5. Quiet periods: sheet edited < 120 s ago by a human → skip run; images created/modified < 10 min ago → row deferred.
6. Validation gate + lint + typecheck + full Vitest suite before any commit.
7. **Deploy guard**: production sync reads the live Worker's `workers/tag` (normally a bare short SHA,
   also accepts `git-<sha>`). The 7–40 hex digits must identify a single Git object, a commit reachable
   from `HEAD` through any parent. Keep `fetch-depth: 0`. Missing, ambiguous or unrelated commits block
   sync. The message is never a fallback. Catalog changes can deploy automatically. Site code changes
   on `main` need `mode=release` (reviewed by the developer).
8. Smoke test after deploy (all sitemap pages, route cache HIT, every product URL, redirects, archived pages);
   failure → `wrangler rollback` to the previous version. A failing commit is retried at most 3 times by the schedule.

## 5. Running it

| Where | How |
|---|---|
| Scheduled (production) | Every 15 min when repo variable `CATALOG_SYNC_ENABLED=true` |
| Manual | Actions → *Catalog sync* → Run workflow: `target` production/staging, `mode` sync/dry-run/release, `allow_bulk_changes`, `simulate_failure` (staging drills) |
| Local dry run | `GOOGLE_IMPERSONATE_SERVICE_ACCOUNT=catalog-sync@alnasr-catalog-sync-2612.iam.gserviceaccount.com CATALOG_SHEET_ID=… CATALOG_DRIVE_ROOT_IDS=… node scripts/catalog-sync/cli.mjs plan --dry-run --out /tmp/cs` (your gcloud user needs `roles/iam.serviceAccountTokenCreator` on the SA — granted to the developer account) |
| Repair the workbook layout | `… CATALOG_SA_EMAIL=<sa> node scripts/catalog-sync/cli.mjs setup-sheet` (idempotent; never overwrites rows) |
| Stuck lock | `… node scripts/catalog-sync/cli.mjs release-lock --force` |

Staging uses the test sheet + test Drive folder and the `catalog-staging` branch, deploys the
`al-nasr-furniture-staging` Worker (Basic Auth, noindex), and never touches `main` or production.

## 6. Configuration

| Kind | Name | Value / purpose |
|---|---|---|
| Variable | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/1078432679696/locations/global/workloadIdentityPools/github/providers/catalog-sync` |
| Variable | `GCP_SERVICE_ACCOUNT` | `catalog-sync@alnasr-catalog-sync-2612.iam.gserviceaccount.com` |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account id |
| Variable | `CATALOG_SYNC_ENABLED` | `true` enables the schedule |
| Secret | `CLOUDFLARE_API_TOKEN` | Account token: *Workers Scripts: Edit* + *Account Settings: Read* only |
| Secret | `CATALOG_SHEET_ID`, `CATALOG_DRIVE_ROOT_IDS` | Production sheet / Drive root(s), comma-separated |
| Secret | `CATALOG_SHEET_ID_STAGING`, `CATALOG_DRIVE_ROOT_IDS_STAGING` | Test sheet / test folder (+ production root, read-only) |
| Secret | `STAGING_BASIC_AUTH` | `user:password` for the staging smoke test |

**Google (project `alnasr-catalog-sync-2612`, no billing account linked)**
- Service account `catalog-sync` has **no project roles**. It can read the catalog folder and edit the two
  sheets it was shared on, nothing else. Scopes: `drive.readonly` + `spreadsheets`.
- WIF provider condition: `repository_id == 1470304506 && ref == refs/heads/main && job_workflow_ref ==
  mohamedwalidelmorsy/AL-NASR-Furniture/.github/workflows/catalog-sync.yml@refs/heads/main`.
  Forks, PRs, other branches and other workflows cannot obtain a token. No JSON key exists.
- Drive access: the catalog folder (owned by the business account) is readable via its existing
  *anyone with the link* setting. **If link sharing is ever turned off, share the folder with the service account
  as Viewer**, or every run will fail (safely, nothing changes).

### Triggers

| Trigger | Role | `run-name` shows |
|---|---|---|
| Cloudflare Worker **`al-nasr-catalog-cron`** (`cloudflare/catalog-cron/`), Cron Trigger `*/15 * * * *` | **Primary.** Calls the GitHub API `workflow_dispatch` for `catalog-sync.yml` on `main` with `target=production, mode=sync, source=cloudflare-cron`. Has no HTTP route (`workers_dev` and preview URLs off) | `… · cloudflare-cron` |
| GitHub `schedule` (`7,22,37,52 * * * *`) | Backup only | `… · schedule` |
| Manual *Run workflow* (or `gh workflow run`) | Releases, staging tests, drills | `… · manual` |

**Why the Worker exists.** On 2026-12-09 GitHub created **no** `schedule` event for this repository:
- `catalog-sync.yml`: 0 events from 13:05 to 21:00 UTC, about 32 slots. A disable/enable at 19:38 and a cron change in `eccf076` did not help.
- A `*/5` probe workflow (`28208e7`, removed in `7170ed7`): 0 events between 20:40 and 21:00 UTC.
- During this window githubstatus.com was green, and `workflow_dispatch` worked.
- Other public repositories reported the same symptom that week: community discussions 214588, 214908, 215085 and 215149.

The Worker keeps the sync engine exactly as it was; it only starts it. If GitHub's scheduler recovers, both triggers fire.
That is harmless: runs of one target are serialized by the `concurrency` group and the sheet lock, and a run with
nothing to do ends in about a minute without building.

Every automatic run (schedule or `source=cloudflare-cron`) obeys `CATALOG_SYNC_ENABLED`. A manual dispatch always runs.

Deploy or redeploy the Worker from the repo root (Node ≥ 20):
```
CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler deploy --config cloudflare/catalog-cron/wrangler.jsonc
```

### Credentials: owner, expiry, rotation

| Credential | Where it lives | Expires | Rotation |
|---|---|---|---|
| Google access | Nothing stored: each run gets a 1-hour token through Workload Identity Federation | Never (no keys) | Not needed. Revoke: delete the WIF provider or disable the service account |
| `CLOUDFLARE_API_TOKEN` | GitHub secret. Token *AL-NASR-GitHub-Actions-Workers-Deploy*, a user token of the Cloudflare account login, scoped to the AL NASR account only: Workers Scripts Edit + Account Settings Read, any IP | **2027-12-09** | Before expiry: Cloudflare → My Profile → API Tokens → ⋯ → *Roll* → *Copy*, then in a terminal `gh secret set CLOUDFLARE_API_TOKEN -R mohamedwalidelmorsy/AL-NASR-Furniture` and paste at the hidden prompt. Never paste a token into a chat, an issue or a file |
| `STAGING_BASIC_AUTH` | GitHub secret + the developer's macOS Keychain (`al-nasr-furniture-staging`) | Never | Change the Worker secret and the GitHub secret together |
| `GITHUB_DISPATCH_TOKEN` | Secret of the Cloudflare Worker `al-nasr-catalog-cron` (encrypted; only the Worker reads it). A **fine-grained** GitHub token *AL-NASR-catalog-cron-dispatch*: repository access is **AL-NASR-Furniture only**; permissions are **Actions: Read and write** and Metadata: Read-only | **2027-12-09** | Before expiry: GitHub → Settings → Developer settings → Fine-grained tokens → the token → *Regenerate*. Then run `npx wrangler secret put GITHUB_DISPATCH_TOKEN --config cloudflare/catalog-cron/wrangler.jsonc` and paste at the hidden prompt. A 403 *Resource not accessible by personal access token* in the Worker log means the token does not select this
repository or lacks Actions: write. Fix the token's settings; editing them keeps the token value. If it expires, automatic syncs stop: the site keeps its live version, and the owner's sheet dashboard stops updating its «آخر تشغيل» time. Manual runs still work |
| `GITHUB_TOKEN` | Issued by Actions per run | Per run | — |

If the Cloudflare token expires or is revoked, every run that needs to deploy fails safely: the site keeps its live
version, the failure issue opens and the sheet shows ❌. Older tokens still in the account (*Workers Builds…*, created by the
disconnected Workers Builds integration; *AL-NASR-Furniture-Workers-Staging*, expired) are not used by this automation.

## 7. Monitoring

- The sheet's **«حالة المزامنة»** tab (owner) shows the last run, result, counts and the run link.
- A failed run opens or updates the issue *Catalog sync failing (production)*. It is closed automatically after the
  next successful run. GitHub also e-mails the workflow's last editor about failed scheduled runs.
- Job summary + `sync-report-*` artifact (codes, outcomes and counts only; the repo is public, so no product text,
  Drive ids or sheet content in logs).
- The workflow is re-enabled automatically when `main` has been inactive for ≥ 45 days, because GitHub disables a
  scheduled workflow after 60. This happens on scheduled runs and on cron-Worker runs. If a dispatch finds the
  workflow disabled anyway, the Worker re-enables it and retries once.
- **Trigger health**:
  - The «آخر تشغيل» time in the sheet dashboard should never be more than ~30 minutes old.
  - Cloudflare dashboard → Workers → `al-nasr-catalog-cron` shows each cron invocation, its logs (observability is on) and errors.
  - A failed dispatch (for example, an expired token) is logged as `dispatch.failed` and marks the invocation as an error.

## 8. Limits and known risks

| Limit | Status |
|---|---|
| Workers Free: 20,000 static files per version | Gate at 18,000. About 8–10 files per new product (2 renditions × images + route cache) |
| Workers Free: 3 MiB compressed bundle | Unaffected by data size (catalog JSON is inlined; watch if the catalog grows to thousands) |
| Cloudflare Images Free: 5,000 unique transformations / month | **Monitor** (Dashboard → Images → Transformations). Every new source image adds up to 9 widths (× 2 formats). Above the cap new sizes fail (error 9422). Mitigation if needed: fewer `deviceSizes`, or serve the pre-sized sync WebP renditions unoptimized |
| Google Sheets API: 60 read requests/min/user | A run makes ~6 Sheets calls |
| Drive API | ~1 list call per folder per run (~55 now) |
| GitHub scheduled runs | Best effort. None were created for this repo on 2026-12-09, so the Cloudflare cron Worker is the primary trigger. Minutes are free (public repo) |
| Workers Free: 5 Cron Triggers per account, 100,000 requests/day, 10 ms CPU | The trigger Worker uses 1 cron, 96 invocations/day and well under 1 ms CPU (it only waits on one GitHub API call) |

## 9. Verification record (2026-12-09)

All runs on `main` via `workflow_dispatch` unless noted. Staging used the test sheet and test Drive folder; test data was removed afterwards.

| Scenario | Run | Result |
|---|---|---|
| Baseline staging deploy | 48364646571 | deployed, smoke 52/52 |
| Owner rows as DRAFT (valid, missing English name, corrupt image) | 48365782840 | nothing published, no deploy; sheet shows 📝 / ❌ in Arabic |
| READY_TO_PUBLISH: product created, invalid rows → ERROR | 48367015701 | **unit-test gate stopped it** (4 snapshot tests, fixed in f0aaac1); site untouched, sheet + issue reported it |
| Same, after the fix | 48368152790 | created + deployed, AR/EN names, colours, 3 images, Arabic-only image in AR only; ERROR rows did not block it |
| Edit: name, colours, category move, image replaced in Drive | 48371195852 | deployed; old URL → 308, new image by SHA, old one gone |
| Image uploaded < 10 min ago | 48369098272, 48370171780 | whole row deferred, nothing half-published |
| Drills: build / deploy / smoke failure | 48369098272 / 48369677446 / 48372039245 | site kept its version; smoke drill auto-rolled back to the previous Worker version |
| UNPUBLISHED | 48373537693 | 404 in both locales, out of the sitemap (an earlier run, 48372613282, was stopped by another snapshot test, fixed in 0d3205b) |
| ARCHIVED | 48374790850 | 200 + noindex in both locales |
| 9 products hidden at once | 48375726160 | ⛔ stopped by the bulk gate, nothing changed |
| Cancelled run | 48365447549 | left the lock held; recovered with `release-lock --force` |
| Production release | 48377007178 | version 0b628379 (tag 955db45), smoke 53/53 (182 pages, indexable) |
| Production sync with no changes | 48377666569 | ~1 min, no build, no deploy |

**2026-12-10: unattended triggers**

| Scenario | Run | Result |
|---|---|---|
| First GitHub `schedule` event ever for this repo (08:59 UTC, about 20 h after the workflow reached `main`) | 48509971687 | success; closed failure issue #6 |
| Cloudflare cron with the token missing the repository/Actions permission (11:00–11:30) | — | Worker log `dispatch.failed` 403 *Resource not accessible by personal access token*; no run, site untouched |
| Cloudflare cron after the token fix, tick 20:00:45 (Worker log `dispatch.ok` 204) | 48634891211 | success, 49 s, no changes → no build; sheet dashboard updated |
| Cloudflare cron, next tick 20:15:45 (`dispatch.ok` 204) | 48637865113 | success, 46 s, no changes → no build |
| Staging end-to-end: Drive folder `BR-901 …` + `01.png`, sheet row READY_TO_PUBLISH | 48536454175 | built, deployed, smoke 200 in AR/EN; sheet → PUBLISHED, ✅, URL |
| Same product → ARCHIVED | 48537532329 | 200 + noindex in AR/EN |
| Cleanup: row cleared, folder trashed, `catalog-staging` reset to `main`'s tree by a normal commit (980bdc2) | 48538202466 | staging redeployed; the test URL is 404 in AR/EN |
| Production after all of the above | — | still version 0b628379; 182/182 sitemap URLs return 200 |

Runs started by the cron Worker show event `workflow_dispatch`, and `triggering_actor` shows the owner of the token. The
name ends with `· cloudflare-cron`, and the run starts about 2 s after the cron tick.

## 10. Changing the workbook contract

Add a column only at the end of the owner block *and* in `COLUMNS`, update `model.mjs`, `export-rows.mjs`, tests,
then run `setup-sheet` (it rewrites the header) **before** merging, otherwise every run stops at the header gate.
