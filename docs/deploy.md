# Deploying Artifix

Vercel (Next.js), MongoDB Atlas, Cloudflare R2, Paddle Billing, Resend, Higgsfield and the direct providers (decisions 13.6, 13.35–13.37). Code is env-driven: nothing below goes into the repository. Put real values only in the Vercel project's environment (and your own `.env.local`), never in commits or chat.

## Owner checklist, in order

1. **Accounts:** Vercel (**Pro**: the reconciler cron runs every minute, Hobby allows daily crons only), MongoDB Atlas, Cloudflare (R2), Paddle (sandbox and live accounts), Resend, Higgsfield, and optionally Google AI Studio, OpenAI (Organization Verification for GPT Image), ElevenLabs, BytePlus ModelArk, Twilio, and the payout providers.
2. **Mailboxes on artifix.ai:** `login@artifix.ai` (the magic-link sender, verified in Resend) and **`support@artifix.ai` must exist and receive mail** (Google Workspace, Zoho or ImprovMX forwarding): it is the address shown to customers *and* a support account that signs in by magic link.
3. **Atlas:** a cluster (M10+ for production; backups on), one database user per environment with `readWrite` on its database only, network access (below). Copy the `mongodb+srv://` URI.
4. **Create the indexes:** automatic since decision 13.51: a production build (`VERCEL_ENV=production`) runs `pnpm db:init`, `pnpm db:seed:pricing` and `pnpm db:seed:presets` before `pnpm build` (all idempotent; db:init masks credentials in its errors). Preview builds skip them. For a Preview database, run them by hand from a trusted machine with that database's env.
5. **R2:** create the bucket, connect a custom domain (e.g. `media.artifix.ai`, "Public access" through the domain only), apply `docs/r2-cors.json` (edit `AllowedOrigins` to your production and preview origins), and create an R2 API token with Object Read & Write **on this bucket only**.
6. **Resend:** add and verify the domain `artifix.ai` (SPF, DKIM and the return-path records Resend shows; add DMARC `p=quarantine` once mail flows). Create an API key with sending access only.
7. **Paddle (sandbox first, then live):** the Paddle checklist below. Paddle is the merchant of record and reviews the business and the website before a live account can sell (decision 13.39).
8. **Higgsfield:** a production API key (`key_id:key_secret`), separate from the dev key; reveal the Standard Webhooks signing secret in the console (`HF_WEBHOOK_SIGNING_SECRET`); set the account concurrency in `HF_MAX_CONCURRENCY`; keep the account balance funded (runbook).
9. **Vercel project:** import the repository, framework Next.js, build command `pnpm build` (from `vercel.json`), Node 24, and set `ENABLE_EXPERIMENTAL_COREPACK=1` so the pinned pnpm 12.15.0 (`packageManager`) installs. Fill the environment variables below for Production and Preview. On the Hobby plan crons run at most once a day, so `vercel.json` schedules the reconciler at 03:00 UTC and the affiliate job at 03:30 UTC; set `HF_WEBHOOK_BASE_URL` so webhooks move runs along in between (Pro allows the every-minute reconciler again). The production domain is `artifix.ai`.
10. **Deploy**, then open `/api/pricing` (200) and `/login`.
11. **First step after the first deploy: the owner's admin two-factor.** Sign in at `/login` with the ADMIN_EMAILS address; you land on `/login/2fa/setup`, which asks for a one-time setup code. From a trusted machine with the production env: `pnpm admin:2fa-bootstrap peterojosh@gmail.com` prints a code valid for 30 minutes; enter it, scan the QR code with Google Authenticator, enter a code, and **store the 10 recovery codes offline**. Do the same for `support@artifix.ai` (SUPPORT_EMAILS). Without enrollment an admin or support account cannot sign in at all.
12. **Showcase media** (decision 13.34): `pnpm media:showcase --dry-run`, then `pnpm media:showcase --max-usd <n>` with the production env.
13. **E2E against the preview** (below), then promote.

## Environment variables

P = Production, V = Preview (a separate Atlas database, a Paddle sandbox account, Higgsfield dev key). "Req." = required for that environment to boot or for the feature to work. **Never set `SKIP_ENV_VALIDATION` in Production** (it only exists for CI builds without credentials; production must fail fast on a missing variable).

