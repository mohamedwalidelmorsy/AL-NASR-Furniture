# Google Analytics 4 — Setup

**Status:** code ready and tested; **analytics is OFF.** No Measurement ID exists in the repository and none may be invented. With `NEXT_PUBLIC_GA_MEASUREMENT_ID` empty, the site renders, loads and sends nothing, exactly as today.

## 1. How it works

| Aspect | Implementation |
|---|---|
| Switch | `NEXT_PUBLIC_GA_MEASUREMENT_ID` in `cloudflare/production/build.env`. Inlined at build time, so a rebuild and deploy are needed. The build rejects a value not shaped like `G-XXXXXXXXXX` |
| Consent | **Basic consent mode.** A small bilingual bar (Accept / Decline). Google's script is **not loaded** before Accept. Decline means nothing ever loads. The choice is stored in `localStorage` (`alnasr.consent.analytics.v1`) |
| Privacy settings | Ads storage, user data and personalization denied; Google signals off; ad-personalization signals off. GA4 does not log or store IP addresses |
| Events | Sent only through `track()`, which checks configured + consent + gtag. Parameters are allow-listed; e-mail- and phone-like values are dropped. Duplicates of the same event and key within 1.5 s are dropped |
| Hosting impact | Browser-side only. Zero Worker CPU, no Cloudflare cost |

## 2. Events

| Event | When | Parameters |
|---|---|---|
| `page_view` | each page and client-side navigation (after consent) | `page_path`, `page_location`, `page_title`, `locale` |
| `whatsapp_click` | click on any `wa.me` link | `link_location` (`header` / `footer` / `floating_button` / `page_body`), `locale`, `page_path`. **Never the number** |
| `phone_click` | click on any `tel:` link | same as above |
| `view_item` | product page view (once per design per page visit) | `item_id` (= design code), `item_category`, `locale` |
| `add_to_inquiry` | a design is newly added to the Inquiry List | `item_id`, `quantity` |
| `rfq_submit_attempt` | the RFQ form sends a request | `items_count`, `locale` |
| `rfq_submit_failed` | non-2xx response or network error | `failure_reason` (`not_configured` / `rate_limited` / `unavailable` / `server` / `network`) |
| `generate_lead` | **only after a real 2xx** from `/api/rfq` | `lead_source=rfq_form`, `items_count`, `locale` |
| `language_change` | EN ⇄ AR switch | `from_locale`, `to_locale`, `page_path` |

While RFQ is disabled (`NEXT_PUBLIC_RFQ_ENABLED=false`) the form never submits. So `rfq_submit_attempt` and `generate_lead` cannot fire; this is unit-tested and covered by e2e.

## 3. Browser checklist for Claude Extension

1. Open https://analytics.google.com, signed in with the business Google account.
2. **Admin → Create → Property:** name "AL NASR FURNITURE", time zone (GMT+02:00) Cairo, currency USD.
3. Business details: Furniture, small. Objective: "Generate leads".
4. **Data streams → Web:**
   - URL `https://alnasrfurniture.com`, name "alnasrfurniture.com".
   - In **Enhanced measurement**, turn **OFF**: "Page changes based on browser history events" (the site sends its own `page_view`; leaving this on would double count), "Outbound clicks" (the site tracks WhatsApp and phone itself) and "Form interactions".
   - Leave Scrolls and Site search as you like.
5. Copy the **Measurement ID** (`G-…`). Give it to the developer in chat; it is public by design and not a secret.
6. **Admin → Data settings → Data collection:** Google signals **off**. **Data retention:** 2 months (minimum).
7. **Admin → Events → Mark as key event:** `generate_lead` (and optionally `whatsapp_click`, `phone_click`).
8. **Admin → Custom definitions → Create custom dimensions (event scope):** `link_location`, `item_id`, `item_category`, `failure_reason`, `lead_source`, `from_locale`, `to_locale`.

## 4. Enabling (owner approval required)

1. **Prerequisite:** the privacy page currently says the notice is "pending legal review". Before enabling analytics, the published privacy notice should mention Google Analytics, the consent choice and retention. That is an owner/legal decision.
2. Set `NEXT_PUBLIC_GA_MEASUREMENT_ID=G-…` in `cloudflare/production/build.env`, then commit.
3. `npm run cf:deploy:production` (Node 22; see `INDEXING-ACTIVATION-RUNBOOK.md` §2 for the deploy procedure).
4. Verify:
   - The consent bar appears on the first visit.
   - Accept, then **GA4 → Reports → Realtime** shows the visit.
   - Click WhatsApp, then `whatsapp_click` appears in Realtime → Events.
5. **Roll back** by emptying the variable and redeploying. The site returns to zero analytics.
