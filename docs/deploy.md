# Deploying Artifix

Vercel (Next.js), MongoDB Atlas, Cloudflare R2, Stripe, Resend, Higgsfield and the direct providers (decisions 13.6, 13.35–13.37). Code is env-driven: nothing below goes into the repository. Put real values only in the Vercel project's environment (and your own `.env.local`), never in commits or chat.

## Owner checklist, in order

1. **Accounts:** Vercel (**Pro**: the reconciler cron runs every minute, Hobby allows daily crons only), MongoDB Atlas, Cloudflare (R2), Stripe, Resend, Higgsfield, and optionally Google AI Studio, OpenAI (Organization Verification for GPT Image), ElevenLabs, BytePlus ModelArk, Twilio, and the payout providers.
2. **Mailboxes on artifix.ai:** `login@artifix.ai` (the magic-link sender, verified in Resend) and **`support@artifix.ai` must exist and receive mail** (Google Workspace, Zoho or ImprovMX forwarding): it is the address shown to customers *and* a support account that signs in by magic link.
3. **Atlas:** a cluster (M10+ for production; backups on), one database user per environment with `readWrite` on its database only, network access (below). Copy the `mongodb+srv://` URI.
4. **Create the indexes:** from a trusted machine, `MONGODB_URI=<production uri> MONGODB_DB=artifix-studio pnpm db:init`, then `pnpm db:seed:pricing` and `pnpm db:seed:presets` with the same env. Repeat for the Preview database. (Chosen as a manual step, not a build step, so builds never hold database credentials and a preview build never touches production; re-run `db:init` after a release that changes indexes; it is idempotent.)
5. **R2:** create the bucket, connect a custom domain (e.g. `media.artifix.ai`, "Public access" through the domain only), apply `docs/r2-cors.json` (edit `AllowedOrigins` to your production and preview origins), and create an R2 API token with Object Read & Write **on this bucket only**.
6. **Resend:** add and verify the domain `artifix.ai` (SPF, DKIM and the return-path records Resend shows; add DMARC `p=quarantine` once mail flows). Create an API key with sending access only.
7. **Stripe (test mode first, then live):** the live-mode checklist below.
8. **Higgsfield:** a production API key (`key_id:key_secret`), separate from the dev key; reveal the Standard Webhooks signing secret in the console (`HF_WEBHOOK_SIGNING_SECRET`); set the account concurrency in `HF_MAX_CONCURRENCY`; keep the account balance funded (runbook).
9. **Vercel project:** import the repository, framework Next.js, build command `pnpm build` (from `vercel.json`), Node 24, and set `ENABLE_EXPERIMENTAL_COREPACK=1` so the pinned pnpm 12.15.0 (`packageManager`) installs. Fill the environment variables below for Production and Preview. The production domain is `artifix.ai`.
10. **Deploy**, then open `/api/pricing` (200) and `/login`.
11. **First step after the first deploy: the owner's admin two-factor.** Sign in at `/login` with the ADMIN_EMAILS address; you land on `/login/2fa/setup`, which asks for a one-time setup code. From a trusted machine with the production env: `pnpm admin:2fa-bootstrap peterojosh@gmail.com` prints a code valid for 30 minutes; enter it, scan the QR code with Google Authenticator, enter a code, and **store the 10 recovery codes offline**. Do the same for `support@artifix.ai` (SUPPORT_EMAILS). Without enrollment an admin or support account cannot sign in at all.
12. **Showcase media** (decision 13.34): `pnpm media:showcase --dry-run`, then `pnpm media:showcase --max-usd <n>` with the production env.
13. **E2E against the preview** (below), then promote.

## Environment variables

P = Production, V = Preview (a separate Atlas database, Stripe test mode, Higgsfield dev key). "Req." = required for that environment to boot or for the feature to work. **Never set `SKIP_ENV_VALIDATION` in Production** (it only exists for CI builds without credentials; production must fail fast on a missing variable).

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
| `STRIPE_SECRET_KEY` | req. `sk_live_…` | `sk_test_…` | |
| `STRIPE_WEBHOOK_SECRET` | req. | req. | the endpoint's `whsec_…` |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | optional | optional | unused (hosted Checkout) |
| `STRIPE_PRICE_*` (9) | req. (live ids) | req. (test ids) | must match `lib/billing/plans.ts` |
| `AFFILIATE_HOLD_DAYS`, `AFFILIATE_MIN_WITHDRAWAL_USD` | 14, 20 | same | |
| `PAYOUT_SEAL_SECRET` | recommended | recommended | 32+ chars; changing it makes affiliates re-link PayPal/GCash and admins re-enroll two-factor |
| `STRIPE_CONNECT_ENABLED`, `PAYPAL_*`, `WISE_*`, `XENDIT_*` | per payout provider | sandbox values | each method hidden until set |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL` | req. | req. (a separate bucket) | |
| `CSP_MEDIA_HOSTS` | Higgsfield's CDN origins once known | same | empty = any https host may serve media |
| `CRON_SECRET` | req. | req. | 32+ chars; Vercel Cron sends it as `Authorization: Bearer` |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1` | `1` | Vercel build setting for the pinned pnpm |
| `SKIP_ENV_VALIDATION` | **never** | never | CI only |

## Atlas network access and TLS

`mongodb+srv` connections use TLS by default; keep it. Vercel functions have no fixed egress IPs on the standard plans, so either allow `0.0.0.0/0` **with** a long random database password and a user limited to the app's database, or use Vercel Secure Compute (static IPs) and allowlist those. Enable Atlas backups (continuous for production) and alerting on connections and replication lag.

## R2

- Bucket per environment; uploads go to `u/{userId}/uploads/…`, outputs to `u/{userId}/{generationId}/…`.
- Public access through the custom domain only (not the `r2.dev` URL).
- CORS: `docs/r2-cors.json` allows `PUT` from the app origins with `Content-Type` and `Content-Length` (browser uploads to presigned URLs) and public `GET`/`HEAD` with `Range`. Apply it in the bucket's Settings → CORS policy, after replacing the origins.
- The CSP already allows `R2_PUBLIC_BASE_URL` (media) and `https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com` (uploads).

## Stripe live-mode checklist

1. Products and prices exactly as `lib/billing/plans.ts`: Starter $10/month and $96/year, Plus $30 and $288, Ultra $75 and $720 (recurring, USD); "Credit pack" one-time $10, $25, $50. Copy the nine live price ids into `STRIPE_PRICE_*` (checkout refuses a mismatch).
2. Webhook endpoint `https://artifix.ai/api/webhooks/stripe` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`; copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
3. Customer Portal: cancellation at period end, payment method updates, invoice history; plan switching between the three plan products (both intervals).
4. Branding, statement descriptor ("ARTIFIX"), support email `support@artifix.ai`, and the public business details.
5. Tax: decide on Stripe Tax (registrations per jurisdiction); the webhook records tax separately and commissions exclude it.
6. Connect (only if affiliates are paid by Stripe): enable Express, set the platform profile and branding, `STRIPE_CONNECT_ENABLED=1`, keep a USD balance for transfers.
7. Radar rules and 3-D Secure defaults; test a live purchase of the small pack and refund it.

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