| Variable | P | V | Notes |
| - | - | - | - |
| `APP_URL` | `https://artifix.ai` | the preview URL | public origin, no trailing slash |
| `AUTH_URL` | `https://artifix.ai` | the preview URL | magic links are pinned to it |
| `AUTH_SECRET` | req. | req. (different) | `openssl rand -base64 32`; also seals TOTP secrets and payout details unless `PAYOUT_SEAL_SECRET` is set |
| `AUTH_RESEND_KEY` | req. | req. | Resend API key |
| `EMAIL_FROM` | `Artifix <login@artifix.ai>` | same | domain verified in Resend |
| `SIGNUP_BONUS_CREDITS` | owner's choice | same | default 0 |
| `ADMIN_EMAILS` | **req.: `peterojosh@gmail.com`** | same | admins; every one needs two-factor |
| `SUPPORT_EMAILS` | `support@artifix.ai` | same | role "support" (read-only users and generations, moderation); two-factor too |
| `OWNER_RECOVERY_EMAIL` | `peterojosh@gmail.com` | same | gets a copy of every admin/support lockout and recovery event |
| `ADMIN_RECOVERY_PHONES` | the owner's two numbers, E.164, comma-separated (`+63•••••2004,+63•••••5223`; the full numbers are in the owner's `.env.local`) | same or empty | SMS lockout recovery; never put the numbers in a committed file |
| `ADMIN_2FA_SESSION_HOURS` | 12 | 12 | how long a code verification lasts on one session |
| `MATURE_CONTENT_ENABLED` | unset (off) | unset | decision 13.38; `1` turns the mature permission on |
| `SUPPORT_EMAIL` | `support@artifix.ai` (default) | same | the help address shown in the app and emails |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` | for SMS recovery | optional | a Verify service (SMS channel); without them the SMS option is hidden |
| `TWILIO_MESSAGING_SERVICE_SID` | recommended | optional | sends the "reset pending" notices to both phones |
| `MONGODB_URI`, `MONGODB_DB` | req. | req. (its own database) | Atlas URI with TLS (default for `mongodb+srv`) |
| `HF_API_BASE_URL` | `https://api.higgsfield.ai` | same | |
| `HF_CREDENTIALS` | req. (production key) | req. (dev key) | `key_id:key_secret` |
| `HF_WEBHOOK_SECRET` | req. | req. | 32+ random characters (our URL token) |
| `HF_WEBHOOK_BASE_URL` | `https://artifix.ai` | the preview URL | empty = reconcile-only |
| `HF_WEBHOOK_SIGNING_SECRET` | req. | recommended | Higgsfield's `whsec_…` |
| `HF_MAX_CONCURRENCY` | the account's limit | same | |
| `HF_EXPIRES_AFTER_SECONDS` | optional | optional | |
| `GOOGLE_API_KEY`, `OPENAI_API_KEY`, `ELEVENLABS_API_KEY`, `BYTEPLUS_API_KEY` | optional | optional | each turns its models on; base URLs keep their defaults |
| `CREDIT_USD_VALUE`, `CREDIT_MARKUP` | owner's values | same | |
| `PADDLE_ENV` | `production` | `sandbox` | default `sandbox`; the keys must come from that environment |
| `PADDLE_API_KEY` | req. `pdl_live_apikey_…` | `pdl_sdbx_apikey_…` | server-only |
| `PADDLE_WEBHOOK_SECRET` | req. | req. | the notification destination's `pdl_ntfset_…` secret key |
| `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` | req. `live_…` | `test_…` | client-side token for Paddle.js (public by design) |
| `PADDLE_PRICE_*` (9) | req. (live `pri_…` ids) | req. (sandbox ids) | must match `lib/billing/plans.ts` |
| `AFFILIATE_HOLD_DAYS`, `AFFILIATE_MIN_WITHDRAWAL_USD` | 14, 20 | same | |
| `PAYOUT_SEAL_SECRET` | recommended | recommended | 32+ chars; changing it makes affiliates re-link PayPal/GCash and admins re-enroll two-factor |
| `PAYPAL_*`, `WISE_*`, `XENDIT_*` | per payout provider | sandbox values | each method hidden until set |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL` | req. | req. (a separate bucket) | |
| `CSP_MEDIA_HOSTS` | Higgsfield's CDN origins once known | same | empty = any https host may serve media |
| `CRON_SECRET` | req. | req. | 32+ chars; Vercel Cron sends it as `Authorization: Bearer` |
| `OWNER_PACKAGE_SECRET` | optional | unset | 32+ chars, same value in the owner's `.env.local`; unlocks owner packages with the owner's authenticator (13.62); changing it makes every built package unopenable |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1` | `1` | Vercel build setting for the pinned pnpm |
| `SKIP_ENV_VALIDATION` | **never** | never | CI only |
| `MATURE_CONTENT_ENABLED` | **unset** | unset | keep the mature feature off: Paddle reviews the site and its acceptable-use policy |

## Atlas network access and TLS

`mongodb+srv` connections use TLS by default; keep it. Vercel functions have no fixed egress IPs on the standard plans, so either allow `0.0.0.0/0` **with** a long random database password and a user limited to the app's database, or use Vercel Secure Compute (static IPs) and allowlist those. Enable Atlas backups (continuous for production) and alerting on connections and replication lag.

## R2

- Bucket per environment; uploads go to `u/{userId}/uploads/…`, outputs to `u/{userId}/{generationId}/…`.
- Public access through the custom domain only (not the `r2.dev` URL).
- CORS: `docs/r2-cors.json` allows `PUT` from the app origins with `Content-Type` and `Content-Length` (browser uploads to presigned URLs) and public `GET`/`HEAD` with `Range`. Apply it in the bucket's Settings → CORS policy, after replacing the origins.
- The CSP already allows `R2_PUBLIC_BASE_URL` (media) and `https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com` (uploads).

