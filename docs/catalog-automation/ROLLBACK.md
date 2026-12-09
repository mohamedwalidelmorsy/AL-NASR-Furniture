# Catalog automation — rollback and emergency procedures

Fastest first. Each step is independent; none deletes data.

## 1. Stop the automation (seconds)
- GitHub → Settings → Secrets and variables → Actions → Variables → set `CATALOG_SYNC_ENABLED` to `false`.
  Every automatic run then skips immediately. This covers both the Cloudflare cron Worker and the GitHub schedule.
  Manual runs still work.
- To stop the trigger itself, use Cloudflare dashboard → Workers → `al-nasr-catalog-cron` → Settings → Triggers and
  remove the cron. Alternatively, delete that Worker. It serves no traffic, so the site is not affected.
- Or: Actions → *Catalog sync* → ⋯ → *Disable workflow*.

The live site is not affected by stopping: it keeps serving the last deployed version.

## 2. Put the previous site version back (≈ 1 min)
Every deploy is a Worker version tagged with its git short SHA.
```bash
npx wrangler deployments list -c wrangler.production.jsonc        # find the previous version id
npx wrangler rollback <version-id> -c wrangler.production.jsonc -m "manual-rollback" -y
```
or Cloudflare dashboard → Workers → `al-nasr-furniture` → Deployments → *Rollback*.
The workflow already does this automatically when the post-deploy smoke test fails.

> After a manual rollback the live tag is older than `main`, so the next sync run would redeploy `main`.
> Stop the automation first (step 1) if `main` itself is the problem.

## 3. Undo a bad catalog change
The sheet is the source of truth, so a reverted commit alone would be re-applied by the next run.
- **Preferred**: fix it in the sheet (owner or developer). The next run publishes the fix.
- **Hide a product right now**: set its status to `UNPUBLISHED` (404) or `ARCHIVED` (archived page).
- **Revert in git** (developer): stop the automation, `git revert <catalog-commit>`, push to `main`, run the
  workflow with `mode=release`, then correct the sheet before re-enabling the automation.

## 4. Revoke automation access completely
- Google: delete the WIF provider `catalog-sync` (pool `github`, project `alnasr-catalog-sync-2612`) or disable the
  service account `catalog-sync`. Remove the service account from the two sheets in Drive → Share.
- Cloudflare: delete the API token used by `CLOUDFLARE_API_TOKEN` (dashboard → My Profile → API Tokens).
- GitHub: delete the repository secrets, and delete the fine-grained token *AL-NASR-catalog-cron-dispatch*
  (Settings → Developer settings → Fine-grained tokens).
- Cloudflare: delete the Worker `al-nasr-catalog-cron`, which also deletes its `GITHUB_DISPATCH_TOKEN` secret.

## 5. Remove the whole feature (back to manual JSON editing)
`CATALOG_SYNC_ENABLED=false`, delete the Worker `al-nasr-catalog-cron` and `.github/workflows/catalog-sync.yml`. The catalog JSON, images and site code
remain valid on their own: the site never calls Google at runtime. The added `sync` / `colors` fields are optional.

## Recovery cheatsheet
| Symptom | Action |
|---|---|
| Sheet dashboard: ⛔ stopped for safety | Read *تفاصيل*. Restore deleted rows, or run manually with `allow_bulk_changes` if the bulk change is intended |
| Deploy guard: code changes not live | Review `main`, then run with `mode=release` |
| Deploy failed 3× for the same commit (retries paused) | Fix the cause, then run manually (`mode=sync`) |
| Run skipped: lock held | Wait 50 min (lease) or `node scripts/catalog-sync/cli.mjs release-lock --force` |
| Every run fails on Drive listing | Catalog folder sharing changed: share it with the service account as Viewer |
| Header mismatch | Someone renamed/reordered columns: undo in the sheet (Version history) or re-run `setup-sheet` |
