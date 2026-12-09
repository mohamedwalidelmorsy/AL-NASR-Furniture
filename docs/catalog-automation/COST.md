# Catalog automation — cost report (checked 2026-12-09)

**Target: $0/month. Result: $0/month, with no payment method anywhere in the chain.**

| Component | Plan | Why it costs nothing | Verified how |
|---|---|---|---|
| GitHub Actions (schedule every 15 min + builds) | Free | Standard runners are free for **public** repositories | Repo visibility = PUBLIC (`gh repo view`) |
| GitHub artifacts / logs | Free | Public repo; reports are small JSON, kept 30 days | Workflow config |
| Google Cloud project `alnasr-catalog-sync-2612` | No billing | No billing account is linked, and none exists on the account, so nothing can be charged | `gcloud billing projects describe` → `billingEnabled: false`; `gcloud billing accounts list` → 0 |
| Google Drive API, Sheets API, IAM Credentials, STS | Free quota | APIs without charges; usage per run ≈ 55 Drive list calls + ~8 Sheets calls | API list on the project |
| Google Workload Identity Federation | Free | No keys, no paid features | Provider config |
| Cloudflare Worker `al-nasr-catalog-cron` (15-minute trigger) | Workers Free | Each day it makes 96 cron invocations, each with one outbound API call. That is 1 of the 5 free Cron Triggers and far below the 100,000 requests/day | `cloudflare/catalog-cron/wrangler.jsonc`; Workers limits page, checked 2026-12-09 |
| Cloudflare Workers + static assets | Workers Free | Images stay static assets (no R2); same plan as before | `wrangler.production.jsonc` unchanged |
| Cloudflare Images transformations | Free, 5,000 unique/month | Same `next/image` setup as before | See risk below |
| Google Sheet + Drive storage | Existing accounts | One sheet (~100 KB); originals are not copied in Drive | — |

## Risks that could force a paid decision (none is automatic)
1. **Cloudflare Images Free cap (5,000 unique transformations/month).** Existing risk, growing with the catalog:
   each new source image adds up to 9 sizes (× 2 formats). Above the cap new sizes fail (error 9422); there is no
   bill. Watch Dashboard → Images → Transformations monthly. If it nears the cap, the free fix is to serve the
   sync's pre-sized WebP renditions without transformation, or trim `deviceSizes`.
2. **Workers Free 20,000 files per version.** Gated at 18,000. Roughly 1,500+ more products fit.
3. **Making the repo private** would put Actions on the 2,000 min/month free quota. A 15-minute schedule then
   needs ≈ 2,900 min/month, so switch the cron to hourly (≈ 720 min) before doing that.

No R2, no Workers Paid, no Google billing, no third-party service was introduced.