## Paddle checklist (sandbox first, then live)

Paddle Billing is the merchant of record (decision 13.39): it sells to the customer, handles sales tax and VAT, sends receipts and pays out to the owner's bank. It accepts sellers in the Philippines.

1. **Accounts.** A sandbox account at sandbox-vendors.paddle.com (instant, test cards only) and a live account at vendors.paddle.com. The live account needs **business verification**: Paddle reviews the business, the website (pricing, terms, privacy and refund pages reachable from the site) and what is sold before it can take payments. Keep `MATURE_CONTENT_ENABLED` unset so the mature feature stays off during and after the review. Approve the live domain `artifix.ai` (sandbox domains are approved automatically).
2. **Catalog.** Products and prices exactly as `lib/billing/plans.ts`, in USD: Starter $10 every 1 month and $96 every 1 year, Plus $30 and $288, Ultra $75 and $720 (no trial); one product "Credit pack" with three one-time prices $10, $25, $50 (quantity limited to 1). Copy the nine `pri_…` ids into `PADDLE_PRICE_*`. Checkout reads each price (`GET /prices/{id}`) and refuses one whose amount, currency or billing cycle does not match.
3. **Authentication.** Developer tools → Authentication: an API key for `PADDLE_API_KEY` (permissions to read and write transactions, discounts and subscriptions, read prices and customers, and create customer portal sessions) and a client-side token for `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`.
4. **Notification destination.** A webhook destination `https://artifix.ai/api/webhooks/paddle` (the preview URL in sandbox) for the events `transaction.completed`, `subscription.created`, `subscription.updated`, `subscription.activated`, `subscription.canceled`, `subscription.past_due`, `subscription.paused`, `subscription.resumed`, `subscription.trialing`, `adjustment.created` and `adjustment.updated`. Copy its secret key (`pdl_ntfset_…`) into `PADDLE_WEBHOOK_SECRET`. Paddle signs each delivery with `Paddle-Signature` (HMAC-SHA256 of `ts:body`); the route checks it, dedupes on `event_id` (`billing_events`) and answers within the 5-second budget.
5. **Checkout settings.** Set the default payment link to `https://artifix.ai/account/billing` (any page that loads Paddle.js works; our checkout opens the transaction itself). Allowed payment methods as you like; keep the discount field hidden (affiliate discounts are attached by the server).
6. **Customer portal.** It works without setup; customers reach it from Billing → Manage billing (cancellation, payment method, invoices). Plan switches go through our plan cards (prorated, charged at once).
7. **Discounts.** Nothing to create: checkout makes the shared affiliate discounts on first use (`ARTIFIXAFF10M12` for 10% over 12 monthly periods, `ARTIFIXAFF10Y1` for the first annual period, `ARTIFIXAFF10ONCE` for packs). They are not enabled for checkout, so customers cannot type them.
8. **Sandbox run-through.** With the sandbox keys on the preview: buy the small pack with a Paddle test card (credits arrive, "Credits added" email), subscribe to Starter monthly, switch to Plus, cancel from the portal, then refund the pack in the dashboard (sandbox approves refunds within about ten minutes; the top-up is clawed back and the account flagged). Paddle's webhook simulator can replay subscription events against the preview.
9. **Go live.** Recreate the catalog and the notification destination in the live account, swap all four Paddle values and the nine price ids, set `PADDLE_ENV=production`, redeploy, then buy and refund the small pack once.

## Payout providers (all optional)

PayPal Payouts (business account, REST app with Payouts, `PAYPAL_ENV=live`), Wise (business API token, profile id, USD balance), Xendit GCash (money-out for PH, `XENDIT_USD_PHP_RATE`, callback token and the callback URL `https://artifix.ai/api/webhooks/xendit`). Run one sandbox payout per provider before switching to live (decision 13.30).

## Running the E2E suite against a preview

```bash
E2E_BASE_URL=https://<preview>.vercel.app \
E2E_MONGODB_URI='<the preview database URI>' E2E_MONGODB_DB=<preview db name> \
pnpm e2e --project=remote
```

The remote project skips the scenarios tagged `@mock` (they need the local mocks, the dev mail transport or control of the database) and runs the rest: security headers and CSP, unsigned webhook and cron refusals, signed-out guards, the phone layout. With `E2E_MONGODB_URI`, signed-in checks create a session row directly in the preview database (a test account `e2e-…@artifix.test`); never point it at production.

## Notes

- `clientIp()` reads the first `X-Forwarded-For` hop, which Vercel sets itself; behind another proxy, make sure it overwrites the header (security audit F9).
- The reconciler cron needs Vercel Pro; on Hobby, set `HF_WEBHOOK_BASE_URL` (webhooks) and accept daily reconciles, or upgrade.
- Admin and support powers need a two-factor-verified session; `pnpm admin:reset-2fa <email>` is the break-glass (runbook).
