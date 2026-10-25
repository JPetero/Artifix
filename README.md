# Artifix Studio

Artifix is a web studio for AI images, video and audio. Signed-in users
generate media, pay for credits and keep their generations in a personal
library. Every generation runs through the Higgsfield API with one server-side
key; the browser never talks to it directly.

Stack: Next.js 16 (App Router), React 19, strict TypeScript, Tailwind v4 with
shadcn on Base UI, zustand, Auth.js magic links over Resend, MongoDB Atlas,
Paddle Billing and Cloudflare R2.

## Status

**All 8 phases built; owner keys pending.** The phase plan and checkpoints
are in [docs/build-brief.md §12](docs/build-brief.md#12-phases-and-checkpoints),
the decisions in [docs/decisions.md](docs/decisions.md) (§13.35–13.37 for
Phase 8). Everything runs end to end against local mocks (Higgsfield, the
direct providers, signed Paddle events, the dev mail and SMS transports), and the
Playwright suite passes locally. What waits for the owner: the production
keys and accounts ([docs/deploy.md](docs/deploy.md)), a real Resend email, one
real generation per family, the E2E run against a preview deploy, and the
legal texts. Operations: [docs/runbook.md](docs/runbook.md); security:
[docs/security-audit.md](docs/security-audit.md).

## Prerequisites

- **Node.js 24** (tested on 24.19; `package.json` allows `>=22.18`, the first
  release whose built-in type stripping runs `pnpm test` and `pnpm db:init`
  unflagged).
- **pnpm 12.15.0**, pinned in `packageManager` and provided by corepack. Run
  `corepack enable pnpm` once; the `pnpm` shim it puts on PATH runs the pinned
  version. Set `COREPACK_ENABLE_DOWNLOAD_PROMPT=0` to skip corepack's download
  prompt. Do not use npm or yarn.
- **MongoDB** with a replica set (Atlas, or a single-node replica set locally)
  from Phase 2. Credit transactions need it. For local development,
  `pnpm db:dev` runs one for you (see below).

## Setup

```bash
pnpm install
cp .env.example .env.local   # then fill in what your phase needs
pnpm dev                     # http://localhost:3000
```

`.env.example` documents every variable. Only it is committed: real values go
in `.env.local` (and in the host's env when deployed), never in commits or
chat. What each phase needs ([decisions §12](docs/decisions.md#12-needs-owner-input)):

| Phase | Variables |
| - | - |
| 1 Scaffold | None. `MONGODB_URI` only if you run `pnpm db:init`. |
| 2 Auth | `AUTH_SECRET` (`openssl rand -base64 32`), `AUTH_RESEND_KEY`, `EMAIL_FROM` on a domain verified in Resend, `MONGODB_URI`, `MONGODB_DB` |
| 3 Generation | `HF_CREDENTIALS` (a dev key, `key_id:key_secret`), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL`, `CRON_SECRET`. `HF_WEBHOOK_SECRET` and `HF_WEBHOOK_BASE_URL` only with a tunnel; empty means reconcile-only. |
| 5 Credits and billing (Paddle) | `PADDLE_ENV`, `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`, the `PADDLE_PRICE_*` ids. `CREDIT_MARKUP`, `CREDIT_USD_VALUE` and `SIGNUP_BONUS_CREDITS` have defaults. |
| Before launch | A production Higgsfield key and `HF_WEBHOOK_SIGNING_SECRET` |

### Environment validation

`lib/env.ts` (server-only) parses the environment once at boot, from
`instrumentation.ts`. A malformed value always stops the server. A missing
value depends on the mode:

- **Development** (`pnpm dev`): one warning lists the features that stay off
  until their variables are set, and the app keeps running.
- **Production** (`pnpm start`, deployments): the server fails fast and names
  every missing variable of the features the shipped code needs
  (`PRODUCTION_FEATURES` in `lib/env-schema.ts`, empty in Phase 1 and growing
  phase by phase), unless `SKIP_ENV_VALIDATION=1` (meant for CI builds without
  credentials). Other gaps, including empty webhook variables
  (reconcile-only), only warn. An unset `APP_URL` falls back to
  `https://artifix.ai` in production and `http://localhost:3000` otherwise.

Error messages name variables, never values.

## Scripts

| Script | What it does |
| - | - |
| `pnpm dev` | Dev server with hot reload; regenerates the model barrel when model files change |
| `pnpm build` | Production build, then `scripts/check-client-bundle.mjs`, which fails the build if `.next/static` holds a secret prefix, a server-only variable name or the value of any secret set in the env (brief §10) |
| `pnpm start` | Serves the production build (validates env at boot) |
| `pnpm lint` | ESLint |
| `pnpm format` | Prettier on every `.ts`/`.tsx` file |
| `pnpm format:check` | Prettier check, no writes |
| `pnpm typecheck` | Runs `sync-models` first, then `tsc --noEmit` |
| `pnpm test` | `node --conditions=react-server --test tests/*.test.mjs`. The `react-server` condition lets tests import `server-only` modules |
| `pnpm models` | Regenerates `generation/catalog/models.generated.ts` and the models registry |
| `pnpm db:init` | Creates the MongoDB collections and indexes (idempotent, safe on every deploy). Needs `MONGODB_URI`; reads `.env.local` if present |
| `pnpm db:dev` | Local development only: a persistent single-node MongoDB replica set on `127.0.0.1:27017` (data in `.data/mongo`) |
| `pnpm db:seed:pricing [--dry-run]` | Builds `model_pricing` for every catalog model from the console price snapshot (decision 13.13) and writes it; idempotent, never overwrites an owner override. Prints each model's "from" price and the models it hides |
| `pnpm db:seed:presets` | Upserts the launch effects (`lib/presets/seed-data.ts`) into `presets` by slug, each validated against the catalog first (nothing is written when one fails); idempotent, safe on every deploy. Run `pnpm db:init` first |
| `pnpm db:grant-credits --email <a> --credits <n> [--bucket topup|subscription] [--note …]` | An operator credit adjustment through the ledger (`admin_adjust`); negative amounts remove credits, never below 0 |
| `pnpm admin:2fa-bootstrap <email>` | Prints a single-use, 30-minute setup code that lets an admin or support account enroll its authenticator (decision 13.37). The account must have signed in once |
| `pnpm admin:reset-2fa <email>` | Break-glass: clears the account's authenticator and recovery codes and signs out every session; the next sign-in needs a new setup code |
| `pnpm e2e` | Playwright E2E (`e2e/`, installed Microsoft Edge): starts the local stack (dev MongoDB, a fresh `artifix-e2e` database with init and seeds, the mocks, `next dev` on port 3310 with `NEXT_DIST_DIR=.next-e2e`) and runs every scenario. `E2E_BASE_URL=https://… pnpm e2e --project=remote` targets a deployment (docs/deploy.md) |
| `pnpm e2e:stack` | Starts that stack and keeps it running; then `E2E_REUSE=1 pnpm e2e` reuses it (the database is still rebuilt each run). Logs in `.data/e2e/` |
| `pnpm admin:grant <email> [--revoke]` | Makes an existing account an admin (generations free for it) or a user again, directly in the database |
| `pnpm media:showcase [--dry-run] [--max-usd <n>] [--only <prefix,…>] [--force] [--email <admin>]` | Makes the site's showcase media with the app (decision 13.34): Explore hero and sign-up art, a model card preview per catalog family, a cover per effect, studio art, empty states and the sign-in story. Each shot runs through `submitForUser` as an admin (0 credits, billed to the Higgsfield account) and is recorded in `site_media`; pages prefer it over their SVG art. Idempotent (slots whose media still exists are skipped); `--dry-run` prints the shot list and the estimated API cost; `--max-usd` caps the spend (default $20). Runs land in the admin's "Showcase media" project: deleting them breaks their slots until the next run |
| `pnpm providers:mock [--port 4020]` | Local mock of the direct providers (Gemini, OpenAI Images, ElevenLabs, BytePlus Seedream); see [Providers](#providers) |
| `pnpm schemas:extract <pagesDir> [outJson]` | Re-extracts `docs/higgsfield-model-schemas.json` from a local mirror of the docs pages (one markdown file per page) and prints the workflows added, removed or changed |
| `pnpm schemas:console [--offline]` | Research only (decision 9.4): reads the public, signed-out console records of `CONSOLE_IDS` with plain GETs, saves them under `docs/research/console-models/` and writes `docs/console-model-schemas.json`. `--offline` rebuilds from the saved records without network access |

Every change must pass `pnpm format:check`, `pnpm typecheck`, `pnpm lint`,
`pnpm test`, `pnpm build` and `pnpm e2e` without weakening strict TypeScript.

## Local development database

`pnpm db:dev` starts a single-node MongoDB replica set for **local development
only**; production and previews use MongoDB Atlas. It runs the `mongod` binary
that `mongodb-memory-server` caches, with the wiredTiger engine, on
`127.0.0.1:27017`, and keeps its data in `.data/mongo` (gitignored), so data
survives restarts. Ctrl+C stops it; delete `.data/mongo` to start empty.

```bash
pnpm db:dev        # keep it running in its own terminal
# .env.local:
# MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=artifix-dev&directConnection=true
pnpm db:init       # once, and after index changes
pnpm dev
```

`--port <n>` and `--dbPath <dir>` override the defaults.

## Sign-in in development

Sign-in uses Auth.js magic links (`auth.ts`, decisions 6.7 and 8.6). It needs
`AUTH_SECRET` and `MONGODB_URI`. Without `AUTH_RESEND_KEY`, development uses
the dev mail transport: the link is printed once in the server console and the
rendered email is saved to `.data/dev-mail/<time>-<address>.html` and `.txt`.
Production always sends through Resend from `EMAIL_FROM` and never logs links.
Magic-link requests are limited to 20 per IP and 5 per mailbox per hour
(`+tags` and Gmail dots share one mailbox), and a short list of disposable
email domains is refused (`lib/auth/disposable-domains.ts`, optional).
Submits, status polls and upload tickets are limited per user
(`USER_RATE_LIMITS` in `lib/rate-limit.ts`).

**Two-factor sign-in (decision 13.37).** Admins (`ADMIN_EMAILS`), support
(`SUPPORT_EMAILS`) and every enrolled account need an authenticator code
(TOTP, Google Authenticator) after the link; until then the session is
signed out everywhere and pages lead to `/login/2fa`. Locally: sign in once
with a listed email, run `pnpm admin:2fa-bootstrap <email>`, enter the code
on the setup page and scan the QR code. Lost-authenticator recovery by SMS
writes its codes to `.data/dev-sms` in development (Twilio Verify in
production).

## Project layout

```
app/                   Next.js App Router: pages, layouts, route handlers (app/api/*)
components/auth/       Sign-in modal and form, auth gate, resume after sign-in
components/legal/      Placeholder legal pages (replaced in Phase 7)
components/studio/     Studio building blocks: prompt dock, asset library, settings, tiles, feed
components/ui/         shadcn primitives (Base UI)
layouts/               The studio workspace screen and its layout contract
generation/            Server actions, browser status poller, upload contract, stores
generation/catalog/    Model catalog: types, mappers, validation; models/ = one file per model
lib/auth/              Sign-in actions, magic-link policy, session helpers, new-user setup
lib/billing/           Credit ledger
lib/generations/       Generation lifecycle: submit, finalize, cancel, reconcile, webhook, status
lib/higgsfield/        Server-only Higgsfield client, status parsing, errors, webhook helpers
lib/storage/           Media storage: R2 (S3 API) and the development .data/media store
lib/db/                MongoDB client, typed collections and indexes
lib/email/             Magic-link email delivery (Resend, dev transport)
lib/rate-limit.ts      Fixed-window rate limits on the rate_limits TTL collection
emails/                React Email templates
lib/env.ts             Server env validation (schema in lib/env-schema.ts)
lib/studio/            useRuns controller and studio client stores
styles/                Design tokens and theme
scripts/               sync-models.mjs (model barrel), db-init.ts (MongoDB indexes),
                       dev-db.mjs (local replica set), check-client-bundle.mjs,
                       extract-schemas.mjs and import-console-schemas.mjs (schema imports)
tests/                 node:test suites; they import TypeScript directly
docs/                  Brief, decision log, model catalog, API reference, UI inventory
_reference/            Read-only upstream clones and docs mirror (gitignored)
```

Read `AGENTS.md` (and the `AGENTS.md` files in `layouts/` and
`components/studio/`) before changing code: they hold the component and
runtime contracts.

## Adding a model

A model ships only when it is documented and verified (brief §4, decisions
13.10–13.11). Never invent an endpoint path, parameter name or enum value.

A model is **one file** plus `pnpm models`, its **docs URL** and a **pricing
row**:

1. Find the model in `docs/higgsfield-model-schemas.json` or on its public
   console model page, and check its status in `docs/model-catalog.md`. For
   a console-documented model, add its id to `CONSOLE_IDS` in
   `scripts/import-console-schemas.mjs` and run `pnpm schemas:console`; it
   must land in `records` of `docs/console-model-schemas.json`, not under
   `unavailable`.
2. Add one file in `generation/catalog/models/` whose default export is a
   `ModelEntry` or `ModelEntry[]` built with `defineModel`. Start it with a
   comment citing the docs URL. Its workflows declare every field they send;
   a documented field left out goes into `tests/catalog-omitted.test.mjs`
   with its reason.
3. Run `pnpm models` to regenerate the barrel (`pnpm dev` does it
   automatically). Never edit `models.generated.ts` by hand.
4. Give it a price: Higgsfield models get their row from the console price
   snapshot in `pnpm db:seed:pricing` (`lib/billing/pricing-seed.ts`); direct
   providers get an entry in `lib/billing/provider-pricing.ts` (per image,
   per second, per character, or a `token_reserve` for token-billed models).
   A model without an enabled price stays hidden.
5. Add mapper tests, run `pnpm typecheck && pnpm test`, check that the model
   appears in its picker, and update `docs/model-catalog.md`.

If a model cannot be verified, list it under "Unverified" in
`docs/model-catalog.md` and leave it out of the catalog.

## Generation lifecycle (Phase 3)

`submitGeneration` validates against the catalog, prices the run
(`lib/generations/pricing.ts`, see "Billing" below) and, in one MongoDB
transaction, checks the per-user concurrency cap, records the generation as
`pending_submit` and debits the ledger. It then POSTs to Higgsfield with the
generation id as `Idempotency-Key` and the exact body it persisted, so every
resubmit is byte-identical. Completion arrives by webhook
(`/api/webhooks/higgsfield`) or the reconciler (`/api/cron/reconcile`);
both call the same idempotent `finalizeGeneration`, which re-fetches the
status, copies every output into our storage at
`u/{userId}/{generationId}/{n}.{ext}`, and refunds failed, nsfw and
canceled runs exactly once. The browser polls `GET /api/generations/status`
(MongoDB only) every 3–4 s while anything is in flight.

Media storage is Cloudflare R2 when the `R2_*` variables are set (required in
production). Without them, development keeps files in `.data/media` and
serves them from `/media/...`, including presigned uploads; that route
answers 404 in production. After pulling Phase 3, run `pnpm db:init` once to
create its new indexes.

## Local webhooks

Without `HF_WEBHOOK_BASE_URL`, runs finish through the reconciler: `next dev`
runs it in-process every 3 s (there is no Vercel Cron locally). With a tunnel
(`cloudflared tunnel --url http://localhost:3000`, or ngrok), set
`HF_WEBHOOK_BASE_URL` to the tunnel's https origin and `HF_WEBHOOK_SECRET` to
32+ random characters; the in-process reconciler then runs once a minute as
the fallback. With the local mock, `HF_WEBHOOK_BASE_URL=http://localhost:3000`
also works (plain http is accepted only for loopback hosts, outside
production). Set `HF_WEBHOOK_SIGNING_SECRET` to verify signatures.

To run a reconciler tick by hand:
`curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/reconcile`.

For Paddle webhooks, see "Billing" below.

## Billing (Phase 5)

Credits pay for generations; Paddle Billing sells plans and credit packs as
the merchant of record (brief §7, §8; decisions 13.13–13.15, 13.28, 13.39:
Stripe does not support sellers in the Philippines).

- **Prices.** `lib/billing/price.ts` exports the pure `priceFor`, which the
  Generate button (rules from `GET /api/pricing`) and `submitGeneration`
  both run: `credits = ceil(usd × CREDIT_MARKUP / CREDIT_USD_VALUE)`, with the
  USD cost from the model's `model_pricing` rule (per output second, per
  image, per source second, Seedance video tokens or flat). Run
  `pnpm db:seed:pricing` once per database; until then every model reads as
  unavailable. With a Higgsfield key, each priced submit also asks
  `/estimate` and is refused with `PRICE_CHANGED` when that is more than 2%
  above our price.
- **Buckets.** Plan credits are reset to the plan's allowance on each paid
  period (the first payment and every renewal); pack credits never expire;
  plan credits are spent first. Failed, blocked and canceled runs are
  refunded to the buckets they came from.
- **Plans and packs** live in `lib/billing/plans.ts` (the amounts are
  provisional until the owner confirms them). Admins (`ADMIN_EMAILS` or
  `pnpm admin:grant`) generate without credits; their runs still bill the
  Higgsfield account and record their list price.
- **Checkout.** The server creates a Paddle transaction (price, our
  `custom_data`, any affiliate discount) and the browser opens it with
  Paddle.js in an overlay. Subscribers switch plans in place (prorated);
  Billing → Manage billing opens the Paddle customer portal (cancel,
  payment method, invoices). Paddle emails the payment receipts.
- **Webhook** `POST /api/webhooks/paddle`: verifies `Paddle-Signature`,
  dedupes on the event id (`billing_events`) and applies
  `transaction.completed` (pack grants, plan resets), `subscription.*`
  (plan sync, Free when canceled) and approved `adjustment.*` refunds and
  chargebacks (pack clawback, never below 0, account flagged).
- **Without Paddle keys** (development), `/pricing` and `/account/billing`
  render with "Coming soon" buttons, and `pnpm db:grant-credits` adds test
  credits.

**Paddle setup (sandbox first).** The full list is the "Paddle checklist" in
[docs/deploy.md](docs/deploy.md); in short:

1. In a sandbox account, create the plan products with monthly and yearly
   USD prices matching `plans.ts` (Starter $10 / $96, Plus $30 / $288,
   Ultra $75 / $720) and a "Credit pack" product with one-time prices $10,
   $25, $50. Put the nine `pri_…` ids in `PADDLE_PRICE_*`. Checkout refuses
   a price whose amount, currency or cycle does not match.
2. Create an API key (`PADDLE_API_KEY`) and a client-side token
   (`NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`); keep `PADDLE_ENV=sandbox`.
3. Add a notification destination `https://<APP_URL host>/api/webhooks/paddle`
   for `transaction.completed`, the `subscription.*` events and
   `adjustment.created` / `adjustment.updated`; set `PADDLE_WEBHOOK_SECRET`
   to its secret key.
4. Buy the small pack on `/account/billing` with a Paddle test card. The
   destination must be reachable from Paddle (a preview deployment or a
   tunnel to localhost).

Paddle reviews the business and the website before the live account can
sell; keep `MATURE_CONTENT_ENABLED` unset.

## Affiliates and payouts

Admins give affiliates codes; buyers get 10% off and the affiliate earns
10% of the net paid on every payment (plans and packs) for 12 months from
the buyer's first payment (decisions 13.30, 13.39). Code: `lib/affiliates/`,
`lib/payouts/`, `components/affiliates/`.

- **Codes** (`/admin/affiliates`): create a code (4–24 of A–Z, 0–9, `-`,
  case-insensitive) for a user found by email, deactivate, reassign, see
  customers, revenue and commission. Codes live only in our database.
- **Buyers** enter a code under "Have a code?" on `/pricing` and
  `/account/billing`, or follow `/pricing?ref=CODE` (kept in a 30-day
  first-party cookie). Checkout checks it (not their own, active, under its
  limit) and attaches a shared Paddle discount by id; these discounts are
  not enabled for checkout, so nothing can be typed or stacked. The first
  paid transaction attributes the customer for life; renewals keep the
  recurring discount (12 monthly periods, or the first annual one) and
  later packs inside the window get a one-time discount.
- **Commissions** (`affiliate_earnings`) are 10% of the amount paid after
  the discount, excluding tax, held 14 days (`AFFILIATE_HOLD_DAYS`), then
  available. Approved refunds and chargebacks reverse the same share (the
  balance may go negative).
- **Withdrawals** (`/account/affiliate`): minimum $20
  (`AFFILIATE_MIN_WITHDRAWAL_USD`), reviewed in `/admin/payouts`; approval
  sends the payout, failure returns the funds. Methods appear only when
  configured: PayPal, Wise and GCash (Xendit). Development also offers a
  mock method.
- **Revenue** (`/admin/revenue`): gross, discounts, refunds, net,
  commissions accrued and paid, and a link to the Paddle dashboard. Platform
  revenue stays with Paddle and pays out to the owner's bank.
- **Cron**: `GET /api/cron/affiliates` (Bearer `CRON_SECRET`, every 15
  minutes in `vercel.json`) releases held commissions and settles payouts.

**Owner setup (all optional; each provider is hidden until set).**

1. Paddle: nothing to create for codes (the discounts are made on first use).
2. PayPal: a REST app with Payouts enabled (business account); set
   `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV`. Fund the PayPal
   balance. Status is polled by the cron.
3. Wise: a business account with API access; set `WISE_API_TOKEN`,
   `WISE_PROFILE_ID`, `WISE_ENV`, and keep USD in the Wise balance.
4. GCash: a Xendit account with money-out enabled for the Philippines; set
   `XENDIT_SECRET_KEY`, `XENDIT_USD_PHP_RATE` and, for callbacks,
   `XENDIT_CALLBACK_TOKEN` with the URL
   `https://<APP_URL host>/api/webhooks/xendit`. Fund the PHP balance.
5. Set `CRON_SECRET` (already required in production) so the hold release
   and payout settlement run.

## Providers

Models run on Higgsfield (`HF_CREDENTIALS`, required in production) or on a
direct provider beside it (decision 13.33). Each provider is optional: its
key turns its models on, and without it they are hidden everywhere (picker,
prices, menus, `/audio`). Keys stay on the server.

| Provider | Env | Models | API |
| - | - | - | - |
| Google (Gemini API) | `GOOGLE_API_KEY` (+ `GOOGLE_API_BASE_URL`) | Nano Banana 2.1, Nano Banana Pro | `POST /v1beta/interactions` |
| OpenAI | `OPENAI_API_KEY` (+ `OPENAI_API_BASE_URL`, default `https://api.openai.com/v1`) | GPT Image 2 (generate, edit) | `POST /images/generations`, `/images/edits` |
| ElevenLabs | `ELEVENLABS_API_KEY` (+ `ELEVENLABS_API_BASE_URL`) | Speech (voice picker), Sound Effects, Music on `/audio` | `POST /v1/text-to-speech/{voice_id}`, `/v1/sound-generation`, `/v1/music`; `GET /v2/voices` |
| BytePlus ModelArk (ByteDance) | `BYTEPLUS_API_KEY` (+ `BYTEPLUS_API_BASE_URL`, default `https://ark.ap-southeast.bytepluses.com/api/v3`) | Seedream 5.0 Pro, Seedream 5.0 Flash | `POST /images/generations` |

- **Ground truth:** `docs/provider-model-schemas.json` (request schemas, prices, source URLs, retrieved 2026-10-25) and `docs/model-catalog.md` §9 (what ships, what does not and why; Veo is no longer on the Gemini API).
- **Code:** adapters in `lib/providers/` (`google.ts`, `openai.ts`, `elevenlabs.ts`, `byteplus.ts`), the lifecycle step in `lib/generations/provider-run.ts`, prices in `lib/billing/provider-pricing.ts` (seeded by `pnpm db:seed:pricing`).
- **Behaviour:** the same price, debit and refund rules as Higgsfield runs. Every shipped model answers synchronously: the call runs after the Generate response and its media is written straight to our storage. A provider's documented refusal shows as "Blocked by content filter" and is refunded.
- **Local mock:** `pnpm providers:mock` (`scripts/mock-providers/`, port 4020, loopback only, refuses production) imitates all four. Point the app at it:

```bash
GOOGLE_API_BASE_URL=http://127.0.0.1:4020      GOOGLE_API_KEY=mock-google-key
OPENAI_API_BASE_URL=http://127.0.0.1:4020/v1   OPENAI_API_KEY=mock-openai-key
ELEVENLABS_API_BASE_URL=http://127.0.0.1:4020  ELEVENLABS_API_KEY=mock-elevenlabs-key
BYTEPLUS_API_BASE_URL=http://127.0.0.1:4020/api/v3  BYTEPLUS_API_KEY=mock-byteplus-key
```

Put `[mock:nsfw]` (refusal), `[mock:fail]`, `[mock:busy]`, `[mock:invalid]` or `[mock:slow]` in a prompt to exercise the error paths.

## Deployment

[docs/deploy.md](docs/deploy.md) has the ordered owner checklist (Vercel Pro
for the per-minute cron, Atlas and `pnpm db:init` as a manual step, R2 with
`docs/r2-cors.json`, Resend domain verification, the Paddle
checklist, provider and payout keys, the admin two-factor bootstrap) and
every environment variable for Production and Preview. `vercel.json` holds
the crons (reconcile every minute, affiliates every 15 minutes); the routes
set their own Node runtime and `maxDuration`. Incidents:
[docs/runbook.md](docs/runbook.md).

## End-to-end tests

`pnpm e2e` runs `e2e/*.spec.ts` against the local stack: sign-up with the
bonus, image and video generation (frames, references), model and setting
changes, the upgrade modal and a signed Paddle top-up, nsfw / failed /
canceled refunds with duplicate webhooks, the reconciler, two tabs racing,
cross-user access through pages, routes and server actions, an empty and a
320-item library, projects, the 390 px layout, admin / support two-factor
sign-in and SMS recovery, the admin waiver, an affiliate commission, the
mature gate, ElevenLabs speech, a studio run and GPT Image 2.5's settled
reserve. Scenarios tagged `@mock` need the local mocks and are skipped by
`--project=remote`.

## Mock Higgsfield API (local dev)

Dev/test tooling only. `scripts/mock-higgsfield/` is a local imitation of the
documented Higgsfield REST API (`docs/higgsfield-api.md`), so the generation
lifecycle can be built and tested end to end without a real key. It binds
loopback only, refuses to start with `NODE_ENV=production`, uses
devDependencies only and is never imported by the app.

```bash
pnpm hf:mock              # http://127.0.0.1:4010, ~1 s queued then ~3 s running
pnpm hf:mock --fast       # test timings (30 ms queued, 60 ms running)
pnpm hf:mock --help       # every option and trigger
```

Point the app at it in `.env.local`:

```bash
HF_API_BASE_URL=http://127.0.0.1:4010
HF_CREDENTIALS=mock_id:mock_secret
# The fixed test secret the mock signs webhooks with (also printed at startup).
HF_WEBHOOK_SIGNING_SECRET=whsec_WeDloINqgnSvoaDwuWWH+3ZErC/5kRi4fjn/NptjLnM=
```

What it implements:

- `Authorization: Key <id>:<secret>` (and the legacy `hf-api-key`/`hf-secret`
  headers); anything else is `401 {"detail":"Invalid credentials"}`. Every
  response has an `X-Correlation-ID`.
- `POST /{endpointId}` for every endpointId in
  `docs/higgsfield-model-schemas.json` and `docs/console-model-schemas.json`.
  The body is validated with ajv against that endpoint's schema, and a failure
  is a `422` with FastAPI-style `{detail: [{type, loc, msg, input}]}` items.
  Unknown paths are `404`. The receipt is `{status: "queued", request_id,
  status_url, cancel_url, expires_after}`.
- `Idempotency-Key`: a replay returns the original `request_id` with no new
  job. The fingerprint covers the endpoint, the body (object key order is
  ignored), `hf_webhook` and `Hf-Expires-After`. Reusing a key with different
  parameters is a `422` with the documented message. A rejected request does
  not consume its key. `Hf-Expires-After` must be from 3600 up to 604800 seconds,
  or the submit is a `422`.
- `?hf_webhook=`: the mock accepts https URLs, plus `http://localhost` /
  `127.0.0.1` / `[::1]` for local receivers (the real API accepts public HTTPS
  only). Other URLs are a `422`.
- Lifecycle: queued, then in_progress, then completed. Image endpoints return
  `images: [{url}]`. Batched endpoints (`batch_size`) return that many images,
  each with `index`, and Ads Studio adds `errors: []`. Video endpoints return
  `video: {url}`. `expires_at` appears once a request has finished.
- `GET /requests/{id}/status`, `POST /requests/{id}/cancel` and
  `DELETE /requests/{id}`:
  - Cancel is `202` with an empty body while the request is queued; it then
    becomes `canceled` and sends no webhook. Cancel is `400` once the request
    has started or has finished.
  - Delete is `200 {request_id, status: "deleted"}` once the request is
    terminal and is idempotent. It is `409` while the request is queued or
    running.
  - An unknown id is `404`; an id that is not a UUID is `422`.
- Webhooks on completed, failed and nsfw post the documented envelope
  `{request_id, status, error, expires_at, payload}`. The media sits under
  `payload` with `content_type`; `payload` is `null` for failed and nsfw.
  - Each delivery is signed with Standard Webhooks headers: `webhook-id`
    (stable across retries), `webhook-timestamp` and
    `webhook-signature: v1,<base64>`. The signature is HMAC-SHA256 over
    `{id}.{timestamp}.{raw body}`, keyed with the base64-decoded `whsec_`
    secret.
  - Network errors and `5xx` responses are retried up to 4 more times
    (0.5 s, 2 s, 5 s and 10 s apart). A `4xx` response is never retried.
- Media is served by the mock under `/media/...`:
  - Images are PNGs drawn at the requested aspect ratio and resolution
    (`720p` = the short side, `1k`/`2k`/`4k` = the long side).
  - Videos are a 2-second H.264 MP4 from `tests/fixtures/mock-media/`
    (landscape, portrait or square).
  - Outputs return `404` after `expires_at` or after a delete.
- Uploads: `POST /files/generate-upload-url {content_type}` takes the
  documented MIME list (anything else is a `422`). It returns
  `{upload_url, public_url, content_type, upload_headers}`.
  - The `PUT upload_url` must send exactly the returned `Content-Type` and
    `x-amz-tagging` headers, and no credentials. Otherwise the mock answers
    with an S3-style `403`/`400`.
  - `public_url` serves the stored bytes.
- `POST /estimate/{endpointId}` validates the body like a submit and returns
  `{"usd": "<decimal string>"}`. The price is a coarse approximation from
  `docs/research/console-2026-10-24/pricing-p1.json`: the per-second price at
  the nearest listed resolution times the duration for video, and the
  per-image price times `batch_size` for images.
- Lookups return small fixture lists in the documented shapes:
  `GET /v1/text2image/soul-styles`, `/v1/text2image/soul-styles/v2`,
  `/marketing-studio/image/presets` (paged with `?size=&cursor=`) and
  `/models/higgsfield/genjutsu/restyle/v1.0/presets`.

Prompt triggers can go anywhere in `prompt` and are case-insensitive:

| Trigger | Effect |
| - | - |
| `[mock:fail]` | Ends `failed` with `error: "Generation failed"` |
| `[mock:nsfw]` | Ends `nsfw` with no media |
| `[mock:slow]` | Stays queued about 20 s, so cancel can be tested |
| `[mock:hang]` | Goes `in_progress` and never finishes, for reconciler timeouts |
| `[mock:dup-webhook]` | Delivers the terminal webhook twice with the same `webhook-id` |
| `[mock:no-webhook]` | Sends no webhook |
| `[mock:partial]` | On a batched endpoint, the last slot fails and is listed in `errors[]` |
| `[mock:expire]` | Outputs expire a few seconds after finishing |
| `[mock:429]` / `[mock:500]` / `[mock:503]` | Only the first submit attempt fails; a retry succeeds |
| `[mock:lost-response]` | The first attempt creates the request but answers `500`; a retry with the same key replays it |

The header `X-Mock-Fail: 429|500|503` forces that error on a single submit. The
`429` carries `Retry-After` and `detail.code: "account_queue_full"`; the `503`
carries `detail.code: "admission_control_unavailable"`.

Options use flags or environment variables:

| Flag | Variable | Default |
| - | - | - |
| `--port` | `MOCK_HF_PORT` | `4010` |
| `--host` | `MOCK_HF_HOST` | `127.0.0.1` (loopback only) |
| `--credentials` | `MOCK_HF_CREDENTIALS` | `mock_id:mock_secret` |
| `--webhook-secret` | `MOCK_HF_WEBHOOK_SECRET` | the secret above; `none` sends unsigned deliveries, and two comma-separated secrets simulate a rotation |
| `--public-url` | `MOCK_HF_PUBLIC_URL` | `http://<host>:<port>` |
| `--fast` | `MOCK_HF_FAST=1` | off |
| `--queued-ms`, `--running-ms`, `--slow-ms` | `MOCK_HF_QUEUED_MS`, `MOCK_HF_RUNNING_MS`, `MOCK_HF_SLOW_MS` | `1000`, `3000`, `20000` |
| `--retry-after` | `MOCK_HF_RETRY_AFTER` | `2` |
| `--quiet` | `MOCK_HF_QUIET=1` | off |

The mock logs one line per request (method, path, status). It never logs
credentials, query strings, webhook tokens or upload signatures.

Tests can start their own instance:

```js
import { createMockHiggsfield } from "../scripts/mock-higgsfield/mock.mjs"

const mock = createMockHiggsfield({ port: 0, fast: true, log: false })
const baseUrl = await mock.listen()
// ...
await mock.idle() // wait for pending webhook deliveries
await mock.close()
```

`GET /__mock/requests/{id}` (authenticated) shows a request's triggers, the
body and Idempotency-Key it was submitted with, and its webhook delivery
attempts. `GET /__mock/health` counts the requests created. `tests/mock-higgsfield.test.mjs` covers the mock.
To regenerate the media fixtures, run
`node scripts/mock-higgsfield/make-fixtures.mjs --playwright <dir with playwright-core>`.
It records the MP4s with Microsoft Edge's MediaRecorder.
